"""The live watch: a stream that never ends is recorded piece by piece, listened to, and clipped as things happen.

The parts on their own (finding the stream, the chat, the score, today's bar, the stretches and their
overlap, the limits, big moments), then the whole watch against a stream that really is live: ffmpeg
pushes footage into an HLS playlist in real time, the recorder follows it, and a clip comes out the
other end and is posted at once.
"""

import functools
import json
import subprocess
import sys
import threading
import time
from datetime import datetime, timedelta, timezone
from http.server import ThreadingHTTPServer
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from clipper import config, connectors, intake, live, media, monetize, pipeline, settings, transcribe
from clipper.state import Ledger
from clipper.transcribe import Word
from conftest import speak
from standins import GOOD_KEY, FakeClaude, FakeTikTok
from test_intake import Quiet
from test_system import pick, requests_to, verdict, world  # noqa: F401 - `world` is a fixture

SAMPLE = Path(__file__).with_name("assets") / "speech.wav"
PAGE = "https://www.youtube.com/watch?v=live1"


def chat_message(at: float, paid: bool = False) -> str:
    """A line as the downloader writes it for a chat that is live (yt-dlp, downloader/youtube_live_chat.py)."""
    kind = "liveChatPaidMessageRenderer" if paid else "liveChatTextMessageRenderer"
    body = {"timestampUsec": str(int(at * 1e6)), "authorName": {"simpleText": "someone"}, "message": {"runs": [{"text": "JAJAJA"}]}}
    return json.dumps({"replayChatItemAction": {"actions": [{"addChatItemAction": {"item": {kind: body}}}]}, "videoOffsetTimeMsec": "0", "isLive": True})


@pytest.fixture
def show(cfg):
    cfg.live.enabled, cfg.live.url = True, "https://www.youtube.com/@Alofokeradioshow/streams"
    cfg.live.title_any, cfg.live.creator, cfg.live.permission = ["casa de alofoke"], "Alofoke Radio Show", "the production's statement"
    return cfg


class Site:
    """Stands in for yt-dlp on the show's channel: tomorrow's stream, another programme on air, and the show on air."""

    def __init__(self, address: str = "https://manifest.example/720.m3u8"):
        self.refuse, self.calls = False, []
        hls = lambda height: {"format_id": str(height), "url": address.replace("720", str(height)), "protocol": "m3u8_native",  # noqa: E731
                              "vcodec": "avc1", "acodec": "mp4a", "height": height, "tbr": height * 3}
        self.videos = {
            "soon1": {"title": "LA CASA DE ALOFOKE 3 (DIA 3)", "live_status": "is_upcoming"},
            "other": {"title": "ALOFOKE RADIO SHOW EN VIVO", "live_status": "is_live", "is_live": True},
            "live1": {"title": "LA CASA DE ALOFOKE 3 (DIA 2)", "live_status": "is_live", "is_live": True, "channel": "Alofokeradioshow",
                      "concurrent_view_count": 8412, "http_headers": {"User-Agent": "test"},
                      "formats": [hls(1080), hls(720), hls(360), {"format_id": "dash", "url": "https://dash.example/v", "vcodec": "avc1", "acodec": "none", "height": 2160}]},
        }

    def __call__(self, args, timeout=0, tick=None):
        self.calls.append(args)
        if self.refuse:
            return subprocess.CompletedProcess(args, 1, "", "ERROR: Sign in to confirm you're not a bot")
        if "--flat-playlist" in args:
            entries = [{"id": k, "url": f"https://www.youtube.com/watch?v={k}", "title": v["title"], "live_status": v["live_status"]} for k, v in self.videos.items()]
            return subprocess.CompletedProcess(args, 0, json.dumps({"_type": "playlist", "entries": entries}), "")
        key = args[-1].rsplit("=", 1)[1]
        return subprocess.CompletedProcess(args, 0, json.dumps({**self.videos[key], "id": key, "webpage_url": args[-1]}), "")


@pytest.fixture
def site(monkeypatch):
    fake = Site()
    monkeypatch.setattr(intake, "_yt", fake)
    monkeypatch.setattr(intake, "PAUSE", 0)
    return fake


# --- finding the stream --------------------------------------------------------------------

