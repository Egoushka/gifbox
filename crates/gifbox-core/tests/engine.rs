#![allow(clippy::chunks_exact_to_as_chunks)]
//! A2, A3, A4, A7, A8, A9, A10: the engine against a local mock server, with definitions as files.

use base64::Engine as _;
use gifbox_core::edit::Op;
use gifbox_core::store::MediaKind;
use gifbox_core::{Dirs, Engine, SearchOpts};
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

fn gif_bytes(n: usize) -> Vec<u8> {
    let mut out = Vec::new();
    {
        let mut enc = gif::Encoder::new(&mut out, 32, 24, &[]).unwrap();
        enc.set_repeat(gif::Repeat::Infinite).unwrap();
        for i in 0..n {
            let mut px = vec![0u8; 32 * 24 * 4];
            for p in px.chunks_exact_mut(4) {
                p.copy_from_slice(&[(i * 70) as u8, 90, 200, 255]);
            }
            let mut f = gif::Frame::from_rgba_speed(32, 24, &mut px, 10);
            f.delay = 10;
            enc.write_frame(&f).unwrap();
        }
    }
    out
}

struct Mock {
    port: u16,
    hits: Arc<Mutex<HashMap<String, usize>>>,
}

impl Mock {
    fn start() -> Mock {
        let server = tiny_http::Server::http("127.0.0.1:0").unwrap();
        let port = server.server_addr().to_ip().unwrap().port();
        let hits: Arc<Mutex<HashMap<String, usize>>> = Default::default();
        let h2 = hits.clone();
        std::thread::spawn(move || {
            for req in server.incoming_requests() {
                let path = req.url().split('?').next().unwrap().to_string();
                *h2.lock().unwrap().entry(path.clone()).or_default() += 1;
                let json = |s: String| {
                    tiny_http::Response::from_string(s).with_header(
                        "Content-Type: application/json"
                            .parse::<tiny_http::Header>()
                            .unwrap(),
                    )
                };
                let _ = match path.as_str() {
                    "/search" => {
                        let d = format!(
                            r#"{{"data":[
                              {{"id":"cat","url":"http://127.0.0.1:{port}/gif/cat.gif","title":"cat facepalm","w":"32","h":"24","tags":["cat","facepalm"]}},
                              {{"id":"dog","url":"http://127.0.0.1:{port}/gif/dog.gif","title":"dog dance","w":32,"h":24,"tags":["dog","dance"]}}]}}"#
                        );
                        req.respond(json(d))
                    }
                    p if p.starts_with("/gif/") => {
                        req.respond(tiny_http::Response::from_data(gif_bytes(3)))
                    }
                    "/gen" => req.respond(json(r#"{"job":"j1"}"#.into())),
                    "/ai/fail" => req.respond(
                        tiny_http::Response::from_string(r#"{"error":"no credit"}"#)
                            .with_status_code(500),
                    ),
                    "/ai/ok" => req.respond(json(
                        r#"{"choices":[{"message":{"content":"1. happy cat\n2. cat party"}}]}"#
                            .into(),
                    )),
                    "/gen/j1" => {
                        let b = base64::engine::general_purpose::STANDARD.encode(gif_bytes(2));
                        req.respond(json(format!(r#"{{"status":"done","b64":"{b}"}}"#)))
                    }
                    _ => {
                        req.respond(tiny_http::Response::from_string("nope").with_status_code(404))
                    }
                };
            }
        });
        Mock { port, hits }
    }
    fn count(&self, path: &str) -> usize {
        *self.hits.lock().unwrap().get(path).unwrap_or(&0)
    }
}

fn provider_file(port: u16, extra: &str) -> String {
    format!(
        r#"id = "mock"
kind = "http"
page_size = 5
[search]
url = "http://127.0.0.1:{port}/search"
results = "data"
[search.query]
q = "{{query}}"
limit = "{{limit}}"
{extra}
[search.fields]
id = "id"
url = "url"
title = "title"
width = "w"
height = "h"
tags = "tags"
"#
    )
}

fn engine_with(files: &[(&str, &str, String)]) -> (Engine, tempfile::TempDir) {
    let tmp = tempfile::tempdir().unwrap();
    let dirs = Dirs::at(tmp.path());
    for (dir, name, text) in files {
        let d = dirs.config.join(dir);
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join(name), text).unwrap();
    }
    // Keep tests offline and deterministic: the live picture source stays off unless a test opts in.
    if !files
        .iter()
        .any(|(dir, name, _)| *dir == "providers.d" && *name == "openverse.toml")
    {
        let d = dirs.config.join("providers.d");
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("openverse.toml"), "id = \"openverse\"\nenabled = false\nkind = \"http\"\npage_size = 1\n[search]\nurl = \"http://127.0.0.1:9/\"\nresults = \"results\"\n[search.fields]\nid = \"id\"\nurl = \"url\"\n").unwrap();
    }
    (Engine::open(dirs).unwrap(), tmp)
}

fn mock_engine() -> (Engine, tempfile::TempDir, Mock) {
    let m = Mock::start();
    let (e, t) = engine_with(&[("providers.d", "mock.toml", provider_file(m.port, ""))]);
    assert!(e.issues.is_empty(), "{:?}", e.issues);
    (e, t, m)
}

#[test]
fn a2_provider_file_gives_normalised_hits() {
    let (e, _t, m) = mock_engine();
    let out = e.search("facepalm", &SearchOpts::default()).unwrap();
    assert_eq!(out.hits.len(), 2);
    let cat = &out.hits[0].gif;
    assert_eq!(
        (cat.width, cat.height),
        (32, 24),
        "string and number dims both normalise"
    );
    assert_eq!(cat.tags, vec!["cat", "facepalm"]);
    assert_eq!(cat.title, "cat facepalm");
    assert_eq!(cat.source, "mock");
    assert_eq!(m.count("/search"), 1);
}

#[test]
fn a3_missing_env_skips_and_names_only_the_variable() {
    let m = Mock::start();
    let extra = "key = \"${GIFBOX_TEST_NO_SUCH_KEY_7731}\"";
    let (e, _t) = engine_with(&[("providers.d", "mock.toml", provider_file(m.port, extra))]);
    let out = e.search("x", &SearchOpts::default()).unwrap();
    let s = out
        .skipped
        .iter()
        .find(|s| s.provider == "mock")
        .expect("mock skipped");
    assert!(
        s.reason.contains("GIFBOX_TEST_NO_SUCH_KEY_7731"),
        "{}",
        s.reason
    );
    assert_eq!(m.count("/search"), 0, "no call is made without the key");
    let d = e.doctor();
    assert!(d
        .iter()
        .any(|c| c.what == "provider mock" && c.msg.contains("GIFBOX_TEST_NO_SUCH_KEY_7731")));
}

#[test]
fn env_file_supplies_keys_for_providers_and_doctor() {
    let m = Mock::start();
    let extra = "key = \"${GIFBOX_TEST_ENV_FILE_KEY_4821}\"";
    let tmp = tempfile::tempdir().unwrap();
    let dirs = Dirs::at(tmp.path());
    std::fs::create_dir_all(dirs.config.join("providers.d")).unwrap();
    std::fs::write(
        dirs.config.join("providers.d/mock.toml"),
        provider_file(m.port, extra),
    )
    .unwrap();
    std::fs::write(
        dirs.config.join("providers.d/openverse.toml"),
        "id = \"openverse\"\nenabled = false\nkind = \"http\"\npage_size = 1\n[search]\nurl = \"http://127.0.0.1:9/\"\nresults = \"results\"\n[search.fields]\nid = \"id\"\nurl = \"url\"\n",
    )
    .unwrap();
    std::fs::write(
        dirs.config.join("env"),
        "GIFBOX_TEST_ENV_FILE_KEY_4821=\"file-secret-value\"\n",
    )
    .unwrap();
    let e = Engine::open(dirs).unwrap();
    assert!(e.env.issues().is_empty());
    let out = e.search("x", &SearchOpts::default()).unwrap();
    assert_eq!(out.hits.len(), 2);
    assert_eq!(m.count("/search"), 1);
    let d = e.doctor();
    assert!(d
        .iter()
        .any(|c| c.what == "provider mock" && c.msg.contains("ready")));
    assert!(!format!("{:?}", e.doctor()).contains("file-secret-value"));
}

#[test]
fn a4_pick_lifts_that_kind_and_no_history_keeps_provider_order() {
    let (e, _t, _m) = mock_engine();
    let first = e.search("anything", &SearchOpts::default()).unwrap();
    assert_eq!(
        first
            .hits
            .iter()
            .map(|h| h.gif.title.as_str())
            .collect::<Vec<_>>(),
        ["cat facepalm", "dog dance"]
    );
    assert!(
        first.hits.iter().all(|h| h.score == 0.0),
        "no history, no taste"
    );
    let dog = first.hits[1].gif.id.clone();
    e.pick(&dog, "wanted the dancing one", None).unwrap();
    let second = e.search("anything", &SearchOpts::default()).unwrap();
    assert_eq!(second.hits[0].gif.id, dog);
    assert!(second.hits[0].score > second.hits[1].score);
}

#[test]
fn a7_generator_submit_poll_base64_caches_records_and_ledgers() {
    let m = Mock::start();
    let gen = format!(
        r#"id = "mock-gen"
free = false
cost_per_call = 0.01
job = "job"
[submit]
method = "POST"
url = "http://127.0.0.1:{p}/gen"
body = '{{"p":{{prompt}}}}'
[poll]
url = "http://127.0.0.1:{p}/gen/{{job}}"
status = "status"
done = "done"
[result]
b64 = "b64"
"#,
        p = m.port
    );
    let (e, _t) = engine_with(&[("generators.d", "mock-gen.toml", gen)]);
    assert!(e.issues.is_empty(), "{:?}", e.issues);
    let (g, path) = e
        .generate(
            "a cat falling over",
            Some("mock-gen"),
            false,
            "nothing found fit",
        )
        .unwrap();
    assert!(path.is_file());
    assert_eq!(
        gif::DecodeOptions::new()
            .read_info(std::fs::File::open(&path).unwrap())
            .unwrap()
            .width(),
        32
    );
    let ev = e.history(Some("generate"), None).unwrap();
    assert_eq!(ev.len(), 1);
    assert_eq!(ev[0].gif.as_deref(), Some(g.id.as_str()));
    let led = e.spend().unwrap();
    assert!(led.iter().any(|r| r.resource == "generation"
        && r.provider == "mock-gen"
        && (r.cost - 0.01).abs() < 1e-9));
}

#[test]
fn a8_every_event_has_a_reason_and_history_is_newest_first() {
    let (e, _t, _m) = mock_engine();
    let out = e.search("one", &SearchOpts::default()).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(3));
    e.pick(&out.hits[0].gif.id, "liked it", None).unwrap();
    std::thread::sleep(std::time::Duration::from_millis(3));
    e.skip(&out.hits[1].gif.id, "wrong mood").unwrap();
    let ev = e.history(None, None).unwrap();
    assert!(ev.len() >= 3);
    assert!(ev.iter().all(|x| !x.reason.trim().is_empty() && x.ts > 0));
    assert!(ev.windows(2).all(|w| w[0].ts >= w[1].ts), "newest first");
    assert_eq!(ev[0].kind, "skip");
    assert!(
        e.store
            .record("pick", None, None, None, "  ", &serde_json::json!({}))
            .is_err(),
        "an empty reason is refused"
    );
}

