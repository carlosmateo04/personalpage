"""The system set up for a show: La Casa de Alofoke 3.

What ships in config.toml, the downloader's handling of live and long streams, Spanish text,
the production's terms (no YouTube), and settings made for what was clipped before being let go of.
"""

import json
import subprocess
from pathlib import Path

import pytest

from clipper import captions, config, intake, metadata, monetize, outbox, publish, review, rights, scout, settings, transcribe
from clipper.transcribe import Word
from standins import KEEP
from test_review import clips_of, plan_with

TERMS = "Alofoke Media Group's public statement for season 3: clips may be shared and monetized on Facebook, Instagram, TikTok and X; not on YouTube"


@pytest.fixture
def shipped(tmp_path, monkeypatch):
    """The configuration that ships, with its data in a temporary folder."""
    monkeypatch.setenv("CLIPPER_DATA", str(tmp_path))
    return config.load()


# --- what ships ---------------------------------------------------------------------------

def test_the_shipped_settings_are_for_the_show(shipped):
    cfg = shipped
    assert (cfg.brand.game, cfg.brand.kind, cfg.brand.language) == ("La Casa de Alofoke 3", "show", "es-DO")
    assert cfg.publish.platforms == ["tiktok", "instagram", "facebook"] and cfg.rights.not_on == ["youtube"]  # the production's terms
    assert [s.name for s in cfg.sections] == ["drama", "romance", "risas", "retos", "gala", "anuncios", "moments"] and cfg.section("").name == "moments"
    assert not (cfg.filters.no_facecam or cfg.filters.no_commentary or cfg.filters.no_cutscenes)  # a show is people on camera talking
    assert cfg.rights.block_channels == [] and rights.permission_for(cfg, "alofoke radio show") == TERMS
    assert cfg.seo.hashtags[0] == "#lacasadealofoke" and "Rockstar" not in cfg.seo.fan_channel_note and cfg.publish.mode == "dry_run"


def test_only_the_shows_own_channel_is_a_source_and_only_the_show_is_taken(shipped):
    """Titles as the channel listed them on 22 November 2026."""
    online = [s for s in shipped.sources if s.type == "ytdlp"]
    assert [s.url for s in online] == ["https://www.youtube.com/@Alofokeradioshow/streams", "https://www.youtube.com/@Alofokeradioshow/videos"]
    streams, videos = online
    assert (streams.live_minutes, streams.windows, streams.window_minutes, streams.newest, streams.permission) == (30, 3, 6, True, TERMS)
    entry = lambda title, views=None, seconds=None: {"title": title, "view_count": views, "duration": seconds}  # noqa: E731
    for title, views, seconds in (("LA CASA DE ALOFOKE 3 (GRAN PREMIER DIA 1)", None, None),  # the premiere, listed before it starts: no length, no views
                                  ("LA PROMESA DE ROCHY RD, LA ALFOMBRA ROJA DE LA CASA 3 CON LA FRUTA Y L", 1_900_000, 8330),
                                  ("HIDDEN CAMERA PARTICIPANTS LA CASA DE ALOFOKE 3 WITH NEW PARTICIPANT", 955_000, 2724)):
        assert intake.wanted(streams, entry(title, views, seconds)) and intake.wanted(videos, entry(title, views, seconds)), title
    for title in ("SANTIAGO MATIAS EXPLORA LA VICTORIA CON DJ NABIL", "IRL DESDE LA FRONTERA CON HAITI DESDE DAJABON CON ALOFOKE",
                  "ANUEL PRIMICIA CON COSCULLUELA, PAPELE CHALLENGE CON YOVNGCHIMI Y ACCE"):
        assert not intake.wanted(streams, entry(title, 1_000_000, 6000)), title  # the channel's other programmes
    added = settings.search_source("casa de alofoke 3 pelea", "drama", {"title_any": shipped.search.title_any, "title_none": shipped.search.title_none})
    assert not intake.wanted(config.Source(**added), entry("REACCIÓN a la pelea de La Casa de Alofoke 3", 50_000, 600))  # someone else's take on it


