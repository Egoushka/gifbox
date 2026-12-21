//! Template rendering for definition files and dotted-path reads of JSON responses.
//!
//! `${NAME}` reads an environment variable, `${NAME:-fallback}` falls back when unset.
//! `{var}` reads a call variable (`query`, `limit`, `prompt`, `job`). Unknown `{words}` stay literal so JSON bodies survive.

use crate::env::Env;
use crate::error::{Error, Result};
use serde_json::Value;
use std::collections::BTreeMap;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Mode {
    /// Insert as-is (headers).
    Raw,
    /// Percent-encode (URLs, query values).
    Url,
    /// Insert as a quoted, escaped JSON string (bodies).
    Json,
}

pub type Vars = BTreeMap<String, String>;

/// Result of a render: the text and the secret values that went into it, for redacting error text.
pub struct Rendered {
    pub text: String,
    pub secrets: Vec<String>,
}

pub fn render(s: &str, vars: &Vars, env: &Env, mode: Mode) -> Result<Rendered> {
    let mut out = String::with_capacity(s.len());
    let mut secrets = Vec::new();
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'$' && b.get(i + 1) == Some(&b'{') {
            if let Some(end) = s[i + 2..].find('}') {
                let inner = &s[i + 2..i + 2 + end];
                let (name, fallback) = match inner.split_once(":-") {
                    Some((n, f)) => (n, Some(f)),
                    None => (inner, None),
                };
                if is_ident(name, true) {
                    let val = match env.get(name) {
                        Some(v) => {
                            secrets.push(v.clone());
                            v
                        }
                        None => match fallback {
                            Some(f) => f.to_string(),
                            None => return Err(Error::MissingEnv(name.to_string())),
                        },
                    };
                    // Env values are trusted config: raw in headers and URLs, quoted in JSON bodies.
                    out.push_str(&if mode == Mode::Json {
                        encode(&val, mode)
                    } else {
                        val
                    });
                    i += 2 + end + 1;
                    continue;
                }
            }
        }
        if b[i] == b'{' {
            if let Some(end) = s[i + 1..].find('}') {
                let name = &s[i + 1..i + 1 + end];
                if is_ident(name, false) {
                    if let Some(v) = vars.get(name) {
                        out.push_str(&encode(v, mode));
                        i += 1 + end + 1;
                        continue;
                    }
                }
            }
        }
        let ch = s[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    Ok(Rendered { text: out, secrets })
}

fn is_ident(s: &str, upper_ok: bool) -> bool {
    !s.is_empty()
        && s.chars().all(|c| {
            c.is_ascii_digit()
                || c == '_'
                || if upper_ok {
                    c.is_ascii_alphabetic()
                } else {
                    c.is_ascii_lowercase()
                }
        })
}

fn encode(v: &str, mode: Mode) -> String {
    match mode {
        Mode::Raw => v.to_string(),
        Mode::Url => percent_encode(v),
        Mode::Json => serde_json::to_string(v).unwrap_or_default(),
    }
}

pub fn percent_encode(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for byte in s.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                o.push(byte as char)
            }
            _ => o.push_str(&format!("%{byte:02X}")),
        }
    }
    o
}

/// Environment variable names a template needs and has no fallback for.
pub fn required_env(s: &str) -> Vec<String> {
    let mut v = Vec::new();
    let mut rest = s;
    while let Some(p) = rest.find("${") {
        let after = &rest[p + 2..];
        match after.find('}') {
            Some(e) => {
                let inner = &after[..e];
                if !inner.contains(":-") && is_ident(inner, true) {
                    v.push(inner.to_string());
                }
                rest = &after[e + 1..];
            }
            None => break,
        }
    }
    v
}

/// `{word}` placeholders that are not in `known`. Used by doctor to catch typos.
pub fn unknown_vars(s: &str, known: &[&str]) -> Vec<String> {
    let mut v = Vec::new();
    let b = s.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'{' && (i == 0 || b[i - 1] != b'$') {
            if let Some(end) = s[i + 1..].find('}') {
                let name = &s[i + 1..i + 1 + end];
                if is_ident(name, false) && !known.contains(&name) {
                    v.push(name.to_string());
                }
            }
        }
        i += 1;
    }
    v
}

pub fn redact(msg: &str, secrets: &[String]) -> String {
    let mut m = msg.to_string();
    for s in secrets {
        if s.len() >= 4 {
            m = m.replace(s.as_str(), "***");
            m = m.replace(&percent_encode(s), "***");
        }
    }
    m
}

