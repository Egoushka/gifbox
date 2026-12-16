//! Taste, derived from history at run time. No fixed weights or windows:
//! - an action's weight is how rare it is in your history (`ln(1 + all/this)`), so a rare action says more;
//! - memory is half the span of your history: the later half of your time with the tool counts about twice as much.

use crate::error::Result;
use crate::store::Store;
use serde::Serialize;
use std::collections::{BTreeMap, HashMap};

const STOP: &[&str] = &[
    "a", "an", "the", "of", "and", "or", "to", "in", "on", "at", "for", "with", "is", "it", "this",
    "that", "my", "me", "you", "i", "be", "gif", "gifs", "by", "from", "as", "are", "was", "so",
    "no", "not", "its", "your", "our", "we", "he", "she", "they", "do", "if",
];

pub fn terms(text: &str) -> Vec<String> {
    let mut v: Vec<String> = text
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.chars().count() >= 2 && !STOP.contains(w))
        .map(str::to_string)
        .collect();
    v.sort();
    v.dedup();
    v
}

/// +1 for actions that say "more like this", -1 for "less like this", 0 for the rest.
fn polarity(kind: &str) -> f64 {
    match kind {
        "pick" | "copy" | "save" | "favorite" | "edit" | "meme" | "surprise" => 1.0,
        "skip" | "unfavorite" | "dislike" => -1.0,
        _ => 0.0,
    }
}

#[derive(Debug, Default, Clone)]
pub struct Taste {
    affinity: HashMap<String, f64>,
    cooc: HashMap<String, HashMap<String, f64>>,
    pub weights: BTreeMap<String, f64>,
    /// Half-life in ms, `None` while there is too little history to have one.
    pub half_life_ms: Option<f64>,
    pub events_seen: usize,
}

pub type Weighted = (String, f64);

#[derive(Debug, Serialize)]
pub struct Profile {
    pub likes: Vec<(String, f64)>,
    pub dislikes: Vec<(String, f64)>,
    pub half_life_hours: Option<f64>,
    pub weights: BTreeMap<String, f64>,
    pub events_seen: usize,
}

impl Taste {
    pub fn from_store(store: &Store, now_ms: i64) -> Result<Taste> {
        let events = store.events(None, None)?;
        let mut t = Taste {
            events_seen: events.len(),
            ..Default::default()
        };
        if events.is_empty() {
            return Ok(t);
        }
        let total = events.len() as f64;
        let mut counts: HashMap<&str, f64> = HashMap::new();
        for e in &events {
            *counts.entry(e.kind.as_str()).or_default() += 1.0;
        }
        for (k, c) in &counts {
            t.weights.insert((*k).to_string(), (1.0 + total / c).ln());
        }
        let first = events.iter().map(|e| e.ts).min().unwrap();
        let span = (now_ms - first) as f64;
        t.half_life_ms = if events.len() >= 2 && span > 0.0 {
            Some(span / 2.0)
        } else {
            None
        };

        for e in &events {
            let pol = polarity(&e.kind);
            if pol == 0.0 {
                continue;
            }
            let age = (now_ms - e.ts).max(0) as f64;
            let decay = t.half_life_ms.map(|h| 0.5f64.powf(age / h)).unwrap_or(1.0);
            let w = pol * t.weights[&e.kind] * decay;
            let mut ts: Vec<String> = Vec::new();
            if let Some(id) = &e.gif {
                if let Some(g) = store.gif(id)? {
                    ts.extend(terms(&g.title));
                    for tag in &g.tags {
                        ts.extend(terms(tag));
                    }
                }
            }
            if let Some(q) = &e.query {
                ts.extend(terms(q));
            }
            ts.sort();
            ts.dedup();
            let share = w / (ts.len().max(1) as f64).sqrt();
            for a in &ts {
                *t.affinity.entry(a.clone()).or_default() += share;
                if pol > 0.0 {
                    for b in &ts {
                        if a != b {
                            *t.cooc
                                .entry(a.clone())
                                .or_default()
                                .entry(b.clone())
                                .or_default() += w;
                        }
                    }
                }
            }
        }
        Ok(t)
    }

    /// Affinity of a result: mean affinity of its distinct terms, scaled by sqrt(n) so long titles do not win by length alone.
    pub fn score(&self, text_parts: &[&str]) -> f64 {
        let mut ts: Vec<String> = text_parts.iter().flat_map(|p| terms(p)).collect();
        ts.sort();
        ts.dedup();
        if ts.is_empty() {
            return 0.0;
        }
        let sum: f64 = ts
            .iter()
            .map(|t| self.affinity.get(t).copied().unwrap_or(0.0))
            .sum();
        sum / (ts.len() as f64).sqrt()
    }

