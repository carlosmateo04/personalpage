"""Settings made on this computer, and the posting key.

config.toml comes with the code and is replaced on every update. What the user
changes in the app is kept in settings.json in the data folder and laid over
config.toml when it is loaded, so it survives updates.

The posting-service key is a secret: on Windows it goes into the Windows
Credential Manager; elsewhere into a file only the user can read. It is never
written to settings.json or sent back to the browser.
"""

from __future__ import annotations

import json
import os
import re
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, quote_plus, urlparse

SETTINGS = "settings.json"
SECRETS = "secrets.json"
SERVICE = "clipper"
THIS_WEEK = "EgIIAw%253D%253D"  # YouTube's "uploaded this week" search filter
SEARCH_TITLE_ANY = ["no commentary", "no talking", "gameplay only", "raw gameplay"]
SEARCH_TITLE_NONE = ["reaction", "reacts", "live", "stream", "podcast", "review", "trailer", "leak",
                     "walkthrough", "full game", "mission", "ending", "cutscene", "movie"]  # the last six: story playthroughs

# What the app may change: section -> setting names.
EDITABLE: dict[str, set[str]] = {
    "brand": {"handle"},
    "moments": {"min_len", "max_len", "max_per_source", "whole_clip_min", "whole_clip_max"},
    "schedule": {"timezone", "slots"},
    "publish": {"mode", "profile", "platforms", "tiktok_post_mode", "tiktok_privacy_level", "tiktok_direct", "tiktok_comments", "tiktok_duet", "tiktok_stitch", "youtube_privacy", "youtube_notify",
                "hold_for_review", "facebook_page_id", "prefer_service"},
    "filters": {"no_facecam", "no_commentary", "no_cutscenes"},
    "housekeeping": {"keep_downloads_days", "keep_clips_days"},
    "monetize": {"enabled", "calm_open", "mute_profanity", "music", "music_share", "min_height", "strict"},
    "ai": {"enabled", "provider", "model", "aws_profile", "aws_region", "scout", "edit", "direction", "effort", "scout_effort", "callouts",
           "login_profile", "account", "accounts"},
    "render": {"progress_bar", "layout", "title_font", "title_always"},
    "campaign": {"name", "paid", "disclosure_label", "disclosure_tag", "required_hashtags", "credit", "rate_per_1k", "min_payout", "max_payout",
                 "fee", "counted_platforms", "submit_url", "ends"},
    "money": {"currency", "monthly_costs"},
    "learn": {"enabled", "min_clips"},
    "alerts": {"enabled", "server", "events"},
    "phone": {"enabled"},
    "progress": {"followers", "earnings"},
    "audience": {"enabled", "credit_comment"},
    "rights": {"claims_before_block", "block_channels"},
    "launch": {"seen_public"},
    "live": {"enabled", "clips_per_day", "looks_per_day", "post_now", "chat", "fights", "announcements"},
}


def load(data_root: Path) -> dict[str, Any]:
    path = data_root / SETTINGS
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except json.JSONDecodeError:
        return {}
    return data if isinstance(data, dict) else {}


def save(data_root: Path, values: dict[str, Any]) -> None:
    data_root.mkdir(parents=True, exist_ok=True)
    tmp = data_root / (SETTINGS + ".tmp")
    tmp.write_text(json.dumps(values, indent=1, ensure_ascii=False), encoding="utf-8")
    os.replace(tmp, data_root / SETTINGS)


def update(data_root: Path, changes: dict[str, Any]) -> dict[str, Any]:
    """Apply changes from the app. Anything outside the editable settings is refused."""
    current = load(data_root)
    for section, values in changes.items():
        if section == "searches":
            current["searches"] = [
                {"query": str(s["query"]).strip(), "section": str(s.get("section", "moments"))}
                for s in values if str(s.get("query", "")).strip()
            ]
            continue
        if section == "captures":  # folders your own gameplay is recorded to
            if not isinstance(values, list) or any(not isinstance(v, str) for v in values):
                raise ValueError("captures is a list of folders")
            current["captures"] = [v.strip() for v in values if v.strip()][:10]
            continue
        if section == "people":  # who is in the footage, with their accounts
            current["people"] = people_from(values)
            continue
        if section == "edits":  # the cut each platform gets: {platform: {min_len, max_len}}
            if not isinstance(values, dict) or any(not isinstance(v, dict) or set(v) - {"min_len", "max_len"} for v in values.values()):
                raise ValueError("edits: each platform takes min_len and max_len")
            current["edits"] = {**current.get("edits", {}), **{name: {k: float(n) for k, n in rule.items()} for name, rule in values.items()}}
            continue
        if section == "review":  # the earlier name of the Claude settings
            section = "ai"
        allowed = EDITABLE.get(section)
        if allowed is None or not isinstance(values, dict):
            raise ValueError(f"{section} cannot be changed here")
        refused = set(values) - allowed
        if refused:
            raise ValueError(f"{section}: {', '.join(sorted(refused))} cannot be changed here")
        current.setdefault(section, {}).update(values)
    save(data_root, current)
    return current