#[test]
fn builtin_json_bodies_render_valid_json() {
    let (defs, issues) = gifbox_core::defs::Defs::load(None);
    assert!(issues.is_empty(), "{issues:?}");
    let vars: gifbox_core::tmpl::Vars =
        [("prompt".to_string(), "a \"quoted\"\nprompt".to_string())].into();
    let env = gifbox_core::Env::default();
    let mut bodies = 0;
    for body in defs
        .ais
        .iter()
        .filter_map(|a| a.http.body.as_deref())
        .chain(
            defs.generators
                .iter()
                .filter_map(|g| g.submit.body.as_deref()),
        )
    {
        let r =
            gifbox_core::tmpl::render(body, &vars, &env, gifbox_core::tmpl::Mode::Json).unwrap();
        serde_json::from_str::<serde_json::Value>(&r.text).unwrap_or_else(|e| {
            panic!("built-in body is not JSON: {e}: {}", r.text);
        });
        bodies += 1;
    }
    assert!(bodies >= 3);
}

#[test]
fn ideas_falls_back_to_next_ready_ai() {
    let m = Mock::start();
    let ai = |id: &str, path: &str, cost: f64| {
        format!(
            "id = \"{id}\"\ncost_per_call = {cost}\nmethod = \"POST\"\nurl = \"http://127.0.0.1:{}/ai/{path}\"\nbody = '{{\"prompt\":{{prompt}}}}'\nreply = \"choices.0.message.content\"\n",
            m.port
        )
    };
    let (e, _t) = engine_with(&[
        ("ai.d", "a-fail.toml", ai("a-fail", "fail", 0.0001)),
        ("ai.d", "b-ok.toml", ai("b-ok", "ok", 0.0002)),
    ]);
    let vs = e.ideas("cat", Some(2), "testing").unwrap();
    assert!(vs.iter().all(|v| v.how == "ai:b-ok"), "{vs:?}");
    assert_eq!(m.count("/ai/fail"), 1);
    assert_eq!(m.count("/ai/ok"), 1);
    let ev = e.history(Some("ai-error"), None).unwrap();
    assert_eq!(ev.len(), 1);
    assert_eq!(ev[0].detail["ai"], "a-fail");
}

