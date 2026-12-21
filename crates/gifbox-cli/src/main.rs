use anyhow::{bail, Result};
use clap::{Parser, Subcommand};
use gifbox_core::edit::Op;
use gifbox_core::{Dirs, Engine, Level, SearchOpts, SearchOut};
use serde_json::json;
use std::path::PathBuf;
use std::process::ExitCode;

#[derive(Parser)]
#[command(
    name = "gifbox",
    version,
    about = "The GIF you mean, on demand: search, ideas, edits, memes, generation, history, taste."
)]
struct Cli {
    /// Print JSON instead of text.
    #[arg(long, global = true)]
    json: bool,
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// Search every ready source; results are re-ranked by your taste.
    Search {
        query: Vec<String>,
        #[arg(short, long)]
        limit: Option<u32>,
        /// Pick the n-th result (1-based), fetch it and copy it. With no n, `--copy` takes the first.
        #[arg(short = 'n', long)]
        pick: Option<usize>,
        /// Copy the picked result to the clipboard.
        #[arg(short, long)]
        copy: bool,
        /// Why you are searching; goes to history.
        #[arg(long)]
        reason: Option<String>,
    },
    /// What is new right now on the sources that have a trending feed, plus your folders.
    Fresh {
        #[arg(short, long)]
        limit: Option<u32>,
    },
    /// Weighted random pick from a search (or from fresh when no query), copied to the clipboard.
    Surprise { query: Vec<String> },
    /// Fetch a GIF into the cache and record the pick. `--copy` also puts it on the clipboard.
    Pick {
        id: String,
        #[arg(short, long)]
        copy: bool,
        /// Idea variant id this pick credits.
        #[arg(long)]
        via: Option<String>,
        #[arg(long, default_value = "picked from results")]
        reason: String,
        /// Also write the file here.
        #[arg(short, long)]
        out: Option<PathBuf>,
    },
    /// Tell taste you did not want this one.
    Skip {
        id: String,
        #[arg(long, default_value = "not what I meant")]
        reason: String,
    },
    /// Mark or unmark a favourite.
    Fav {
        id: String,
        #[arg(long)]
        off: bool,
        #[arg(long, default_value = "kept for later")]
        reason: String,
    },
    /// Other ways to say the same thing (AI when a helper is ready, otherwise from your taste). Each is an experiment.
    Ideas {
        query: Vec<String>,
        #[arg(short, long)]
        n: Option<usize>,
        /// Search every idea straight away.
        #[arg(short, long)]
        search: bool,
    },
    /// Caption, speed, reverse, boomerang, resize a GIF given by id or file path.
    Edit {
        gif: String,
        #[arg(long)]
        top: Option<String>,
        #[arg(long)]
        bottom: Option<String>,
        /// 2.0 is twice as fast.
        #[arg(long)]
        speed: Option<f32>,
        #[arg(long)]
        reverse: bool,
        #[arg(long)]
        boomerang: bool,
        #[arg(long)]
        width: Option<u32>,
        #[arg(long)]
        copy: bool,
        #[arg(long, default_value = "edited")]
        reason: String,
    },
    /// A meme from a template, with default or your own text.
    Meme {
        /// Template id; run `gifbox templates`.
        template: Option<String>,
        #[arg(long)]
        top: Option<String>,
        #[arg(long)]
        bottom: Option<String>,
        #[arg(long)]
        copy: bool,
        #[arg(long, default_value = "made a meme")]
        reason: String,
    },
    /// Generate an image from a prompt with a generator definition.
    Gen {
        prompt: Vec<String>,
        #[arg(short, long)]
        generator: Option<String>,
        /// Let an AI helper rewrite the prompt first.
        #[arg(long)]
        enhance: bool,
        #[arg(long)]
        copy: bool,
        #[arg(long, default_value = "generated because nothing found fit")]
        reason: String,
    },
    /// Everything that happened, newest first, each with its reason. `--find` keeps events matching every word.
    History {
        #[arg(short, long)]
        kind: Option<String>,
        #[arg(short, long)]
        limit: Option<usize>,
        #[arg(short, long)]
        find: Option<String>,
    },
    /// Undo the newest recorded step; taste and favourites follow the remaining history.
    Undo {
        #[arg(long, default_value = "undid the last step")]
        reason: String,
    },
    /// What gifbox has learned about you, derived from history.
    Taste,
    /// Which idea phrasings actually led to picks.
    Lab,
    /// Paid calls and units per provider.
    Spend,
    /// Favourites.
    Favs,
    /// Validate every definition file and say what is missing. Exit 1 on errors.
    Doctor,
    /// List sources, AI helpers, generators.
    Providers,
    /// List meme templates.
    Templates,
}

