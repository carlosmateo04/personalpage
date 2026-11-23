"""Configuration: defaults here, overrides from config.toml."""

from __future__ import annotations

import os
import tomllib
from dataclasses import dataclass, field, fields, is_dataclass
from pathlib import Path
from typing import Any, get_args, get_origin, get_type_hints

ROOT = Path(__file__).resolve().parent.parent  # the clipper/ project directory


@dataclass
class Brand:
    name: str = "Clips"
    game: str = "GTA 6"  # what is clipped: the name people search for (a game, a show)
    handle: str = ""  # shown as a small watermark, e.g. "@yourchannel"
    kind: str = "gameplay"  # gameplay: pure game footage, nobody on camera | show: a programme with people on camera talking
    language: str = "en"  # the language titles, headlines, tags and on-screen notes are written in ("es", "en")
    about: str = ""  # a line or two on what it is, told to Claude so it knows what it is looking at


@dataclass
class Paths:
    inbox: str = "inbox"
    work: str = "work"
    out: str = "out"
    state: str = "state"
    reports: str = "reports"
    models: str = ""  # default: $CLIPPER_MODELS or ~/.cache/clipper/models


@dataclass
class Source:
    type: str = "folder"  # folder | urls | ytdlp
    path: str = ""  # folder: directory of video files
    file: str = ""  # urls: text file with one direct video link per line
    url: str = ""  # ytdlp: a channel's clips or videos page, a playlist, a video, or a search ("ytsearch10:gta 6 glitches")
    creator: str = ""  # who is in the footage; left empty, the channel name is used
    permission: str = ""  # on what basis this footage is used (campaign, the creator's clip policy, own footage); empty = none on file
    section: str = ""  # section these clips go to unless their content says otherwise
    max_items: int = 2  # videos taken per run
    look_at: int = 15  # how many listed videos are considered
    min_views: int = 0  # skip videos with fewer views
    min_minutes: float = 0.0
    max_minutes: float = 0.0  # 0 = no limit
    category: str = ""  # only videos whose game/category contains this text
    title_any: list[str] = field(default_factory=list)  # the title must contain one of these
    title_none: list[str] = field(default_factory=list)  # the title must contain none of these
    max_hours: float = 3.0  # only the first N hours of a long video are fetched
    settle: float = 0.0  # folder: a file changed less than this many seconds ago is still being recorded and is left for the next run
    newest: bool = False  # take the listed videos newest first (as the page lists them) instead of most viewed first
    live_minutes: float = 0.0  # a stream that is live now: record this many minutes of it, from now (0 = leave live streams alone)
    windows: int = 0  # a long video: take this many stretches of it per run, the most replayed first, instead of its first part
    window_minutes: float = 6.0  # how long each such stretch is
    chat_file: str = ""  # optional chat log (JSON list of {"t": seconds}) for a folder source


@dataclass
class Section:
    name: str = "moments"
    label: str = "HIGHLIGHT"  # badge shown on the clip
    color: str = "#FF2E93"
    cues: list[str] = field(default_factory=list)  # words and phrases that mark this kind of clip
    hashtags: list[str] = field(default_factory=list)
    youtube_playlist_id: str = ""
    keyword: str = ""  # what people search for, put after the game's name in titles and captions ("GTA 6 Glitch")


def default_sections() -> list[Section]:
    return [
        Section("findings", "NEW FINDING", "#FFE600",
                ["easter egg", "secret", "hidden", "i found", "we found", "found a", "discovered", "did you know", "detail",
                 "nobody noticed", "reference", "never seen", "mystery", "bigfoot", "ufo", "alien", "ghost"],
                ["#gta6secrets", "#gta6eastereggs"], keyword="Secret"),
        Section("tricks", "TRICK", "#00E0FF",
                ["how to", "trick", "tip", "pro tip", "fastest way", "easy way", "easiest way", "unlock", "cheat", "shortcut",
                 "all you have to do", "you just need", "money fast", "best way"],
                ["#gta6tips", "#gta6tricks"], keyword="Tips"),
        Section("glitches", "GLITCH", "#7CFF4F",
                ["glitch", "glitched", "bug", "bugged", "broken", "clipped through", "fell through", "under the map",
                 "out of bounds", "launched", "physics"],
                ["#gta6glitch", "#gta6bugs"], keyword="Glitch"),
        Section("moments", "HIGHLIGHT", "#FF2E93", [], ["#gta6highlights", "#gta6moments"], keyword="Gameplay"),
    ]


