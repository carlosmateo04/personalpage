"""The participants and what a clip shows and says about them.

The list of who is in the show, Claude naming who is in a clip, the captions mentioning their accounts on
each platform and carrying their hashtags, the title on the video in a display font, and Dominican Spanish.
"""

import json
from pathlib import Path

import pytest

from clipper import captions, claude, config, metadata, people, pipeline, review, scout, settings, transcribe
from clipper.config import Person
from conftest import speak
from standins import KEEP
from test_review import clips_of, plan_with
from test_ui import app, call  # noqa: F401 - `app` is a fixture


@pytest.fixture
def cast(cfg):
    cfg.brand.game, cfg.brand.kind, cfg.brand.language = "La Casa de Alofoke 3", "show", "es-DO"
    cfg.rights.credit_format = "Crédito: {creator}"
    cfg.seo.hashtags = ["#lacasadealofoke", "#alofoke", "#realityshow", "#republicadominicana", "#dominicanos"]
    cfg.seo.youtube_tags = ["la casa de alofoke 3", "la casa de alofoke", "alofoke"]
    cfg.sections = [config.Section("drama", "DRAMA", "#FF3B30", ["pelea"], ["#drama", "#pelea"], keyword="Drama"),
                    config.Section("moments", "MOMENTO", "#7CFF4F", [], ["#momentos", "#viral"], keyword="Momentos")]
    cfg.people = [Person("Monchy Cadena", ["Monchy"], instagram="monchy.ig", tiktok="monchy.tt"),
                  Person("Rony Alca", ["Ronny Alca", "Rony"], instagram="ronyalca", facebook="RonyAlcaOficial", hashtag="TeamRony"),
                  Person("Germán Gualey", ["Gualey"]),
                  Person("Nesi PR", ["Nesi"], tiktok="nesi.pr")]
    return cfg


# --- the list ---------------------------------------------------------------------------------

def test_a_name_is_recognised_however_it_is_written(cast):
    assert people.match(cast, ["monchy", "RONNY ALCA", "German Gualey", "Somebody Else", 7]) == ["Monchy Cadena", "Rony Alca", "Germán Gualey"]
    assert people.match(cast, "Monchy") == [] and people.match(cast, None) == []
    assert people.find(cast, "¡Rony y Gualey se van a las manos! Monchyto mira") == ["Rony Alca", "Germán Gualey"]  # whole words only
    assert people.find(cast, "nesi pr entra a la casa") == ["Nesi PR"] and people.find(cast, "nadie") == []
    assert [people.hashtag(p) for p in cast.people] == ["#monchycadena", "#teamrony", "#germangualey", "#nesipr"]
    told = people.brief(cast)
    assert "- Rony Alca (also called: Ronny Alca, Rony)" in told and "- Germán Gualey (also called: Gualey)" in told and "monchy.ig" not in told
    cast.people = []
    assert people.brief(cast) == "" and people.match(cast, ["Monchy"]) == []


def test_accounts_typed_in_the_app_are_tidied_and_wrong_ones_dropped():
    got = settings.people_from([
        {"name": "  Monchy   Cadena ", "also": "Monchy,  El Monchy ,", "instagram": "@monchy.ig", "tiktok": "https://www.tiktok.com/@monchy.tt?lang=es",
         "facebook": "https://www.facebook.com/MonchyOficial/", "hashtag": "#Team Monchy!"},
        {"name": "Rony Alca", "also": ["Ronny"], "instagram": "not an account", "tiktok": ""},
        {"name": "monchy cadena", "instagram": "someoneelse"},  # the same person twice: the first stands
        {"name": "", "instagram": "nobody"},
    ])
    assert got == [
        {"name": "Monchy Cadena", "also": ["Monchy", "El Monchy"], "instagram": "monchy.ig", "tiktok": "monchy.tt", "facebook": "MonchyOficial", "hashtag": "TeamMonchy"},
        {"name": "Rony Alca", "also": ["Ronny"], "instagram": "", "tiktok": "", "facebook": "", "hashtag": ""},
    ]
    with pytest.raises(ValueError):
        settings.people_from("Monchy")


