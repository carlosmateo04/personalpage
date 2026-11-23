"""The live watch: a stream that is on air around the clock is clipped as things happen in it.

A show that runs live for weeks never becomes a finished video, so nothing can wait for one. The watch does
four things, without a break, for as long as it is switched on:

  record   ffmpeg writes the stream to disk in pieces of two minutes, one after another with no gap. A
           second program follows the stream's chat and notes when each message was written (nothing of
           who wrote it or what it said is kept).
  listen   every ten minutes the newest pieces are joined into one stretch, which starts two minutes back
           in the stretch before so that a moment across the join is whole in one of them. The stretch is
           listened to on this computer: laughter, shouting, cheering and crying (a sound-recognition
           model), how loud it gets against the hours before, how fast the chat moves against its usual
           pace and how many Super Chats came in, and the sections' cue words in what is said. That gives
           it a score from 0 to 100. Signs of a fight, an argument or an announcement (shouting, the words
           people use in a fight, the words that open an announcement) put a stretch through whatever its score.
  clip     a stretch that stands out goes through the same steps as any video: Claude is shown its frames
           and what is said, told what was heard and where, and picks the moments; each is checked,
           edited, rendered for every platform and queued. How many stretches go that far in a day, and
           how many clips a day come out, are capped.
  post     a clip waits for the next posting time like any other, except a big moment (Claude's score at
           or above `live.post_now_score`), which is sent straight away: at most a few a day, and not
           two close together.

What it has heard and done is kept in state/live.json for the app's Live tab. Only one watch runs for a
channel; the daily run and the watch take turns at making clips.
"""

from __future__ import annotations

import copy
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable

import numpy as np
import soundfile as sf

from . import alerts, intake, media, moments, monetize, people, pipeline, review, sections, transcribe, upkeep
from . import config as configs
from .config import Config, Source
from .state import Lock, _retry, now_iso

Log = Callable[[str], None]

STATE = "live.json"
STEP = 5.0  # seconds of sound the listener judges at a time
HEARD = 0.25  # how sure the listener must be before a reaction counts
REACTIONS = {  # what the listener is asked about: our word for it -> the sounds it knows
    "laughter": ("Laughter", "Belly laugh"),
    "shouting": ("Shout", "Yell", "Screaming"),
    "cheering": ("Cheering", "Applause", "Clapping", "Whoop"),
    "crying": ("Crying, sobbing",),
}
WEIGHTS = {"reactions": 0.35, "chat": 0.30, "loud": 0.20, "words": 0.15}
LOUD_FROM, LOUD_SPAN = 3.0, 9.0  # dB above the usual peaks where "loud" starts, and over how many dB it reaches full
LOUD_ALONE = 12.0  # the same start when there is nothing to compare with yet: dB above the stretch's own ordinary level
MEMORY = 72  # stretches the usual loudness and chat pace are taken from (half a day)
MAKING_WAIT = 2400  # seconds the watch waits for a run that is making clips before it lets a stretch go
BEAT_FRESH = 45  # seconds after which a watch that has not written its state counts as not running
SAID = ("liveChatTextMessageRenderer",)
PAID = ("liveChatPaidMessageRenderer", "liveChatPaidStickerRenderer")


# --- the stream ----------------------------------------------------------------------------


def is_live(meta: dict) -> bool:
    return meta.get("live_status") == "is_live" or bool(meta.get("is_live"))


def pick_format(meta: dict, quality: int) -> dict | None:
    """The one address to record from: picture and sound together, as an HLS stream, no taller than asked."""
    both = [f for f in meta.get("formats") or [] if f.get("url") and f.get("vcodec") not in (None, "none") and f.get("acodec") not in (None, "none")]
    hls = [f for f in both if str(f.get("protocol") or "").startswith("m3u8")] or both
    fits = [f for f in hls if (f.get("height") or 0) <= quality] or hls
    if fits:
        return max(fits, key=lambda f: ((f.get("height") or 0), (f.get("tbr") or 0)))
    return {"url": meta["url"], "http_headers": meta.get("http_headers") or {}} if meta.get("url") else None


def find_stream(cfg: Config) -> tuple[dict | None, str]:
    """The stream of the show that is on air now, with the address to record it from. Otherwise None and why."""
    live = cfg.live
    src = Source(type="ytdlp", url=live.url, title_any=live.title_any, title_none=live.title_none, look_at=12, newest=True)
    entries, err = intake.listing(src)
    if not entries:
        if intake._refused(err):
            return None, "the site's bot check refused this computer"
        return None, err or "the channel lists no streams"
    asked = 0
    for entry in entries:
        if not intake.wanted(src, entry) or entry.get("live_status") in ("is_upcoming", "was_live", "post_live", "not_live"):
            continue
        if asked >= 3:
            break
        asked += 1
        url = entry.get("webpage_url") or entry.get("url") or f"https://www.youtube.com/watch?v={entry['id']}"
        time.sleep(intake.PAUSE)
        meta, err = (entry, "") if entry.get("formats") else intake.details(url)
        if not meta:
            if intake._refused(err):
                return None, "the site's bot check refused this computer"
            continue
        if not is_live(meta):
            continue
        chosen = pick_format(meta, live.quality)
        if not chosen:
            return None, "the stream offers nothing that can be recorded"
        return {"id": str(meta.get("id") or entry["id"]), "title": str(meta.get("title") or entry.get("title") or ""),
                "page": meta.get("webpage_url") or url, "channel": intake._channel(meta),
                "viewers": int(meta.get("concurrent_view_count") or 0),
                "address": chosen["url"], "headers": dict(chosen.get("http_headers") or meta.get("http_headers") or {})}, ""
    return None, "no stream of the show is on air right now"