def test_the_show_on_air_is_found_and_other_programmes_and_tomorrows_stream_are_passed_over(show, site):
    stream, why = live.find_stream(show)
    assert why == "" and (stream["id"], stream["title"], stream["viewers"], stream["channel"]) == ("live1", "LA CASA DE ALOFOKE 3 (DIA 2)", 8412, "Alofokeradioshow")
    assert stream["page"] == PAGE and stream["address"] == "https://manifest.example/720.m3u8"  # picture and sound together, no taller than asked
    asked = [a[-1] for a in site.calls if "--flat-playlist" not in a]
    assert asked == [PAGE]  # tomorrow's stream and the other programme were not even asked about
    cmd = live.record_command(show, stream, Path("pieces"))
    assert cmd[cmd.index("-i") + 1] == stream["address"] and "User-Agent: test\r\n" in cmd and cmd[cmd.index("-c") + 1] == "copy"
    assert cmd[cmd.index("-segment_time") + 1] == "120" and cmd[-1].endswith("piece-%Y%m%d-%H%M%S.ts")

    show.live.quality = 1080
    assert live.find_stream(show)[0]["address"] == "https://manifest.example/1080.m3u8"
    site.videos["live1"].update(live_status="was_live", is_live=False)
    assert live.find_stream(show) == (None, "no stream of the show is on air right now")
    site.refuse = True
    assert live.find_stream(show) == (None, "the site's bot check refused this computer")  # said, and not worked around


# --- the chat -------------------------------------------------------------------------------

def test_only_the_time_of_a_chat_message_is_kept_and_a_line_half_written_waits(tmp_path):
    assert live.chat_line(chat_message(1000.5)) == (1000.5, False) and live.chat_line(chat_message(1001.0, paid=True)) == (1001.0, True)
    for other in ("", "not json", "[]", json.dumps({"replayChatItemAction": {"actions": [{"addBannerToLiveChatCommand": {}}]}}),
                  json.dumps({"replayChatItemAction": {"actions": [{"addChatItemAction": {"item": {"liveChatViewerEngagementMessageRenderer": {"timestampUsec": "1"}}}}]}})):
        assert live.chat_line(other) is None, other

    chat, now = live.Chat(tmp_path), time.time()
    assert chat.between(now - 60, now) is None  # nothing has come in: the chat says nothing either way
    file = tmp_path / "chat.live_chat.json"
    first, second = chat_message(now - 30), chat_message(now - 20, paid=True)
    file.write_text(first + "\n" + second[:40], encoding="utf-8")
    chat.read()
    assert chat.between(now - 60, now) == ([pytest.approx(now - 30, abs=0.01)], 0)
    file.write_text(first + "\n" + second + "\n", encoding="utf-8")
    chat.read()
    chat.read()  # reading again takes nothing in twice
    times, paid = chat.between(now - 60, now)
    assert len(times) == 2 and paid == 1 and chat.between(now - 25, now) == ([pytest.approx(now - 20, abs=0.01)], 1)
    assert not hasattr(chat, "messages") and "someone" not in json.dumps(chat.__dict__, default=str)  # neither who wrote it nor what it said


# --- listening and scoring -----------------------------------------------------------------

class Rush:
    """A chat with a steady pace and one rush of messages."""

    seen = True

    def __init__(self, start: float, minutes: float, rush_at: float | None, paid: int = 0):
        self.times = [start + k * 6.0 for k in range(int(minutes * 10))]  # ten a minute
        if rush_at is not None:
            self.times += [start + rush_at + k * 0.25 for k in range(120)]  # 120 within half a minute
        self.paid = paid

    def between(self, start, end):
        return [t for t in self.times if start <= t <= end], self.paid


def stretch(tmp_path, burst: bool, seconds: int = 120) -> Path:
    """A recording with quiet talk all through and, when asked, a burst of loud voices in the middle."""
    speech, rate = sf.read(str(SAMPLE), dtype="float32")
    track = np.random.default_rng(3).normal(0, 0.002, rate * seconds).astype(np.float32)
    for at in range(0, seconds - 8, 8):
        track[at * rate: at * rate + len(speech)] += speech * 0.05
    if burst:
        track[60 * rate: 60 * rate + len(speech)] += speech * 0.9
    out = tmp_path / ("loud.wav" if burst else "calm.wav")
    sf.write(out, np.clip(track, -1, 1), rate)
    return out