def test_what_ships_names_the_announced_participants_and_no_account(tmp_path, monkeypatch):
    monkeypatch.setenv("CLIPPER_DATA", str(tmp_path))
    cfg = config.load()
    names = [p.name for p in cfg.people]
    assert {"Monchy Cadena", "Rony Alca", "Germán Gualey", "Las Mellas", "Edward Cruz", "Nesi PR"} <= set(names) and len(names) == len(set(names))
    assert all(not (p.instagram or p.tiktok or p.facebook) for p in cfg.people)  # none could be checked: none is guessed
    assert people.match(cfg, ["Ronny Alca", "manuel conet"]) == ["Rony Alca", "Manuel Connect"]
    assert (cfg.render.title_font, cfg.render.title_always, cfg.brand.language) == ("Bangers", True, "es-DO")
    announce = cfg.section("anuncios")
    assert announce.label == "ANUNCIO" and announce.keyword == "Anuncio" and cfg.live.fights and cfg.live.announcements
    assert "atención habitantes" in cfg.live.announce_words and "falta de respeto" in cfg.live.fight_words


# --- captions ---------------------------------------------------------------------------------

def test_a_caption_mentions_the_people_in_the_clip_by_their_account_on_that_platform(cast):
    meta = metadata.compose(cast, "c1", "Alofoke Radio Show", cast.section("drama"), "Monchy y Rony se van a las manos", "Se van a las manos",
                            summary="Monchy le reclama a Rony por la comida y terminan gritándose.", names=["Rony Alca", "monchy cadena", "Nobody"])
    assert meta["people"] == ["Monchy Cadena", "Rony Alca"]  # as the list writes them, in its order
    head = "Monchy y Rony se van a las manos | La Casa de Alofoke 3 Drama. Monchy le reclama a Rony por la comida y terminan gritándose."
    tags = "#drama #lacasadealofoke #monchycadena #teamrony #pelea"  # the section, the show, the people, then the rest
    assert meta["tiktok"]["title"] == f"{head} @monchy.tt • Crédito: Alofoke Radio Show {tags}"  # Rony has no TikTok on file: not mentioned there
    assert meta["instagram"]["title"] == f"{head} @monchy.ig @ronyalca • Crédito: Alofoke Radio Show {tags}"
    assert meta["facebook"]["title"] == f"{head} @RonyAlcaOficial • Crédito: Alofoke Radio Show {tags}"
    assert "Monchy Cadena, Rony Alca" in meta["youtube"]["description"] and meta["youtube"]["tags"][:2] == ["monchy cadena", "rony alca"]
    assert metadata.proof(cast, meta) == []  # five hashtags at most on Instagram and Facebook, the show named, the credit there

    nobody = metadata.compose(cast, "c1", "Alofoke Radio Show", cast.section("drama"), "Se arma la discusión por la comida", "Se armó")
    assert nobody["people"] == [] and "@" not in nobody["instagram"]["title"]
    assert nobody["instagram"]["title"].endswith("#drama #pelea #lacasadealofoke " + nobody["instagram"]["title"].split()[-2] + " " + nobody["instagram"]["title"].split()[-1])

    cast.campaign.required_hashtags = ["#campana"]  # a campaign's tag, the section, the show and the people all stay
    crowded = metadata.compose(cast, "c1", "Alofoke Radio Show", cast.section("drama"), "Monchy y Rony se van a las manos", "x", names=["Monchy Cadena", "Rony Alca"])
    assert crowded["instagram"]["title"].endswith("#campana #drama #lacasadealofoke #monchycadena #teamrony")


def test_without_claude_the_people_named_are_the_ones_whose_names_are_said(cast):
    from clipper.moments import Candidate

    cand = Candidate(0.0, 90.0, 45.0, 3.0, speak("mira Monchy tú no me vas a hablar así delante de Nesi PR porque yo te respeto"))
    meta = metadata.build(cast, cand, "c1", "Alofoke Radio Show", cast.section("drama"), "LA CASA DE ALOFOKE 3 (DIA 2)", whole=False)
    assert meta["people"] == ["Monchy Cadena", "Nesi PR"] and "@monchy.tt @nesi.pr" in meta["tiktok"]["title"]


# --- Claude ------------------------------------------------------------------------------------

