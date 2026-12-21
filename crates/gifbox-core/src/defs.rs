//! Definition files: sources, AI helpers, generators and meme templates are data, never code.

use crate::env::Env;
use crate::error::{Error, Result};
use crate::store::MediaKind;
use crate::tmpl;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
pub struct HttpSpec {
    #[serde(default = "get_method")]
    pub method: String,
    pub url: String,
    #[serde(default)]
    pub headers: BTreeMap<String, String>,
    #[serde(default)]
    pub query: BTreeMap<String, String>,
    #[serde(default)]
    pub body: Option<String>,
}

fn get_method() -> String {
    "GET".into()
}
fn yes() -> bool {
    true
}

impl HttpSpec {
    fn texts(&self) -> Vec<&str> {
        let mut v = vec![self.url.as_str()];
        v.extend(self.headers.values().map(String::as_str));
        v.extend(self.query.values().map(String::as_str));
        if let Some(b) = &self.body {
            v.push(b);
        }
        v
    }
    pub fn required_env(&self) -> Vec<String> {
        let mut v: Vec<String> = self
            .texts()
            .iter()
            .flat_map(|t| tmpl::required_env(t))
            .collect();
        v.sort();
        v.dedup();
        v
    }
    pub fn unknown_vars(&self, known: &[&str]) -> Vec<String> {
        self.texts()
            .iter()
            .flat_map(|t| tmpl::unknown_vars(t, known))
            .collect()
    }
}