fn main() -> ExitCode {
    let cli = Cli::parse();
    match run(cli) {
        Ok(code) => code,
        Err(e) => {
            eprintln!("gifbox: {e}");
            ExitCode::from(1)
        }
    }
}

fn q(v: &[String]) -> String {
    v.join(" ").trim().to_string()
}

fn show_search(out: &SearchOut, json: bool) {
    if json {
        println!(
            "{}",
            serde_json::to_string_pretty(&json!({"hits": out.hits, "skipped": out.skipped}))
                .unwrap()
        );
        return;
    }
    for (i, h) in out.hits.iter().enumerate() {
        let g = &h.gif;
        println!(
            "{:>2}. {}  {}  [{}] {}x{}",
            i + 1,
            g.id,
            if g.title.is_empty() {
                "(untitled)"
            } else {
                &g.title
            },
            g.source,
            g.width,
            g.height
        );
    }
    for s in &out.skipped {
        eprintln!("skipped {}: {}", s.provider, s.reason);
    }
    if out.hits.is_empty() {
        eprintln!(
            "no results{}",
            if out.skipped.is_empty() {
                "; run `gifbox doctor`"
            } else {
                " (see skipped sources above)"
            }
        );
    }
}

fn done(json: bool, g: &gifbox_core::Gif, path: &std::path::Path, copied: Option<&str>) {
    if json {
        println!(
            "{}",
            json!({"id": g.id, "title": g.title, "path": path, "copied": copied})
        );
    } else {
        println!("{}  {}", g.id, path.display());
        if let Some(t) = copied {
            eprintln!("copied with {t}");
        }
    }
}