@dataclass
class Filters:
    """Keep only gameplay-only footage: nobody on camera, nobody talking over the game."""

    no_facecam: bool = True
    no_commentary: bool = True
    no_cutscenes: bool = True  # leave out story cutscenes: stretches shown with black bars above and below
    cutscene_share: float = 0.4  # a clip with bars in this share of its frames is a cutscene
    facecam_frames: int = 16  # frames looked at per clip
    facecam_share: float = 0.6  # a face in the same spot in this share of the frames is a facecam
    require_speech: bool = False  # gameplay-only clips often have no speech at all
    commentary_words: list[str] = field(
        default_factory=lambda: [
            "chat", "clip that", "clip it", "gifted", "subs", "donation", "donations", "this game", "gta", "gta 6", "gta6", "gta six", "gta vi",
            "grand theft auto", "rockstar", "gameplay", "walkthrough", "cutscene", "cutscenes", "npc", "npcs", "easter egg",
            "playstation", "ps5", "xbox", "frame rate", "fps", "this video", "today's video", "my channel",
            "welcome back to", "what's up guys", "hey guys", "let me know in the comments", "like and subscribe",
        ]
    )


@dataclass
class Housekeeping:
    keep_downloads_days: int = 2  # downloaded videos and working files are deleted after this
    keep_clips_days: int = 30  # finished clips and their post text are deleted after this


@dataclass
class Rights:
    block_channels: list[str] = field(default_factory=lambda: ["Rockstar Games", "Take-Two Interactive"])  # never taken from
    claims_before_block: int = 2  # copyright claims on one channel's footage before nothing more is taken from it (a strike blocks at once)
    not_on: list[str] = field(default_factory=list)  # platforms the footage may not be posted on, by its owner's terms (e.g. ["youtube"])
    not_on_why: str = ""  # those terms in a sentence, shown where a clip is held back from such a platform
    standing: dict[str, Any] = field(default_factory=dict)  # permission that stands for a channel: {"Channel name": "on what basis"}
    credit_format: str = "Credit: {creator}"  # shown on the clip and in every caption


@dataclass
class Transcribe:
    threads: int = 4
    max_segment: float = 18.0  # seconds; longer speech runs are split
    vad_threshold: float = 0.4


@dataclass
class Moments:
    max_per_source: int = 8  # most clips taken from one video
    min_len: float = 18.0
    max_len: float = 45.0
    lead_in: float = 1.5  # seconds of context kept before the excitement starts
    min_gap: float = 20.0  # seconds between two clips from the same source
    min_score: float = 1.5
    whole_clip_max: float = 62.0  # videos up to this length (for example Twitch clips) are used whole
    whole_clip_min: float = 5.0  # ...unless they are shorter than this
    w_loud: float = 1.0
    w_rate: float = 0.5
    w_words: float = 1.0
    w_chat: float = 1.0
    hype_words: list[str] = field(
        default_factory=lambda: [
            "no way", "oh my god", "omg", "wait wait", "let's go", "lets go", "holy", "insane",
            "crazy", "craziest", "impossible", "clip that", "go go", "jump", "i'm dead", "explode",
            "exploded", "can't believe", "cannot believe", "wow", "whoa", "unreal", "what the",
            "are you kidding", "oh no", "hold on",
        ]
    )