def test_a_stretch_that_stands_out_scores_high_and_a_quiet_one_scores_nothing(show, tmp_path, monkeypatch):
    monkeypatch.setattr(media, "extract_audio", lambda video, dst: Path(video))  # the recordings here are sound already
    monkeypatch.setattr(live, "sounds", lambda cfg, wav: None)  # the sound model is tried on its own below
    transcribed: list[str] = []

    def said(cfg, wav, cache=None):
        transcribed.append(Path(wav).name)
        if Path(wav).name == "calm.wav":
            return speak("y entonces me fui para la cocina a buscar un vaso de agua")
        return speak("pero qué pelea ay dios mío no puede ser lo van a eliminar esta noche nominado")

    monkeypatch.setattr(transcribe, "transcribe", said)
    show.sections[0].cues, show.moments.hype_words, show.live.cue_words = ["pelea", "eliminar"], ["no puede ser"], ["nominado"]
    memory: dict = {}
    start = 1_800_000_000.0
    for k in range(7):  # an ordinary evening: quiet talk, the chat at its usual pace
        heard = live.listen(show, stretch(tmp_path, burst=False), f"calm{k}", start, start + 120, Rush(start, 2, None), memory)
        assert heard.quiet and heard.score == 0 and heard.parts["loud"] == 0 and heard.parts["chat"] == 0 and heard.must == []
    # What is said is written down every time: an announcement can come in a calm voice.
    assert transcribed == ["calm.wav"] * 7 and len(memory["loud"]) == 7 and memory["chat"] == [10.0] * 7

    heard = live.listen(show, stretch(tmp_path, burst=True), "loud", start, start + 120, Rush(start, 2, rush_at=62, paid=3), memory)
    assert transcribed[-1] == "loud.wav" and not heard.quiet
    assert heard.parts["loud"] > 0.5 and heard.parts["chat"] == 1 and heard.parts["chat_x"] > 10 and heard.parts["superchats"] == 3
    assert heard.parts["words"] == 1 and set(heard.parts["said"]) == {"pelea", "eliminar", "no puede ser", "nominado"}
    assert heard.score >= show.live.sure
    assert "the chat moved" in heard.lines[0] and "times faster than usual around 0:5" in heard.lines[0] and heard.lines[1] == "3 Super Chat(s) came in"
    assert heard.chat and all(0 <= t <= 120 for t in heard.chat) and min(abs(t - 54) for t in heard.chat) < 1  # the rush, moved back by the chat's lag

    # Without a chat to follow, the sound and the words decide on their own.
    alone = live.listen(show, stretch(tmp_path, burst=True), "alone", start, start + 120, None, memory)
    assert "chat" not in alone.parts and alone.chat is None and alone.score > 0


@pytest.mark.skipif(not monetize.tagger_ready(config.Config()), reason="the sound model is not installed")
def test_the_sound_model_judges_every_five_seconds(show, tmp_path):
    heard = live.sounds(show, stretch(tmp_path, burst=False, seconds=30))
    assert len(heard) == 6 and all(set(h) == {"laughter", "shouting", "cheering", "crying"} and all(0 <= v <= 1 for v in h.values()) for h in heard)
    assert max(h["laughter"] for h in heard) < live.HEARD and max(h["cheering"] for h in heard) < live.HEARD  # plain talk is neither


def test_signs_of_a_fight_or_an_announcement_are_read_from_the_sound_and_the_words(show):
    show.live.fight_words = ["falta de respeto", "cállate", "a las manos"]
    show.live.announce_words = ["atención habitantes", "queda eliminado", "el ganador es"]
    row = speak("oye cállate ya", 10) + speak("eso es una Falta de Respeto, ¿oíste?", 20) + speak("Atencion, habitantes: el ganador es...", 300)
    assert live.said_at(row, show.live.fight_words) == [(pytest.approx(10.3), "cállate"), (pytest.approx(20.9), "falta de respeto")]  # accents and capitals aside
    kinds, lines = live.must_look(show, row, {"shouting": 0})
    assert kinds == ["fight", "announcement"]
    assert lines[0] == 'signs of a fight or an argument ("cállate" said at 0:10; "falta de respeto" said at 0:21): if there is one, it must be among your picks'
    assert lines[1] == 'words of an announcement ("atención habitantes" at 5:00; "el ganador es" at 5:01): each announcement in this stretch must be a clip of its own'

    calm = speak("nos vamos a dormir ya", 5)
    assert live.must_look(show, calm, {"shouting": 5}) == ([], [])  # a shout by itself is not a fight
    assert live.must_look(show, calm, {"shouting": 10})[0] == ["fight"]  # ten seconds of it is
    assert live.must_look(show, speak("oye cállate ya", 10), {"shouting": 0})[0] == []  # one sharp word is not
    assert live.must_look(show, speak("oye cállate ya", 10), {"shouting": 5})[0] == ["fight"]  # with shouting it is
    assert live.must_look(show, speak("queda eliminado de la casa", 40), {})[0] == ["announcement"]  # said calmly, to a quiet house
    show.live.fights = show.live.announcements = False
    assert live.must_look(show, row, {"shouting": 60}) == ([], [])


def test_an_announcement_in_a_calm_voice_is_not_taken_for_a_quiet_stretch(show, tmp_path, monkeypatch):
    monkeypatch.setattr(media, "extract_audio", lambda video, dst: Path(video))
    monkeypatch.setattr(live, "sounds", lambda cfg, wav: None)
    monkeypatch.setattr(transcribe, "transcribe", lambda cfg, wav, cache=None: speak("atención habitantes la producción ha decidido que queda eliminado", 30))
    show.live.announce_words = ["atención habitantes", "queda eliminado"]
    memory = {"loud": [-20.0] * 8}  # louder evenings before: by its sound this stretch is nothing
    heard = live.listen(show, stretch(tmp_path, burst=False), "calm", 1_800_000_000.0, 1_800_000_120.0, None, memory)
    assert heard.parts["loud"] == 0 and not heard.quiet and heard.must == ["announcement"] and heard.parts["must"] == ["announcement"]
    assert heard.lines[0].startswith('words of an announcement ("atención habitantes" at 0:30; "queda eliminado" at 0:3')


