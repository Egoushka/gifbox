# gifbox app

A desktop window over the same engine the `gifbox` CLI uses: a Tauri 2 shell (`ui/src-tauri/`) around an Angular UI (`ui/`).
Press the global hotkey (default `Ctrl/Cmd+Shift+G`, change it with `GIFBOX_HOTKEY`), type, press Enter: the best match is on
your clipboard and the window hides. `Alt+1` to `Alt+9` picks another hit, `Esc` hides the window. `Ctrl/Cmd+K` opens
the command palette. Navigation sits in a top bar rather than a side rail. The Search landing lists recent searches,
quick actions, and a setup banner until the install is ready. On macOS the red close button hides the window and the dock
icon brings it back; on Windows the close button quits.

Settings is the setup hub: it shows readiness checks with fix links, masked write-only fields for every source, AI,
folder and hotkey variable, clear buttons for stored keys, a one-click local GIF folder creator, hotkey reload, the
installed provider/AI/generator/template catalog, and buttons to open the definition folders. Values live in
`<config>/env` (0600) and are never shown again after saving; process environment variables still win.

Windows installers (`.exe`, `.msi`) and a universal macOS disk image (Apple Silicon and Intel) are built on every push
to `main` by `.github/workflows/release.yml` and published to the rolling `latest` release automatically; `v*` tags make a
versioned release too. Apple signing and notarization run when these repository secrets are set: `APPLE_CERTIFICATE`,
`APPLE_CERTIFICATE_PASSWORD`, `APPLE_SIGNING_IDENTITY`, `APPLE_ID`, `APPLE_PASSWORD`, `APPLE_TEAM_ID`.

## Try the UI in a browser

The UI talks to a `Bridge`. Inside the desktop shell that is the Rust engine; in a plain browser it is an in-memory fake
with demo GIFs, so you can see and change every screen without building any Rust.

```sh
cd app/ui
npm ci
npm run dev        # http://localhost:4200, add ?empty to see the first-run states
npm test           # bridge and component tests
npm run build && npm run e2e   # rendered check in Chromium, screenshots in e2e-screenshots/
```

## Build the desktop app

Needs Rust and the Tauri platform packages (on Linux: webkit2gtk 4.1, libsoup 3, and a C toolchain; see
https://v2.tauri.app/start/prerequisites/). Run the Tauri CLI from `app/ui`, which also builds the UI:

```sh
cd app/ui
npm ci
npm run tauri build    # installers under src-tauri/target/release/bundle
npm run tauri dev      # window with live reload
```

On macOS add `-- --target universal-apple-darwin --bundles app,dmg` with both Rust Darwin targets installed for a
universal disk image; on Windows the default build makes the NSIS `.exe` and WiX `.msi` installers.

`src-tauri` is outside the cargo workspace, so `cargo test` at the repo root does not need webkit. Its engine calls live in
`src-tauri/src/views.rs` (no Tauri types, tested on their own); `main.rs` is the thin Tauri layer.

Provider, AI, generator and template definitions are files in `providers.d/`, `ai.d/`, `generators.d/` and `templates.d/`
under the config folder. Settings shows each path and opens the folder.