@dataclass
class Captions:
    font: str = "Montserrat ExtraBold"
    size: int = 108
    mode: str = "highlight"  # highlight (word pops in colour) | sweep (colour fills across the line)
    uppercase: bool = True
    max_words: int = 3
    max_chars: int = 16
    color: str = "#FFFFFF"
    active_color: str = "#FFE600"
    outline_color: str = "#000000"
    outline: float = 7.0
    shadow: float = 3.0
    active_scale: int = 108  # percent; 100 turns the pop off
    y: float = 0.74  # vertical position as a share of the frame height
    mask_profanity: bool = True


@dataclass
class Render:
    layout: str = "blur"  # blur | crop | stack
    width: int = 1080
    height: int = 1920
    fps: int = 30
    zoom: float = 1.5  # blur layout: how far the picture is zoomed in (1.0 shows the full width)
    picture_y: float = 0.42  # blur layout: vertical centre of the picture
    crop_x: float = 0.5  # crop layout: horizontal centre of the crop (0 left, 1 right)
    facecam: list[float] = field(default_factory=list)  # stack layout: [x, y, w, h] as shares of the frame
    facecam_share: float = 0.36  # stack layout: share of the height given to the facecam
    crf: int = 20
    preset: str = "veryfast"
    loudness: float = -14.0
    hook_seconds: float = 3.5
    title_font: str = ""  # the font of the title on the video (a family in assets/fonts: Bangers, Anton, Luckiest Guy); empty = the captions' font, in a box
    title_always: bool = False  # keep the title on for the whole clip instead of its first seconds
    progress_bar: bool = True  # a thin bar across the top that fills as the clip plays


@dataclass
class Campaign:
    name: str = ""
    paid: bool = False
    disclosure_label: str = "Paid partnership"  # burned into the video when paid
    disclosure_tag: str = "#ad"  # first word of every caption when paid
    required_hashtags: list[str] = field(default_factory=list)
    credit: str = ""  # e.g. "Clip from @streamer"
    # Pay terms from the campaign brief; they drive the earnings estimate in the report.
    rate_per_1k: float = 0.0  # paid per 1,000 views
    min_payout: float = 0.0  # a post that earns less than this is paid nothing
    max_payout: float = 0.0  # cap per post (0 = no cap)
    fee: float = 0.0  # marketplace fee taken from payouts (0.10 = 10%)
    counted_platforms: list[str] = field(default_factory=list)  # platforms whose views are paid (empty = all)
    submit_url: str = ""  # the campaign's page where post links are handed in
    ends: str = ""  # the last day of the campaign (2026-12-31), for the desk

    def payout(self, platform: str, views: int) -> float:
        """Estimated net payout for one post, before the campaign's own review."""
        if self.rate_per_1k <= 0 or (self.counted_platforms and platform not in self.counted_platforms):
            return 0.0
        gross = views / 1000 * self.rate_per_1k
        if gross < self.min_payout:
            return 0.0
        if self.max_payout > 0:
            gross = min(gross, self.max_payout)
        return round(gross * (1 - self.fee), 2)


@dataclass
class Seo:
    hashtags: list[str] = field(
        default_factory=lambda: ["#gta6", "#gtavi", "#gta", "#gaming", "#gamingclips", "#rockstargames", "#gta6clips", "#vicecity"]
    )
    youtube_tags: list[str] = field(
        default_factory=lambda: ["gta 6", "gta vi", "grand theft auto 6", "gta 6 clips", "gta 6 funny moments", "gta 6 gameplay"]
    )
    youtube_category: str = "20"  # Gaming
    fan_channel_note: str = "Unofficial fan clips. Not affiliated with Rockstar Games or Take-Two."


@dataclass
class Schedule:
    timezone: str = "America/New_York"
    slots: list[str] = field(default_factory=lambda: ["11:30", "15:00", "19:00", "21:30"])
    min_lead_minutes: int = 20
    max_days_ahead: int = 3


