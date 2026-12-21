//! A1: doctor exits 0 on the built-in set and 1, naming file and field, on a malformed definition.

use std::process::Command;

fn doctor(home: &std::path::Path) -> (i32, String) {
    let out = Command::new(env!("CARGO_BIN_EXE_gifbox"))
        .arg("doctor")
        .env("GIFBOX_HOME", home)
        .output()
        .unwrap();
    (
        out.status.code().unwrap(),
        String::from_utf8_lossy(&out.stdout).to_string(),
    )
}

#[test]
fn a1_builtin_set_passes() {
    let t = tempfile::tempdir().unwrap();
    let (code, out) = doctor(t.path());
    assert_eq!(code, 0, "{out}");
    assert!(!out.contains("ERROR"));
}

#[test]
fn a1_malformed_definition_fails_and_names_file_and_field() {
    let t = tempfile::tempdir().unwrap();
    let d = t.path().join("config/providers.d");
    std::fs::create_dir_all(&d).unwrap();
    std::fs::write(
        d.join("broken.toml"),
        "id = \"broken\"\nkind = \"http\"\n[search]\nurl = \"http://x\"\n",
    )
    .unwrap();
    let (code, out) = doctor(t.path());
    assert_eq!(code, 1, "{out}");
    assert!(out.contains("broken.toml"), "{out}");
    assert!(out.contains("results") || out.contains("fields"), "{out}");
}

#[test]
fn doctor_never_prints_a_secret_value() {
    let t = tempfile::tempdir().unwrap();
    let cfg = t.path().join("config");
    std::fs::create_dir_all(&cfg).unwrap();
    std::fs::write(
        cfg.join("env"),
        "GIPHY_API_KEY=sekrit-env-file-456\nTENOR_API_KEY=\"sekrit-tenor-789\"\n",
    )
    .unwrap();
    let out = Command::new(env!("CARGO_BIN_EXE_gifbox"))
        .arg("doctor")
        .env("GIFBOX_HOME", t.path())
        .env_remove("GIPHY_API_KEY")
        .env_remove("TENOR_API_KEY")
        .env("OPENAI_API_KEY", "sekrit-value-123")
        .output()
        .unwrap();
    let s =
        String::from_utf8_lossy(&out.stdout).to_string() + &String::from_utf8_lossy(&out.stderr);
    assert!(!s.contains("sekrit-value-123"));
    assert!(!s.contains("sekrit-env-file-456"));
    assert!(!s.contains("sekrit-tenor-789"));
    assert!(s.contains("provider giphy: ready"), "{s}");
    assert!(s.contains("provider tenor: ready"), "{s}");
}