#[test]
fn a9_picks_via_a_variant_credit_that_variant() {
    let (e, _t, _m) = mock_engine();
    let vs = e.ideas("facepalm", Some(2), "testing").unwrap();
    assert_eq!(vs.len(), 2);
    let (win, lose) = (&vs[0], &vs[1]);
    let a = e
        .search(
            &win.text,
            &SearchOpts {
                via: Some(win.id.clone()),
                ..Default::default()
            },
        )
        .unwrap();
    e.search(
        &lose.text,
        &SearchOpts {
            via: Some(lose.id.clone()),
            ..Default::default()
        },
    )
    .unwrap();
    e.pick(&a.hits[0].gif.id, "this phrasing worked", Some(&win.id))
        .unwrap();
    let lab = e.lab().unwrap();
    let w = lab.iter().find(|r| r.variant == win.id).unwrap();
    let l = lab.iter().find(|r| r.variant == lose.id).unwrap();
    assert_eq!((w.searched, w.picked), (1, 1));
    assert_eq!((l.searched, l.picked), (1, 0));
}

#[test]
fn a10_same_url_fetched_twice_hits_the_network_once() {
    let (e, _t, m) = mock_engine();
    let out = e.search("x", &SearchOpts::default()).unwrap();
    let id = out.hits[0].gif.id.clone();
    let (_, p1) = e.pick(&id, "first", None).unwrap();
    let (_, p2) = e.pick(&id, "second", None).unwrap();
    assert_eq!(p1, p2);
    assert_eq!(m.count("/gif/cat.gif"), 1);
}