def test_cue_words_are_found_with_their_accents(show):
    show.sections[0].cues, show.moments.hype_words, show.live.cue_words = ["eliminación", "pelea"], ["dios mío"], ["ganó"]
    assert live.cue_hits(show, "La eliminación de hoy: ¡Dios mío! Ganó ella. Otra eliminación. Nada de peleas.") == {"eliminación": 2, "dios mío": 1, "ganó": 1}


def test_todays_bar_follows_the_day(show):
    show.live.floor, show.live.sure, show.live.looks_per_day, show.live.block_minutes = 25, 60, 48, 10  # 144 stretches a day: a third may pass
    assert live.bar(show, [90] * 5) == 25  # too little to go by yet
    assert live.bar(show, [5] * 40) == 25  # a dull day: never under the floor
    assert live.bar(show, list(range(0, 90, 2))) == 59  # the top third of the day so far
    assert live.bar(show, [95] * 40) == 60  # a wild day: never over what always passes
    show.live.looks_per_day = 1000
    assert live.bar(show, list(range(0, 90, 2))) == 25


# --- stretches, their overlap, and the limits ----------------------------------------------

class Running:
    def __init__(self):
        self.alive = True

    def poll(self):
        return None if self.alive else 0

    def terminate(self):
        self.alive = False

    def wait(self, timeout=None):
        return 0


@pytest.fixture
def watcher(show, tmp_path, monkeypatch):
    """A watch with a recording under way, whose pieces the test writes itself."""
    show.live.piece_seconds, show.live.block_minutes, show.live.overlap_minutes = 60, 3, 1
    monkeypatch.setattr(live.configs, "load", lambda path=None, data_dir=None: show)
    w = live.Watcher(log=lambda line: w.said.append(line))
    w.said = []
    folder = show.path("work") / "live" / "live1" / "one"
    folder.mkdir(parents=True)
    w.session = live.Session(folder, {"id": "live1", "title": "LA CASA DE ALOFOKE 3 (DIA 2)", "page": PAGE, "channel": "Alofokeradioshow", "viewers": 8000},
                             Running(), time.time())
    w.sessions.append(w.session)
    w.began = time.time() - 3600

    w.recorded = 0

    def record(count: int) -> None:
        for k in range(w.recorded, w.recorded + count):
            (folder / time.strftime("piece-%Y%m%d-%H%M%S.ts", time.localtime(w.began + k * 60))).write_bytes(b"ts")
        w.recorded += count

    w.record = record
    monkeypatch.setattr(live, "join", lambda parts, out: (out.parent.mkdir(parents=True, exist_ok=True), out.write_bytes(b"mp4"), out)[2])
    monkeypatch.setattr(media, "probe", lambda path: media.Probe(duration=w.length, width=1280, height=720, fps=30.0, has_audio=True, pixel_shape="1:1"))
    w.length = 180.0
    return w


def names(paths) -> list[str]:
    return [p.name[-9:-3] for p in paths]


def test_a_stretch_is_taken_when_its_pieces_are_whole_and_starts_in_the_end_of_the_one_before(watcher, monkeypatch):
    w = watcher
    handled: list[live.Block] = []
    monkeypatch.setattr(w, "handle", lambda block: handled.append(block))
    w.record(3)
    assert w.next_block() is None  # the third piece is still being written
    w.record(1)
    assert w.work() and len(handled[0].parts) == 3 and not handled[0].last
    assert handled[0].until == pytest.approx(w.began + 180, abs=1)  # it ended where the next piece began
    assert len(live.pieces(w.session.folder)) == 2 and len(w.session.carry) == 1  # its last minute is kept for the next one
    assert not w.work()
    w.record(3)
    assert w.work() and len(handled[1].parts) == 4 and handled[1].parts[0] == handled[0].parts[-1]  # one minute back, three new
    assert handled[1].until == pytest.approx(w.began + 360, abs=1)

    # The recorder stops (the stream ended, or its address ran out): what is left is one last, shorter stretch.
    w.session.proc.alive = False
    assert w.work() and handled[2].last and len(handled[2].parts) == 2
    assert not w.work() and w.sessions == [] and not w.session.folder.exists()


def test_when_listening_falls_behind_the_oldest_recording_is_let_go(watcher, monkeypatch):
    w = watcher
    w.cfg.live.backlog_minutes = 5
    handled: list[live.Block] = []
    monkeypatch.setattr(w, "handle", lambda block: handled.append(block))
    w.record(10)  # nine whole pieces waiting: more than five minutes
    assert w.work() and len(handled[0].parts) == 3 and handled[0].parts[-1] == live.pieces(w.session.folder)[-2]  # the newest three
    assert any("fell behind: 6 min" in line for line in w.said) and w.state["today"]["skipped_minutes"] == 6