def record_command(cfg: Config, stream: dict, folder: Path) -> list[str]:
    """ffmpeg, copying the stream as it arrives into pieces named after the moment each was begun."""
    cmd = ["ffmpeg", "-nostdin", "-loglevel", "error", "-rw_timeout", "30000000"]
    if stream.get("headers"):
        cmd += ["-headers", "".join(f"{k}: {v}\r\n" for k, v in stream["headers"].items())]
    return [*cmd, "-i", stream["address"], "-map", "0:v:0", "-map", "0:a:0", "-c", "copy", "-f", "segment",
            "-segment_time", str(int(cfg.live.piece_seconds)), "-segment_format", "mpegts", "-reset_timestamps", "1",
            "-strftime", "1", str(folder / "piece-%Y%m%d-%H%M%S.ts")]


def spawn(cmd: list[str], errors: Path | None = None) -> subprocess.Popen:
    """Start a helper program that runs beside the watch, without a window of its own."""
    err = open(errors, "ab") if errors else subprocess.DEVNULL  # noqa: SIM115 - the child keeps it
    try:
        return subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=err,
                                env={**os.environ, "PYTHONUTF8": "1"}, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    finally:
        if errors:
            err.close()


def stop(proc: subprocess.Popen | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=8)
    except subprocess.TimeoutExpired:
        proc.kill()
        proc.wait()


# --- the chat ------------------------------------------------------------------------------


def chat_line(line: str) -> tuple[float, bool] | None:
    """One line of the downloader's chat file: when the message was written (seconds since 1970) and whether it is a Super Chat.

    Only the time and the kind are read. Who wrote it and what it says are not kept anywhere.
    """
    try:
        data = json.loads(line)
    except json.JSONDecodeError:
        return None
    if not isinstance(data, dict):
        return None
    for action in (data.get("replayChatItemAction") or {}).get("actions") or []:
        item = (action.get("addChatItemAction") or {}).get("item") or {}
        for kind, body in item.items():
            if kind in SAID or kind in PAID:
                try:
                    return int(body["timestampUsec"]) / 1e6, kind in PAID
                except (KeyError, TypeError, ValueError):
                    continue
    return None


class Chat:
    """Follows a live stream's chat through the downloader, which writes it to a file line by line."""

    def __init__(self, folder: Path):
        self.folder = folder
        self.proc: subprocess.Popen | None = None
        self.read_to: dict[str, int] = {}
        self.times: list[float] = []
        self.paid: list[float] = []
        self.seen = False  # whether any message has come in: without one, the chat says nothing either way

    def command(self, page: str) -> list[str]:
        return [sys.executable, "-m", "yt_dlp", "--no-warnings", *intake.runtime_args(), "--skip-download", "--write-subs",
                "--sub-langs", "live_chat", "--no-part", "--no-progress", "-o", str(self.folder / "chat"), page]

    def start(self, page: str) -> None:
        stop(self.proc)
        shutil.rmtree(self.folder, ignore_errors=True)
        self.folder.mkdir(parents=True, exist_ok=True)
        self.read_to = {}
        self.proc = spawn(self.command(page))

    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def read(self) -> None:
        """Take in what the downloader has written since the last look."""
        for path in sorted(self.folder.glob("chat*.live_chat.json*")) if self.folder.is_dir() else []:
            try:
                with open(path, "rb") as fh:
                    fh.seek(self.read_to.get(path.name, 0))
                    data = fh.read()
            except OSError:
                continue
            whole = data.rfind(b"\n") + 1  # a line still being written waits for the next look
            self.read_to[path.name] = self.read_to.get(path.name, 0) + whole
            for line in data[:whole].decode("utf-8", "replace").splitlines():
                found = chat_line(line)
                if found:
                    self.seen = True
                    self.times.append(found[0])
                    if found[1]:
                        self.paid.append(found[0])
        oldest = time.time() - 3 * 3600
        if self.times and self.times[0] < oldest:
            self.times = [t for t in self.times if t >= oldest]
            self.paid = [t for t in self.paid if t >= oldest]

    def between(self, start: float, end: float) -> tuple[list[float], int] | None:
        """Message times and the number of Super Chats within a stretch, or None when the chat cannot be followed."""
        if not self.seen:
            return None
        return [t for t in self.times if start <= t <= end], sum(1 for t in self.paid if start <= t <= end)

    def stop(self) -> None:
        stop(self.proc)
        self.proc = None


# --- listening -----------------------------------------------------------------------------