def test_claude_is_given_the_names_and_says_who_is_in_the_clip(cast, claude_api):
    cast.moments.min_len, cast.moments.max_len = 85, 95
    assert "people" in review.schema(cast)["properties"] and "people" in review.schema(cast)["required"]
    told = review.system(cast)
    assert "Never go by how someone looks or sounds" in told and '"only an argument" or "only an announcement" is never a reason to drop it' in told
    assert "in Dominican Spanish" in told and "never forced" in told
    spotter = scout.system(cast)
    assert "a fight or an argument" in spotter and "Each announcement is a clip of its own" in spotter and "these come before any other moment" in spotter

    path = plan_with(cast, 1)
    claude_api.replies.append({**KEEP, "section": "drama", "title": "Se van a las manos por la comida", "hook": "¡Se van a las manos!",
                               "people": ["Rony", "MONCHY CADENA", "Santiago Matías"]})
    review.apply(cast, path, lambda line: None)
    clip = clips_of(path)[0]
    assert clip["people"] == ["Monchy Cadena", "Rony Alca"] and clip["meta"]["people"] == ["Monchy Cadena", "Rony Alca"]  # someone not on the list is left out
    assert "@monchy.ig @ronyalca" in clip["meta"]["instagram"]["title"] and "#monchycadena #teamrony" in clip["meta"]["instagram"]["title"]
    asked = claude_api.seen[-1]["body"]["messages"][0]["content"][-1]["text"]
    assert "The participants this season." in asked and "- Nesi PR (also called: Nesi)" in asked

    # A name in the title counts even when Claude's list misses it.
    path2 = cast.path("out") / "20261120-000000" / "plan.json"
    claude_api.replies.append({**KEEP, "section": "drama", "title": "Gualey le planta cara a todos", "hook": "Gualey se cansó", "people": []})
    data = json.loads(path2.read_text(encoding="utf-8"))
    data["clips"][0].pop("review", None)
    path2.write_text(json.dumps(data), encoding="utf-8")
    review.apply(cast, path2, lambda line: None)
    assert clips_of(path2)[0]["people"] == ["Germán Gualey"]

    cast.people = []  # a channel without a list: nothing about people is asked or said
    assert "people" not in review.schema(cast)["properties"] and "Never go by how someone looks or sounds" not in review.system(cast)


def test_gameplay_channels_are_told_nothing_of_fights_and_announcements(cfg):
    assert "Each announcement is a clip of its own" not in scout.system(cfg) and "is never a reason to drop it" not in review.system(cfg)


# --- in the app --------------------------------------------------------------------------------

def test_the_participants_are_kept_in_the_app_and_a_clips_people_can_be_corrected(app):  # noqa: F811
    saved = call(app, "/api/settings", {"people": [{"name": "Monchy Cadena", "also": "Monchy", "instagram": "@monchy.ig", "tiktok": "monchy.tt"},
                                                   {"name": "Rony Alca", "also": "Ronny", "instagram": "ronyalca"}],
                                        "render": {"title_font": "Anton", "title_always": True}})
    assert saved[0] == 200
    shown = call(app, "/api/state")[1]
    assert [p["name"] for p in shown["settings"]["people"]] == ["Monchy Cadena", "Rony Alca"] and shown["settings"]["people"][0]["instagram"] == "monchy.ig"
    assert (shown["settings"]["title_font"], shown["settings"]["title_always"]) == ("Anton", True)
    assert shown["settings"]["title_fonts"] == ["Bangers", "Anton", "Luckiest Guy"] and shown["clips"][0]["people"] == []

    assert call(app, "/api/clip", {"id": "c1", "people": ["Rony Alca", "monchy", "Nobody"]})[0] == 200
    clip = call(app, "/api/state")[1]["clips"][0]
    assert clip["people"] == ["Monchy Cadena", "Rony Alca"] and "@monchy.tt" in clip["caption"] and "#monchycadena #ronyalca" in clip["caption"]
    meta = pipeline.ledger_of(app.cfg()).clips["c1"]["meta"]
    assert "@monchy.ig @ronyalca" in meta["instagram"]["title"] and "@" not in meta["facebook"]["title"]

    # Saving the card without touching the caption leaves each platform its own; a caption changed by hand keeps each platform's accounts.
    assert call(app, "/api/clip", {"id": "c1", "title": clip["title"], "caption": clip["caption"], "description": clip["description"]})[0] == 200
    assert "@monchy.ig @ronyalca" in pipeline.ledger_of(app.cfg()).clips["c1"]["meta"]["instagram"]["title"]
    changed = "¡Tremendo lío! " + clip["caption"]
    assert call(app, "/api/clip", {"id": "c1", "caption": changed})[0] == 200
    meta = pipeline.ledger_of(app.cfg()).clips["c1"]["meta"]
    assert meta["tiktok"]["title"] == changed and meta["instagram"]["title"].startswith("¡Tremendo lío! ") and "@monchy.ig @ronyalca" in meta["instagram"]["title"]
    assert "@monchy.tt" not in meta["instagram"]["title"] and "@monchy" not in meta["facebook"]["title"]

    assert call(app, "/api/clip", {"id": "c1", "people": []})[0] == 200
    assert "@" not in pipeline.ledger_of(app.cfg()).clips["c1"]["meta"]["instagram"]["title"]
    assert call(app, "/api/settings", {"people": "Monchy"})[0] == 400