def heard(score: int, quiet: bool = False) -> live.Heard:
    return live.Heard(score, {"loud": 0.5}, quiet=quiet, boosts=[(30.0, 0.8)], chat=[20.0, 21.0], lines=["laughter heard around 0:30"])


def test_what_becomes_of_a_stretch_depends_on_its_score_and_on_the_days_limits(watcher, monkeypatch):
    w, live_cfg = watcher, watcher.cfg.live
    live_cfg.floor, live_cfg.sure, live_cfg.looks_per_day, live_cfg.clips_per_day = 25, 60, 2, 2
    scores = iter([])
    monkeypatch.setattr(live, "listen", lambda *a, **k: next(scores))
    handed: list[intake.Item] = []
    extras: list[int] = []

    def clip(cfg, item, score, extra=0):
        handed.append(item)
        extras.append(extra)
        w._count("clips")
        return "1 clip(s) made", [{"id": f"c{len(handed)}", "title": "Se arma la discusión", "start": 190.0, "end": 235.0, "at_once": len(handed) == 1}]

    monkeypatch.setattr(w, "clip", clip)

    def go(score: int, quiet: bool = False) -> dict:
        nonlocal scores
        scores = iter([heard(score, quiet)])
        w.length = 240.0 if w.recorded else 180.0  # every stretch after the first starts a minute back
        w.record(3 if w.recorded else 4)
        assert w.work()
        return w.state["blocks"][-1]

    downloads = w.cfg.path("work") / "downloads"
    assert go(0, quiet=True)["outcome"] == "quiet: nothing stood out" and list(downloads.iterdir()) == []  # the recording is gone at once
    assert go(20)["outcome"] == "did not stand out enough (today's bar is 25)" and handed == []
    first = go(40)
    assert first["outcome"] == "1 clip(s) made" and first["clips"] == [{"id": "c1", "title": "Se arma la discusión", "now": True}]
    assert len(list(downloads.iterdir())) == 1  # kept: the clip can be edited again from it
    item = handed[0]
    assert item.source_id.startswith("live-live1-") and item.name.startswith("LA CASA DE ALOFOKE 3 (DIA 2) (live ") and item.origin == PAGE
    assert (item.creator, item.permission, item.title, item.views) == ("Alofoke Radio Show", "the production's statement", "LA CASA DE ALOFOKE 3 (DIA 2)", 8000)
    assert item.boosts == [(30.0, 0.8)] and json.loads(item.chat_file.read_text()) == [20.0, 21.0] and item.avoid == []
    assert "This is a stretch of a live stream, recorded from " in item.signals and "- laughter heard around 0:30" in item.signals

    # The next stretch starts a minute back, inside the last one: what was clipped there is not to be clipped again.
    second = go(45)
    assert second["outcome"] == "1 clip(s) made" and len(handed) == 2
    (a, b), = handed[1].avoid
    assert (round(a), round(b)) == (10, 55)  # the clip in the last minute of the stretch before is in the first minute of this one
    assert "- 0:10 to 0:55 is already a clip, made from the stretch before: do not pick it again" in handed[1].signals

    assert go(50)["outcome"] == "today's number of closer looks is used up" and len(handed) == 2
    live_cfg.looks_per_day = 10
    assert go(50)["outcome"] == "today's number of clips is reached"
    assert go(75)["outcome"] == "1 clip(s) made" and len(handed) == 3  # something that big is always looked at
    today = w.state["today"]
    assert (today["heard"], today["quiet"], today["looked"]) == (7, 1, 3) and len(w.state["history"]) == 7 and extras == [0, 0, 0]

    # A fight or an announcement is never let pass: its stretch is looked at whatever its score and the day's limits.
    def must(kinds: list[str], score: int = 5) -> dict:
        nonlocal scores
        found = heard(score)
        found.must, found.lines = kinds, ["signs of a fight or an argument (shouting for about 15 seconds): if there is one, it must be among your picks"]
        scores = iter([found])
        w.record(3)
        assert w.work()
        return w.state["blocks"][-1]

    live_cfg.looks_per_day, live_cfg.clips_per_day = 3, 1  # both used up for ordinary stretches
    row = must(["fight"])
    assert row["outcome"] == "1 clip(s) made" and row["must"] == ["fight"] and row["score"] == 5 and extras[-1] == 1  # with room for one clip more
    assert "it must be among your picks" in handed[-1].signals and any(line.startswith("signs of a fight (5)") for line in w.said)
    assert must(["fight", "announcement"])["outcome"] == "1 clip(s) made" and extras[-1] == 2
    assert must(["announcement"])["outcome"] == "1 clip(s) made" and today["looked"] == 6
    assert must(["announcement"])["outcome"] == "did not stand out enough (today's bar is 25)"  # twice the day's looks is where even these stop
    shown = live.status(w.cfg)
    assert [b["score"] for b in shown["blocks"]] == [0, 20, 40, 45, 50, 50, 75, 5, 5, 5, 5] and shown["limits"]["clips_per_day"] == 1
    assert shown["limits"]["fights"] and shown["limits"]["announcements"]