def sounds(cfg: Config, wav: Path) -> list[dict[str, float]] | None:
    """For each five seconds of a recording, how sure the listener is of laughter, shouting, cheering and crying (0 to 1).

    The listener is the small sound-recognition model that also hears music; it runs on this computer.
    None when it is not installed.
    """
    if not monetize.tagger_ready(cfg):
        return None
    try:
        audio, rate = sf.read(str(wav), dtype="float32", always_2d=True)
        audio = np.ascontiguousarray(audio[:, 0])
        listener, size, out = monetize._listener(cfg), int(STEP * rate), []
        for at in range(0, len(audio), size):
            piece = audio[at:at + size]
            if len(piece) < rate:
                break
            stream = listener.create_stream()
            stream.accept_waveform(rate, piece)
            probs = {e.name: float(e.prob) for e in listener.compute(stream)}
            out.append({name: round(max(probs.get(k, 0.0) for k in kinds), 2) for name, kinds in REACTIONS.items()})
        return out
    except Exception:  # noqa: BLE001 - a listener that cannot run leaves the other signs to decide
        return None


def cue_hits(cfg: Config, text: str) -> dict[str, int]:
    """How often each cue word is said: the sections' cues, the words of excitement, and the watch's own."""
    low = text.lower()
    hits: dict[str, int] = {}
    for cue in {c.lower() for c in [*sections.all_cues(cfg), *cfg.moments.hype_words, *cfg.live.cue_words] if c.strip()}:
        count = len(re.findall(rf"(?<!\w){re.escape(cue)}(?!\w)", low))
        if count:
            hits[cue] = count
    return hits


def said_at(words: list, phrases: list[str]) -> list[tuple[float, str]]:
    """Where in a recording any of the phrases is said: (seconds, the phrase), in order. Accents and capitals do not matter."""
    tokens = [(people.squash(w.w), w.s) for w in words]
    tokens = [(t, s) for t, s in tokens if t]
    flat = [t for t, _ in tokens]
    found: list[tuple[float, str]] = []
    for phrase in dict.fromkeys(p for p in phrases if p.strip()):
        want = people.squash(phrase).split()
        if not want:
            continue
        for i in range(len(flat) - len(want) + 1):
            if flat[i:i + len(want)] == want:
                found.append((tokens[i][1], phrase))
    return sorted(found)


FIGHT_SHOUTING = 10  # seconds of shouting that by themselves count as the sign of a fight


def must_look(cfg: Config, words: list, parts: dict) -> tuple[list[str], list[str]]:
    """Whether a stretch has the signs of what the channel never lets pass, and those signs in words for Claude.

    A fight or an argument shows as shouting, or as the words people use in one. An announcement shows as the
    words that open or make one. Either way the stretch is looked at closely whatever the day's bar and limits
    say; whether there really is a fight or an announcement in it is for Claude to see.
    """
    live, kinds, lines = cfg.live, [], []
    shouting = int(parts.get("shouting", 0))
    rows = said_at(words, live.fight_words) if live.fights else []
    if live.fights and (shouting >= FIGHT_SHOUTING or len(rows) >= 2 or (rows and shouting >= STEP)):
        kinds.append("fight")
        signs = ([f"shouting for about {shouting} seconds"] if shouting else []) + \
                ([f"\"{phrase}\" said at {media.clock(at)}" for at, phrase in rows[:4]])
        lines.append("signs of a fight or an argument (" + "; ".join(signs) + "): if there is one, it must be among your picks")
    told = said_at(words, live.announce_words) if live.announcements else []
    if told:
        kinds.append("announcement")
        lines.append("words of an announcement (" + "; ".join(f"\"{phrase}\" at {media.clock(at)}" for at, phrase in told[:6])
                     + "): each announcement in this stretch must be a clip of its own")
    return kinds, lines


def _unit(value: float) -> float:
    return float(min(1.0, max(0.0, value)))


@dataclass
class Heard:
    score: int  # 0 to 100: how much the stretch stands out
    parts: dict  # what the score is made of, for the app
    quiet: bool = False  # nothing stood out in the sound, the chat or what is said
    must: list[str] = field(default_factory=list)  # "fight", "announcement": signs of what is always looked at closely
    boosts: list[tuple[float, float]] = field(default_factory=list)  # reactions: (seconds into the stretch, strength)
    chat: list[float] | None = None  # chat messages: seconds into the stretch
    lines: list[str] = field(default_factory=list)  # the same in words, for Claude