def test_the_live_watch_ships_set_up_for_the_shows_stream_and_switched_off(shipped):
    live = shipped.live
    assert not live.enabled and live.url == "https://www.youtube.com/@Alofokeradioshow/streams" and live.title_any == ["casa de alofoke", "la casa 3"]
    assert live.creator == "Alofoke Radio Show" and live.permission == TERMS and rights.barred(shipped, {"creator": live.creator, "permission": live.permission}) != {}
    assert (live.block_minutes, live.overlap_minutes, live.piece_seconds, live.quality) == (10, 2, 120, 720)
    assert live.floor < live.sure < live.post_now_score and live.clips_per_day <= len(shipped.schedule.slots) + live.now_per_day  # what is made can be posted the same day
    assert {"anuncio", "el ganador", "queda eliminado", "inmunidad"} <= set(live.cue_words)
    assert "moment" in shipped.alerts.events


# --- live streams and long streams -----------------------------------------------------------

class Channel:
    """Stands in for yt-dlp on the show's channel: a stream on air, tomorrow's stream, and a finished three-hour stream."""

    HEAT = [{"start_time": 0, "end_time": 100, "value": 1.0}, {"start_time": 4000, "end_time": 4100, "value": 0.9},
            {"start_time": 4150, "end_time": 4250, "value": 0.8}, {"start_time": 9000, "end_time": 9100, "value": 0.7}, {"start_time": 1500, "end_time": 1600, "value": 0.6}]

    def __init__(self, tmp_path):
        self.tmp, self.calls, self.cut_short = tmp_path, [], False
        self.videos = {
            "live1": {"title": "LA CASA DE ALOFOKE 3 (DIA 2)", "live_status": "is_live", "is_live": True, "channel": "Alofokeradioshow"},
            "soon1": {"title": "LA CASA DE ALOFOKE 3 (DIA 3)", "live_status": "is_upcoming", "channel": "Alofokeradioshow"},
            "done1": {"title": "LA CASA DE ALOFOKE 3 (GRAN PREMIER DIA 1)", "live_status": "was_live", "duration": 10800, "view_count": 2_000_000,
                      "channel": "Alofokeradioshow", "heatmap": self.HEAT},
        }

    def __call__(self, args, timeout=0, tick=None):
        self.calls.append((args, timeout))
        url = args[-1]
        if "--flat-playlist" in args:
            entries = [{"id": k, "url": f"https://www.youtube.com/watch?v={k}", "title": v["title"], "view_count": v.get("view_count"), "duration": v.get("duration")}
                       for k, v in self.videos.items()]
            return subprocess.CompletedProcess(args, 0, json.dumps({"_type": "playlist", "entries": entries}), "")
        key = url.rsplit("=", 1)[1]
        if "--skip-download" in args:
            return subprocess.CompletedProcess(args, 0, json.dumps({**self.videos[key], "id": key, "webpage_url": url}), "")
        name = args[args.index("-o") + 1].replace("%(extractor)s", "youtube").replace("%(id)s", key).replace("%(ext)s", "mp4")
        Path(name).write_bytes(b"v" * 600_000)
        if self.cut_short:  # the recording was stopped before the downloader could say where it put it
            return subprocess.CompletedProcess(args, 124, "", "gave up after 40 minutes")
        return subprocess.CompletedProcess(args, 0, f"{name}\n", "")


@pytest.fixture
def channel(cfg, tmp_path, monkeypatch):
    site = Channel(tmp_path)
    monkeypatch.setattr(intake, "_yt", site)
    monkeypatch.setattr(intake, "PAUSE", 0)
    cfg.sources = [config.Source(type="ytdlp", url="https://www.youtube.com/@Alofokeradioshow/streams", title_any=["casa de alofoke"], creator="Alofoke Radio Show",
                                 permission="the production's statement", newest=True, live_minutes=30, windows=2, window_minutes=6, min_views=0, max_minutes=0, max_items=4)]
    return site


def downloads(site) -> list[list[str]]:
    return [args for args, _ in site.calls if "--print" in args]