@dataclass
class Publish:
    mode: str = "dry_run"  # dry_run | live
    profile: str = ""  # Upload-Post profile name that the social accounts are connected to
    platforms: list[str] = field(default_factory=lambda: ["tiktok", "instagram", "youtube", "facebook"])
    facebook_page_id: str = ""
    tiktok_post_mode: str = "DIRECT_POST"  # DIRECT_POST | MEDIA_UPLOAD (lands as a draft in the TikTok app)
    tiktok_privacy_level: str = ""  # empty keeps the account default
    youtube_privacy: str = "public"  # public | unlisted | private
    youtube_notify: bool = True  # tell subscribers about each upload
    tiktok_direct: str = "draft"  # TikTok connected directly: draft (lands in the TikTok inbox) | private (only you see it) | public (needs TikTok's audit of your app)
    tiktok_comments: bool = True  # what a direct TikTok post allows, unless set on the clip
    tiktok_duet: bool = True
    tiktok_stitch: bool = True
    prefer_service: list[str] = field(default_factory=list)  # platforms sent through the posting service even when connected directly
    hold_for_review: bool = False  # plan and render, but schedule nothing until `approve`


DIRECTION = ("Chases that escalate, stunts, crashes, fights that turn, glitches, secrets and details people have not seen, "
             "and tricks that are useful. Nothing from the story.")


@dataclass
class Ai:
    """Claude, built in. It picks the moments in each video, checks and edits each clip, and writes the text.

    It only runs when Claude can be reached: with an Anthropic API key, or through Amazon
    Bedrock with an AWS profile on this computer. Without either, the rule-based finder
    and titles are used.
    """

    enabled: bool = True
    provider: str = "anthropic"  # anthropic (an API key) | login (a browser sign-in) | bedrock (an AWS profile on this computer)
    login_profile: str = ""  # login: the name of the sign-in on this computer
    account: str = ""  # which of the saved Claude accounts is in use (set by the app)
    accounts: list[dict[str, Any]] = field(default_factory=list)  # the saved accounts: id, name, kind and what reaches them; never a key
    model: str = "claude-opus-5-5"
    aws_profile: str = ""  # bedrock: the profile to sign in with; empty uses the default credentials
    aws_region: str = "us-east-1"
    fallback_model: str = "claude-opus-4-8"  # bedrock: used when the main model declines a request
    scout: bool = True  # Claude picks the moments in long videos, from frames, speech and loudness
    edit: bool = True  # Claude checks each clip, trims it, and writes its title, headline and call-outs
    scout_effort: str = "medium"  # low | medium | high | xhigh | max: how long it thinks about a whole video
    effort: str = "low"  # the same, for one clip
    direction: str = DIRECTION  # what the channel wants, in plain words; sent with every request
    frames: int = 16  # frames of a clip shown to the editor (they reach a little before and after it)
    max_frames: int = 100  # frames of a whole video shown to the scout
    margin: float = 15.0  # seconds before and after a clip that the editor may move the cut into
    callouts: bool = True  # short on-screen notes the editor may add where nothing is said


@dataclass
class Gates:
    min_words: int = 12
    min_words_whole: int = 4  # for short clips that are used whole
    min_speech_share: float = 0.25
    max_overlap: float = 0.3
    max_text_similarity: float = 0.6
    banned_terms: list[str] = field(
        default_factory=lambda: ["stake", "casino", "roobet", "gambling", "slots", "rainbet", "polymarket", "election"]
    )


@dataclass
class Search:
    """What a source added in the app (a search, or the address of a channel, a playlist or a video) takes. See settings.search_source."""

    title_any: list[str] = field(default_factory=lambda: ["no commentary", "no talking", "gameplay only", "raw gameplay"])  # the title must have one
    title_none: list[str] = field(default_factory=lambda: ["reaction", "reacts", "live", "stream", "podcast", "review", "trailer", "leak",
                                                           "walkthrough", "full game", "mission", "ending", "cutscene", "movie"])
    this_week: bool = True  # searches: only videos uploaded in the last week
    min_views: int = 200
    max_minutes: float = 240.0
    look_at: int = 40
    max_items: int = 1
    max_hours: float = 0.5
    newest: bool = False
    live_minutes: float = 0.0
    windows: int = 0
    window_minutes: float = 6.0