def listen(cfg: Config, video: Path, sid: str, start: float, end: float, chat: Chat | None, memory: dict) -> Heard:
    """Listen to one stretch (recorded from `start` to `end`, seconds since 1970) and say how much it stands out.

    `memory` holds the usual loudness and chat pace of the stretches before; this one is added to it.
    """
    work = cfg.path("work")
    wav = media.extract_audio(video, work / "audio" / f"{sid}.wav")
    minutes = max(0.5, (end - start) / 60)
    parts: dict = {}
    lines: list[str] = []

    # Loudness: the loudest ten seconds of the stretch against the loudest ten seconds of the stretches before it.
    # A room where people always talk loudly is not news; a room that suddenly erupts is.
    db = moments.loudness_db(wav)
    top = float(np.sort(db)[-int(10 / moments.HOP):].mean())
    before = memory.setdefault("loud", [])
    if len(before) >= 6:
        parts["loud"] = round(_unit((top - float(np.median(before)) - LOUD_FROM) / LOUD_SPAN), 2)
    else:  # nothing to compare with yet: against the stretch's own ordinary level, and asking for more
        parts["loud"] = round(_unit((top - float(np.median(db)) - LOUD_ALONE) / LOUD_SPAN), 2)
    before.append(round(top, 1))
    del before[:-MEMORY]

    boosts: list[tuple[float, float]] = []
    tags = sounds(cfg, wav)
    if tags is not None:
        strength = 0.0
        for name in REACTIONS:
            when = [(k + 0.5) * STEP for k, t in enumerate(tags) if t[name] >= HEARD]
            parts[name] = int(len(when) * STEP)  # seconds of it
            if when:
                lines.append(f"{name} heard around " + ", ".join(media.clock(t) for t in when[:8]))
        for k, t in enumerate(tags):
            best = max(t.values())
            if best >= HEARD:
                strength += best
                boosts.append(((k + 0.5) * STEP, round(best, 2)))
        parts["reactions"] = round(_unit(strength / 3.0), 2)

    offsets: list[float] | None = None
    got = chat.between(start, end) if chat else None
    if got is not None:
        times, paid = got
        per_minute = len(times) / minutes
        pace = memory.setdefault("chat", [])
        usual_pace = float(np.median(pace)) if len(pace) >= 6 else per_minute
        peak, peak_at = per_minute, 0.0
        if times:
            counts, edges = np.histogram(times, bins=np.arange(start, end + 30, 30))
            peak, peak_at = float(counts.max()) * 2, float(edges[int(counts.argmax())]) - start
        ratio = peak / max(usual_pace, 2.0)
        parts.update(chat=round(min(1.0, _unit((ratio - 1.5) / 2.5) + min(0.5, 0.1 * paid)), 2), chat_x=round(ratio, 1),
                     chat_per_minute=round(per_minute, 1), superchats=paid)
        pace.append(round(per_minute, 1))
        del pace[:-MEMORY]
        offsets = [round(t - start - cfg.live.chat_lag, 1) for t in times if t - start - cfg.live.chat_lag >= 0]
        if ratio >= 1.5:
            lines.append(f"the chat moved {ratio:.1f} times faster than usual around {media.clock(max(0.0, peak_at - cfg.live.chat_lag))}")
        if paid:
            lines.append(f"{paid} Super Chat(s) came in")

    # What is said is always written down: an announcement can be made in a calm voice to a quiet house.
    # A stretch with nobody speaking costs next to nothing here; the speech model only runs where there is speech.
    words = transcribe.transcribe(cfg, wav, work / "transcripts" / f"{sid}.json")
    hits = cue_hits(cfg, " ".join(w.w for w in words))
    parts["words"] = round(_unit(sum(hits.values()) / minutes / 2.0), 2)
    parts["said"] = [cue for cue, _ in sorted(hits.items(), key=lambda kv: -kv[1])[:6]]
    parts["spoken"] = len(words)
    must, signs = must_look(cfg, words, parts)
    parts["must"] = must
    have = {name: weight for name, weight in WEIGHTS.items() if name in parts}
    score = round(100 * sum(parts[name] * weight for name, weight in have.items()) / sum(have.values()))
    quiet = not must and not parts["loud"] and not parts.get("reactions") and not parts.get("chat") and not parts["words"]
    return Heard(0 if quiet else int(score), parts, quiet=quiet, must=must, boosts=boosts, chat=offsets, lines=[*signs, *lines])


def bar(cfg: Config, history: list[float]) -> int:
    """The score a stretch must reach today to be looked at further.

    Never under `live.floor`, never over `live.sure`; in between, as high as it takes for about
    `live.looks_per_day` stretches a day to pass, going by the scores of the day so far.
    """
    live = cfg.live
    if len(history) < 12:
        return live.floor
    share = min(1.0, live.looks_per_day / max(1.0, 1440 / max(1.0, live.block_minutes)))
    return int(min(live.sure, max(live.floor, round(float(np.percentile(history, 100 * (1 - share)))))))


# --- the recording, piece by piece -----------------------------------------------------------


def stamp_of(path: Path) -> float:
    """When a piece was begun, from its name."""
    try:
        return time.mktime(time.strptime(path.stem[6:], "%Y%m%d-%H%M%S"))
    except ValueError:
        return path.stat().st_mtime


def pieces(folder: Path) -> list[Path]:
    return sorted(folder.glob("piece-*.ts")) if folder.is_dir() else []


def join(parts: list[Path], out: Path) -> Path:
    """Put consecutive pieces together into one video, without re-encoding."""
    out.parent.mkdir(parents=True, exist_ok=True)
    listing = out.with_suffix(".txt")
    listing.write_text("".join("file '" + p.resolve().as_posix().replace("'", "'\\''") + "'\n" for p in parts), encoding="utf-8")
    try:
        media.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", str(listing), "-c", "copy",
                   "-movflags", "+faststart", str(out)], "joining the recording")
    finally:
        listing.unlink(missing_ok=True)
    return out


@dataclass
class Session:
    """One unbroken recording: from the moment the recorder was started until it stopped."""

    folder: Path
    stream: dict
    proc: subprocess.Popen | None
    started: float
    carry: list[Path] = field(default_factory=list)  # the end of the last stretch, kept for the start of the next
    noted: bool = False  # its end has been taken note of

    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None


@dataclass
class Block:
    session: Session
    parts: list[Path]
    until: float  # when its last piece ended, seconds since 1970
    last: bool  # nothing follows it in this recording