def account_name(text: object) -> str:
    """An account as typed, tidied to its bare name: "@monchy", "https://www.instagram.com/monchy/?hl=es" and "monchy" are the same."""
    name = str(text or "").strip().split("?")[0].rstrip("/").rsplit("/", 1)[-1].lstrip("@").strip()
    return name if re.fullmatch(r"[\w.\-]{1,60}", name) else ""


def people_from(values: object) -> list[dict[str, Any]]:
    """The participants as the app sends them, checked and tidied."""
    if not isinstance(values, list) or any(not isinstance(v, dict) for v in values):
        raise ValueError("people is a list of participants")
    out: list[dict[str, Any]] = []
    for entry in values[:60]:
        name = re.sub(r"\s+", " ", str(entry.get("name", ""))).strip()[:60]
        if not name or any(name.lower() == p["name"].lower() for p in out):
            continue
        also = entry.get("also") or []
        if isinstance(also, str):
            also = also.split(",")
        tag = re.sub(r"[^\w]", "", str(entry.get("hashtag", "")), flags=re.UNICODE)[:40]
        out.append({"name": name, "also": [a for a in (re.sub(r"\s+", " ", str(x)).strip()[:60] for x in also) if a][:8],
                    "instagram": account_name(entry.get("instagram")), "tiktok": account_name(entry.get("tiktok")),
                    "facebook": account_name(entry.get("facebook")), "hashtag": tag})
    return out


def overlay(base: dict[str, Any], local: dict[str, Any]) -> dict[str, Any]:
    """config.toml with the local settings laid over it."""
    merged = {k: (dict(v) if isinstance(v, dict) else v) for k, v in base.items()}
    for section, values in local.items():
        if section == "searches":
            continue
        if isinstance(values, dict) and isinstance(merged.get(section), dict):
            merged[section].update(values)
        else:
            merged[section] = values
    if merged.get("captures"):
        # Your own gameplay: each folder is a source of its own, taken before anything found online.
        own = [{"type": "folder", "path": folder, "permission": "own footage", "settle": 120, "max_items": 3} for folder in merged["captures"]]
        merged["sources"] = own + [s for s in merged.get("sources", [{"type": "folder", "path": "inbox", "permission": "own footage"}])
                                   if not (s.get("type") == "folder" and s.get("path") in merged["captures"])]
    if "searches" in local:
        # The app's search list replaces the online sources; other sources (the inbox) stay.
        kept = [s for s in merged.get("sources", [{"type": "folder", "path": "inbox", "permission": "own footage"}]) if s.get("type") != "ytdlp"]
        rules = merged.get("search") if isinstance(merged.get("search"), dict) else {}
        merged["sources"] = [search_source(s["query"], s.get("section", "moments"), rules) for s in local["searches"]] + kept
    return merged


def search_source(query: str, section: str, rules: dict[str, Any] | None = None) -> dict[str, Any]:
    """A source as the app adds it: a YouTube search, or the address of a channel page, a playlist or a video.

    `rules` is the [search] part of the configuration: which titles are taken, and how long videos and live streams are handled.
    """
    rules = rules or {}
    direct = query.lower().startswith(("http://", "https://"))
    week = f"&sp={THIS_WEEK}" if rules.get("this_week", True) else ""
    source = {
        "type": "ytdlp",
        "url": query if direct else f"https://www.youtube.com/results?search_query={quote_plus(query)}{week}",
        "title_any": list(rules.get("title_any", SEARCH_TITLE_ANY)),
        "title_none": list(rules.get("title_none", SEARCH_TITLE_NONE)),
        "section": section,
        "min_views": rules.get("min_views", 200),
        "min_minutes": 1,
        "max_minutes": rules.get("max_minutes", 240),
        "look_at": rules.get("look_at", 40),
        "max_items": rules.get("max_items", 1),
        "max_hours": rules.get("max_hours", 0.5),
    }
    for key in ("live_minutes", "windows", "window_minutes"):
        if rules.get(key):
            source[key] = rules[key]
    if direct or rules.get("newest"):
        source["newest"] = bool(rules.get("newest", False))
    return source