@dataclass
class Alerts:
    """Messages to the owner's phone. See clipper/alerts.py."""

    enabled: bool = False
    server: str = "https://ntfy.sh"  # the notification service; the topic it is sent to is kept with the secrets
    events: list[str] = field(default_factory=lambda: ["ready", "failed", "signin", "claim", "moment"])


@dataclass
class Phone:
    """Opening the app from a phone on the same home network. Off unless switched on. See clipper/ui.py."""

    enabled: bool = False


@dataclass
class Progress:
    """Follower counts typed in by hand, for platforms that do not let the app read them: {platform: number}."""

    followers: dict[str, Any] = field(default_factory=dict)
    earnings: bool = False  # also ask YouTube for the channel's earnings figure (needs a further permission at sign-in)


@dataclass
class Person:
    """Someone who is in the footage: a participant of the show. Set in the app (Settings, Participants)."""

    name: str = ""  # as it is written in titles and captions
    also: list[str] = field(default_factory=list)  # other names and spellings they go by: a nickname, a stage name
    instagram: str = ""  # their accounts, without the @; an empty one is simply not mentioned
    tiktok: str = ""
    facebook: str = ""
    hashtag: str = ""  # their own hashtag; left empty, it is made from the name


@dataclass
class Live:
    """The live watch: a stream that is on air around the clock is recorded without a break, every stretch
    of it is listened to, and what stands out is clipped as it happens. See clipper/live.py."""

    enabled: bool = False  # switched on and off in the app (Live)
    url: str = ""  # the channel's streams page, or one stream's own address
    title_any: list[str] = field(default_factory=list)  # the stream's title must contain one of these
    title_none: list[str] = field(default_factory=list)  # and none of these
    creator: str = ""  # who is credited; left empty, the channel's name
    permission: str = ""  # on what basis the stream may be clipped
    section: str = ""  # section the clips go to unless their content says otherwise
    quality: int = 720  # picture height recorded: 720 keeps a day of recording near 25 GB before it is cleared
    piece_seconds: int = 120  # the recorder writes the stream in pieces this long
    block_minutes: float = 10.0  # how much new footage is listened to at a time
    overlap_minutes: float = 2.0  # each stretch starts this far back in the one before, so a moment across the join is whole in one of them
    floor: int = 25  # a stretch scoring under this (0 to 100) is let go
    sure: int = 60  # a stretch scoring this or more is always looked at
    looks_per_day: int = 48  # about how many stretches a day go on to the clip maker (one request to Claude each, plus one per clip)
    clips_per_day: int = 10  # clips made from the stream in a day, big moments aside
    clips_per_block: int = 2  # clips taken from one stretch at most
    post_now: bool = True  # a big moment is posted straight away instead of at the next posting time
    post_now_score: int = 85  # Claude's score (0 to 100) from which a clip counts as a big moment
    now_per_day: int = 4  # posts sent straight away in a day, at most
    now_gap_minutes: int = 45  # and at least this far apart
    chat: bool = True  # follow the stream's chat: how fast it moves is the audience's reaction
    chat_lag: float = 8.0  # seconds the chat runs behind what it reacts to
    cue_words: list[str] = field(default_factory=list)  # words that mark a moment, besides the sections' cues
    fights: bool = True  # a stretch with the signs of a fight or an argument is always looked at, whatever the day's bar and limits
    fight_words: list[str] = field(default_factory=list)  # what people say in one ("pelea", "falta de respeto")
    announcements: bool = True  # the same for an announcement: each one is to be a clip
    announce_words: list[str] = field(default_factory=list)  # what opens or makes one ("atención", "queda eliminado")
    backlog_minutes: int = 60  # recorded footage waiting to be listened to beyond this is let go, oldest first
    renew_hours: float = 5.0  # the stream's address is asked for again this often; it stops working after some hours
    look_every: int = 120  # seconds between looks for the stream while none is on air


@dataclass
class Audience:
    """Reading and answering comments. Off unless switched on: it needs further permissions at sign-in. See clipper/audience.py."""

    enabled: bool = False
    credit_comment: bool = False  # after a clip goes out on YouTube, comment once with the credit to the source