#[test]
fn edit_makes_a_child_gif_and_meme_uses_a_template_base() {
    let (e, t, _m) = mock_engine();
    let src = t.path().join("my-reaction.gif");
    std::fs::write(&src, gif_bytes(3)).unwrap();
    let (g, path) = e
        .edit(
            src.to_str().unwrap(),
            &[
                Op::Boomerang,
                Op::Caption {
                    top: Some("HELLO".into()),
                    bottom: None,
                },
            ],
            "boomerang with caption",
        )
        .unwrap();
    assert!(path.is_file());
    assert!(g.parent.is_some());
    let frames = gif::DecodeOptions::new()
        .read_info(std::fs::File::open(&path).unwrap())
        .unwrap();
    assert_eq!(frames.width(), 32);
    let meme = e.meme("facepalm", None, Some("WHY"), "meme").unwrap();
    assert!(meme.1.is_file());
}

#[test]
fn history_find_matches_events_and_gif_text() {
    let (e, _t, _m) = mock_engine();
    let out = e.search("facepalm", &SearchOpts::default()).unwrap();
    e.pick(&out.hits[0].gif.id, "liked the cat", None).unwrap();
    e.skip(&out.hits[1].gif.id, "wrong mood").unwrap();

    let by_reason = e.history_matching(None, Some("liked"), None).unwrap();
    assert_eq!(by_reason.len(), 1);
    assert_eq!(by_reason[0].kind, "pick");

    let by_query = e
        .history_matching(Some("search"), Some("FACE"), None)
        .unwrap();
    assert_eq!(by_query.len(), 1);

    let by_tag = e.history_matching(None, Some("dance"), None).unwrap();
    assert!(by_tag.iter().any(|x| x.kind == "skip"));

    let literal_pct = e.history_matching(None, Some("%"), None).unwrap();
    assert!(literal_pct.is_empty(), "% is a literal, not a wildcard");
}

