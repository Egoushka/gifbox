# gifbox

Type what you mean, get the GIF or picture on your clipboard. gifbox searches every source you configure, ranks results by
what you picked before, rewrites your phrase when the first try misses, captions and edits the result, keeps a personal
library and collections, and generates an image when nothing fits. It keeps a history with a reason for every step, so
you can search it, reuse it and see which phrasings worked.

It is a command line tool and a desktop app (hotkey, search box, grid) on one Rust engine. MIT licensed. No account, no
telemetry, no hosted service.

## What you get

- **One summon, one line, Enter.** The top hit is fetched and the file itself (not a link) lands on the clipboard.
  The window stays open so you can pick again; `Esc` hides it. Digits pick the n-th result.
- **Sources are files.** Giphy, Tenor, Openverse pictures and a folder on your disk ship as examples. Openverse returns
  still pictures without a key. A new source is a TOML file with a URL, query parameters and the paths to the fields in
  the response. No code, no release.
- **Taste from history.** Picks raise the words in a GIF's title and tags, skips lower them. Weights come from how rare
  each action is in your own history. Old events fade with a half-life of half your history's span. Nothing is hard-coded
  about you.
- **Other ways to say it.** `gifbox ideas "facepalm"` returns variants. An AI helper writes them when you configure one;
  without it, they come from your taste and the words that co-occur in what you picked.
- **Phrasing experiments.** Each variant is an experiment with an id. Picking a GIF from a variant credits it, and
  `gifbox lab` shows searched against picked per phrasing. The desktop app puts those past phrasings in Remix.
- **Edits and memes.** Caption (outlined, auto-fit), speed, reverse, boomerang, resize, rotate, flip, brightness,
  contrast, saturation and trim on GIFs and still pictures. Still pictures save as PNG; GIFs keep frame delays. Six meme
  templates ship as files.
- **A library that is yours.** Favourites, things you made and collections live in one place. Search by title, tag or
  collection, copy, edit or export a copy to Downloads.
- **Remix from what you kept.** Pick a saved or made item, choose a twist such as a caption, mirror or colour pop, and
  the result lands in your library.
- **Generation.** A generator file describes one submit call, an optional poll and the result (URL, base64 or raw bytes).
  Pollinations (free) and the OpenAI image API ship as examples.
- **Spend you can read.** Every paid call lands in a ledger with units and cost. A GIF is downloaded once; the cache is
  addressed by content hash.
- **Never nags.** No notifications, streaks or badges. Setup and skipped-source notices can be hidden forever and
  brought back from Settings. Taste, phrasing stats and spend are views you open.

## Start

```sh
cargo install --git https://github.com/Egoushka/gifbox gifbox

export GIPHY_API_KEY=...        # free key from developers.giphy.com
gifbox doctor                    # which sources are ready, which variable each missing one needs
gifbox search "facepalm" --copy  # copies the top hit
gifbox ideas "facepalm" --search # try other phrasings; pick one with: gifbox pick ID --via VARIANT --copy
gifbox history --find facepalm  # find a past step; use it again with `pick`, or undo the newest with `gifbox undo`
```

`doctor` exits 1 when a definition file is malformed and names the file and the field. A source without its variable is
skipped, and `doctor` prints the variable's name, never its value.

On macOS and Windows, apps launched from Finder or Start inherit no shell variables. Put `NAME=value` lines in an
`env` file inside the config directory (`~/Library/Application Support/gifbox/env` on macOS, `%APPDATA%\gifbox\env` on
Windows, `~/.config/gifbox/env` on Linux); set `GIFBOX_HOME` or use Settings in the app to write it. Existing process
environment variables win over the file. Quotes around a value are optional, `#` starts a comment line, and an optional
`export ` prefix is accepted.

Video results convert to GIF when `ffmpeg` is on your PATH. The clipboard uses `osascript` on macOS, PowerShell on
Windows, `wl-copy` or `xclip` on Linux; without one, `pick` still prints the cached file's path.

## Desktop app