@dataclass
class Money:
    """Money in and out. See clipper/money.py."""

    currency: str = "USD"
    monthly_costs: list[dict[str, Any]] = field(default_factory=list)  # e.g. {name = "Posting service", amount = 24, since = "2026-11"}


@dataclass
class Learn:
    """The channel's own results steer what is made next. See clipper/learn.py."""

    enabled: bool = True
    min_clips: int = 5  # clips with views a section needs before its results count


@dataclass
class Monetize:
    """What the platforms ask of a video before they pay for it, beyond its length. See clipper/monetize.py."""

    enabled: bool = True
    calm_open: float = 15.0  # seconds at the start of every version kept free of graphic violence (YouTube: 7 = no ads, 15 = limited ads)
    mute_profanity: bool = True  # strong language is silenced in the sound, as it is masked in the captions
    music: str = "note"  # note: say so on the clip | hold: a clip with music waits for you instead of posting by itself
    music_share: float = 0.5  # with "hold": the share of the clip with music from which it waits
    min_height: int = 720  # a source picture lower than this is reported as blurry
    strict: bool = True  # a platform whose rule a clip breaks is not sent that clip


def default_edits() -> dict[str, dict[str, float]]:
    """The cut each platform gets, in seconds; 0 means no limit. Why each number is what it is:

    tiktok     over a minute: TikTok's Creator Rewards Program only counts videos longer than one minute
    youtube    under a minute: YouTube blocks a Short of more than 60 seconds worldwide when a copyright owner claims
               something in it (music playing in the game, for one); a Short may otherwise run to 3 minutes
    facebook   90 seconds at most: that is where Page reels stop
    instagram  3 minutes at most: longer reels are not recommended to new viewers
    """
    return {"tiktok": {"min_len": 61, "max_len": 0}, "youtube": {"min_len": 0, "max_len": 59},
            "facebook": {"min_len": 0, "max_len": 90}, "instagram": {"min_len": 0, "max_len": 180}}


@dataclass
class Config:
    brand: Brand = field(default_factory=Brand)
    paths: Paths = field(default_factory=Paths)
    sources: list[Source] = field(default_factory=lambda: [Source(type="folder", path="inbox")])
    sections: list[Section] = field(default_factory=default_sections)
    rights: Rights = field(default_factory=Rights)
    filters: Filters = field(default_factory=Filters)
    housekeeping: Housekeeping = field(default_factory=Housekeeping)
    monetize: Monetize = field(default_factory=Monetize)
    money: Money = field(default_factory=Money)
    learn: Learn = field(default_factory=Learn)
    alerts: Alerts = field(default_factory=Alerts)
    phone: Phone = field(default_factory=Phone)
    progress: Progress = field(default_factory=Progress)
    audience: Audience = field(default_factory=Audience)
    live: Live = field(default_factory=Live)
    captures: list[str] = field(default_factory=list)  # folders your own gameplay is recorded to; set in the app
    search: Search = field(default_factory=Search)
    people: list[Person] = field(default_factory=list)  # who is in the footage, with their accounts; named in titles and captions
    edition: str = ""  # what the settings on this computer were made for (set by the app; see settings.migrate)
    launch: dict[str, Any] = field(default_factory=dict)  # steps of the go-live checklist ticked by hand
    pinned: str = ""  # the data folder this configuration was loaded for (set by load, not a setting)
    transcribe: Transcribe = field(default_factory=Transcribe)
    moments: Moments = field(default_factory=Moments)
    captions: Captions = field(default_factory=Captions)
    render: Render = field(default_factory=Render)
    campaign: Campaign = field(default_factory=Campaign)
    seo: Seo = field(default_factory=Seo)
    schedule: Schedule = field(default_factory=Schedule)
    publish: Publish = field(default_factory=Publish)
    ai: Ai = field(default_factory=Ai)
    accounts: dict[str, Any] = field(default_factory=dict)  # connected posting accounts, kept by the app
    edits: dict[str, Any] = field(default_factory=default_edits)  # the cut each platform gets: min_len and max_len in seconds
    gates: Gates = field(default_factory=Gates)
    root: Path = ROOT

    @property
    def review(self) -> Ai:
        """The earlier name of the `ai` settings."""
        return self.ai

    @property
    def data_root(self) -> Path:
        """Where the working directories live: $CLIPPER_DATA when set, otherwise the project folder.

        A separate data folder lets the code be replaced by a fresh download
        without losing the ledger, the clips or the inbox.
        """
        if self.pinned:
            return Path(self.pinned)
        return Path(os.environ["CLIPPER_DATA"]).expanduser() if os.environ.get("CLIPPER_DATA") else self.root

    def path(self, name: str) -> Path:
        """Absolute path of one of the working directories."""
        p = Path(getattr(self.paths, name))
        return p if p.is_absolute() else self.data_root / p

    def section(self, name: str) -> Section:
        """The named section, or the catch-all (the one called "moments", else the last)."""
        for sec in self.sections:
            if sec.name == name:
                return sec
        return next((sec for sec in self.sections if sec.name == "moments"), self.sections[-1])

    @property
    def models_dir(self) -> Path:
        if self.paths.models:
            return Path(self.paths.models).expanduser()
        return Path(os.environ.get("CLIPPER_MODELS", "~/.cache/clipper/models")).expanduser()

    @property
    def fonts_dir(self) -> Path:
        return ROOT / "assets" / "fonts"