#[test]
fn undo_drops_newest_step_restores_state_and_records_why() {
    let (e, _t, _m) = mock_engine();
    let out = e.search("facepalm", &SearchOpts::default()).unwrap();
    let cat = out.hits[0].gif.id.clone();
    e.favorite(&cat, true, "kept it").unwrap();
    assert_eq!(e.favorites().unwrap().len(), 1);

    let removed = e
        .undo("changed my mind")
        .unwrap()
        .expect("something to undo");
    assert_eq!(removed.kind, "favorite");
    assert!(
        e.favorites().unwrap().is_empty(),
        "favorite state rolled back"
    );
    let ev = e.history(None, None).unwrap();
    assert_eq!(ev[0].kind, "undo");
    assert_eq!(ev[0].reason, "changed my mind");
    assert_eq!(ev[0].detail["undid"], removed.id);

    // The next undo drops the search before it, not the undo record itself.
    let removed = e.undo("clear the search too").unwrap().unwrap();
    assert_eq!(removed.kind, "search");
    assert!(e
        .history_matching(Some("search"), None, None)
        .unwrap()
        .is_empty());
    assert!(e.undo("nothing left").unwrap().is_none());
}

#[test]
fn folder_provider_searches_pictures_and_still_edit_stays_png() {
    let tmp = tempfile::tempdir().unwrap();
    let folder = tmp.path().join("mine");
    std::fs::create_dir_all(&folder).unwrap();
    let png_path = folder.join("happy-cat.png");
    let mut pixels = vec![0u8; 20 * 12 * 3];
    for (i, px) in pixels.chunks_exact_mut(3).enumerate() {
        px.copy_from_slice(&[(i * 7) as u8, 120, 200]);
    }
    image::save_buffer_with_format(
        &png_path,
        &pixels,
        20,
        12,
        image::ColorType::Rgb8,
        image::ImageFormat::Png,
    )
    .unwrap();
    std::fs::write(folder.join("dance-loop.gif"), gif_bytes(2)).unwrap();
    let def = format!(
        "id = \"mine\"\nkind = \"folder\"\npath = '{}'\n",
        folder.display()
    );
    let (e, _t) = engine_with(&[("providers.d", "mine.toml", def)]);
    let out = e.search("cat", &SearchOpts::default()).unwrap();
    assert_eq!(out.hits.len(), 1);
    assert_eq!(out.hits[0].gif.title, "happy cat");
    assert_eq!(out.hits[0].gif.kind, MediaKind::Image);

    let (edited, path) = e
        .edit(
            &out.hits[0].gif.id,
            &[
                Op::Rotate { degrees: 90 },
                Op::Flip {
                    horizontal: true,
                    vertical: false,
                },
                Op::Adjust {
                    brightness: 1.1,
                    contrast: 1.05,
                    saturation: 0.9,
                },
                Op::Caption {
                    top: Some("HELLO".into()),
                    bottom: None,
                },
            ],
            "rotate and caption a photo",
        )
        .unwrap();
    assert_eq!(edited.kind, MediaKind::Image);
    assert!(
        path.to_string_lossy().ends_with(".png"),
        "{}",
        path.display()
    );
    let bytes = std::fs::read(&path).unwrap();
    assert!(bytes.starts_with(&[0x89, b'P', b'N', b'G']));
    let img = image::open(&path).unwrap();
    assert_eq!((img.width(), img.height()), (12, 20));

    let dirs = e.dirs.clone();
    drop(e);
    let reopened = Engine::open(dirs).unwrap();
    assert_eq!(reopened.resolve(&edited.id).unwrap().kind, MediaKind::Image);
    // Edited items count as made, so they appear in the personal library.
    let lib = reopened.library(None).unwrap();
    assert!(lib.iter().any(|x| x.gif.id == edited.id), "{lib:?}");
}