Every push to `main` builds installers in GitHub Actions and updates the
[latest release](https://github.com/Egoushka/gifbox/releases/latest) with a universal macOS disk image for Apple Silicon
and Intel plus Windows `.exe` and `.msi` installers. `v*` tags publish a versioned release as well.

Press `Cmd+Shift+G` on macOS or `Ctrl+Shift+G` on Windows (`GIFBOX_HOTKEY` changes it), type, press Enter: the GIF or
picture lands on the clipboard and the window stays open so you can pick another. `Esc` hides it; the hotkey or the dock
icon brings it back. `Cmd+K` or `Ctrl+K` opens a command palette for jumping to any screen or quick action. The top bar
shows setup health; Settings manages keys in masked fields, clears stored keys, creates the local GIF folder, reloads
the hotkey, and opens the definition folders. On macOS the red close button hides the window (`Cmd+Q` quits); on Windows
it quits.

The desktop app calls itself Memebox. Search covers GIFs and still pictures, with filters for each type. Library keeps
favourites, made items and collections, and can copy, edit or export a copy to Downloads. Remix turns kept items into new
memes from library sources and past phrasing stats. Editor adds rotate, flip, brightness, contrast, saturation and trim
alongside captions, speed, size and templates. Setup and management live inside the app: the top bar shows a
setup-health pill, the landing screen offers recent searches and quick actions, and Settings has a readiness checklist
plus grouped fields for GIF sources, the local GIF folder, AI helpers, image generation and the global hotkey. Keys stay
masked and write-only, stored keys can be cleared, the local GIF folder can be created in one click, and hotkey changes
apply as soon as they are saved. Setup and skipped-source notices hide forever and restore from Settings. No config
files need editing by hand.

Build from source on either system:

```sh
cd app/ui
npm ci
npm run tauri build
```

Installers land under `app/ui/src-tauri/target/release/bundle` (`dmg` on macOS, `nsis` and `msi` on Windows). Builds
are unsigned unless Apple signing secrets are set in the repository. On first launch allow the app in System Settings >
Privacy & Security > Open Anyway on macOS, or More info > Run anyway on the Windows SmartScreen prompt.

## Add a source

Drop a file in `providers.d/` inside your config directory (`~/.config/gifbox` on Linux, `~/Library/Application
Support/gifbox` on macOS, `%APPDATA%\gifbox` on Windows; set `GIFBOX_HOME` to move both config and data). A file with the
same `id` as a built-in replaces it.

```toml
id = "klipy"
kind = "http"
page_size = 12

[search]
url = "https://api.example.com/v1/gifs"
results = "data.items"
[search.query]
key = "${KLIPY_API_KEY}"
q = "{query}"
limit = "{limit}"
[search.fields]
id = "id"
url = "files.gif.url"
preview = "files.tiny.url"
title = "title"
width = "files.gif.width"
height = "files.gif.height"
```

Variables: `{query}`, `{limit}`, `{prompt}`, `{job}`, and `${ENV}` or `${ENV:-fallback}`. Response paths are dotted
(`data.0.url`); `a|b` tries `a`, then `b`. AI helpers (`ai.d/`), generators (`generators.d/`) and meme templates
(`templates.d/`) follow the same shape; the built-in files in this repo are the reference.

## Commands

| Command | Does |
|---|---|
| `search`, `fresh`, `surprise` | Query sources, show what is new, draw a taste-weighted random pick |
| `pick`, `skip`, `fav` | Fetch and record a choice; each takes a `--reason` that goes to history |
| `ideas` | Other phrasings, each one an experiment |
| `edit`, `meme` | Caption, speed, reverse, boomerang, resize; meme from a template |
| `gen` | Run a generator; `--enhance` lets an AI helper rewrite the prompt first |
| `history`, `undo`, `taste`, `lab`, `spend` | What happened (find or filter it), undo the newest step, what it learned, which phrasing won, what it cost |
| `doctor`, `providers`, `templates` | Validate and list definition files |

Add `--json` to any command for machine-readable output.

## Layout

```
crates/gifbox-core   engine: definitions, HTTP, store, taste, search, ideas, edit, generate, clipboard
crates/gifbox-cli    the `gifbox` binary
app/                 Tauri 2 shell and Angular UI
providers.d ai.d generators.d templates.d   built-in definitions, embedded in the binary
docs/specs           the spec and its acceptance checks
```

## Develop

```sh
cargo test      # engine tests run against a local mock server; no network, no keys
cargo clippy --all-targets
```

The spec in `docs/specs/` lists the acceptance checks (A1 to A13) and which test covers each. See
[CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## Licence

MIT. See [LICENSE](LICENSE). Giphy, Tenor and every other service you connect have their own terms; gifbox sends them
only the query and the key you set.
