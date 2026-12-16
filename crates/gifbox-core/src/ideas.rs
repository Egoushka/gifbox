//! Changing the idea: alternative phrasings from taste (local) or from an AI helper (config).

use crate::taste::{terms, Taste};

/// `(text, how)` pairs. `how` names the move so the lab can say which kind of change wins.
pub fn local(q: &str, taste: &Taste, n: usize) -> Vec<(String, String)> {
    let q = q.trim();
    let qterms = terms(q);
    let (likes, _) = taste.top(8);
    let fresh: Vec<&String> = likes
        .iter()
        .map(|l| &l.0)
        .filter(|t| !qterms.contains(t))
        .collect();
    let words: Vec<&str> = q.split_whitespace().collect();
    let mut v: Vec<(String, String)> = Vec::new();

    if words.len() > 1 {
        v.push((words[..words.len() - 1].join(" "), "widen".into()));
    }
    if let Some(t) = fresh.first() {
        v.push((format!("{q} {t}"), "narrow".into()));
    }
    // Twist: swap the last word for the best neighbour of any query term in things you picked.
    if let Some(nb) = qterms
        .iter()
        .flat_map(|t| taste.neighbors(t))
        .find(|t| !qterms.contains(t))
    {
        let head = if words.len() > 1 {
            words[..words.len() - 1].join(" ") + " "
        } else {
            String::new()
        };
        v.push((format!("{head}{nb}"), "twist".into()));
    }
    if let Some(t) = fresh.get(1) {
        v.push((format!("{q} {t}"), "mood".into()));
    }
    if let Some(t) = fresh.last() {
        v.push((t.to_string(), "wild".into()));
    }
    if taste.is_empty() {
        v.push((format!("{q} reaction"), "widen".into()));
        v.push((format!("{q} meme"), "narrow".into()));
    }
    let mut seen = vec![q.to_lowercase()];
    v.retain(|(t, _)| {
        let k = t.to_lowercase();
        if t.trim().is_empty() || seen.contains(&k) {
            false
        } else {
            seen.push(k);
            true
        }
    });
    v.truncate(n);
    v
}

pub fn ai_prompt(q: &str, taste: &Taste, n: usize) -> String {
    let (likes, dislikes) = taste.top(6);
    let l: Vec<_> = likes.iter().map(|x| x.0.as_str()).collect();
    let d: Vec<_> = dislikes.iter().map(|x| x.0.as_str()).collect();
    format!(
        "Give {n} alternative short search phrases for a reaction GIF that carries the same feeling as \"{q}\". \
         Change the angle, not just the wording. {}{}One phrase per line, no numbering, no quotes, nothing else.",
        if l.is_empty() { String::new() } else { format!("The user tends to like: {}. ", l.join(", ")) },
        if d.is_empty() { String::new() } else { format!("The user tends to dislike: {}. ", d.join(", ")) },
    )
}

pub fn parse_lines(reply: &str, q: &str, n: usize) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for line in reply.lines() {
        let t = line
            .trim()
            .trim_start_matches(|c: char| {
                c.is_ascii_digit() || matches!(c, '.' | ')' | '-' | '*' | ' ')
            })
            .trim()
            .trim_matches('"');
        if !t.is_empty()
            && !t.eq_ignore_ascii_case(q)
            && !out.iter().any(|o| o.eq_ignore_ascii_case(t))
        {
            out.push(t.to_string());
        }
    }
    out.truncate(n);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_numbered_and_quoted_lines() {
        let r = "1. \"epic fail\"\n- oops\n\nfacepalm\nfacepalm\n";
        assert_eq!(parse_lines(r, "facepalm", 5), vec!["epic fail", "oops"]);
    }

    #[test]
    fn local_without_taste_still_offers_variants() {
        let t = Taste::default();
        let v = local("mind blown", &t, 5);
        assert!(v.iter().any(|x| x.0 == "mind"));
        assert!(v.iter().any(|x| x.0 == "mind blown meme"));
    }
}