# --- what the watch remembers -----------------------------------------------------------------


def state_path(cfg: Config) -> Path:
    return cfg.path("state") / STATE


def read_state(cfg: Config) -> dict:
    try:
        data = json.loads(_retry(lambda: state_path(cfg).read_text(encoding="utf-8")))
    except (OSError, json.JSONDecodeError):
        return {}
    return data if isinstance(data, dict) else {}


def status(cfg: Config) -> dict:
    """What the app shows: whether the watch is running, what it is watching, and what it heard and did lately."""
    data = read_state(cfg)
    beat = data.get("beat")
    try:
        fresh = bool(beat) and (datetime.now(timezone.utc) - datetime.fromisoformat(beat)).total_seconds() < BEAT_FRESH
    except ValueError:
        fresh = False
    running = fresh and data.get("status") not in ("off", None)
    return {"on": cfg.live.enabled, "set_up": bool(cfg.live.url), "running": running,
            "status": data.get("status", "off") if running else "off", "note": data.get("note", ""),
            "stream": data.get("stream") if running else None, "chat": data.get("chat") or {}, "behind": data.get("behind", 0),
            "today": data.get("today") or {}, "bar": data.get("bar", cfg.live.floor), "blocks": (data.get("blocks") or [])[-40:],
            "limits": {"clips_per_day": cfg.live.clips_per_day, "looks_per_day": cfg.live.looks_per_day, "post_now": cfg.live.post_now,
                       "now_per_day": cfg.live.now_per_day, "block_minutes": cfg.live.block_minutes, "chat": cfg.live.chat,
                       "fights": cfg.live.fights, "announcements": cfg.live.announcements}}


# --- the watch ---------------------------------------------------------------------------------


