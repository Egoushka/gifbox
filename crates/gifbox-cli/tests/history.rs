//! History can be searched and the newest step undone from the command line.

use std::process::Command;

fn run(home: &std::path::Path, args: &[&str]) -> (i32, String, String) {
    let out = Command::new(env!("CARGO_BIN_EXE_gifbox"))
        .args(args)
        .env("GIFBOX_HOME", home)
        .output()
        .unwrap();
    (
        out.status.code().unwrap(),
        String::from_utf8_lossy(&out.stdout).to_string(),
        String::from_utf8_lossy(&out.stderr).to_string(),
    )
}

#[test]
fn find_and_undo_work_from_the_cli() {
    let t = tempfile::tempdir().unwrap();
    let folder = t.path().join("gifs");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("cat-fail.gif"), b"GIF89a").unwrap();
    let defs = t.path().join("config/providers.d");
    std::fs::create_dir_all(&defs).unwrap();
    std::fs::write(
        defs.join("mine.toml"),
        format!(
            "id = \"mine\"\nkind = \"folder\"\npath = '{}'\n",
            folder.display()
        ),
    )
    .unwrap();

    let (code, out, err) = run(t.path(), &["search", "cat", "--json"]);
    assert_eq!(code, 0, "{err}");
    let v: serde_json::Value = serde_json::from_str(&out).unwrap();
    let id = v["hits"][0]["id"].as_str().unwrap().to_string();

    let (code, _, err) = run(t.path(), &["pick", &id, "--json"]);
    assert_eq!(code, 0, "{err}");

    let (code, out, err) = run(t.path(), &["history", "--find", "cat", "--json"]);
    assert_eq!(code, 0, "{err}");
    let ev: serde_json::Value = serde_json::from_str(&out).unwrap();
    assert!(ev
        .as_array()
        .unwrap()
        .iter()
        .any(|e| e["kind"] == "pick" && e["reason"] == "picked from results"));

    let (code, out, err) = run(t.path(), &["history", "--find", "zzz-no-match", "--json"]);
    assert_eq!(code, 0, "{err}");
    assert_eq!(out.trim(), "[]");

    let (code, out, err) = run(t.path(), &["undo", "--json"]);
    assert_eq!(code, 0, "{err}");
    let undone: serde_json::Value = serde_json::from_str(&out).unwrap();
    assert_eq!(undone["kind"], "pick");

    let (code, out, err) = run(t.path(), &["history", "--json"]);
    assert_eq!(code, 0, "{err}");
    let ev: serde_json::Value = serde_json::from_str(&out).unwrap();
    assert_eq!(ev[0]["kind"], "undo");
    assert!(!ev.as_array().unwrap().iter().any(|e| e["kind"] == "pick"));
}
