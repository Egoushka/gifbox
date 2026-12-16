# Contributing

Open an issue or a pull request. One change per pull request.

## Rules that decide most reviews

1. **A new source, AI helper, generator or template is a file, not code.** If your change needs Rust to add one more
   provider, extend the definition format instead, so the next provider needs no code either.
2. **No fixed limits or thresholds that judge the user.** Page sizes live in definition files. Taste weights, half-life
   and wait times derive from history or measured latency at run time.
3. **Every state change is an event with a reason.** `Store::record` refuses an empty reason.
4. **Secrets are variable names.** Definition files hold `${NAME}`. Errors and `doctor` print the name, never the value.
5. **Nothing nags.** No notifications, streaks, badges or blocking prompts.

## Checks

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

Tests that touch the network use the local mock server in `crates/gifbox-core/tests/engine.rs`. Do not add a test that
needs a real key.