def test_a_big_moment_goes_out_at_once_but_not_too_many_and_not_two_close_together(watcher, tmp_path):
    w, live_cfg = watcher, watcher.cfg.live
    live_cfg.post_now_score, live_cfg.now_per_day, live_cfg.now_gap_minutes = 85, 2, 45
    plan = tmp_path / "plan.json"

    def marked(*scores) -> list[bool]:
        clips = [{"id": f"c{k}", "review": {"score": s}} if s is not None else {"id": f"c{k}"} for k, s in enumerate(scores)]
        clips.append({"id": "dropped", "drop": True, "review": {"score": 99}})
        plan.write_text(json.dumps({"clips": clips}), encoding="utf-8")
        w._mark_big(plan)
        return [bool(c.get("now")) for c in json.loads(plan.read_text(encoding="utf-8"))["clips"]]

    assert marked(84, None) == [False, False, False]  # good, not big; and no score from Claude, no hurry
    assert marked(88, 93) == [False, True, False]  # one at a time: the stronger of the two
    ago = lambda minutes: (datetime.now(timezone.utc) - timedelta(minutes=minutes)).isoformat()  # noqa: E731
    w.state["now"] = [ago(20)]
    assert marked(95) == [False, False]  # one went out twenty minutes ago
    w.state["now"] = [ago(50)]
    assert marked(95) == [True, False]
    w.state["now"] = [ago(300), ago(50)]
    assert marked(95) == [False, False]  # two today already
    w.state["now"] = [ago(1500), ago(50)]
    assert marked(95) == [True, False]  # yesterday's does not count
    live_cfg.post_now = False
    w.state["now"] = []
    assert marked(95) == [False, False]


def test_the_watch_keeps_the_recording_going(watcher, site, monkeypatch):
    """The recorder is started for the stream on air, restarted when it stops, and its address is renewed before it runs out."""
    w = watcher
    w.sessions.clear()
    started: list[list[str]] = []

    def spawn(cmd, errors=None):
        started.append(cmd)
        return Running()

    monkeypatch.setattr(live, "spawn", spawn)
    w.cfg.live.chat = False
    w.tend()
    assert w.status == "watching" and w.stream["title"] == "LA CASA DE ALOFOKE 3 (DIA 2)" and len(started) == 1 and started[0][0] == "ffmpeg"
    w.tend()
    assert len(started) == 1  # it is running: left alone
    w.sessions[-1].started -= w.cfg.live.renew_hours * 3600 + 1
    w.tend()
    assert len(started) == 2 and len(w.sessions) == 2 and not w.sessions[0].alive() and w.fails == 0  # a fresh address, and no failure counted

    w.sessions[-1].proc.alive = False  # the recorder falls over straight away
    w.tend()
    assert len(started) == 2 and w.fails == 1 and "keeps stopping" in w.note  # not hammered: it waits before trying again
    w.next_look = 0
    site.videos["live1"].update(live_status="was_live", is_live=False)
    w.tend()
    assert w.status == "waiting" and w.note == "no stream of the show is on air right now" and w.stream is None

    w.save()
    assert live.status(w.cfg)["running"] and live.status(w.cfg)["status"] == "waiting"
    w.cfg.live.enabled = False
    w.tend()
    assert w.halt.is_set()
    w.close("switched off")
    assert live.status(w.cfg) | {"blocks": [], "today": {}} == live.status(w.cfg) | {"blocks": [], "today": {}} and not live.status(w.cfg)["running"]


def test_only_one_watch_runs_and_none_when_switched_off(show, monkeypatch):
    monkeypatch.setattr(live.configs, "load", lambda path=None, data_dir=None: show)
    said: list[str] = []
    show.live.enabled = False
    assert live.watch(log=said.append) == 0 and said == ["the live watch is switched off"]
    show.live.enabled, show.live.url = True, ""
    assert live.watch(log=said.append) == 2
    show.live.url = "https://www.youtube.com/@Alofokeradioshow/streams"
    from clipper.state import Lock

    with Lock(show.path("state") / "live.lock", wait=0) as held:
        assert held
        assert live.watch(log=said.append) == 0 and "the live watch is on" not in said  # another one is running: this one leaves at once


# --- the daily run and the clip maker ---------------------------------------------------------