/// Where each field of a result lives, as dotted paths (`a|b` tries `a` then `b`).
#[derive(Debug, Clone, Deserialize, Serialize, Default)]
pub struct Fields {
    pub id: String,
    pub url: String,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub preview: Option<String>,
    #[serde(default)]
    pub width: Option<String>,
    #[serde(default)]
    pub height: Option<String>,
    #[serde(default)]
    pub tags: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Search {
    #[serde(flatten)]
    pub http: HttpSpec,
    /// Path to the array of results.
    pub results: String,
    pub fields: Fields,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum ProviderKind {
    Http,
    Folder,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Provider {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
    pub kind: ProviderKind,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default = "yes")]
    pub free: bool,
    /// Estimated cost of one call, in the file's own currency. Goes to the ledger.
    #[serde(default)]
    pub cost_per_call: f64,
    /// Results asked per call, the value of `{limit}`.
    #[serde(default)]
    pub page_size: Option<u32>,
    /// What this source returns: animated GIFs by default, or still pictures.
    #[serde(default)]
    pub media: MediaKind,
    #[serde(default)]
    pub search: Option<Search>,
    #[serde(default)]
    pub trending: Option<Search>,
    /// `kind = "folder"`: directory searched by file name. `~` and `${ENV}` allowed.
    #[serde(default)]
    pub path: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Ai {
    pub id: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default = "yes")]
    pub free: bool,
    #[serde(default)]
    pub cost_per_call: f64,
    #[serde(flatten)]
    pub http: HttpSpec,
    /// Path to the reply text in the response.
    pub reply: String,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Poll {
    #[serde(flatten)]
    pub http: HttpSpec,
    /// Path to the job status in the poll response.
    pub status: String,
    /// Status value that means finished.
    pub done: String,
    /// Status value that means failed (optional; absent means only `done` ends the wait).
    #[serde(default)]
    pub failed: Option<String>,
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
pub struct GenResult {
    /// Dotted path to a URL of the media.
    #[serde(default)]
    pub url: Option<String>,
    /// Dotted path to base64 media.
    #[serde(default)]
    pub b64: Option<String>,
    /// The response body itself is the media.
    #[serde(default)]
    pub raw: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct Generator {
    pub id: String,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default = "yes")]
    pub free: bool,
    #[serde(default)]
    pub cost_per_call: f64,
    pub submit: HttpSpec,
    /// Path to the job id in the submit response, the value of `{job}` for polling.
    #[serde(default)]
    pub job: Option<String>,
    #[serde(default)]
    pub poll: Option<Poll>,
    pub result: GenResult,
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
pub struct Template {
    pub id: String,
    #[serde(default)]
    pub name: Option<String>,
    /// Search phrase for the base GIF.
    #[serde(default)]
    pub query: Option<String>,
    /// Fixed base: URL or file path.
    #[serde(default)]
    pub base: Option<String>,
    #[serde(default)]
    pub top: Option<String>,
    #[serde(default)]
    pub bottom: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Kind {
    Provider,
    Ai,
    Generator,
    Template,
}

impl Kind {
    pub fn dir(&self) -> &'static str {
        match self {
            Kind::Provider => "providers.d",
            Kind::Ai => "ai.d",
            Kind::Generator => "generators.d",
            Kind::Template => "templates.d",
        }
    }
}

#[derive(Debug, Clone)]
pub struct Issue {
    pub kind: Kind,
    pub file: String,
    pub msg: String,
}

#[derive(Debug, Default, Clone)]
pub struct Defs {
    pub providers: Vec<Provider>,
    pub ais: Vec<Ai>,
    pub generators: Vec<Generator>,
    pub templates: Vec<Template>,
}

macro_rules! builtin {
    ($dir:literal, $($f:literal),* $(,)?) => {
        &[$(($f, include_str!(concat!("../../../", $dir, "/", $f)))),*]
    };
}

const BUILTIN_PROVIDERS: &[(&str, &str)] = builtin!(
    "providers.d",
    "giphy.toml",
    "tenor.toml",
    "openverse.toml",
    "local.toml"
);
const BUILTIN_AI: &[(&str, &str)] = builtin!("ai.d", "openai-compatible.toml", "anthropic.toml");
const BUILTIN_GENERATORS: &[(&str, &str)] =
    builtin!("generators.d", "pollinations.toml", "openai-images.toml");
const BUILTIN_TEMPLATES: &[(&str, &str)] = builtin!(
    "templates.d",
    "this-is-fine.toml",
    "deal-with-it.toml",
    "mind-blown.toml",
    "facepalm.toml",
    "shipit.toml",
    "nothing-to-see.toml"
);

impl Defs {
    /// Built-in files, then every `*.toml` under the user config dir's four folders. Same `id` replaces.
    pub fn load(user_dir: Option<&Path>) -> (Defs, Vec<Issue>) {
        let mut d = Defs::default();
        let mut issues = Vec::new();
        for (kind, builtins) in [
            (Kind::Provider, BUILTIN_PROVIDERS),
            (Kind::Ai, BUILTIN_AI),
            (Kind::Generator, BUILTIN_GENERATORS),
            (Kind::Template, BUILTIN_TEMPLATES),
        ] {
            let mut sources: Vec<(String, String)> = builtins
                .iter()
                .map(|(n, t)| (format!("builtin:{}/{}", kind.dir(), n), t.to_string()))
                .collect();
            if let Some(u) = user_dir {
                let dir = u.join(kind.dir());
                if let Ok(rd) = std::fs::read_dir(&dir) {
                    let mut files: Vec<PathBuf> = rd
                        .filter_map(|e| e.ok().map(|e| e.path()))
                        .filter(|p| p.extension().is_some_and(|x| x == "toml"))
                        .collect();
                    files.sort();
                    for p in files {
                        match std::fs::read_to_string(&p) {
                            Ok(t) => sources.push((p.display().to_string(), t)),
                            Err(e) => issues.push(Issue {
                                kind: kind.clone(),
                                file: p.display().to_string(),
                                msg: e.to_string(),
                            }),
                        }
                    }
                }
            }
            for (file, text) in sources {
                if let Err(e) = d.add(&kind, &text) {
                    issues.push(Issue {
                        kind: kind.clone(),
                        file,
                        msg: e.to_string(),
                    });
                }
            }
        }
        (d, issues)
    }

    fn add(&mut self, kind: &Kind, text: &str) -> Result<()> {
        fn put<T>(v: &mut Vec<T>, item: T, id: impl Fn(&T) -> &str) {
            if let Some(i) = v.iter().position(|x| id(x) == id(&item)) {
                v[i] = item;
            } else {
                v.push(item);
            }
        }
        let bad = |e: toml::de::Error| Error::Def {
            file: String::new(),
            msg: e.message().to_string(),
        };
        match kind {
            Kind::Provider => {
                let p: Provider = toml::from_str(text).map_err(bad)?;
                validate_provider(&p)?;
                put(&mut self.providers, p, |x| &x.id);
            }
            Kind::Ai => put(
                &mut self.ais,
                toml::from_str(text).map_err(bad)?,
                |x: &Ai| &x.id,
            ),
            Kind::Generator => {
                let g: Generator = toml::from_str(text).map_err(bad)?;
                validate_generator(&g)?;
                put(&mut self.generators, g, |x| &x.id);
            }
            Kind::Template => {
                let t: Template = toml::from_str(text).map_err(bad)?;
                if t.query.is_none() && t.base.is_none() {
                    return Err(Error::Msg(format!(
                        "template {}: needs `query` or `base`",
                        t.id
                    )));
                }
                put(&mut self.templates, t, |x| &x.id);
            }
        }
        Ok(())
    }

    pub fn provider(&self, id: &str) -> Option<&Provider> {
        self.providers.iter().find(|p| p.id == id)
    }
}

fn validate_provider(p: &Provider) -> Result<()> {
    match p.kind {
        ProviderKind::Http if p.search.is_none() => Err(Error::Msg(format!(
            "provider {}: kind = \"http\" needs a [search] table",
            p.id
        ))),
        ProviderKind::Folder if p.path.is_none() => Err(Error::Msg(format!(
            "provider {}: kind = \"folder\" needs `path`",
            p.id
        ))),
        _ => Ok(()),
    }
}

fn validate_generator(g: &Generator) -> Result<()> {
    if !g.result.raw && g.result.url.is_none() && g.result.b64.is_none() {
        return Err(Error::Msg(format!(
            "generator {}: [result] needs `url`, `b64` or `raw = true`",
            g.id
        )));
    }
    if g.poll.is_some() && g.job.is_none() {
        return Err(Error::Msg(format!(
            "generator {}: [poll] needs `job` (path to the job id in the submit response)",
            g.id
        )));
    }
    Ok(())
}

/// Env var names a provider still needs, by name only.
pub fn missing_env(names: &[String], env: &Env) -> Vec<String> {
    names
        .iter()
        .filter(|n| env.get(n).is_none())
        .cloned()
        .collect()
}

impl Provider {
    pub fn required_env(&self) -> Vec<String> {
        let mut v = Vec::new();
        for s in [&self.search, &self.trending].into_iter().flatten() {
            v.extend(s.http.required_env());
        }
        if let Some(p) = &self.path {
            v.extend(tmpl::required_env(p));
        }
        v.sort();
        v.dedup();
        v
    }
}
