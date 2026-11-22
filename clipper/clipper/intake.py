"""Collect new footage from the configured sources.

folder  - video files dropped into a directory
urls    - a text file of direct video links
ytdlp   - anything yt-dlp can list: a Twitch channel's top clips, a channel's
          videos, a playlist, a single video, or a search such as
          "ytsearch10:gta 6 glitches"

Listed videos are filtered by views, length and game before anything is
downloaded. Whatever is already in the ledger is skipped.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Callable
from urllib.parse import urlparse

from .config import Config, Source
from .media import VIDEO_EXTS, file_id, text_id
from .state import Ledger, now_iso

Log = Callable[[str], None]
BOT_CHECK = ("confirm you", "not a bot", "captcha", "429", "too many requests")
PAUSE = 1.0  # seconds between requests to a site
HEARTBEAT = 60.0  # seconds between "still downloading" lines
FETCH_LIMIT = 3600  # seconds one download may take
UNKNOWN_LENGTH_LIMIT = "3G"  # a video whose length the site does not state is fetched whole up to this size


@dataclass
class Item:
    path: Path
    source_id: str
    name: str
    creator: str
    permission: str
    origin: str
    chat_file: Path | None = None
    title: str = ""  # the video's own title, when it has one
    views: int = 0
    section: str = ""  # section hint from the source
    boosts: list[tuple[float, float]] = field(default_factory=list)  # reactions heard in it: (seconds, strength 0 to 1)
    signals: str = ""  # what else is known about it, in words, for Claude (the live watch writes this)
    avoid: list[tuple[float, float]] = field(default_factory=list)  # stretches of it already clipped from an overlapping recording


def _seen(ledger: Ledger, source_id: str) -> bool:
    """Done, skipped and failed videos are not fetched again; blocked ones are retried another day."""
    return ledger.sources.get(source_id, {}).get("status") in ("done", "skipped", "failed")


def _skip(ledger: Ledger, sid: str, name: str, origin: str, status: str, reason: str) -> None:
    ledger.sources[sid] = {"name": name, "origin": origin, "status": status, "reason": reason[:300], "processed": now_iso()}


def _trouble(ledger: Ledger, sid: str, name: str, origin: str, reason: str) -> None:
    """A fetch that went wrong is retried on later runs, and given up on after the third try."""
    tries = ledger.sources.get(sid, {}).get("tries", 0) + 1
    _skip(ledger, sid, name, origin, "failed" if tries >= 3 else "blocked", reason)
    ledger.sources[sid]["tries"] = tries


def _folder(cfg: Config, src: Source, ledger: Ledger, log: Log) -> list[Item]:
    folder = Path(src.path or cfg.paths.inbox)
    folder = folder if folder.is_absolute() else cfg.data_root / folder
    if not folder.is_dir():
        return []
    items: list[Item] = []
    for path in sorted((p for p in folder.iterdir() if p.suffix.lower() in VIDEO_EXTS), key=lambda p: p.stat().st_mtime):
        sid = file_id(path)
        if ledger.sources.get(sid, {}).get("status") in ("done", "skipped"):
            continue  # a file that failed is tried again, in case it was replaced
        if src.settle and time.time() - path.stat().st_mtime < src.settle:
            log(f"  {path.name} is still being recorded; it is left for the next run")
            continue
        chat = Path(src.chat_file) if src.chat_file else path.with_suffix(".chat.json")
        items.append(Item(path, sid, path.name, src.creator, src.permission or "local file", str(path),
                          chat if chat.exists() else None, section=src.section))
        if len(items) >= src.max_items:
            break
    return items


def _urls(cfg: Config, src: Source, ledger: Ledger, log: Log) -> list[Item]:
    import requests

    listing = Path(src.file)
    listing = listing if listing.is_absolute() else cfg.root / listing
    if not listing.exists():
        log(f"urls source: {listing} does not exist")
        return []
    items: list[Item] = []
    downloads = cfg.path("work") / "downloads"
    downloads.mkdir(parents=True, exist_ok=True)
    for line in listing.read_text(encoding="utf-8").splitlines():
        url = line.strip()
        if not url or url.startswith("#"):
            continue
        sid = "u" + text_id(url)
        if _seen(ledger, sid):
            continue
        ext = Path(urlparse(url).path).suffix.lower()
        dest = downloads / f"{sid}{ext if ext in VIDEO_EXTS else '.mp4'}"
        try:
            with requests.get(url, stream=True, timeout=(15, 120)) as resp:
                resp.raise_for_status()
                with dest.open("wb") as fh:
                    for block in resp.iter_content(1 << 20):
                        fh.write(block)
        except requests.RequestException as exc:
            log(f"download failed for {url}: {exc}")
            _skip(ledger, sid, url, url, "failed", str(exc))
            dest.unlink(missing_ok=True)
            continue
        items.append(Item(dest, sid, Path(urlparse(url).path).name or url, src.creator, src.permission, url, section=src.section))
        if len(items) >= src.max_items:
            break
    return items


def runtime_args() -> list[str]:
    """yt-dlp needs a JavaScript runtime for YouTube. Deno is used by default; Node has to be switched on."""
    from .bootstrap import js_runtime

    return ["--js-runtimes", "node"] if js_runtime()[0] == "node" else []


def _yt(args: list[str], timeout: int = 1800, tick: Callable[[float], None] | None = None) -> subprocess.CompletedProcess:
    """Run yt-dlp. Kept in one place so tests can replace it.

    `tick` is called about once a minute with the seconds elapsed, so a long
    download can report that it is still going. A run that outlasts `timeout`
    is stopped and reported as failed rather than raising.
    """
    cmd = [sys.executable, "-m", "yt_dlp", "--no-warnings", *runtime_args(), *args]
    env = {**os.environ, "PYTHONUTF8": "1"}  # titles with emoji or accents arrive intact on Windows too
    started = time.time()
    with tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:  # files, not pipes: nothing to deadlock on
        proc = subprocess.Popen(cmd, stdout=out, stderr=err, env=env)
        code: int | None = None
        while code is None:
            try:
                code = proc.wait(timeout=HEARTBEAT if tick else min(timeout, 3600))
            except subprocess.TimeoutExpired:
                elapsed = time.time() - started
                if elapsed >= timeout:
                    proc.kill()
                    proc.wait()
                    return subprocess.CompletedProcess(cmd, 124, "", f"gave up after {elapsed / 60:.0f} minutes")
                if tick:
                    tick(elapsed)
        out.seek(0)
        err.seek(0)
        return subprocess.CompletedProcess(cmd, code, out.read().decode("utf-8", "replace"), err.read().decode("utf-8", "replace"))


def _json(text: str) -> dict:
    try:
        data = json.loads(text) if text.strip() else {}
    except json.JSONDecodeError:
        return {}
    return data if isinstance(data, dict) else {}


def listing(src: Source) -> tuple[list[dict], str]:
    """Videos a source currently lists (id, url, title, views, duration), most viewed first."""
    entries: list[dict] = []
    for attempt in range(2):  # sites sometimes answer a burst of requests with an empty list
        got = _yt(["-J", "--flat-playlist", "--playlist-end", str(src.look_at), src.url], timeout=300)
        data = _json(got.stdout)
        entries = data.get("entries") if data.get("_type") == "playlist" else [data]
        entries = [e for e in (entries or []) if isinstance(e, dict) and e.get("id")]
        if entries or got.returncode != 0:
            break
        time.sleep(PAUSE * 5)
    if not src.newest:  # a channel's own page lists its newest first; that order is kept when asked
        entries.sort(key=lambda e: -(e.get("view_count") or 0))
    return entries, got.stderr.strip()[-300:]


def wanted(src: Source, entry: dict) -> bool:
    """Whether a listed video passes the source's title, views and length rules."""
    low = str(entry.get("title") or "").lower()
    if (src.title_any and not any(t.lower() in low for t in src.title_any)) or any(t.lower() in low for t in src.title_none):
        return False
    views, minutes = entry.get("view_count"), (entry.get("duration") or 0) / 60
    if views is not None and views < src.min_views:
        return False
    return not (minutes and (minutes < src.min_minutes or (src.max_minutes and minutes > src.max_minutes)))