# --- the title on the video --------------------------------------------------------------------

def test_the_title_is_on_the_video_in_its_own_font_for_the_whole_clip(cfg):
    words = speak("tú no mandas aquí", 1.0)
    notes = [{"at": 5.0, "text": "Venían discutiendo"}]
    plain = captions.build(cfg, words, 60.0, hook="Se van a las manos", callouts=notes)
    assert "Style: Title" not in plain and "0:00:03.50,Hook" in plain  # as before: the headline in a box for the first seconds
    assert "Callout,,0,0,0,,{\\an5\\pos(540,264)" in plain  # a note takes its place once it is gone

    cfg.render.title_font, cfg.render.title_always = "Bangers", True
    styled = captions.build(cfg, words, 60.0, hook="¡Monchy y Rony se van a las manos!", callouts=notes)
    assert "Style: Title,Bangers,145," in styled and ",Hook,," not in styled
    title = next(line for line in styled.splitlines() if ",Title,," in line)
    assert title.startswith("Dialogue: 2,0:00:00.00,0:01:00.00,Title") and title.endswith("¡MONCHY Y RONY SE\\NVAN A LAS MANOS!")  # there from the first frame to the last
    assert "Callout,,0,0,0,,{\\an5\\pos(540,633)" in styled and "0:00:05.00" in styled  # notes go under it, and need not wait for it
    cfg.render.title_always = False
    assert "Dialogue: 2,0:00:00.00,0:00:03.50,Title" in captions.build(cfg, words, 60.0, hook="Se van a las manos")
    cfg.render.title_font = "Anton"
    assert "Style: Title,Anton,135," in captions.build(cfg, words, 60.0, hook="Se van a las manos")


def test_every_title_font_on_offer_is_shipped(cfg):
    for family in captions.TITLE_FONTS:
        file = cfg.fonts_dir / f"{family.replace(' ', '')}-Regular.ttf"
        assert file.is_file() and file.stat().st_size > 20_000, family
    assert any(cfg.fonts_dir.glob("OFL-Bangers.txt")) and any(cfg.fonts_dir.glob("OFL-Anton.txt")) and any(cfg.fonts_dir.glob("Apache-LuckiestGuy.txt"))


# --- Dominican Spanish --------------------------------------------------------------------------

def test_viewers_read_dominican_spanish_and_the_owner_english(cfg):
    cfg.brand.language = "es-DO"
    note = claude.language_note(cfg, "title and hook", "why")
    assert "write title and hook in Dominican Spanish" in note and "the way Dominicans write on social media" in note and "no vulgar words" in note
    assert "Write why in English" in note
    assert transcribe.sample(cfg).name == "es.wav"  # the speech model's Spanish sample, whatever the variety
    cfg.brand.language = "es"
    assert "Dominican" not in claude.language_note(cfg, "title", "why")
    cfg.brand.language = "en"
    assert claude.language_note(cfg, "title", "why") == ""
