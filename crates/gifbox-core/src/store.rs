//! SQLite history. Every state change is an event with a kind, a reason and a time.

use crate::error::{msg, Result};
use crate::id_of;
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

pub fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Wraps a word for a LIKE match, escaping `%`, `_` and the escape character itself.
fn like_pattern(word: &str) -> String {
    let mut p = String::from("%");
    for c in word.chars() {
        if matches!(c, '%' | '_' | '\\') {
            p.push('\\');
        }
        p.push(c);
    }
    p.push('%');
    p
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    #[default]
    Gif,
    Image,
}

impl MediaKind {
    pub fn as_str(self) -> &'static str {
        match self {
            MediaKind::Gif => "gif",
            MediaKind::Image => "image",
        }
    }
    pub fn parse(s: &str) -> MediaKind {
        if s.eq_ignore_ascii_case("image") {
            MediaKind::Image
        } else {
            MediaKind::Gif
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Gif {
    pub id: String,
    pub source: String,
    pub title: String,
    pub url: String,
    pub preview: String,
    pub width: u32,
    pub height: u32,
    pub tags: Vec<String>,
    /// Local cached file once fetched.
    pub path: Option<String>,
    /// The gif this one was made from (edit, meme).
    pub parent: Option<String>,
    /// GIF or still picture.
    #[serde(default)]
    pub kind: MediaKind,
}

impl Default for Gif {
    fn default() -> Self {
        Gif {
            id: String::new(),
            source: String::new(),
            title: String::new(),
            url: String::new(),
            preview: String::new(),
            width: 0,
            height: 0,
            tags: Vec::new(),
            path: None,
            parent: None,
            kind: MediaKind::Gif,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Collection {
    pub id: String,
    pub name: String,
    pub created_at: i64,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LibraryItem {
    #[serde(flatten)]
    pub gif: Gif,
    pub favorite: bool,
    pub collections: Vec<String>,
    pub added_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Event {
    pub id: i64,
    pub ts: i64,
    pub kind: String,
    pub gif: Option<String>,
    pub query: Option<String>,
    pub via: Option<String>,
    pub reason: String,
    pub detail: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LedgerRow {
    pub ts: i64,
    pub resource: String,
    pub provider: String,
    pub units: f64,
    pub cost: f64,
    pub note: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Variant {
    pub id: String,
    pub ts: i64,
    pub parent_query: String,
    pub text: String,
    pub how: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LabRow {
    pub variant: String,
    pub text: String,
    pub how: String,
    pub parent_query: String,
    pub searched: i64,
    pub picked: i64,
}

pub struct Store {
    pub conn: Connection,
}

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS gifs(
  id TEXT PRIMARY KEY, source TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, preview TEXT NOT NULL,
  w INTEGER NOT NULL, h INTEGER NOT NULL, tags TEXT NOT NULL, path TEXT, parent TEXT, first_seen INTEGER NOT NULL,
  kind TEXT NOT NULL DEFAULT 'gif');
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL, gif TEXT, query TEXT, via TEXT,
  reason TEXT NOT NULL CHECK(length(trim(reason)) > 0), detail TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
CREATE INDEX IF NOT EXISTS events_kind ON events(kind);
CREATE TABLE IF NOT EXISTS blobs(url TEXT PRIMARY KEY, sha TEXT NOT NULL, path TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ledger(
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, resource TEXT NOT NULL, provider TEXT NOT NULL,
  units REAL NOT NULL, cost REAL NOT NULL, note TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS variants(
  id TEXT PRIMARY KEY, ts INTEGER NOT NULL, parent_query TEXT NOT NULL, text TEXT NOT NULL, how TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS collections(
  id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS collection_items(
  collection_id TEXT NOT NULL, gif_id TEXT NOT NULL, added_at INTEGER NOT NULL,
  PRIMARY KEY(collection_id, gif_id));
CREATE TABLE IF NOT EXISTS prefs(key TEXT PRIMARY KEY, value TEXT NOT NULL);
";

impl Store {
    pub fn open(path: &Path) -> Result<Store> {
        if let Some(p) = path.parent() {
            std::fs::create_dir_all(p)?;
        }
        let conn = Connection::open(path)?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.execute_batch(SCHEMA)?;
        // Databases made before media kinds existed keep their rows and gain the column.
        let has_kind = {
            let mut st = conn.prepare("PRAGMA table_info(gifs)")?;
            let found = st
                .query_map([], |r| r.get::<_, String>(1))?
                .filter_map(|n| n.ok())
                .any(|n| n == "kind");
            found
        };
        if !has_kind {
            conn.execute(
                "ALTER TABLE gifs ADD COLUMN kind TEXT NOT NULL DEFAULT 'gif'",
                [],
            )?;
        }
        Ok(Store { conn })
    }

    pub fn memory() -> Result<Store> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(SCHEMA)?;
        Ok(Store { conn })
    }

    pub fn upsert_gif(&self, g: &Gif) -> Result<()> {
        self.conn.execute(
            "INSERT INTO gifs(id,source,title,url,preview,w,h,tags,path,parent,kind,first_seen) VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12)
             ON CONFLICT(id) DO UPDATE SET title=excluded.title, url=excluded.url, preview=excluded.preview,
               w=MAX(gifs.w,excluded.w), h=MAX(gifs.h,excluded.h), tags=excluded.tags, kind=excluded.kind,
               path=COALESCE(excluded.path,gifs.path), parent=COALESCE(excluded.parent,gifs.parent)",
            params![g.id, g.source, g.title, g.url, g.preview, g.width, g.height, g.tags.join(","), g.path, g.parent, g.kind.as_str(), now_ms()],
        )?;
        Ok(())
    }

    pub fn set_path(&self, id: &str, path: &str) -> Result<()> {
        self.conn
            .execute("UPDATE gifs SET path=?2 WHERE id=?1", params![id, path])?;
        Ok(())
    }

    fn row_gif(r: &rusqlite::Row) -> rusqlite::Result<Gif> {
        let tags: String = r.get(7)?;
        let kind: String = r.get(10)?;
        Ok(Gif {
            id: r.get(0)?,
            source: r.get(1)?,
            title: r.get(2)?,
            url: r.get(3)?,
            preview: r.get(4)?,
            width: r.get(5)?,
            height: r.get(6)?,
            tags: tags
                .split(',')
                .filter(|t| !t.is_empty())
                .map(str::to_string)
                .collect(),
            path: r.get(8)?,
            parent: r.get(9)?,
            kind: MediaKind::parse(&kind),
        })
    }

    const GIF_COLS: &'static str = "id,source,title,url,preview,w,h,tags,path,parent,kind";

    pub fn gif(&self, id: &str) -> Result<Option<Gif>> {
        Ok(self
            .conn
            .query_row(
                &format!("SELECT {} FROM gifs WHERE id=?1", Self::GIF_COLS),
                [id],
                Self::row_gif,
            )
            .optional()?)
    }

    /// Exact id, or a unique prefix of at least 4 characters.
    pub fn resolve(&self, id_or_prefix: &str) -> Result<Gif> {
        if let Some(g) = self.gif(id_or_prefix)? {
            return Ok(g);
        }
        if id_or_prefix.len() >= 4 {
            let mut st = self.conn.prepare(&format!(
                "SELECT {} FROM gifs WHERE id LIKE ?1 || '%' LIMIT 2",
                Self::GIF_COLS
            ))?;
            let found: Vec<Gif> = st
                .query_map([id_or_prefix], Self::row_gif)?
                .collect::<rusqlite::Result<_>>()?;
            match found.len() {
                1 => return Ok(found.into_iter().next().unwrap()),
                2 => {
                    return Err(msg(format!(
                        "id prefix {id_or_prefix} matches more than one GIF"
                    )))
                }
                _ => {}
            }
        }
        Err(msg(format!("no GIF with id {id_or_prefix}; search first")))
    }

    pub fn record(
        &self,
        kind: &str,
        gif: Option<&str>,
        query: Option<&str>,
        via: Option<&str>,
        reason: &str,
        detail: &Value,
    ) -> Result<i64> {
        self.record_at(now_ms(), kind, gif, query, via, reason, detail)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn record_at(
        &self,
        ts: i64,
        kind: &str,
        gif: Option<&str>,
        query: Option<&str>,
        via: Option<&str>,
        reason: &str,
        detail: &Value,
    ) -> Result<i64> {
        if reason.trim().is_empty() {
            return Err(msg("an event needs a reason"));
        }
        self.conn.execute(
            "INSERT INTO events(ts,kind,gif,query,via,reason,detail) VALUES(?1,?2,?3,?4,?5,?6,?7)",
            params![ts, kind, gif, query, via, reason, detail.to_string()],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    fn row_event(r: &rusqlite::Row) -> rusqlite::Result<Event> {
        let d: String = r.get(7)?;
        Ok(Event {
            id: r.get(0)?,
            ts: r.get(1)?,
            kind: r.get(2)?,
            gif: r.get(3)?,
            query: r.get(4)?,
            via: r.get(5)?,
            reason: r.get(6)?,
            detail: serde_json::from_str(&d).unwrap_or(Value::Null),
        })
    }

    /// Newest first. `limit = None` returns everything.
    pub fn events(&self, kind: Option<&str>, limit: Option<usize>) -> Result<Vec<Event>> {
        self.events_matching(kind, None, limit)
    }

    /// Newest first. `find` keeps events where every word matches kind, reason, query, variant, gif id,
    /// or the gif's title or tags.
    pub fn events_matching(
        &self,
        kind: Option<&str>,
        find: Option<&str>,
        limit: Option<usize>,
    ) -> Result<Vec<Event>> {
        let mut clauses: Vec<String> = Vec::new();
        let mut params: Vec<String> = Vec::new();
        if let Some(k) = kind.filter(|k| !k.is_empty()) {
            clauses.push("e.kind = ?".into());
            params.push(k.to_string());
        }
        for word in find.unwrap_or("").split_whitespace() {
            let pattern = like_pattern(word);
            clauses.push(
                "(e.kind LIKE ? ESCAPE '\\' OR e.reason LIKE ? ESCAPE '\\' OR e.query LIKE ? ESCAPE '\\' \
                 OR e.gif LIKE ? ESCAPE '\\' OR e.via LIKE ? ESCAPE '\\' OR g.title LIKE ? ESCAPE '\\' \
                 OR g.tags LIKE ? ESCAPE '\\')"
                    .into(),
            );
            for _ in 0..7 {
                params.push(pattern.clone());
            }
        }
        let where_sql = if clauses.is_empty() {
            String::new()
        } else {
            format!("WHERE {}", clauses.join(" AND "))
        };
        let sql = format!(
            "SELECT e.id,e.ts,e.kind,e.gif,e.query,e.via,e.reason,e.detail FROM events e \
             LEFT JOIN gifs g ON g.id=e.gif {where_sql} ORDER BY e.ts DESC, e.id DESC {}",
            limit.map(|l| format!("LIMIT {l}")).unwrap_or_default()
        );
        let mut st = self.conn.prepare(&sql)?;
        let rows = st
            .query_map(
                rusqlite::params_from_iter(params.iter().map(String::as_str)),
                Self::row_event,
            )?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    /// Remove the newest event that is not an undo; the caller records why it went.
    pub fn remove_latest_event(&self) -> Result<Option<Event>> {
        let tx = self.conn.unchecked_transaction()?;
        let found = tx
            .query_row(
                "SELECT e.id,e.ts,e.kind,e.gif,e.query,e.via,e.reason,e.detail FROM events e \
                 WHERE e.kind <> 'undo' ORDER BY e.ts DESC, e.id DESC LIMIT 1",
                [],
                Self::row_event,
            )
            .optional()?;
        if let Some(e) = &found {
            tx.execute("DELETE FROM events WHERE id=?1", [e.id])?;
        }
        tx.commit()?;
        Ok(found)
    }

    pub fn pref(&self, key: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT value FROM prefs WHERE key=?1", [key], |r| r.get(0))
            .optional()?)
    }

    pub fn set_pref(&self, key: &str, value: &str) -> Result<()> {
        self.conn.execute(
            "INSERT INTO prefs(key,value) VALUES(?1,?2)
             ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    /// Gifs whose latest favorite/unfavorite event is a favorite.
    pub fn favorites(&self) -> Result<Vec<Gif>> {
        let mut st = self.conn.prepare(&format!(
            "SELECT {} FROM gifs WHERE id IN (
               SELECT gif FROM events e WHERE kind IN ('favorite','unfavorite') AND gif IS NOT NULL
               AND id = (SELECT MAX(id) FROM events WHERE gif=e.gif AND kind IN ('favorite','unfavorite'))
               AND kind='favorite')",
            Self::GIF_COLS
        ))?;
        let v = st
            .query_map([], Self::row_gif)?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(v)
    }

    pub fn blob(&self, url: &str) -> Result<Option<String>> {
        Ok(self
            .conn
            .query_row("SELECT path FROM blobs WHERE url=?1", [url], |r| r.get(0))
            .optional()?)
    }

    pub fn put_blob(&self, url: &str, sha: &str, path: &str) -> Result<()> {
        self.conn.execute(
            "INSERT OR REPLACE INTO blobs(url,sha,path) VALUES(?1,?2,?3)",
            params![url, sha, path],
        )?;
        Ok(())
    }

    pub fn ledger_add(
        &self,
        resource: &str,
        provider: &str,
        units: f64,
        cost: f64,
        note: &str,
    ) -> Result<()> {
        self.conn.execute(
            "INSERT INTO ledger(ts,resource,provider,units,cost,note) VALUES(?1,?2,?3,?4,?5,?6)",
            params![now_ms(), resource, provider, units, cost, note],
        )?;
        Ok(())
    }

    pub fn ledger(&self) -> Result<Vec<LedgerRow>> {
        let mut st = self.conn.prepare(
            "SELECT ts,resource,provider,units,cost,note FROM ledger ORDER BY ts DESC, id DESC",
        )?;
        let v = st
            .query_map([], |r| {
                Ok(LedgerRow {
                    ts: r.get(0)?,
                    resource: r.get(1)?,
                    provider: r.get(2)?,
                    units: r.get(3)?,
                    cost: r.get(4)?,
                    note: r.get(5)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(v)
    }

    pub fn add_variant(&self, v: &Variant) -> Result<()> {
        self.conn.execute(
            "INSERT OR IGNORE INTO variants(id,ts,parent_query,text,how) VALUES(?1,?2,?3,?4,?5)",
            params![v.id, v.ts, v.parent_query, v.text, v.how],
        )?;
        Ok(())
    }

    /// Per variant: how many searches ran through it and how many picks it earned.
    pub fn lab(&self) -> Result<Vec<LabRow>> {
        let mut st = self.conn.prepare(
            "SELECT v.id, v.text, v.how, v.parent_query,
               (SELECT COUNT(*) FROM events e WHERE e.via=v.id AND e.kind='search'),
               (SELECT COUNT(*) FROM events e WHERE e.via=v.id AND e.kind IN ('pick','copy','save','favorite'))
             FROM variants v ORDER BY v.ts DESC",
        )?;
        let v = st
            .query_map([], |r| {
                Ok(LabRow {
                    variant: r.get(0)?,
                    text: r.get(1)?,
                    how: r.get(2)?,
                    parent_query: r.get(3)?,
                    searched: r.get(4)?,
                    picked: r.get(5)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(v)
    }

    // ---- personal library and collections -----------------------------------------------------------------------

    fn all_gifs_seen(&self) -> Result<Vec<(Gif, i64)>> {
        let mut st = self
            .conn
            .prepare(&format!("SELECT {}, first_seen FROM gifs", Self::GIF_COLS))?;
        let rows = st
            .query_map([], |r| {
                let g = Self::row_gif(r)?;
                let seen: i64 = r.get(11)?;
                Ok((g, seen))
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    fn favorite_events(&self) -> Result<HashMap<String, i64>> {
        let mut st = self.conn.prepare(
            "SELECT e.gif, e.ts FROM events e
             WHERE e.kind IN ('favorite','unfavorite') AND e.gif IS NOT NULL
               AND e.id = (SELECT MAX(id) FROM events WHERE gif=e.gif AND kind IN ('favorite','unfavorite'))
               AND e.kind='favorite'",
        )?;
        let rows = st
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))?
            .collect::<rusqlite::Result<HashMap<_, _>>>()?;
        Ok(rows)
    }

    pub fn collections(&self) -> Result<Vec<Collection>> {
        let mut st = self.conn.prepare(
            "SELECT c.id, c.name, c.created_at, COUNT(ci.gif_id)
             FROM collections c LEFT JOIN collection_items ci ON ci.collection_id=c.id
             GROUP BY c.id ORDER BY c.created_at ASC, c.name ASC",
        )?;
        let rows = st
            .query_map([], |r| {
                Ok(Collection {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    created_at: r.get(2)?,
                    count: r.get(3)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        Ok(rows)
    }

    pub fn collection(&self, id: &str) -> Result<Option<Collection>> {
        Ok(self
            .conn
            .query_row(
                "SELECT c.id, c.name, c.created_at, COUNT(ci.gif_id)
                 FROM collections c LEFT JOIN collection_items ci ON ci.collection_id=c.id
                 WHERE c.id=?1 GROUP BY c.id",
                [id],
                |r| {
                    Ok(Collection {
                        id: r.get(0)?,
                        name: r.get(1)?,
                        created_at: r.get(2)?,
                        count: r.get(3)?,
                    })
                },
            )
            .optional()?)
    }

    pub fn create_collection(&self, name: &str) -> Result<Collection> {
        let name = name.trim();
        if name.is_empty() {
            return Err(msg("a collection needs a name"));
        }
        let id = id_of(&["collection", &name.to_lowercase()]);
        self.conn.execute(
            "INSERT OR IGNORE INTO collections(id,name,created_at) VALUES(?1,?2,?3)",
            params![id, name, now_ms()],
        )?;
        // Same name (any case) returns the existing collection.
        let found = self
            .conn
            .query_row(
                "SELECT id FROM collections WHERE name=?1 COLLATE NOCASE",
                [name],
                |r| r.get::<_, String>(0),
            )
            .optional()?
            .ok_or_else(|| msg("could not create collection"))?;
        self.collection(&found)?
            .ok_or_else(|| msg("collection disappeared"))
    }

    pub fn rename_collection(&self, id: &str, name: &str) -> Result<Collection> {
        let name = name.trim();
        if name.is_empty() {
            return Err(msg("a collection needs a name"));
        }
        let changed = self.conn.execute(
            "UPDATE collections SET name=?2 WHERE id=?1",
            params![id, name],
        )?;
        if changed == 0 {
            return Err(msg(format!("no collection {id}")));
        }
        self.collection(id)?
            .ok_or_else(|| msg(format!("no collection {id}")))
    }

    pub fn delete_collection(&self, id: &str) -> Result<()> {
        let tx = self.conn.unchecked_transaction()?;
        tx.execute("DELETE FROM collection_items WHERE collection_id=?1", [id])?;
        let changed = tx.execute("DELETE FROM collections WHERE id=?1", [id])?;
        tx.commit()?;
        if changed == 0 {
            return Err(msg(format!("no collection {id}")));
        }
        Ok(())
    }

    pub fn set_collection_item(&self, collection_id: &str, gif_id: &str, on: bool) -> Result<()> {
        if self.collection(collection_id)?.is_none() {
            return Err(msg(format!("no collection {collection_id}")));
        }
        if on {
            self.conn.execute(
                "INSERT OR IGNORE INTO collection_items(collection_id,gif_id,added_at) VALUES(?1,?2,?3)",
                params![collection_id, gif_id, now_ms()],
            )?;
        } else {
            self.conn.execute(
                "DELETE FROM collection_items WHERE collection_id=?1 AND gif_id=?2",
                params![collection_id, gif_id],
            )?;
        }
        Ok(())
    }

    pub fn collections_for(&self, gif_id: &str) -> Result<Vec<String>> {
        let mut st = self.conn.prepare(
            "SELECT ci.collection_id FROM collection_items ci
             JOIN collections c ON c.id=ci.collection_id
             WHERE ci.gif_id=?1 ORDER BY c.created_at ASC, c.name ASC",
        )?;
        let rows = st
            .query_map([gif_id], |r| r.get(0))?
            .collect::<rusqlite::Result<Vec<String>>>()?;
        Ok(rows)
    }

    fn collection_memberships(&self) -> Result<HashMap<String, Vec<(String, i64)>>> {
        let mut st = self
            .conn
            .prepare("SELECT gif_id, collection_id, added_at FROM collection_items")?;
        let mut map: HashMap<String, Vec<(String, i64)>> = HashMap::new();
        let rows = st.query_map([], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, String>(1)?,
                r.get::<_, i64>(2)?,
            ))
        })?;
        for row in rows {
            let (gif, col, at) = row?;
            map.entry(gif).or_default().push((col, at));
        }
        Ok(map)
    }

    /// Everything the person kept, made or sorted into a collection. `find` matches every word across
    /// title, source, tags and collection names.
    pub fn library(&self, find: Option<&str>) -> Result<Vec<LibraryItem>> {
        let favs = self.favorite_events()?;
        let collections = self.collections()?;
        let col_names: HashMap<&str, &str> = collections
            .iter()
            .map(|c| (c.id.as_str(), c.name.as_str()))
            .collect();
        let memberships = self.collection_memberships()?;
        let words: Vec<String> = find
            .unwrap_or("")
            .split_whitespace()
            .map(|w| w.to_lowercase())
            .collect();
        let mut out = Vec::new();
        for (gif, first_seen) in self.all_gifs_seen()? {
            let members = memberships.get(&gif.id).cloned().unwrap_or_default();
            let favorite = favs.contains_key(&gif.id);
            let made = is_made(&gif);
            if !favorite && !made && members.is_empty() {
                continue;
            }
            let collection_ids: Vec<String> = members.iter().map(|(c, _)| c.clone()).collect();
            if !words.is_empty() {
                let names: Vec<&str> = collection_ids
                    .iter()
                    .filter_map(|id| col_names.get(id.as_str()).copied())
                    .collect();
                let hay = format!(
                    "{} {} {} {}",
                    gif.title,
                    gif.source,
                    gif.tags.join(" "),
                    names.join(" ")
                )
                .to_lowercase();
                if !words.iter().all(|w| hay.contains(w.as_str())) {
                    continue;
                }
            }
            let fav_at = favs.get(&gif.id).copied().unwrap_or(0);
            let col_at = members.iter().map(|(_, at)| *at).max().unwrap_or(0);
            let added_at = first_seen.max(fav_at).max(col_at);
            out.push(LibraryItem {
                gif,
                favorite,
                collections: collection_ids,
                added_at,
            });
        }
        out.sort_by_key(|a| std::cmp::Reverse(a.added_at));
        Ok(out)
    }
}

fn is_made(g: &Gif) -> bool {
    matches!(g.source.as_str(), "edit" | "meme" | "generated") || g.source.starts_with("gen:")
}