fn run(cli: Cli) -> Result<ExitCode> {
    let eng = Engine::open(Dirs::from_env())?;
    let json = cli.json;
    match cli.cmd {
        Cmd::Search {
            query,
            limit,
            pick,
            copy,
            reason,
        } => {
            let text = q(&query);
            if text.is_empty() {
                bail!("give a search phrase");
            }
            let out = eng.search(
                &text,
                &SearchOpts {
                    limit,
                    reason,
                    ..Default::default()
                },
            )?;
            show_search(&out, json && !(copy || pick.is_some()));
            if copy || pick.is_some() {
                let n = pick.unwrap_or(1);
                let Some(h) = n.checked_sub(1).and_then(|i| out.hits.get(i)) else {
                    bail!("no result number {n}")
                };
                let (g, path) =
                    eng.copy(&h.gif.id, &format!("picked #{n} for \"{text}\""), None)?;
                done(json, &g, &path, Some("clipboard"));
            }
        }
        Cmd::Fresh { limit } => show_search(
            &eng.fresh(&SearchOpts {
                limit,
                ..Default::default()
            })?,
            json,
        ),
        Cmd::Surprise { query } => match eng.surprise(&q(&query), &SearchOpts::default())? {
            Some(h) => {
                let (g, path) = eng.copy(&h.gif.id, "surprise pick", None)?;
                done(json, &g, &path, Some("clipboard"));
            }
            None => bail!("nothing to pick from; run `gifbox doctor`"),
        },
        Cmd::Pick {
            id,
            copy,
            via,
            reason,
            out,
        } => {
            let (g, path) = if copy {
                eng.copy(&id, &reason, via.as_deref())?
            } else {
                eng.pick(&id, &reason, via.as_deref())?
            };
            if let Some(o) = out {
                std::fs::copy(&path, o)?;
            }
            done(json, &g, &path, copy.then_some("clipboard"));
        }
        Cmd::Skip { id, reason } => eng.skip(&id, &reason)?,
        Cmd::Fav { id, off, reason } => eng.favorite(&id, !off, &reason)?,
        Cmd::Ideas { query, n, search } => {
            let text = q(&query);
            let vs = eng.ideas(&text, n, "asked for other ways to say it")?;
            if json {
                println!("{}", serde_json::to_string_pretty(&vs)?);
            } else {
                for v in &vs {
                    println!("{}  {}  ({})", v.id, v.text, v.how);
                }
            }
            if search {
                for v in &vs {
                    eprintln!("-- {} ({})", v.text, v.id);
                    let out = eng.search(
                        &v.text,
                        &SearchOpts {
                            via: Some(v.id.clone()),
                            reason: Some(format!("tried idea \"{}\"", v.text)),
                            ..Default::default()
                        },
                    )?;
                    show_search(&out, json);
                }
                eprintln!("pick one with: gifbox pick ID --via VARIANT --copy");
            }
        }
        Cmd::Edit {
            gif,
            top,
            bottom,
            speed,
            reverse,
            boomerang,
            width,
            copy,
            reason,
        } => {
            let mut ops = Vec::new();
            if top.is_some() || bottom.is_some() {
                ops.push(Op::Caption { top, bottom });
            }
            if let Some(f) = speed {
                ops.push(Op::Speed { factor: f });
            }
            if reverse {
                ops.push(Op::Reverse);
            }
            if boomerang {
                ops.push(Op::Boomerang);
            }
            if let Some(px) = width {
                ops.push(Op::Width { px });
            }
            if ops.is_empty() {
                bail!("nothing to do: give --top/--bottom, --speed, --reverse, --boomerang or --width");
            }
            let (g, path) = eng.edit(&gif, &ops, &reason)?;
            let t = if copy {
                Some(gifbox_core::clip::copy_file(&path)?)
            } else {
                None
            };
            done(json, &g, &path, t);
        }
        Cmd::Meme {
            template,
            top,
            bottom,
            copy,
            reason,
        } => {
            let Some(t) = template else {
                for t in &eng.defs.templates {
                    println!("{}  {}", t.id, t.name.clone().unwrap_or_default());
                }
                return Ok(ExitCode::SUCCESS);
            };
            let (g, path) = eng.meme(&t, top.as_deref(), bottom.as_deref(), &reason)?;
            let c = if copy {
                Some(gifbox_core::clip::copy_file(&path)?)
            } else {
                None
            };
            done(json, &g, &path, c);
        }
        Cmd::Gen {
            prompt,
            generator,
            enhance,
            copy,
            reason,
        } => {
            let (g, path) = eng.generate(&q(&prompt), generator.as_deref(), enhance, &reason)?;
            let c = if copy {
                Some(gifbox_core::clip::copy_file(&path)?)
            } else {
                None
            };
            done(json, &g, &path, c);
        }
        Cmd::History { kind, limit, find } => {
            let ev = eng.history_matching(kind.as_deref(), find.as_deref(), limit)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&ev)?);
            } else if ev.is_empty() && find.is_some() {
                println!("nothing in history matches");
            } else {
                for e in ev {
                    println!(
                        "{}  {:<9} {}  {}",
                        fmt_ts(e.ts),
                        e.kind,
                        e.gif.or(e.query).unwrap_or_default(),
                        e.reason
                    );
                }
            }
        }
        Cmd::Undo { reason } => match eng.undo(&reason)? {
            Some(e) => {
                if json {
                    println!("{}", serde_json::to_string_pretty(&e)?);
                } else {
                    println!(
                        "undid {:<9} {}  {}",
                        e.kind,
                        e.gif.or(e.query).unwrap_or_default(),
                        e.reason
                    );
                }
            }
            None => {
                if json {
                    println!("null");
                } else {
                    println!("nothing to undo");
                }
            }
        },
        Cmd::Taste => {
            let p = eng.profile(12)?;
            if json {
                println!("{}", serde_json::to_string_pretty(&p)?);
            } else if p.events_seen == 0 {
                println!("no history yet: pick a few GIFs and taste starts to show");
            } else {
                println!("events seen: {}", p.events_seen);
                if let Some(h) = p.half_life_hours {
                    println!("memory half-life: {h:.1} h (derived from your history span)");
                }
                println!(
                    "likes:    {}",
                    p.likes
                        .iter()
                        .map(|(t, w)| format!("{t} ({w:.2})"))
                        .collect::<Vec<_>>()
                        .join(", ")
                );
                println!(
                    "dislikes: {}",
                    p.dislikes
                        .iter()
                        .map(|(t, w)| format!("{t} ({w:.2})"))
                        .collect::<Vec<_>>()
                        .join(", ")
                );
                println!(
                    "action weights: {}",
                    p.weights
                        .iter()
                        .map(|(k, w)| format!("{k} {w:.2}"))
                        .collect::<Vec<_>>()
                        .join(", ")
                );
            }
        }
        Cmd::Lab => {
            let rows = eng.lab()?;
            if json {
                println!("{}", serde_json::to_string_pretty(&rows)?);
            } else if rows.is_empty() {
                println!("no experiments yet: run `gifbox ideas \"your phrase\" --search`");
            } else {
                for r in rows {
                    println!(
                        "{}  {:>3} searched {:>3} picked  \"{}\" <- \"{}\" ({})",
                        r.variant, r.searched, r.picked, r.text, r.parent_query, r.how
                    );
                }
            }
        }
        Cmd::Spend => {
            let rows = eng.spend()?;
            if json {
                println!("{}", serde_json::to_string_pretty(&rows)?);
            } else if rows.is_empty() {
                println!("nothing spent");
            } else {
                let mut by: std::collections::BTreeMap<(String, String), (f64, f64)> =
                    Default::default();
                for r in rows {
                    let e = by.entry((r.resource, r.provider)).or_default();
                    e.0 += r.units;
                    e.1 += r.cost;
                }
                for ((res, prov), (u, c)) in by {
                    println!("{res:<12} {prov:<20} {u:>6.0} units  {c:>8.4}");
                }
            }
        }
        Cmd::Favs => {
            for g in eng.favorites()? {
                println!("{}  {}", g.id, g.title);
            }
        }
        Cmd::Doctor => {
            let checks = eng.doctor();
            let bad = checks.iter().any(|c| c.level == Level::Error);
            if json {
                println!("{}", serde_json::to_string_pretty(&checks)?);
            } else {
                for c in &checks {
                    let tag = match c.level {
                        Level::Ok => "ok   ",
                        Level::Warn => "warn ",
                        Level::Error => "ERROR",
                    };
                    println!("{tag} {}: {}", c.what, c.msg);
                }
            }
            return Ok(if bad {
                ExitCode::from(1)
            } else {
                ExitCode::SUCCESS
            });
        }
        Cmd::Providers => {
            for p in &eng.defs.providers {
                println!(
                    "provider   {:<10} {}",
                    p.id,
                    if p.free { "free" } else { "paid" }
                );
            }
            for a in &eng.defs.ais {
                println!(
                    "ai         {:<20} {}",
                    a.id,
                    if a.free { "free" } else { "paid" }
                );
            }
            for g in &eng.defs.generators {
                println!(
                    "generator  {:<14} {}",
                    g.id,
                    if g.free { "free" } else { "paid" }
                );
            }
        }
        Cmd::Templates => {
            for t in &eng.defs.templates {
                println!("{}  {}", t.id, t.name.clone().unwrap_or_default());
            }
        }
    }
    Ok(ExitCode::SUCCESS)
}

fn fmt_ts(ms: i64) -> String {
    let s = ms / 1000;
    let (d, r) = (s.div_euclid(86400), s.rem_euclid(86400));
    // civil-from-days (Howard Hinnant)
    let z = d + 719468;
    let era = z.div_euclid(146097);
    let doe = z.rem_euclid(146097);
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + (m <= 2) as i64;
    format!(
        "{y:04}-{m:02}-{day:02} {:02}:{:02}Z",
        r / 3600,
        r % 3600 / 60
    )
}