def test_the_stream_on_air_is_recorded_and_a_finished_one_gives_its_most_replayed_stretches(cfg, ledger, channel):
    said: list[str] = []
    items = intake.collect(cfg, ledger, said.append)
    assert [i.name.split(" (")[0] for i in items] == ["LA CASA DE ALOFOKE 3", "LA CASA DE ALOFOKE 3", "LA CASA DE ALOFOKE 3"]
    live, first, second = items
    assert live.source_id.startswith("y") and "L20" in live.source_id and "(live " in live.name and live.creator == "Alofoke Radio Show"
    assert live.permission == "the production's statement" and live.origin == "https://www.youtube.com/watch?v=live1"
    recording, timeout = next((a, t) for a, t in channel.calls if "--hls-use-mpegts" in a)
    assert recording[recording.index("--downloader-args") + 1] == "ffmpeg:-t 1800" and timeout == 1800 + 600  # the next half hour, then it stops by itself
    assert not any("soon1" in a[-1] for a in downloads(channel))  # tomorrow's stream is not on air yet

    # The finished stream: the two most replayed stretches, six minutes each. The opening seconds, which everyone watches, do not count as a peak.
    sections = [a[a.index("--download-sections") + 1] for a in downloads(channel) if "--download-sections" in a]
    assert sections == ["*3888-4248", "*8888-9248"]
    assert (first.name, first.origin) == ("LA CASA DE ALOFOKE 3 (GRAN PREMIER DIA 1) (1:04:48)", "https://www.youtube.com/watch?v=done1&t=3888s")
    assert first.source_id != second.source_id and first.views == 2_000_000 and first.path.name == "youtube-done1-3888.mp4"
    assert any("recording 30 min of the live stream" in line for line in said) and any("6 min from 1:04:48, most replayed" in line for line in said)

    for item in items:  # what the run does with what it took
        ledger.sources[item.source_id] = {"name": item.name, "status": "done"}
    channel.calls.clear()
    again = intake.collect(cfg, ledger, lambda m: None)
    taken = [a[a.index("--download-sections") + 1] for a in downloads(channel) if "--download-sections" in a]
    assert taken == ["*1388-1748"] and len(again) == 2  # the next best stretch of the finished stream, and the stream on air again


def test_a_recording_that_was_cut_short_is_still_used_and_live_streams_can_be_left_alone(cfg, ledger, channel):
    channel.cut_short = True
    del channel.videos["done1"]
    items = intake.collect(cfg, ledger, lambda m: None)
    assert len(items) == 1 and items[0].path.stat().st_size == 600_000 and "-live" in items[0].path.name
    cfg.sources[0].live_minutes = 0
    channel.calls.clear()
    assert intake.collect(cfg, ledger, lambda m: None) == [] and not downloads(channel)


def test_a_long_video_without_a_replay_graph_is_sampled_evenly_and_a_short_one_is_taken_whole():
    assert intake.stretches({}, 9000, 6) == [(838, 1198), (1838, 2198), (2838, 3198), (3838, 4198), (4838, 5198), (5838, 6198), (6838, 7198), (7838, 8198)]
    assert intake.stretches({"heatmap": [{"start_time": 8990, "end_time": 9000, "value": 1.0}]}, 9000, 6) == [(8640, 9000)]  # never past the end
    assert intake.stretches({}, 200, 6) == [(0.0, 200)]


# --- Spanish, and what a show is ----------------------------------------------------------------