def test_the_daily_run_leaves_a_live_stream_to_the_watch(show, ledger, site):
    show.sources = [config.Source(type="ytdlp", url=show.live.url, title_any=["casa de alofoke"], newest=True, live_minutes=30, min_views=0)]
    assert intake.collect(show, ledger, lambda line: None) == []
    assert not any("--downloader" in args for args in site.calls)  # nothing was recorded by the run


def test_what_was_already_clipped_from_the_stretch_before_is_not_clipped_again(cfg, ledger, tmp_path, monkeypatch):
    from clipper import moments

    cfg.moments.min_len, cfg.moments.max_len, cfg.filters.no_facecam, cfg.filters.no_commentary, cfg.filters.no_cutscenes = 20, 30, False, False, False
    video = tmp_path / "stretch.mp4"
    video.write_bytes(b"v")
    words = [w for at in range(0, 600, 5) for w in speak("they are at it again in the kitchen tonight", at)]
    found = [moments.Candidate(30.0, 55.0, 40.0, 5.0, [w for w in words if 30 <= w.s and w.e <= 55]),
             moments.Candidate(300.0, 325.0, 310.0, 4.0, [w for w in words if 300 <= w.s and w.e <= 325])]
    monkeypatch.setattr(pipeline, "analyse", lambda *a, **k: pipeline.Analysis(found, 600.0, False, " ".join(w.w for w in words), words))
    monkeypatch.setattr(media, "probe", lambda path: media.Probe(duration=600.0, width=1280, height=720, fps=30.0, has_audio=True, pixel_shape="1:1"))
    monkeypatch.setattr(pipeline.presenter, "check", lambda *a, **k: [])
    monkeypatch.setattr(media, "sheets", lambda *a, **k: [{"path": ""}])
    item = intake.Item(path=video, source_id="live-x-1", name="LA CASA (live)", creator="Alofoke Radio Show", permission="statement", origin=PAGE,
                       avoid=[(0.0, 50.0)])
    result = pipeline.plan(cfg, ledger, items=[item])
    assert [c["start"] for c in result["clips"]] == [300.0]
    assert result["rejected"][0]["reasons"] == ["already clipped from the stretch before"] and result["rejected"][0]["start"] == 30.0


# --- the whole watch, on a stream that really is live -------------------------------------------

CHAT_SCRIPT = '''
import json, sys, time
out = open(sys.argv[1], "a", encoding="utf-8")
def say(paid=False):
    kind = "liveChatPaidMessageRenderer" if paid else "liveChatTextMessageRenderer"
    line = {"replayChatItemAction": {"actions": [{"addChatItemAction": {"item": {kind: {"timestampUsec": str(int(time.time() * 1e6))}}}}]}, "isLive": True}
    out.write(json.dumps(line) + "\\n"); out.flush()
while True:
    say(); time.sleep(0.5)
'''