/// Dotted-path read. `a.b.0.c`; alternatives with `|` (first that exists and is not null wins).
pub fn get<'a>(v: &'a Value, path: &str) -> Option<&'a Value> {
    for alt in path.split('|') {
        let mut cur = v;
        let mut ok = true;
        if !alt.trim().is_empty() {
            for seg in alt.trim().split('.') {
                let next = match cur {
                    Value::Array(a) => seg.parse::<usize>().ok().and_then(|i| a.get(i)),
                    Value::Object(o) => o.get(seg),
                    _ => None,
                };
                match next {
                    Some(n) => cur = n,
                    None => {
                        ok = false;
                        break;
                    }
                }
            }
        }
        if ok && !cur.is_null() {
            return Some(cur);
        }
    }
    None
}

pub fn get_string(v: &Value, path: &str) -> Option<String> {
    match get(v, path)? {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => Some(n.to_string()),
        Value::Bool(b) => Some(b.to_string()),
        _ => None,
    }
}

pub fn get_u32(v: &Value, path: &str) -> Option<u32> {
    get_string(v, path)
        .and_then(|s| s.parse::<f64>().ok())
        .map(|f| f as u32)
}

/// A list of words: an array of strings, an array of objects with `name`, or one string split on commas and spaces.
pub fn get_list(v: &Value, path: &str) -> Vec<String> {
    match get(v, path) {
        Some(Value::Array(a)) => a
            .iter()
            .filter_map(|x| match x {
                Value::String(s) => Some(s.clone()),
                Value::Object(o) => o.get("name").and_then(|n| n.as_str()).map(str::to_string),
                _ => None,
            })
            .collect(),
        Some(Value::String(s)) => s
            .split([',', ' ', '-'])
            .filter(|x| !x.is_empty())
            .map(str::to_string)
            .collect(),
        _ => vec![],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn vars() -> Vars {
        [("query".to_string(), "face palm".to_string())].into()
    }

    #[test]
    fn url_mode_encodes_and_unknown_braces_stay() {
        let r = render(
            "https://x/s?q={query}&o={other}",
            &vars(),
            &Env::default(),
            Mode::Url,
        )
        .unwrap();
        assert_eq!(r.text, "https://x/s?q=face%20palm&o={other}");
    }

    #[test]
    fn json_mode_quotes_and_leaves_json_braces() {
        let r = render(
            r#"{"p":{query},"n":1}"#,
            &vars(),
            &Env::default(),
            Mode::Json,
        )
        .unwrap();
        assert_eq!(r.text, r#"{"p":"face palm","n":1}"#);
    }

    #[test]
    fn json_mode_quotes_unquoted_env_placeholders() {
        let r = render(
            r#"{"model":${GIFBOX_TEST_MODEL:-haiku-5-5},"n":1}"#,
            &vars(),
            &Env::default(),
            Mode::Json,
        )
        .unwrap();
        assert_eq!(r.text, r#"{"model":"haiku-5-5","n":1}"#);
        let parsed: Value = serde_json::from_str(&r.text).unwrap();
        assert_eq!(parsed["model"], "haiku-5-5");
    }

    #[test]
    fn env_missing_names_the_variable_only() {
        let e = render(
            "k=${GIFBOX_TEST_DEFINITELY_UNSET}",
            &vars(),
            &Env::default(),
            Mode::Raw,
        )
        .err()
        .unwrap();
        assert!(matches!(e, Error::MissingEnv(ref n) if n == "GIFBOX_TEST_DEFINITELY_UNSET"));
    }

    #[test]
    fn env_fallback_and_secret_redaction() {
        let r = render(
            "${GIFBOX_TEST_UNSET2:-https://fallback}",
            &vars(),
            &Env::default(),
            Mode::Raw,
        )
        .unwrap();
        assert_eq!(r.text, "https://fallback");
        assert_eq!(
            redact("bad key sk-abcdef in url", &["sk-abcdef".into()]),
            "bad key *** in url"
        );
    }

    #[test]
    fn required_env_skips_fallbacks() {
        assert_eq!(
            required_env("${A_KEY} ${B:-x} {query}"),
            vec!["A_KEY".to_string()]
        );
    }

    #[test]
    fn unknown_vars_found() {
        assert_eq!(
            unknown_vars("{query} {querry} ${ENV}", &["query"]),
            vec!["querry".to_string()]
        );
    }

    #[test]
    fn paths_and_alternatives() {
        let v: Value = serde_json::json!({"a":{"b":[{"c":"x"}]},"n":5,"t":"a,b c"});
        assert_eq!(get_string(&v, "a.b.0.c").unwrap(), "x");
        assert_eq!(get_string(&v, "zz|a.b.0.c").unwrap(), "x");
        assert_eq!(get_u32(&v, "n"), Some(5));
        assert_eq!(get_list(&v, "t"), vec!["a", "b", "c"]);
        assert!(get(&v, "a.q").is_none());
    }
}