def test_claude_is_told_it_is_a_show_and_writes_for_viewers_in_spanish(cfg, claude_api):
    assert scout.system(cfg) == scout.SYSTEM and review.system(cfg) == review.SYSTEM  # game footage, in English: as before
    cfg.brand.kind, cfg.brand.language, cfg.brand.game, cfg.brand.about = "show", "es", "La Casa de Alofoke 3", "a Dominican reality show"
    for told in (scout.system(cfg), review.system(cfg)):
        assert "reality show" in told and "pure gameplay" not in told and "Never guess who a person is" in told or "never guess who someone is" in told
        assert "in Spanish" in told and "in English: only the channel's owner reads those" in told
    assert "Housemates arguing and insulting each other is part of the show" in review.system(cfg)

    cfg.moments.min_len, cfg.moments.max_len = 85, 95
    clip = clips_of(plan_with(cfg, 1))[0]
    claude_api.replies.append({**KEEP, "title": "Se arma la discusión por la comida", "hook": "¡Se armó el lío!", "summary": "Dos participantes discuten en la cocina.",
                               "tags": ["la casa de alofoke 3 pelea", "LA CASA DE ALOFOKE 3 cocina"], "say": "Fíjate en quién empieza: eso pesa en la nominación."})
    verdict = review.ask(cfg, clip)
    sent = claude_api.seen[0]["body"]
    assert sent["system"] == review.system(cfg) and "Show: La Casa de Alofoke 3 (a Dominican reality show)" in sent["messages"][0]["content"][-1]["text"]
    review.edit(cfg, clip, verdict)
    assert clip["meta"]["title"] == "Se arma la discusión por la comida" and clip["meta"]["hook"] == "¡Se armó el lío!"
    assert clip["review"]["say"].startswith("Fíjate en quién empieza")


def test_captions_and_credit_are_in_spanish_and_no_quote_is_put_in_the_channels_mouth(shipped):
    cfg = shipped
    meta = metadata.compose(cfg, "c1", "Alofoke Radio Show", cfg.section("drama"), "Se arma la discusión por la comida", "¡Se armó el lío!")
    for name in ("tiktok", "instagram", "facebook"):
        text = meta[name]["title"]
        assert text.startswith("Se arma la discusión por la comida | La Casa de Alofoke 3 Drama • Crédito: Alofoke Radio Show #drama #pelea #lacasadealofoke"), text
        assert len(monetize._HASHTAG.findall(text)) <= 5
    assert metadata.proof(cfg, meta) == [] and meta["badge"] == "DRAMA" and meta["credit"] == "Crédito: Alofoke Radio Show"

    from clipper.moments import Candidate
    words = [Word(w, 1.0 + i * 0.4, 1.3 + i * 0.4) for i, w in enumerate("Yo no voy a permitir que tú me hables así en esta casa.".split())]
    for clip_id in ("c1", "c2", "c3", "c4", "c5", "c6"):  # every wording the rule-based titles rotate through
        built = metadata.build(cfg, Candidate(0.0, 90.0, 3.0, 2.0, words), clip_id, "Alofoke Radio Show", cfg.section("drama"), "LA CASA DE ALOFOKE 3 (DIA 2)", whole=False)
        assert not built["title"].startswith("Alofoke Radio Show:") and "permitir" in built["title"]


def test_strong_language_in_spanish_is_masked_and_silenced_and_mild_words_are_left(cfg):
    assert captions.mask_profanity("Coño, ese pendejo me tiene harta. ¡Diablo, qué carajo!") == "C***, ese p****** me tiene harta. ¡Diablo, qué carajo!"
    assert captions.mask_profanity("Qué mierda, mamagüevo") == "Qué m*****, m********"
    words = [Word("Mira,", 1.0, 1.3), Word("coño,", 1.4, 1.8), Word("déjame", 2.0, 2.4), Word("tranquila", 2.4, 2.9), Word("puta.", 6.0, 6.4)]
    assert monetize.mute_spans(cfg, words) == [(1.34, 1.86), (5.94, 6.46)]
    assert monetize.strong_words([{"w": "diablo", "s": 1.0, "e": 1.2}, {"w": "cuero", "s": 2.0, "e": 2.2}, {"w": "computadora", "s": 3.0, "e": 3.5}]) == []


@pytest.mark.skipif(not transcribe.models_present(config.Config()), reason="speech models not installed")
def test_spanish_speech_is_written_down_with_its_accents(cfg, tmp_path):
    from clipper import media

    cfg.brand.language = "es"
    sample = transcribe.sample(cfg)
    assert sample.name == "es.wav" and sample.exists()
    words = transcribe.transcribe(cfg, media.extract_audio(sample, tmp_path / "es.wav"))
    text = " ".join(w.w for w in words)
    assert "país" in text and "qué" in text.lower() and all(a.s <= b.s for a, b in zip(words, words[1:]))


