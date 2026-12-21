# gifbox

Rust workspace (`gifbox-core` engine, `gifbox` CLI) plus `app/` (Tauri 2 shell, Angular UI). MIT. Spec:
`docs/specs/2026-12-16-gifbox-v0.1.md` (acceptance checks A1 to A13).

- Sources, AI helpers, generators and meme templates are TOML under `providers.d ai.d generators.d templates.d`, embedded
  by `include_str!` in `crates/gifbox-core/src/defs.rs`. A new built-in needs its name added to that list.
- No constants that judge the user: taste weights, half-life and poll waits derive at run time.
- Every `Store::record` needs a reason. Secrets appear only as `${ENV}` names.
- `app/ui/src-tauri` is excluded from the cargo workspace (webkit is not on the devbox); CI builds it on three systems.
- Before a push: `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test`.
- `cargo` is at `$HOME/.cargo/bin`; export it in a fresh shell.
- README prose follows `skills/stop-slop` (no em dashes, no adverbs, mechanism first).