@pytest.mark.skipif(not transcribe.models_present(config.Config()), reason="speech models not installed")
def test_a_live_stream_is_recorded_heard_clipped_and_a_big_moment_posted_at_once(world, tmp_path, monkeypatch):  # noqa: F811
    # --- a stream that is live: footage pushed into an HLS playlist in real time, over HTTP ---
    speech, rate = sf.read(str(SAMPLE), dtype="float32")
    track = np.random.default_rng(5).normal(0, 0.002, rate * 30).astype(np.float32)
    for at in range(0, 22, 7):
        track[at * rate: at * rate + len(speech)] += speech * (0.9 if at == 7 else 0.06)  # a burst of loud voices seven seconds in
    sf.write(tmp_path / "loop.wav", np.clip(track, -1, 1), rate)
    air = tmp_path / "air"
    air.mkdir()
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=15:duration=30", "-i", str(tmp_path / "loop.wav"),
                    "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", "-g", "15", "-c:a", "aac", "-shortest", str(tmp_path / "loop.ts")], check=True)
    pusher = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-re", "-stream_loop", "-1", "-i", str(tmp_path / "loop.ts"), "-c", "copy", "-f", "hls",
                               "-hls_time", "2", "-hls_list_size", "8", "-hls_flags", "delete_segments", str(air / "live.m3u8")])
    server = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(air)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    fake = Site(f"http://127.0.0.1:{server.server_port}/live.m3u8?720")
    monkeypatch.setattr(intake, "_yt", fake)
    monkeypatch.setattr(intake, "PAUSE", 0)
    chat_script = tmp_path / "chat.py"
    chat_script.write_text(CHAT_SCRIPT, encoding="utf-8")
    monkeypatch.setattr(live.Chat, "command", lambda self, page: [sys.executable, str(chat_script), str(self.folder / "chat.live_chat.json")])

    path = tmp_path / "config.toml"
    path.write_text(f'''
[brand]
game = "La Casa de Alofoke 3"
kind = "show"
language = "es"

[[sources]]
type = "folder"
path = "inbox"

[live]
enabled = true
url = "https://www.youtube.com/@Alofokeradioshow/streams"
title_any = ["casa de alofoke"]
creator = "Alofoke Radio Show"
permission = "the production's statement"
piece_seconds = 4
block_minutes = 0.34
overlap_minutes = 0.07
look_every = 2
floor = 1

[filters]
no_facecam = false
no_commentary = false
no_cutscenes = false

[gates]
min_words = 3

[moments]
min_len = 8
max_len = 12
whole_clip_min = 2
whole_clip_max = 3

[edits.tiktok]
min_len = 0

[render]
width = 540
height = 960
fps = 15
preset = "ultrafast"

[schedule]
timezone = "UTC"
slots = ["{(datetime.now(timezone.utc) + timedelta(hours=5)).strftime('%H:%M')}"]

[publish]
mode = "live"
hold_for_review = false
platforms = ["tiktok"]
''', encoding="utf-8")
    cfg = config.load(str(path))
    conn = connectors.get("tiktok", cfg)
    conn.save_app("aw123", "tt-secret")
    url, kept = conn.auth_url(conn.redirect_uri(8765), "s")
    FakeTikTok.challenge = __import__("urllib.parse").parse.parse_qs(__import__("urllib.parse").parse.urlparse(url).query)["code_challenge"][0]
    conn.finish(conn.redirect_uri(8765), {"code": "good-code"}, kept)
    settings.set_secret(world.data, "anthropic_api_key", GOOD_KEY)
    scouted = {"usable": True, "problem": "", "moments": [pick("0:04", "0:14", "Se arma la discusión por la comida", "moments", 92)]}
    FakeClaude.replies += [scouted, verdict("Se arma la discusión por la comida", "moments", "¡Se armó el lío!", ["la casa de alofoke 3 pelea"], 92)]

    monkeypatch.setattr(live.upkeep, "weekly", lambda *a, **k: False)  # the downloader is not updated from a test
    said: list[str] = []
    watcher = live.Watcher(str(path), None, said.append)
    ears = threading.Thread(target=watcher.ears, daemon=True)
    ears.start()
    try:
        deadline = time.time() + 150
        while time.time() < deadline and not any(b["clips"] for b in watcher.state["blocks"]):
            if not watcher.work():
                time.sleep(0.5)
        shown = live.status(config.load(str(path)))
    finally:
        watcher.close("stopped")
        ears.join(timeout=10)
        pusher.kill()
        server.shutdown()
    log = "\n".join(said)
    block = next((b for b in watcher.state["blocks"] if b["clips"]), None)
    assert block, f"no clip came out of the stream:\n{log}\n{json.dumps(watcher.state['blocks'], indent=1)}\n{watcher.note}"

    # --- recorded and heard ---
    assert "watching: LA CASA DE ALOFOKE 3 (DIA 2)" in log and "a stretch stands out" in log
    assert 0.3 <= block["minutes"] <= 0.6 and block["score"] >= 1 and block["heard"]["loud"] > 0 and block["heard"]["spoken"] > 5
    assert block["heard"]["chat_per_minute"] > 60  # the chat was followed while the stream was recorded
    assert shown["running"] and shown["status"] == "watching" and shown["stream"]["title"] == "LA CASA DE ALOFOKE 3 (DIA 2)" and shown["chat"]["on"]
    told = FakeClaude.seen[0]["body"]["messages"][0]["content"][-1]["text"]
    assert "This is a stretch of a live stream, recorded from " in told and "Show: La Casa de Alofoke 3" in told

    # --- clipped, and posted at once: the editor backed it with 92 ---
    assert block["outcome"] == "1 clip(s) made" and block["clips"][0]["now"] and block["clips"][0]["title"] == "Se arma la discusión por la comida"
    rec = next(iter(Ledger(world.data / "state" / "ledger.json").clips.values()))
    assert rec["source_name"].startswith("LA CASA DE ALOFOKE 3 (DIA 2) (live ") and rec["creator"] == "Alofoke Radio Show" and rec["origin"] == PAGE
    assert rec["at_once"] and rec["status"] in ("scheduled", "posted") and Path(rec["file"]).exists() and 8 <= media.probe(Path(rec["file"])).duration <= 13
    assert abs((datetime.fromisoformat(rec["slot"]) - datetime.now(timezone.utc)).total_seconds()) < 300  # now, not the slot five hours on
    assert requests_to(FakeTikTok, "POST", "/v2/post/publish/inbox/video/init/"), "nothing was sent to TikTok"
    assert Path(rec["source_path"] if "source_path" in rec else world.data / "work" / "downloads").exists()
    assert not (world.data / "work" / "live").exists() and watcher.state["today"]["clips"] == 1 and watcher.state["today"]["now"] == 1
    assert any(line.startswith("backup: clipper-") for line in said) and any(line.startswith("cleanup:") for line in said)  # the watch keeps house itself
    assert not live.status(config.load(str(path)))["running"]
