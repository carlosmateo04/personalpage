# Running the clipper on your own computer

YouTube refuses video downloads from cloud machines, so the daily run has to
happen on a home internet connection. Everything else is the same.

It is tested on Linux and on Windows. macOS should behave like Linux but has not been run.

## What the computer needs

On Windows the one-line installer below brings everything itself. Otherwise:

- Python 3.11 or newer
- ffmpeg (macOS: `brew install ffmpeg`; Windows: `winget install ffmpeg`; Linux: `apt-get install -y ffmpeg`)
- Deno 2.3 or newer, or Node 22 or newer: the YouTube downloader needs a JavaScript runtime
  (macOS: `brew install deno`; Windows: `winget install DenoLand.Deno`; Linux: `curl -fsSL https://deno.land/install.sh | sh`)
- git, and about 2 GB of free disk space

## Windows: one line

Paste this into PowerShell:

```bash
irm https://raw.githubusercontent.com/carlosmateo04/personalpage/refs/heads/claude/quirky-ramanujan-pk7f77/clipper/install.ps1 | iex
```

It needs no administrator rights and no other software. It puts everything in
one folder, `clipper-run` in your user profile (Python, ffmpeg, the JavaScript
runtime, the clipper, the speech model), adds a **Clipper** shortcut to your
desktop, and opens the app in your browser.

In the app:

- **Live** is where the show is clipped from. Switch the live watch on and it records
  La Casa de Alofoke 3's stream without a break while the computer is on, listens to every
  ten minutes of it, and makes clips of what stands out. The tab shows what it is recording,
  what it heard in each stretch and what became of it. It keeps going with this window closed;
  the computer has to stay on and awake (Windows: Settings, System, Power, "never" for sleep).
- **Settings, Participants** is the list of who is in the show, with their Instagram, TikTok and
  Facebook accounts. Check the names against the show and type the accounts in: the caption of a
  clip mentions the people in it, and only accounts filled in here are mentioned.
- **Make clips now** takes the most replayed stretches of the channel's finished streams and
  uploads about the show, and cuts the clips. Progress shows at the top and under Activity.
- **Clips** shows each finished clip with a player. Edit its title and caption,
  then post it now, send it to the next free posting time, or drop it.
- **Accounts** sets up Claude (sign in with a Claude Console account, an API
  key, or Amazon Bedrock; several accounts can be saved, and the one in use is
  switched there or from the "Claude" chip at the top), connects
  YouTube, TikTok, Facebook and Instagram each with its own sign-in, optionally
  the posting service, and switches the daily run on or off. What each platform
  allows and the steps are in [ACCOUNTS.md](ACCOUNTS.md).
- **Business** shows the way to going live, progress to being paid, money in
  and out, what works, the campaign desk, rights and comments. See
  [ACCOUNTS.md](ACCOUNTS.md), "Running it as a business".
- With Claude set up, it picks the moments in each video, checks every clip,
  moves the cut to where the action starts and writes the title, headline and
  notes. "Edit again with Claude" on a clip takes an instruction in your own
  words. Without Claude, Clipper uses its loudness finder and simpler titles.
- Each clip shows where it stands on every platform (waiting, scheduled,
  posted, draft, failed) with links and views, and "Try again" or "Take back"
  where that applies.
- **Activity** shows the current run and the last report, and has **Check
  everything**: it tries each part on this computer (finding videos,
  downloading, cutting and captions, Claude, the posting accounts) and shows which work. Use it after installing and after adding a
  key.
- **Settings** holds clip length, posting times, searches and the rest. What
  you change there is kept in `clipper-run\data\settings.json` and survives
  updates.

Afterwards:

- Open the app with the desktop shortcut. Leave its small window open while you
  use it; closing that window quits Clipper.
- Pasting the install line again updates the clipper and keeps your data.
- Deleting the `clipper-run` folder (and the shortcut) removes everything.
- `run.cmd` in `clipper-run` makes clips without the app.

The installer and the clipper's tests run on a Windows machine on every change
(`.github/workflows/clipper-windows-test.yml`), using generated footage.

## One-time setup on macOS or Linux

```bash
git clone https://github.com/carlosmateo04/personalpage.git
```

```bash
cd personalpage && git checkout claude/quirky-ramanujan-pk7f77 && cd clipper
```

```bash
python3 -m venv .venv && source .venv/bin/activate
```

Install the packages and download the speech model (about 490 MB):

```bash
python -m clipper setup --install
```

Check that everything is in place:

```bash
python -m clipper doctor
```

## The daily run

With the virtual environment active, from the `clipper` folder:

```bash
python -m clipper status
```

```bash
python -m clipper plan
```

With a Claude API key saved, let it check the plan and write the titles:

```bash
python -m clipper review
```

(Without a key, review `out/<newest run>/plan.json` yourself; see below.) Then:

```bash
python -m clipper execute
```

`python -m clipper run` does all three in one go.

While `publish.mode = "dry_run"` in `config.toml` nothing is posted. The finished
clips are in `out/<run>/`: each `.mp4` has a `.txt` next to it with the title,
caption and hashtags for TikTok, Instagram, Facebook and YouTube, ready to paste.

## Claude

Claude is built into the app: it picks the moments in each recording and
checks and edits every clip. Set it up once under Accounts (sign in, or paste
an API key); nothing else has to be run for it.