class Watcher:
    def __init__(self, config_path: str | None = None, data_dir: str | None = None, log: Log = print):
        self.config_path, self.data_dir, self.log = config_path, data_dir, log
        self.cfg = configs.load(config_path, data_dir=data_dir)
        self.sessions: list[Session] = []
        self.chat: Chat | None = None
        self.stream: dict | None = None
        self.status, self.note = "starting", ""
        self.next_look = self.next_chat = self.next_upkeep = 0.0
        self.fails = 0
        self.guard = threading.RLock()
        self.halt = threading.Event()
        old = read_state(self.cfg)
        self.state: dict = {k: old.get(k, d) for k, d in (("today", {}), ("blocks", []), ("history", []), ("loud", []), ("chat", []),
                                                         ("now", []), ("taken", []))}
        self.memory = {"loud": self.state["loud"], "chat": self.state["chat"]}
        shutil.rmtree(self.cfg.path("work") / "live", ignore_errors=True)  # pieces a watch that was cut off left behind

    # --- keeping the recording going -----------------------------------------------------------

    def reload(self) -> Config:
        try:
            self.cfg = configs.load(self.config_path, data_dir=self.data_dir)
        except (configs.ConfigError, OSError, ValueError):
            pass  # a settings file caught half-written: the next look reads it whole
        return self.cfg

    def tend(self) -> None:
        """One look after the recording: is it still going, does the stream's address need renewing, is there a stream at all."""
        cfg = self.reload()
        if not cfg.live.enabled:
            self.halt.set()
            return
        now = time.time()
        with self.guard:
            current = self.sessions[-1] if self.sessions and self.sessions[-1].alive() else None
            if current and now - current.started > cfg.live.renew_hours * 3600:
                stop(current.proc)  # the address stops working after some hours: a new one is asked for
                current.noted = True
                current, self.next_look = None, 0.0
            last = self.sessions[-1] if self.sessions else None
            if current is None and last is not None and not last.noted:
                last.noted = True
                short = now - last.started < 90
                self.fails = self.fails + 1 if short else 0
                why = self._recorder_said(last)
                self.log(f"the recording stopped{': ' + why if why else ''}")
                if short:
                    self.next_look = now + min(900.0, 30.0 * 2 ** min(self.fails, 5))
                    self.note = f"the recording keeps stopping{': ' + why if why else ''}"
                    if self.fails >= 3:
                        alerts.send(cfg, "failed", "The live stream cannot be recorded. Open the app's Live tab to see why.",
                                    once=f"live-recording:{time.strftime('%Y-%m-%d')}")
            looking = current is None and now >= self.next_look
        if looking:
            stream, why = find_stream(cfg)
            with self.guard:
                self.next_look = max(self.next_look, time.time() + cfg.live.look_every)
                if stream is None:
                    self.status, self.note, self.stream = "waiting", why, None
                else:
                    self._record(cfg, stream)
        with self.guard:
            self._follow_chat(cfg)

    def _recorder_said(self, session: Session) -> str:
        try:
            lines = (session.folder / "recorder.log").read_text(encoding="utf-8", errors="replace").strip().splitlines()
        except OSError:
            return ""
        return lines[-1][-200:] if lines else ""

    def _record(self, cfg: Config, stream: dict) -> None:
        folder = cfg.path("work") / "live" / re.sub(r"[^\w-]", "_", stream["id"]) / time.strftime("%Y%m%d-%H%M%S")
        folder.mkdir(parents=True, exist_ok=True)
        proc = spawn(record_command(cfg, stream, folder), folder / "recorder.log")
        self.sessions.append(Session(folder, stream, proc, time.time()))
        changed = not self.stream or self.stream.get("id") != stream["id"]
        since = now_iso() if changed else self.stream.get("since", now_iso())
        self.stream = {**stream, "since": since}
        self.status, self.note = "watching", ""
        if changed:
            self.next_chat = 0.0
            self.log(f"watching: {stream['title'][:80]}")

    def _follow_chat(self, cfg: Config) -> None:
        if not cfg.live.chat or self.stream is None:
            if self.chat:
                self.chat.stop()
            return
        if self.chat is None:
            self.chat = Chat(cfg.path("work") / "live" / "chat")
        if not self.chat.alive() and time.time() >= self.next_chat:
            self.next_chat = time.time() + 300
            self.chat.start(self.stream["page"])
        self.chat.read()

    def upkeep(self) -> None:
        """What a daily run would do, for a channel that only has the watch: a backup a day, the downloader kept
        current (video sites change), and old recordings and clips cleared so the disk does not fill up."""
        if time.time() < self.next_upkeep:
            return
        self.next_upkeep = time.time() + 6 * 3600
        made = upkeep.daily(self.cfg)
        if made:
            self.log(f"backup: {made.name}")
        upkeep.weekly(self.cfg, self.log)
        pipeline.cleanup(self.cfg, log=self.log)

    def ears(self) -> None:
        """Runs beside the listening: keeps the recorder and the chat going and writes down that the watch is alive."""
        while not self.halt.is_set():
            try:
                self.tend()
                self.upkeep()
            except Exception as exc:  # noqa: BLE001 - one bad look must not end the watch
                self.note = f"{type(exc).__name__}: {exc}"[:200]
            self.save()
            self.halt.wait(5)

    # --- stretch by stretch --------------------------------------------------------------------

    def next_block(self) -> Block | None:
        live = self.cfg.live
        size = max(1, round(live.block_minutes * 60 / live.piece_seconds))
        most = max(size, int(live.backlog_minutes * 60 / live.piece_seconds))
        with self.guard:
            for session in list(self.sessions):
                alive = session.alive()
                found = pieces(session.folder)
                done = found if not alive else found[:-1]  # the last piece is still being written
                fresh = [p for p in done if p not in session.carry]
                if len(fresh) > most:  # the listening has fallen behind: the oldest footage is let go
                    gone = fresh[:len(fresh) - size]
                    for path in [*session.carry, *gone]:
                        path.unlink(missing_ok=True)
                    session.carry, fresh = [], fresh[-size:]
                    self.log(f"fell behind: {len(gone) * live.piece_seconds / 60:.0f} min of recording were let go unheard")
                    self._count("skipped_minutes", round(len(gone) * live.piece_seconds / 60))
                if len(fresh) >= size or (not alive and fresh):
                    take = fresh[:size]
                    after = found[found.index(take[-1]) + 1:]
                    until = stamp_of(after[0]) if after else take[-1].stat().st_mtime
                    return Block(session, [*session.carry, *take], until, last=not alive and len(fresh) <= size)
                if not alive:
                    shutil.rmtree(session.folder, ignore_errors=True)
                    self.sessions.remove(session)
        return None

    def work(self) -> bool:
        """Listen to the next stretch if one is ready. Returns whether there was one."""
        block = self.next_block()
        if block is None:
            return False
        try:
            self.handle(block)
        finally:
            keep = max(0, round(self.cfg.live.overlap_minutes * 60 / self.cfg.live.piece_seconds))
            with self.guard:
                carry = [] if block.last or not keep else block.parts[-keep:]
                for path in block.parts:
                    if path not in carry:
                        path.unlink(missing_ok=True)
                block.session.carry = carry
        self.save()
        return True

    def _today(self) -> dict:
        day = time.strftime("%Y-%m-%d")
        if self.state["today"].get("date") != day:
            self.state["today"] = {"date": day, "heard": 0, "quiet": 0, "looked": 0, "clips": 0, "now": 0, "minutes": 0, "skipped_minutes": 0}
        return self.state["today"]

    def _count(self, what: str, by: int = 1) -> None:
        today = self._today()
        today[what] = today.get(what, 0) + by

    def handle(self, block: Block) -> dict:
        cfg, live, stream = self.cfg, self.cfg.live, block.session.stream
        sid = f"live-{re.sub(r'[^A-Za-z0-9_-]', '_', stream['id'])}-{time.strftime('%Y%m%d-%H%M%S', time.localtime(stamp_of(block.parts[0])))}"
        video = cfg.path("work") / "downloads" / f"{sid}.mp4"
        entry: dict = {"at": now_iso(), "minutes": 0.0, "score": 0, "heard": {}, "outcome": "", "clips": []}
        made: list[dict] = []
        try:
            join(block.parts, video)
            length = media.probe(video).duration
            if length < cfg.moments.min_len:
                entry["outcome"] = "too short to hold a clip"
                return entry
            start, end = block.until - length, block.until
            entry.update(at=datetime.fromtimestamp(start, timezone.utc).isoformat(timespec="seconds"), minutes=round(length / 60, 1))
            heard = listen(cfg, video, sid, start, end, self.chat, self.memory)
            entry.update(score=heard.score, heard=heard.parts)
            self._count("heard")
            self._count("minutes", round(length / 60))
            today, level = self._today(), bar(cfg, self.state["history"])
            self.state["bar"] = level
            self.state["history"].append(heard.score)
            del self.state["history"][:-int(1440 / max(1.0, live.block_minutes))]
            always = bool(heard.must) and today["looked"] < live.looks_per_day * 2  # a fight or an announcement: bar and limits aside
            if heard.must:
                entry["must"] = heard.must
            if heard.quiet:
                self._count("quiet")
                entry["outcome"] = "quiet: nothing stood out"
            elif always:
                self._count("looked")
                self.log(f"signs of {' and '.join('a fight' if kind == 'fight' else 'an announcement' for kind in heard.must)} ({heard.score}): {'; '.join(heard.lines)}")
                entry["outcome"], made = self.clip(cfg, self._item(cfg, stream, sid, video, start, end, length, heard), heard.score, extra=len(heard.must))
                entry["clips"] = [{"id": rec["id"], "title": rec.get("title", ""), "now": bool(rec.get("at_once"))} for rec in made]
                for rec in made:
                    self.state["taken"].append([round(start + float(rec["start"]), 1), round(start + float(rec["end"]), 1)])
                self.state["taken"] = [span for span in self.state["taken"] if span[1] > time.time() - 6 * 3600]
            elif heard.score < level:
                entry["outcome"] = f"did not stand out enough (today's bar is {level})"
            elif heard.score < live.sure and today["looked"] >= live.looks_per_day:
                entry["outcome"] = "today's number of closer looks is used up"
            elif heard.score < live.sure and today["clips"] >= live.clips_per_day:
                entry["outcome"] = "today's number of clips is reached"
            else:
                self._count("looked")
                self.log(f"a stretch stands out ({heard.score}): {'; '.join(heard.lines) or 'by its sound'}")
                entry["outcome"], made = self.clip(cfg, self._item(cfg, stream, sid, video, start, end, length, heard), heard.score)
                entry["clips"] = [{"id": rec["id"], "title": rec.get("title", ""), "now": bool(rec.get("at_once"))} for rec in made]
                for rec in made:
                    self.state["taken"].append([round(start + float(rec["start"]), 1), round(start + float(rec["end"]), 1)])
                self.state["taken"] = [span for span in self.state["taken"] if span[1] > time.time() - 6 * 3600]
        except (media.MediaError, transcribe.TranscribeError, OSError) as exc:
            entry["outcome"] = f"could not be listened to: {str(exc)[:160]}"
            self.log(entry["outcome"])
        finally:
            if not made:  # nothing came of it: the recording and what was worked out from it go at once
                for path in (video, cfg.path("work") / "audio" / f"{sid}.wav", cfg.path("work") / "transcripts" / f"{sid}.json"):
                    path.unlink(missing_ok=True)
            with self.guard:
                self.state["blocks"].append(entry)
                del self.state["blocks"][:-80]
        return entry

    def _item(self, cfg: Config, stream: dict, sid: str, video: Path, start: float, end: float, length: float, heard: Heard) -> intake.Item:
        """The stretch as the clip maker takes it: the recording, what was heard in it, and what is already clipped."""
        live = cfg.live
        avoid = [(max(0.0, a - start), min(length, b - start)) for a, b in self.state["taken"] if b > start and a < end]
        lines = [f"This is a stretch of a live stream, recorded from {time.strftime('%H:%M', time.localtime(start))} to "
                 f"{time.strftime('%H:%M', time.localtime(end))} local time. What was noticed in it:"]
        lines += [f"- {line}" for line in heard.lines] or ["- nothing in particular"]
        lines += [f"- {media.clock(a)} to {media.clock(b)} is already a clip, made from the stretch before: do not pick it again" for a, b in avoid]
        chat_file = None
        if heard.chat:
            chat_file = cfg.path("work") / "audio" / f"{sid}.chat.json"
            chat_file.parent.mkdir(parents=True, exist_ok=True)
            chat_file.write_text(json.dumps(heard.chat), encoding="utf-8")
        when = time.strftime("%d %b %H:%M", time.localtime(start))
        return intake.Item(path=video, source_id=sid, name=f"{stream['title']} (live {when})", creator=live.creator or stream.get("channel", ""),
                           permission=live.permission, origin=stream["page"], chat_file=chat_file, title=stream["title"], views=stream.get("viewers", 0),
                           section=live.section, boosts=heard.boosts, signals="\n".join(lines), avoid=avoid)

    def may_post_now(self) -> bool:
        live, now = self.cfg.live, datetime.now(timezone.utc)
        sent = [datetime.fromisoformat(t) for t in self.state["now"]]
        today = [t for t in sent if (now - t).total_seconds() < 86400]
        return live.post_now and len(today) < live.now_per_day and all((now - t).total_seconds() >= live.now_gap_minutes * 60 for t in today)

    def clip(self, cfg: Config, item: intake.Item, score: int, extra: int = 0) -> tuple[str, list[dict]]:
        """Hand one stretch to the clip maker. Returns what came of it in words, and the clips that were made.

        `extra` clips may be taken beyond the usual number for one stretch: a fight or an announcement in it is not
        to lose its place to whatever else happens in the same ten minutes.
        """
        own = copy.deepcopy(cfg)
        own.moments.max_per_source = cfg.live.clips_per_block + extra
        with Lock(cfg.path("state") / "making.lock", wait=MAKING_WAIT) as held:
            if not held:
                return "a run was making clips for too long; this stretch was let go", []
            ledger = pipeline.ledger_of(cfg)
            result = pipeline.plan(own, ledger, log=self.log, items=[item])
            plan_path = cfg.path("out") / result["run"] / "plan.json"
            big: list[str] = []
            if result["clips"]:
                if not review.unavailable(own):
                    review.apply(own, plan_path, self.log)
                big = self._mark_big(plan_path)
            pipeline.execute(own, ledger, plan_path, log=self.log)
            made = [rec for rec in ledger.clips_of(item.source_id) if rec.get("file") and rec.get("status") in ("scheduled", "held", "posted")]
        if item.chat_file:
            item.chat_file.unlink(missing_ok=True)
        for rec in made:
            self._count("clips")
            if rec.get("at_once"):
                self._count("now")
                self.state["now"] = [*self.state["now"], now_iso()][-40:]
                alerts.send(cfg, "moment", f"A big moment was clipped and posted: {rec.get('title', '')}", once=f"moment:{rec['id']}")
            elif rec["id"] in big or (rec.get("status") == "held" and (rec.get("review") or {}).get("score", 0) >= cfg.live.post_now_score):
                alerts.send(cfg, "moment", f"A big moment was clipped and is waiting in the app: {rec.get('title', '')}", once=f"moment:{rec['id']}")
        if made:
            return f"{len(made)} clip(s) made", made
        why = next((r["reasons"][0] for r in result.get("rejected", []) if r.get("reasons")), "")
        dropped = next((c.get("reason", "") for c in ledger.clips_of(item.source_id) if c.get("status") == "dropped"), "")
        return "looked at closely: nothing worth a clip" + (f" ({dropped or why})" if dropped or why else ""), []

    def _mark_big(self, plan_path: Path) -> list[str]:
        """Mark the clip Claude backs most strongly to be posted straight away, if it is a big moment and one may go out now."""
        data = json.loads(plan_path.read_text(encoding="utf-8"))
        scored = []
        for clip in data["clips"]:
            score = (clip.get("review") or {}).get("score", (clip.get("scout") or {}).get("score"))
            if not clip.get("drop") and isinstance(score, (int, float)) and score >= self.cfg.live.post_now_score:
                scored.append((score, clip))
        big = [clip["id"] for _, clip in scored]
        if scored and self.may_post_now():
            max(scored, key=lambda pair: pair[0])[1]["now"] = True
            plan_path.write_text(json.dumps(data, indent=1, ensure_ascii=False), encoding="utf-8")
        return big

    # --- writing it down -------------------------------------------------------------------------

    def save(self) -> None:
        cfg = self.cfg
        with self.guard:
            self._today()
            waiting = sum(max(0, len(pieces(s.folder)) - len(s.carry) - (1 if s.alive() else 0)) for s in self.sessions)
            data = {**self.state, "beat": now_iso(), "pid": os.getpid(), "status": self.status, "note": self.note,
                    "stream": ({k: self.stream.get(k) for k in ("id", "title", "page", "channel", "viewers", "since")} if self.stream else None),
                    "chat": {"on": bool(self.chat and self.chat.seen), "per_minute": (self.state["chat"][-1] if self.state["chat"] else 0)},
                    "behind": round(waiting * cfg.live.piece_seconds / 60)}
            path = state_path(cfg)
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
            _retry(lambda: os.replace(tmp, path))

    def close(self, why: str = "") -> None:
        self.halt.set()
        with self.guard:
            for session in self.sessions:
                stop(session.proc)
            if self.chat:
                self.chat.stop()
            self.status, self.note, self.stream = "off", why, None
        self.save()
        shutil.rmtree(self.cfg.path("work") / "live", ignore_errors=True)


def watch(config_path: str | None = None, data_dir: str | None = None, log: Log = print) -> int:
    """Watch the stream until the watch is switched off. Returns at once when another watch is already running."""
    cfg = configs.load(config_path, data_dir=data_dir)
    if not cfg.live.enabled:
        log("the live watch is switched off")
        return 0
    if not cfg.live.url:
        log("no stream to watch: set url under [live] in config.toml")
        return 2
    with Lock(cfg.path("state") / "live.lock", wait=0) as held:
        if not held:
            return 0  # a watch is already running for this channel
        watcher = Watcher(config_path, data_dir, log)
        log("the live watch is on")
        ears = threading.Thread(target=watcher.ears, daemon=True)
        ears.start()
        try:
            while not watcher.halt.is_set():
                try:
                    busy = watcher.work()
                except Exception as exc:  # noqa: BLE001 - one stretch going wrong must not end the watch
                    log(f"a stretch could not be handled: {type(exc).__name__}: {exc}")
                    busy = False
                if not busy:
                    watcher.halt.wait(3)
        except KeyboardInterrupt:
            pass
        finally:
            watcher.close("switched off" if not watcher.cfg.live.enabled else "stopped")
            ears.join(timeout=10)
            log("the live watch is off")
    return 0