#[test]
fn library_collections_exports_and_notices_persist() {
    let (e, t, _m) = mock_engine();
    let out = e.search("facepalm", &SearchOpts::default()).unwrap();
    let cat = out.hits[0].gif.id.clone();
    let dog = out.hits[1].gif.id.clone();
    e.favorite(&cat, true, "kept the cat").unwrap();
    let col = e
        .create_collection("Reactions", "made a reactions collection")
        .unwrap();
    assert_eq!(col.name, "Reactions");
    e.set_collection_item(&col.id, &dog, true, "filed the dog")
        .unwrap();
    let cols = e.collections().unwrap();
    assert_eq!(cols.len(), 1);
    assert_eq!(cols[0].count, 1);

    let all = e.library(None).unwrap();
    assert_eq!(all.len(), 2, "{all:?}");
    assert!(all.iter().any(|x| x.gif.id == cat && x.favorite));
    let by_col = e.library(Some("reactions")).unwrap();
    assert_eq!(by_col.len(), 1);
    assert_eq!(by_col[0].gif.id, dog);
    assert_eq!(by_col[0].collections, vec![col.id.clone()]);
    let by_tag = e.library(Some("facepalm")).unwrap();
    assert_eq!(by_tag.len(), 1);
    assert_eq!(by_tag[0].gif.id, cat);

    let renamed = e.rename_collection(&col.id, "Mood", "renamed it").unwrap();
    assert_eq!(renamed.name, "Mood");
    assert_eq!(e.library(Some("mood")).unwrap()[0].gif.id, dog);

    // Export lands a copy with a readable name and leaves the original alone.
    let dest = t.path().join("exported-cat.gif");
    let exported = e.export_item(&cat, &dest, "exported a copy").unwrap();
    assert_eq!(exported.id, cat);
    assert!(dest.is_file());
    assert!(std::fs::metadata(&dest).unwrap().len() > 0);

    e.set_collection_item(&col.id, &dog, false, "unfiled")
        .unwrap();
    assert_eq!(e.library(None).unwrap().len(), 1);
    e.delete_collection(&col.id, "deleted it").unwrap();
    assert!(e.collections().unwrap().is_empty());

    let ignored = e.ignore_notice("setup", true, "dismissed forever").unwrap();
    assert_eq!(ignored, vec!["setup"]);
    let dirs = e.dirs.clone();
    drop(e);
    let reopened = Engine::open(dirs).unwrap();
    assert_eq!(reopened.ignored_notices().unwrap(), vec!["setup"]);
    assert!(reopened
        .library(None)
        .unwrap()
        .iter()
        .any(|x| x.gif.id == cat));
    let restored = reopened
        .ignore_notice("setup", false, "showed it again")
        .unwrap();
    assert!(restored.is_empty());
}

#[test]
fn folder_provider_searches_file_names() {
    let tmp = tempfile::tempdir().unwrap();
    let folder = tmp.path().join("gifs");
    std::fs::create_dir_all(&folder).unwrap();
    std::fs::write(folder.join("big-cat-fail.gif"), gif_bytes(2)).unwrap();
    std::fs::write(folder.join("dog.gif"), gif_bytes(2)).unwrap();
    let def = format!(
        "id = \"mine\"\nkind = \"folder\"\npath = '{}'\n",
        folder.display()
    );
    let (e, _t) = engine_with(&[("providers.d", "mine.toml", def)]);
    let out = e.search("cat", &SearchOpts::default()).unwrap();
    assert_eq!(out.hits.len(), 1);
    assert_eq!(out.hits[0].gif.title, "big cat fail");
    let (_, path) = e.pick(&out.hits[0].gif.id, "mine", None).unwrap();
    assert!(path.is_file());
}