def _refused(err: str) -> bool:
    return any(marker in err.lower() for marker in BOT_CHECK)


def details(url: str) -> tuple[dict, str]:
    got = _yt(["-J", "--skip-download", "--no-playlist", url], timeout=300)
    return _json(got.stdout), got.stderr.strip()


def stretches(meta: dict, length: float, minutes: float, limit: int = 12) -> list[tuple[float, float]]:
    """The stretches of a long video worth taking, best first: (start, end) in seconds.

    Where the site says which parts viewers replay most (YouTube's "most replayed" graph), the stretches sit
    on its peaks. Where it does not, they are spread evenly over the video.
    """
    size = minutes * 60
    if length <= size:
        return [(0.0, length)]
    peaks: list[float] = []
    heat = [h for h in meta.get("heatmap") or [] if isinstance(h, dict) and "start_time" in h and "value" in h]
    for h in sorted((h for h in heat if h["start_time"] > length * 0.02), key=lambda h: -float(h["value"])):  # everyone watches the first seconds
        mid = (float(h["start_time"]) + float(h.get("end_time", h["start_time"]))) / 2
        if all(abs(mid - p) >= size for p in peaks):
            peaks.append(mid)
        if len(peaks) >= limit:
            break
    if not peaks:
        count = int(min(limit, max(1, length // (size * 3))))
        peaks = [length * (i + 1) / (count + 1) for i in range(count)]
    return [(round(a), round(a + size)) for a in (max(0.0, min(p - size * 0.45, length - size)) for p in peaks)]


def live_args(url: str, dest_dir: Path, seconds: float, stamp: str) -> list[str]:
    """Record a stream that is live now, for a set time from now. The recording program stops by itself when the time is up."""
    return ["--no-progress", "--no-playlist", "-f", "b[height<=1080]/b", "--hls-use-mpegts", "--no-part",
            "--downloader", "ffmpeg", "--downloader-args", f"ffmpeg:-t {int(seconds)}",
            "-o", str(dest_dir / f"%(extractor)s-%(id)s-live{stamp}.%(ext)s"), "--print", "after_move:filepath", url]


def fetch_args(src: Source, url: str, dest_dir: Path, duration: float = 0.0, whole: bool = False,
               span: tuple[float, float] | None = None) -> list[str]:
    args = ["--no-progress", "--no-playlist", "-f", "bv*[height<=1080]+ba/b[height<=1080]/b", "--merge-output-format", "mp4"]
    limit = int(src.max_hours * 3600)
    if span:  # one stretch of a long video
        return [*args, "--download-sections", f"*{int(span[0])}-{int(span[1])}",
                "-o", str(dest_dir / f"%(extractor)s-%(id)s-{int(span[0])}.%(ext)s"), "--print", "after_move:filepath", url]
    if whole:
        args += ["--max-filesize", UNKNOWN_LENGTH_LIMIT]  # length unknown: take it whole, unless it is huge
    elif not duration or duration > limit:
        args += ["--download-sections", f"*0-{limit}"]  # only the first hours of a long video
    else:
        args += ["--concurrent-fragments", "4"]  # a whole video downloads faster in parallel pieces
    return [*args, "-o", str(dest_dir / "%(extractor)s-%(id)s.%(ext)s"), "--print", "after_move:filepath", url]


def _channel(meta: dict) -> str:
    creators = meta.get("creators") or []
    return meta.get("channel") or meta.get("creator") or (creators[0] if creators else "") or meta.get("uploader") or ""


def _ytdlp(cfg: Config, src: Source, ledger: Ledger, log: Log) -> list[Item]:
    downloads = cfg.path("work") / "downloads"
    downloads.mkdir(parents=True, exist_ok=True)
    log(f"looking for videos: {src.url[:110]}")
    entries, err = listing(src)
    if not entries:
        log(f"nothing listed at {src.url}: {err}")
        return []
    from . import rights  # the record of strikes and claims adds to the list

    blocked = {b.lower() for b in cfg.rights.block_channels} | {b["channel"].lower() for b in rights.record(cfg)["blocked"]}
    items: list[Item] = []
    misses = 0
    for entry in entries:
        if misses >= 2:
            log(f"{src.url}: two fetches in a row failed; leaving this source for now")
            break
        sid = "y" + text_id(str(entry["id"]))
        # A single video's page lists itself, with `url` pointing at the media file. Its page is
        # the address to ask about: that is where the length and the uploader are known.
        url = entry.get("webpage_url") or entry.get("url") or src.url
        title = entry.get("title") or str(entry["id"])
        if _seen(ledger, sid):
            continue
        # Filters that cost nothing to apply are not recorded: another source may want the same video.
        if not wanted(src, entry):
            continue
        views = entry.get("view_count")

        time.sleep(PAUSE)
        meta, err = details(url)
        if not meta:
            if _refused(err):
                # The site is refusing automated requests from this machine. Stop asking for now.
                _skip(ledger, sid, title, url, "blocked", "the site's bot check refused this machine")
                log(f"{src.url}: the site's bot check refused this machine; leaving this source for now")
                break
            _trouble(ledger, sid, title, url, err)
            misses += 1
            continue
        channel = _channel(meta)
        categories = [str(c) for c in meta.get("categories") or []]
        live = meta.get("live_status") == "is_live" or bool(meta.get("is_live"))
        if meta.get("live_status") == "is_upcoming" or (live and (not src.live_minutes or cfg.live.enabled)):
            continue  # not started yet, or live: the live watch records it without a break when it is on
        if channel.lower() in blocked:
            _skip(ledger, sid, title, url, "skipped", f"blocked channel {channel}")
            continue
        if src.category and not any(src.category.lower() in c.lower() for c in categories):
            _skip(ledger, sid, title, url, "skipped", f"not {src.category} ({', '.join(categories) or 'no category'})")
            continue

        length = float(meta.get("duration") or 0)
        began = time.time()

        def still_going(elapsed: float) -> None:
            size = sum(f.stat().st_size for f in downloads.iterdir() if f.is_file() and f.stat().st_mtime >= began - 2)
            log(f"  still downloading: {size / 1e6:.0f} MB so far, {elapsed / 60:.0f} min elapsed")

        def fetched(result: subprocess.CompletedProcess) -> Path | None:
            return next((Path(p.strip()) for p in reversed(result.stdout.splitlines()) if p.strip() and Path(p.strip()).exists()), None)

        permission = src.permission
        if not permission and "creative commons" in str(meta.get("license") or "").lower():
            permission = "Creative Commons licence (reuse allowed with credit)"
        page = meta.get("webpage_url") or url
        seen_by = int(meta.get("view_count") or views or 0)

        if live:
            # A stream that is on air now: the next minutes of it are recorded as they happen.
            stamp = time.strftime("%Y%m%d%H%M")
            log(f"recording {src.live_minutes:g} min of the live stream: {title[:70]}")
            got = _yt(live_args(url, downloads, src.live_minutes * 60, stamp), timeout=int(src.live_minutes * 60) + 600, tick=still_going)
            path = fetched(got) or max((f for f in downloads.glob(f"*-live{stamp}.*") if f.stat().st_size > 500_000),
                                      key=lambda f: f.stat().st_size, default=None)  # a recording that was cut short is still a recording
            if path is None:
                err = got.stderr.strip()
                log(f"could not record {url}: {err[:200]}")
                if _refused(err):
                    _skip(ledger, sid, title, url, "blocked", "the site's bot check refused this machine")
                    break
                misses += 1
                continue
            misses = 0
            items.append(Item(path, f"{sid}L{stamp}", f"{title} (live {time.strftime('%d %b %H:%M')})", src.creator or channel, permission, page,
                              title=meta.get("title") or title, views=seen_by, section=src.section))
            if len(items) >= src.max_items:
                break
            continue

        if src.windows and length > src.window_minutes * 120:
            # A long video: its most replayed stretches, a few per run, each a download of its own.
            spans = stretches(meta, length, src.window_minutes)
            fresh = [(a, b) for a, b in spans if not _seen(ledger, f"{sid}w{int(a)}") and ledger.sources.get(f"{sid}w{int(a)}", {}).get("status") != "planned"]
            if not fresh:
                _skip(ledger, sid, title, url, "done", "every stretch of it has been taken")
                continue
            how = "most replayed" if meta.get("heatmap") else "evenly spread"
            refused = False
            for a, b in fresh[:src.windows]:
                wsid = f"{sid}w{int(a)}"
                at = f"{int(a) // 3600}:{int(a) % 3600 // 60:02d}:{int(a) % 60:02d}"
                log(f"downloading: {title[:60]} ({src.window_minutes:g} min from {at}, {how})")
                got = _yt(fetch_args(src, url, downloads, length, span=(a, b)), timeout=FETCH_LIMIT, tick=still_going)
                path = fetched(got)
                if path is None:
                    err = got.stderr.strip()
                    log(f"could not fetch {url} at {at}: {err[:200]}")
                    if _refused(err):
                        _skip(ledger, wsid, title, url, "blocked", "the site's bot check refused this machine")
                        refused = True
                        break
                    _trouble(ledger, wsid, f"{title} ({at})", url, err)
                    misses += 1
                    continue
                misses = 0
                items.append(Item(path, wsid, f"{title} ({at})", src.creator or channel, permission, f"{page}{'&' if '?' in page else '?'}t={int(a)}s",
                                  title=meta.get("title") or title, views=seen_by, section=src.section))
                if len(items) >= src.max_items:
                    break
            if refused or len(items) >= src.max_items:
                break
            continue

        part = f"the first {src.max_hours * 60:.0f} min of {length / 60:.0f}" if length > src.max_hours * 3600 else f"{length / 60:.0f} min"
        log(f"downloading: {title[:70]} ({part})")

        got = _yt(fetch_args(src, url, downloads, length), timeout=FETCH_LIMIT, tick=still_going)
        path = fetched(got)
        if path is None and not length and "ffmpeg exited" in got.stderr:
            # Cutting out the first part needs the site to serve the file in pieces. Where it does
            # not, and the length is unknown, the whole file is taken instead.
            log("  the first part could not be cut out; fetching the whole video")
            got = _yt(fetch_args(src, url, downloads, length, whole=True), timeout=FETCH_LIMIT, tick=still_going)
            path = fetched(got)
        if path is None:
            err = got.stderr.strip()
            log(f"could not fetch {url}: {err[:200]}")
            if _refused(err):
                _skip(ledger, sid, title, url, "blocked", "the site's bot check refused this machine")
                break
            _trouble(ledger, sid, title, url, err)
            misses += 1
            continue
        misses = 0
        items.append(Item(path, sid, title, src.creator or channel, permission, page,
                          title=meta.get("title") or title, views=seen_by, section=src.section))
        if len(items) >= src.max_items:
            break
    return items


def collect(cfg: Config, ledger: Ledger, log: Log = print) -> list[Item]:
    handlers = {"folder": _folder, "urls": _urls, "ytdlp": _ytdlp}
    items: list[Item] = []
    last.update(online=0, fetched=0, trouble=0)
    for src in cfg.sources:
        failing = sum(1 for s in ledger.sources.values() if s.get("status") in ("blocked", "failed"))
        found = handlers[src.type](cfg, src, ledger, log)
        log(f"source {src.type} {src.path or src.file or src.url}: {len(found)} new item(s)")
        items.extend(found)
        if src.type == "ytdlp":
            last["online"] += 1
            last["fetched"] += len(found)
            last["trouble"] += sum(1 for s in ledger.sources.values() if s.get("status") in ("blocked", "failed")) - failing
    return items


last = {"online": 0, "fetched": 0, "trouble": 0}  # what the latest collection came to, for the downloader's upkeep


def downloader_failing() -> bool:
    """Every download of the latest collection went wrong: a sign that the downloader has fallen behind a site's changes."""
    return last["online"] > 0 and last["fetched"] == 0 and last["trouble"] > 0


def load_chat(path: Path | None) -> list[float] | None:
    """Message times in seconds from a chat log: a JSON list of numbers or of objects with a time field."""
    if not path or not path.exists():
        return None
    times: list[float] = []
    for entry in json.loads(path.read_text(encoding="utf-8")):
        if isinstance(entry, (int, float)):
            times.append(float(entry))
        elif isinstance(entry, dict):
            value = next((entry[k] for k in ("t", "time", "offset", "content_offset_seconds") if k in entry), None)
            if isinstance(value, (int, float)):
                times.append(float(value))
    return times or None