# --- the production's terms ------------------------------------------------------------------------

def test_no_clip_of_the_show_goes_to_youtube_whatever_is_ticked(cfg, ledger, tmp_path, monkeypatch):
    from clipper import connectors
    from test_outbox import Fake, Tok, Tube

    monkeypatch.setattr(connectors, "ALL", {"youtube": Tube, "tiktok": Tok})
    Fake.sent, Fake.plan, Fake.answers, Fake.on, Fake.got = [], [], {}, {"youtube", "tiktok"}, {}
    cfg.publish.platforms = ["youtube", "tiktok"]  # the owner ticked YouTube all the same
    cfg.edits = {}
    cfg.rights.not_on, cfg.rights.not_on_why = ["youtube"], "Alofoke's permission for clips does not cover YouTube"
    (tmp_path / "c1.mp4").write_bytes(b"video")
    meta = metadata.compose(cfg, "c1", "Alofoke Radio Show", cfg.section("moments"), "Se arma la discusión", "¡Se armó!")
    rec = {"id": "c1", "status": "held", "file": str(tmp_path / "c1.mp4"), "meta": meta, "start": 0.0, "end": 90.0, "creator": "Alofoke Radio Show",
           "permission": "the production's statement", "review": {"keep": True}, "seen": {"music": [0.0] * 18, "frozen": 0.0, "height": 1080}}
    ledger.clips["c1"] = rec
    assert rights.barred(cfg, rec) == {"youtube": "Alofoke's permission for clips does not cover YouTube"}
    found = monetize.check(cfg, rec)
    assert found["youtube"] == [{"rule": "terms", "level": "fail", "text": "Alofoke's permission for clips does not cover YouTube"}]
    assert "used with permission (the production's statement)" in next(l["text"] for l in found["tiktok"] if l["rule"] == "original")
    result = outbox.enqueue(cfg, ledger, rec, None)
    assert result["queued"] == ["tiktok"] and result["skipped"] == {"youtube": "Alofoke's permission for clips does not cover YouTube"}
    outbox.deliver(cfg, ledger, log=lambda m: None)
    assert [name for name, _, _ in Fake.sent] == ["tiktok"]

    cfg.monetize.strict = False  # switching the pay rules' strictness off does not lift the owner's terms
    assert outbox.enqueue(cfg, ledger, dict(rec, id="c2", posts={}), None)["queued"] == ["tiktok"]
    own = dict(rec, id="c3", permission="own footage", creator="")
    own.pop("posts", None)
    ledger.clips["c3"] = own
    assert rights.barred(cfg, own) == {} and outbox.enqueue(cfg, ledger, own, None)["queued"] == ["youtube", "tiktok"]  # your own footage goes anywhere
    cfg.publish.platforms = ["youtube"]
    only = dict(rec, id="c4")
    only.pop("posts", None)
    with pytest.raises(publish.PublishError, match="does not cover YouTube"):
        outbox.enqueue(cfg, ledger, only, None)


# --- settings made for what was clipped before -------------------------------------------------------