def search_text(url: str) -> str:
    """What the app shows for an online source: the words of a YouTube search, or the address itself for a channel, playlist or video."""
    parsed = urlparse(url)
    if "youtube.com" in parsed.netloc and parsed.path == "/results":
        return (parse_qs(parsed.query).get("search_query") or [""])[0]
    return url if parsed.scheme in ("http", "https") else ""


STALE = ("searches", "filters", "sections", "seo", "campaign", "captures", "rights", "search", "people")  # settings that only fit what was clipped before


def migrate(data_root: Path, subject: str) -> dict[str, Any]:
    """The settings saved on this computer, fit for what is clipped now.

    Settings made in the app are kept across updates. When an update changes what the whole system clips
    (`brand.game` in config.toml), the ones that only made sense for the old subject (its searches, its filters,
    the editor's direction, the chosen platforms) would quietly keep the old behaviour going. They are dropped
    once, the first time the new configuration is loaded; accounts, sign-ins, posting times, clip lengths and
    everything else stay. Settings saved before there was such a stamp count as made for something else.
    """
    local = load(data_root)
    if not subject or not local or local.get("edition") == subject:
        return local
    kept = {k: v for k, v in local.items() if k not in STALE}
    if isinstance(kept.get("ai"), dict):
        kept["ai"] = {k: v for k, v in kept["ai"].items() if k != "direction"}
    if isinstance(kept.get("publish"), dict):
        kept["publish"] = {k: v for k, v in kept["publish"].items() if k != "platforms"}
    if isinstance(kept.get("brand"), dict):
        kept["brand"] = {k: v for k, v in kept["brand"].items() if k == "handle"}
    kept["edition"] = subject
    save(data_root, kept)
    return kept


# --- the posting key ----------------------------------------------------------

def _keyring():
    if os.name != "nt":
        return None
    try:
        import keyring

        return keyring
    except Exception:
        return None


def _scoped(data_root: Path, name: str) -> str:
    """A secret's name in the computer's credential store. A further channel's secrets carry its id, so two channels never share a sign-in."""
    mark = data_root / "channel.json"
    if mark.exists():
        try:
            return f"{json.loads(mark.read_text(encoding='utf-8'))['id']}/{name}"
        except (json.JSONDecodeError, KeyError, OSError):
            pass
    return name


def get_secret(data_root: Path, name: str) -> str:
    ring = _keyring()
    if ring is not None:
        try:
            value = ring.get_password(SERVICE, _scoped(data_root, name))
            if value:
                return value
        except Exception:
            pass
    path = data_root / SECRETS
    if path.exists():
        try:
            return str(json.loads(path.read_text(encoding="utf-8")).get(name, ""))
        except json.JSONDecodeError:
            return ""
    return ""


def set_secret(data_root: Path, name: str, value: str) -> str:
    """Store a secret; returns where it was put ("Windows Credential Manager" or the file path)."""
    ring = _keyring()
    if ring is not None:
        try:
            if value:
                ring.set_password(SERVICE, _scoped(data_root, name), value)
            else:
                ring.delete_password(SERVICE, _scoped(data_root, name))
            return "Windows Credential Manager"
        except Exception:
            pass
    data_root.mkdir(parents=True, exist_ok=True)
    path = data_root / SECRETS
    data = {}
    if path.exists():
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            data = {}
    if value:
        data[name] = value
    else:
        data.pop(name, None)
    path.write_text(json.dumps(data), encoding="utf-8")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
    return str(path)


# --- connected accounts ---------------------------------------------------------

def account(data_root: Path, platform: str) -> dict[str, Any]:
    """What is remembered about a posting account (never a key or a token: those are secrets)."""
    found = load(data_root).get("accounts", {}).get(platform, {})
    return dict(found) if isinstance(found, dict) else {}


def set_account(data_root: Path, platform: str, values: dict[str, Any] | None) -> None:
    """Remember details of a posting account; None forgets the account."""
    current = load(data_root)
    accounts = current.setdefault("accounts", {})
    if values is None:
        accounts.pop(platform, None)
    else:
        accounts[platform] = {**accounts.get(platform, {}), **values}
    save(data_root, current)