class ConfigError(ValueError):
    pass


def _fill(cls: type, data: dict[str, Any], where: str) -> Any:
    hints = get_type_hints(cls)
    known = {f.name for f in fields(cls)}
    unknown = set(data) - known
    if unknown:
        raise ConfigError(f"unknown setting(s) in [{where}]: {', '.join(sorted(unknown))}")
    kwargs = {}
    for name, value in data.items():
        kind = hints[name]
        inner = get_args(kind)
        if is_dataclass(kind):
            kwargs[name] = _fill(kind, value, name)
        elif get_origin(kind) is list and inner and is_dataclass(inner[0]):
            kwargs[name] = [_fill(inner[0], v, name) for v in value]
        else:
            kwargs[name] = value
    return cls(**kwargs)


def load(path: str | Path | None = None, data_dir: str | Path | None = None) -> Config:
    """Read config.toml (or the given file); a missing file means all defaults.

    `data_dir` is the data folder to load it for (one channel's), instead of $CLIPPER_DATA. The configuration
    remembers its data folder, so it keeps pointing there whatever the environment says later.
    """
    path = Path(path) if path else ROOT / "config.toml"
    data: dict[str, Any] = {}
    if path.exists():
        # utf-8-sig: Windows editors (Notepad, PowerShell) put a byte-order mark at the start of the file.
        data = tomllib.loads(path.read_text(encoding="utf-8-sig"))
    from . import settings  # settings made in the app on this computer win over config.toml

    home = Path(data_dir).expanduser() if data_dir else Config().data_root
    # Settings saved on this computer for something else that was clipped before are let go of, once.
    data = settings.overlay(data, settings.migrate(home, str((data.get("brand") or {}).get("game", ""))))
    data.pop("pinned", None)
    data["edits"] = {**default_edits(), **{k: {**default_edits().get(k, {}), **v} for k, v in (data.get("edits") or {}).items() if isinstance(v, dict)}}
    if "review" in data:  # the earlier name of [ai]; frames meant something else there
        old = {k: v for k, v in data.pop("review").items() if k in ("enabled", "model", "effort")}
        data["ai"] = {**old, **data.get("ai", {})}
    cfg = _fill(Config, data, "config")
    if data_dir or os.environ.get("CLIPPER_DATA"):
        cfg.pinned = str(home)
    validate(cfg)
    return cfg