def test_settings_made_for_the_old_subject_are_let_go_of_once_and_the_rest_is_kept(tmp_path, monkeypatch):
    monkeypatch.setenv("CLIPPER_DATA", str(tmp_path))
    old = {"brand": {"handle": "@leonidaclips", "game": "GTA 6"}, "searches": [{"query": "gta 6 police chase no commentary", "section": "moments"}],
           "filters": {"no_facecam": True, "no_commentary": True}, "publish": {"platforms": ["tiktok", "youtube"], "mode": "live", "tiktok_direct": "public"},
           "ai": {"direction": "Chases and glitches.", "account": "a1", "accounts": [{"id": "a1", "name": "Personal", "kind": "key"}]},
           "accounts": {"tiktok": {"connected": "2026-11-20T10:00:00Z", "name": "Leonida Clips"}}, "schedule": {"slots": ["09:00", "18:30"]},
           "moments": {"max_len": 95}, "captures": ["C:/Videos/Captures"], "alerts": {"enabled": True}}
    settings.save(tmp_path, old)
    cfg = config.load()
    assert cfg.brand.game == "La Casa de Alofoke 3" and cfg.brand.handle == "@leonidaclips"
    assert [s.url for s in cfg.sources if s.type == "ytdlp"][0].endswith("@Alofokeradioshow/streams")  # the old searches no longer replace the sources
    assert not cfg.filters.no_facecam and cfg.publish.platforms == ["tiktok", "instagram", "facebook"] and "Arguments" in cfg.ai.direction
    # What has nothing to do with the subject stays: accounts, sign-ins, the posting times, clip lengths, alerts, how posting is set.
    assert cfg.accounts["tiktok"]["name"] == "Leonida Clips" and cfg.ai.account == "a1" and cfg.schedule.slots == ["09:00", "18:30"]
    assert cfg.moments.max_len == 95 and cfg.alerts.enabled and cfg.publish.mode == "live" and cfg.publish.tiktok_direct == "public" and cfg.captures == []
    kept = settings.load(tmp_path)
    assert kept["edition"] == "La Casa de Alofoke 3" and "searches" not in kept and "filters" not in kept and kept["brand"] == {"handle": "@leonidaclips"}

    settings.update(tmp_path, {"searches": [{"query": "https://www.youtube.com/@Alofokeradioshow/streams", "section": "moments"}], "filters": {"no_facecam": True}})
    again = config.load()  # what is set from now on is the owner's choice and stays
    assert again.filters.no_facecam and settings.load(tmp_path)["searches"][0]["query"].endswith("/streams")
    assert settings.migrate(tmp_path, "") == settings.load(tmp_path)  # a configuration that names no subject changes nothing


def test_a_source_is_a_search_or_an_address_and_the_app_lists_both(tmp_path, monkeypatch):
    rules = {"title_any": ["casa de alofoke"], "title_none": ["reaccion"], "live_minutes": 30, "windows": 2, "newest": True, "max_minutes": 0, "min_views": 0}
    direct = settings.search_source("https://www.youtube.com/@Alofokeradioshow/streams", "moments", rules)
    assert direct["url"] == "https://www.youtube.com/@Alofokeradioshow/streams" and direct["live_minutes"] == 30 and direct["windows"] == 2 and direct["newest"] is True
    assert direct["title_any"] == ["casa de alofoke"] and direct["max_minutes"] == 0
    words = settings.search_source("casa de alofoke 3 pelea", "drama", rules)
    assert words["url"].startswith("https://www.youtube.com/results?search_query=casa+de+alofoke+3+pelea&sp=") and words["section"] == "drama"
    assert settings.search_source("gta 6 glitch", "moments")["title_any"] == ["no commentary", "no talking", "gameplay only", "raw gameplay"]  # with no rules: as before
    assert settings.search_text(direct["url"]) == direct["url"] and settings.search_text(words["url"]) == "casa de alofoke 3 pelea" and settings.search_text("inbox") == ""

    # Saving the settings from the app keeps the shipped sources: the page lists them and sends them back.
    monkeypatch.setenv("CLIPPER_DATA", str(tmp_path))
    cfg = config.load()
    listed = [{"query": settings.search_text(s.url), "section": s.section or "moments"} for s in cfg.sources if s.type == "ytdlp" and settings.search_text(s.url)]
    assert [x["query"] for x in listed] == ["https://www.youtube.com/@Alofokeradioshow/streams", "https://www.youtube.com/@Alofokeradioshow/videos"]
    settings.update(tmp_path, {"searches": listed})
    after = [s for s in config.load().sources if s.type == "ytdlp"]
    assert [s.url for s in after] == [x["query"] for x in listed] and after[0].live_minutes == 30 and after[0].title_any == ["casa de alofoke", "la casa 3"]
    assert config.load().sources[-1].path == "inbox"