    pub fn is_empty(&self) -> bool {
        self.affinity.is_empty()
    }

    pub fn affinity(&self, term: &str) -> f64 {
        self.affinity.get(term).copied().unwrap_or(0.0)
    }

    /// Top liked and disliked terms, length chosen by the caller.
    pub fn top(&self, n: usize) -> (Vec<Weighted>, Vec<Weighted>) {
        let mut all: Vec<(String, f64)> =
            self.affinity.iter().map(|(k, v)| (k.clone(), *v)).collect();
        all.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap().then(a.0.cmp(&b.0)));
        let likes: Vec<_> = all.iter().filter(|x| x.1 > 0.0).take(n).cloned().collect();
        let mut dis: Vec<_> = all.iter().filter(|x| x.1 < 0.0).cloned().collect();
        dis.reverse();
        dis.truncate(n);
        (likes, dis)
    }

    /// Terms that co-occur with `term` in things you picked, strongest first.
    pub fn neighbors(&self, term: &str) -> Vec<String> {
        let Some(m) = self.cooc.get(term) else {
            return vec![];
        };
        let mut v: Vec<_> = m.iter().collect();
        v.sort_by(|a, b| b.1.partial_cmp(a.1).unwrap().then(a.0.cmp(b.0)));
        v.into_iter().map(|(k, _)| k.clone()).collect()
    }

    pub fn profile(&self, n: usize) -> Profile {
        let (likes, dislikes) = self.top(n);
        Profile {
            likes,
            dislikes,
            half_life_hours: self.half_life_ms.map(|h| h / 3_600_000.0),
            weights: self.weights.clone(),
            events_seen: self.events_seen,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::Gif;
    use serde_json::json;

    fn gif(id: &str, title: &str) -> Gif {
        Gif {
            id: id.into(),
            source: "t".into(),
            title: title.into(),
            url: format!("u/{id}"),
            ..Default::default()
        }
    }

    #[test]
    fn terms_drop_stopwords_and_dedupe() {
        assert_eq!(terms("The Cat and the CAT, gif"), vec!["cat".to_string()]);
    }

    #[test]
    fn rarer_actions_weigh_more() {
        let s = Store::memory().unwrap();
        s.upsert_gif(&gif("a", "cat")).unwrap();
        for i in 0..9 {
            s.record_at(
                1000 + i,
                "search",
                None,
                Some("cat"),
                None,
                "typed",
                &json!({}),
            )
            .unwrap();
        }
        s.record_at(
            1100,
            "pick",
            Some("a"),
            Some("cat"),
            None,
            "liked",
            &json!({}),
        )
        .unwrap();
        let t = Taste::from_store(&s, 2000).unwrap();
        assert!(t.weights["pick"] > t.weights["search"]);
    }

    #[test]
    fn half_life_is_half_the_history_span() {
        let s = Store::memory().unwrap();
        s.record_at(1_000, "search", None, Some("x"), None, "r", &json!({}))
            .unwrap();
        s.record_at(5_000, "search", None, Some("y"), None, "r", &json!({}))
            .unwrap();
        let t = Taste::from_store(&s, 11_000).unwrap();
        assert_eq!(t.half_life_ms, Some(5_000.0));
    }

    #[test]
    fn a_pick_raises_that_kind_of_gif_and_a_skip_lowers_it() {
        let s = Store::memory().unwrap();
        s.upsert_gif(&gif("a", "happy dance")).unwrap();
        s.upsert_gif(&gif("b", "sad rain")).unwrap();
        s.record_at(
            1000,
            "pick",
            Some("a"),
            Some("celebrate"),
            None,
            "liked",
            &json!({}),
        )
        .unwrap();
        s.record_at(
            1001,
            "skip",
            Some("b"),
            Some("celebrate"),
            None,
            "no",
            &json!({}),
        )
        .unwrap();
        let t = Taste::from_store(&s, 2000).unwrap();
        assert!(t.score(&["happy dance"]) > t.score(&["neutral office"]));
        assert!(t.score(&["sad rain"]) < t.score(&["neutral office"]));
        assert!(t.neighbors("happy").contains(&"dance".to_string()));
    }

    #[test]
    fn empty_history_has_no_taste() {
        let s = Store::memory().unwrap();
        let t = Taste::from_store(&s, 1).unwrap();
        assert!(t.is_empty());
        assert_eq!(t.score(&["anything"]), 0.0);
    }
}
