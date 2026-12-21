//! Generators and AI helpers: one submit call, an optional poll loop, a result as URL, base64 or raw bytes.

use crate::defs::{Ai, Generator};
use crate::env::Env;
use crate::error::{msg, Error, Result};
use crate::http;
use crate::tmpl::{self, Vars};
use base64::Engine as _;
use std::time::{Duration, Instant};

pub fn ask(ai: &Ai, prompt: &str, env: &Env) -> Result<String> {
    let mut vars = Vars::new();
    vars.insert("prompt".into(), prompt.to_string());
    let json = http::call(&ai.http, &vars, env)?.json()?;
    tmpl::get_string(&json, &ai.reply).ok_or_else(|| {
        msg(format!(
            "{}: no text at `reply = \"{}\"` in the response",
            ai.id, ai.reply
        ))
    })
}

/// Run a generator and return the media bytes.
pub fn run(g: &Generator, prompt: &str, env: &Env) -> Result<Vec<u8>> {
    let mut vars = Vars::new();
    vars.insert("prompt".into(), prompt.to_string());
    let started = Instant::now();
    let submit = http::call(&g.submit, &vars, env)?;
    let first_latency = started.elapsed();

    let mut last = submit;
    if let Some(poll) = &g.poll {
        let job_path = g.job.as_deref().unwrap_or("");
        let submit_json = last.json()?;
        let job = tmpl::get_string(&submit_json, job_path).ok_or_else(|| {
            msg(format!(
                "{}: no job id at `job = \"{job_path}\"` in the submit response",
                g.id
            ))
        })?;
        vars.insert("job".into(), job);
        let began = Instant::now();
        // Wait as long as the submit call took (at least a tick so we never spin), then a quarter of the time spent so far.
        let mut wait = first_latency.max(Duration::from_millis(100));
        loop {
            std::thread::sleep(wait);
            let r = http::call(&poll.http, &vars, env)?;
            let j = r.json()?;
            let status = tmpl::get_string(&j, &poll.status).unwrap_or_default();
            if status == poll.done {
                last = r;
                break;
            }
            if poll.failed.as_deref().is_some_and(|f| f == status) {
                return Err(msg(format!("{}: the job failed (status {status})", g.id)));
            }
            wait = first_latency
                .max(began.elapsed() / 4)
                .max(Duration::from_millis(100));
        }
    }

    if g.result.raw {
        return Ok(last.bytes);
    }
    let json = last.json()?;
    if let Some(p) = &g.result.url {
        let url = tmpl::get_string(&json, p)
            .ok_or_else(|| msg(format!("{}: no URL at `url = \"{p}\"`", g.id)))?;
        return http::fetch(&url);
    }
    if let Some(p) = &g.result.b64 {
        let b = tmpl::get_string(&json, p)
            .ok_or_else(|| msg(format!("{}: no base64 at `b64 = \"{p}\"`", g.id)))?;
        let b = b.split(',').next_back().unwrap_or(&b).to_string();
        return base64::engine::general_purpose::STANDARD
            .decode(b.trim())
            .map_err(|e| Error::Msg(format!("{}: bad base64: {e}", g.id)));
    }
    Err(msg(format!("{}: [result] has nothing to read", g.id)))
}
