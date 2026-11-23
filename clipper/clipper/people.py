"""Who is in the footage: the show's participants, by name, with their accounts.

The list is kept in the settings (Settings, Participants in the app; `[[people]]` in config.toml). It does three things:

  names     Claude is given the list, so a name it hears or reads is written the way the person writes it, and
            for every clip it says which of them take part. It goes by names said in the clip or written on
            screen, never by how someone looks.
  accounts  the caption of a clip mentions the accounts of the people in it, on each platform with that
            platform's account. Someone whose account is not filled in is not mentioned: a wrong account is
            worse than none.
  hashtags  each person's hashtag goes on the clips they are in.
"""

from __future__ import annotations

import re
import unicodedata

from .config import Config, Person

MOST = 3  # people mentioned in one caption at most


def squash(text: str) -> str:
    """A name reduced to what is compared: lower case, no accents, single spaces."""
    plain = "".join(ch for ch in unicodedata.normalize("NFKD", str(text)) if not unicodedata.combining(ch))
    return re.sub(r"[^a-z0-9]+", " ", plain.lower()).strip()


def roster(cfg: Config) -> list[Person]:
    return [p for p in cfg.people if p.name.strip()]


def _goes_by(person: Person) -> list[str]:
    return [s for s in dict.fromkeys(squash(n) for n in (person.name, *person.also)) if s]


def match(cfg: Config, names: object) -> list[str]:
    """The participants among the names given (Claude's answer, or what was ticked in the app), as the list writes them."""
    wanted = [squash(n) for n in names] if isinstance(names, list) else []
    return [p.name for p in roster(cfg) if any(n in wanted for n in _goes_by(p))]


def find(cfg: Config, text: str) -> list[str]:
    """The participants whose name, or a name they go by, is in a text as whole words."""
    low = f" {squash(text)} "
    return [p.name for p in roster(cfg) if any(f" {n} " in low for n in _goes_by(p))]


def of(cfg: Config, names: list[str] | None) -> list[Person]:
    wanted = {squash(n) for n in names or []}
    return [p for p in roster(cfg) if squash(p.name) in wanted]


def hashtag(person: Person) -> str:
    tag = re.sub(r"[^\w]", "", person.hashtag, flags=re.UNICODE) or squash(person.name).replace(" ", "")
    return f"#{tag.lower()}" if tag else ""


def mentions(cfg: Config, names: list[str] | None, platform: str) -> str:
    """The accounts of the people in a clip on one platform: "@a @b". Only accounts that are filled in."""
    found = [getattr(p, platform, "") for p in of(cfg, names)]
    return " ".join(f"@{a}" for a in list(dict.fromkeys(a for a in found if a))[:MOST])


def brief(cfg: Config) -> str:
    """The list in words, for Claude."""
    listed = roster(cfg)
    if not listed:
        return ""
    lines = [f"- {p.name}" + (f" (also called: {', '.join(p.also)})" if p.also else "") for p in listed]
    return ("The participants this season. Write their names exactly like this; what is said was written down by a machine "
            "and often gets names wrong:\n" + "\n".join(lines))