def validate(cfg: Config) -> None:
    if cfg.publish.mode not in ("dry_run", "live"):
        raise ConfigError("publish.mode must be dry_run or live")
    if any(not p.name.strip() for p in cfg.people):
        raise ConfigError("people: every entry needs a name")
    if cfg.brand.kind not in ("gameplay", "show"):
        raise ConfigError("brand.kind must be gameplay or show")
    if cfg.monetize.music not in ("note", "hold"):
        raise ConfigError("monetize.music must be note or hold")
    if not 0 <= cfg.monetize.calm_open <= 30:
        raise ConfigError("monetize.calm_open is seconds, 0 to 30")
    if cfg.publish.tiktok_direct not in ("draft", "private", "public"):
        raise ConfigError("publish.tiktok_direct must be draft, private or public")
    for name, rule in cfg.edits.items():
        low, high = rule.get("min_len", 0), rule.get("max_len", 0)
        if not all(isinstance(v, (int, float)) and not isinstance(v, bool) and v >= 0 for v in (low, high)) or (high and low > high):
            raise ConfigError(f"edits.{name}: min_len and max_len are seconds, 0 or more, and min_len cannot be above max_len")
    if cfg.publish.youtube_privacy not in ("public", "unlisted", "private"):
        raise ConfigError("publish.youtube_privacy must be public, unlisted or private")
    if cfg.render.layout not in ("blur", "crop", "stack"):
        raise ConfigError("render.layout must be blur, crop or stack")
    if cfg.render.layout == "stack" and len(cfg.render.facecam) != 4:
        raise ConfigError("render.layout = stack needs render.facecam = [x, y, w, h]")
    if cfg.captions.mode not in ("highlight", "sweep"):
        raise ConfigError("captions.mode must be highlight or sweep")
    if not 5 <= cfg.moments.min_len <= cfg.moments.max_len:
        raise ConfigError("moments: need 5 <= min_len <= max_len")
    for slot in cfg.schedule.slots:
        hh, _, mm = slot.partition(":")
        if not (hh.isdigit() and mm.isdigit() and 0 <= int(hh) < 24 and 0 <= int(mm) < 60):
            raise ConfigError(f"schedule.slots: {slot!r} is not HH:MM")
    if not 0 <= cfg.campaign.fee < 1:
        raise ConfigError("campaign.fee must be a share between 0 and 1 (0.10 = 10%)")
    if cfg.publish.mode == "live" and cfg.campaign.paid and not cfg.campaign.name:
        raise ConfigError("campaign.paid is true but campaign.name is empty: name the campaign you joined before going live")
    for s in cfg.sources:
        if s.type not in ("folder", "urls", "ytdlp"):
            raise ConfigError(f"sources: unknown type {s.type!r}")
        if s.type == "ytdlp" and not s.url:
            raise ConfigError("sources: a ytdlp source needs `url`")
    efforts = ("low", "medium", "high", "xhigh", "max")
    if cfg.ai.effort not in efforts or cfg.ai.scout_effort not in efforts:
        raise ConfigError(f"ai.effort and ai.scout_effort must be one of: {', '.join(efforts)}")
    if cfg.ai.provider not in ("anthropic", "login", "bedrock"):
        raise ConfigError("ai.provider must be anthropic, login or bedrock")
    if not 4 <= cfg.ai.frames <= 25:
        raise ConfigError("ai.frames must be between 4 and 25")
    if not 20 <= cfg.ai.max_frames <= 300:
        raise ConfigError("ai.max_frames must be between 20 and 300")
    if not 0 <= cfg.ai.margin <= 60:
        raise ConfigError("ai.margin must be between 0 and 60 seconds")
    if len(cfg.ai.direction) > 600:
        raise ConfigError("ai.direction must be 600 characters or fewer")
    if not cfg.sections:
        raise ConfigError("at least one [[sections]] entry is needed")
    names = [sec.name for sec in cfg.sections]
    if len(set(names)) != len(names):
        raise ConfigError("sections: names must be unique")
    for src in cfg.sources:
        if src.section and src.section not in names:
            raise ConfigError(f"sources: unknown section {src.section!r}")
