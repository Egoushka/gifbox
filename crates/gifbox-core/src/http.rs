//! One HTTP shape for providers, AI helpers and generators.

use crate::defs::HttpSpec;
use crate::env::Env;
use crate::error::{Error, Result};
use crate::tmpl::{self, Mode, Vars};
use serde_json::Value;

fn agent() -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .build()
        .into()
}

fn host(url: &str) -> &str {
    url.split("://")
        .nth(1)
        .unwrap_or(url)
        .split(['/', '?'])
        .next()
        .unwrap_or("")
}

fn build_url(spec: &HttpSpec, vars: &Vars, env: &Env, secrets: &mut Vec<String>) -> Result<String> {
    let r = tmpl::render(&spec.url, vars, env, Mode::Url)?;
    secrets.extend(r.secrets);
    let mut url = r.text;
    if !spec.query.is_empty() {
        let mut parts = Vec::new();
        for (k, v) in &spec.query {
            let r = tmpl::render(v, vars, env, Mode::Url)?;
            secrets.extend(r.secrets);
            parts.push(format!("{}={}", tmpl::percent_encode(k), r.text));
        }
        url.push(if url.contains('?') { '&' } else { '?' });
        url.push_str(&parts.join("&"));
    }
    Ok(url)
}

pub struct Response {
    pub bytes: Vec<u8>,
}

impl Response {
    pub fn json(&self) -> Result<Value> {
        serde_json::from_slice(&self.bytes)
            .map_err(|e| Error::Http(format!("response is not JSON: {e}")))
    }
}

pub fn call(spec: &HttpSpec, vars: &Vars, env: &Env) -> Result<Response> {
    let mut secrets = Vec::new();
    let r = call_inner(spec, vars, env, &mut secrets);
    r.map_err(|e| match e {
        Error::Http(m) => Error::Http(tmpl::redact(&m, &secrets)),
        other => other,
    })
}

fn call_inner(
    spec: &HttpSpec,
    vars: &Vars,
    env: &Env,
    secrets: &mut Vec<String>,
) -> Result<Response> {
    let url = build_url(spec, vars, env, secrets)?;
    let h = host(&url).to_string();
    let method = spec.method.to_uppercase();
    let mut headers = Vec::new();
    for (k, v) in &spec.headers {
        let r = tmpl::render(v, vars, env, Mode::Raw)?;
        secrets.extend(r.secrets);
        headers.push((k.clone(), r.text));
    }
    let body = match &spec.body {
        Some(b) => {
            let r = tmpl::render(b, vars, env, Mode::Json)?;
            secrets.extend(r.secrets);
            if !headers
                .iter()
                .any(|(k, _)| k.eq_ignore_ascii_case("content-type"))
            {
                headers.push(("Content-Type".into(), "application/json".into()));
            }
            Some(r.text)
        }
        None => None,
    };
    let ag = agent();
    let resp = if let Some(b) = body {
        let mut req = match method.as_str() {
            "PUT" => ag.put(&url),
            "PATCH" => ag.patch(&url),
            _ => ag.post(&url),
        };
        for (k, v) in &headers {
            req = req.header(k, v);
        }
        req.send(b.as_str())
    } else {
        let mut req = ag.get(&url);
        for (k, v) in &headers {
            req = req.header(k, v);
        }
        req.call()
    };
    let mut resp = resp.map_err(|e| Error::Http(format!("{h}: {e}")))?;
    let status = resp.status().as_u16();
    let bytes = resp
        .body_mut()
        .with_config()
        .limit(u64::MAX)
        .read_to_vec()
        .map_err(|e| Error::Http(format!("{h}: reading body: {e}")))?;
    if !(200..300).contains(&status) {
        let snippet: String = String::from_utf8_lossy(&bytes).chars().take(200).collect();
        return Err(Error::Http(format!(
            "{h}: status {status}: {}",
            snippet.trim()
        )));
    }
    Ok(Response { bytes })
}

/// Plain GET of a media URL, or a read of a `file://` path.
pub fn fetch(url: &str) -> Result<Vec<u8>> {
    if let Some(p) = url.strip_prefix("file://") {
        return Ok(std::fs::read(p)?);
    }
    // The media URL is data, not a template: no rendering, so `{` and `$` in it stay literal.
    let ag = agent();
    let h = host(url).to_string();
    let mut resp = ag
        .get(url)
        .call()
        .map_err(|e| Error::Http(format!("{h}: {e}")))?;
    let status = resp.status().as_u16();
    if !(200..300).contains(&status) {
        return Err(Error::Http(format!("{h}: status {status}")));
    }
    resp.body_mut()
        .with_config()
        .limit(u64::MAX)
        .read_to_vec()
        .map_err(|e| Error::Http(format!("{h}: reading body: {e}")))
}
