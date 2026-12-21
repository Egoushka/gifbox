//! Optional `env` file in the config dir. Process environment wins; the file fills missing names for apps launched
//! from Finder/Start, which inherit no shell variables. Values stay in memory: errors name variables only.

use std::collections::BTreeMap;
use std::path::Path;

#[derive(Clone, Debug, Default)]
pub struct Env {
    values: BTreeMap<String, String>,
    issues: Vec<String>,
}

impl Env {
    /// Read `KEY=value` lines from `path`; a missing file is an empty map. Bad lines are kept as issue strings.
    pub fn load(path: &Path) -> Env {
        let mut env = Env::default();
        let text = match std::fs::read_to_string(path) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return env,
            Err(e) => {
                env.issues.push(format!("{}: {e}", path.display()));
                return env;
            }
        };
        for (i, raw) in text.lines().enumerate() {
            let line = raw.trim();
            if line.is_empty() || line.starts_with('#') {
                continue;
            }
            let line = line
                .strip_prefix("export ")
                .map(str::trim_start)
                .unwrap_or(line);
            let Some((name, value)) = line.split_once('=') else {
                env.issues
                    .push(format!("{}:{}: expected NAME=value", path.display(), i + 1));
                continue;
            };
            let name = name.trim();
            if !valid_name(name) {
                env.issues.push(format!(
                    "{}:{}: invalid variable name",
                    path.display(),
                    i + 1
                ));
                continue;
            }
            let mut value = value.trim();
            if value.len() >= 2
                && ((value.starts_with('"') && value.ends_with('"'))
                    || (value.starts_with('\'') && value.ends_with('\'')))
            {
                value = &value[1..value.len() - 1];
            }
            env.values.insert(name.to_string(), value.to_string());
        }
        env
    }

    /// Process environment first, then the file; empty values count as unset.
    pub fn get(&self, name: &str) -> Option<String> {
        if let Ok(v) = std::env::var(name) {
            if !v.is_empty() {
                return Some(v);
            }
        }
        self.values.get(name).filter(|v| !v.is_empty()).cloned()
    }

    pub fn issues(&self) -> &[String] {
        &self.issues
    }

    /// Names Settings may edit; values are never returned by the app, only whether each is set.
    pub fn field_names() -> &'static [&'static str] {
        &[
            "GIPHY_API_KEY",
            "TENOR_API_KEY",
            "OPENAI_API_KEY",
            "ANTHROPIC_API_KEY",
            "GIFBOX_AI_KEY",
            "GIFBOX_AI_URL",
            "GIFBOX_AI_MODEL",
            "GIFBOX_ANTHROPIC_MODEL",
            "GIFBOX_IMAGE_MODEL",
            "GIFBOX_FOLDER",
            "GIFBOX_HOTKEY",
        ]
    }

    /// Whether each editable field has a value.
    pub fn field_status(&self) -> Vec<(&'static str, bool)> {
        Self::field_names()
            .iter()
            .map(|n| (*n, self.get(n).is_some()))
            .collect()
    }

    /// Remove editable fields from `path`, keeping comments and every other line. Missing files are a no-op.
    pub fn clear_fields(path: &Path, names: &[String]) -> std::io::Result<()> {
        let allowed = Self::field_names();
        let drop: std::collections::BTreeSet<&str> = names
            .iter()
            .map(String::as_str)
            .filter(|n| allowed.contains(n))
            .collect();
        if drop.is_empty() {
            return Ok(());
        }
        let old = match std::fs::read_to_string(path) {
            Ok(t) => t,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(()),
            Err(e) => return Err(e),
        };
        let mut out = String::new();
        for line in old.lines() {
            let trimmed = line.trim();
            let body = trimmed
                .strip_prefix("export ")
                .map(str::trim_start)
                .unwrap_or(trimmed);
            let name = body.split_once('=').map(|(k, _)| k.trim());
            if name.is_some_and(|n| drop.contains(n)) {
                continue;
            }
            out.push_str(line);
            out.push('\n');
        }
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let tmp = path.with_extension("env.tmp");
        {
            use std::io::Write;
            let mut opts = std::fs::OpenOptions::new();
            opts.write(true).create(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            let mut f = opts.open(&tmp)?;
            f.write_all(out.as_bytes())?;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600))?;
        }
        std::fs::rename(&tmp, path)?;
        Ok(())
    }

    /// Merge values into `path` (creating it with 0600 on Unix). Empty values and names outside the editable set
    /// are ignored; a value with a newline is an error and is never echoed.
    pub fn set_fields(path: &Path, values: &[(String, String)]) -> std::io::Result<()> {
        let allowed = Self::field_names();
        let mut updates: BTreeMap<String, String> = BTreeMap::new();
        for (name, value) in values {
            if !allowed.contains(&name.as_str()) {
                continue;
            }
            if value.contains(['\n', '\r']) {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::InvalidInput,
                    format!("{name}: value contains a newline"),
                ));
            }
            let value = value.trim();
            if !value.is_empty() {
                updates.insert(name.clone(), value.to_string());
            }
        }
        if updates.is_empty() {
            return Ok(());
        }
        if let Some(dir) = path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        let old = std::fs::read_to_string(path).unwrap_or_default();
        let mut out = String::new();
        for line in old.lines() {
            let trimmed = line.trim();
            let body = trimmed
                .strip_prefix("export ")
                .map(str::trim_start)
                .unwrap_or(trimmed);
            let name = body.split_once('=').map(|(k, _)| k.trim());
            if let Some(name) = name {
                if let Some(value) = updates.remove(name) {
                    out.push_str(&format_line(name, &value));
                    out.push('\n');
                    continue;
                }
            }
            out.push_str(line);
            out.push('\n');
        }
        for (name, value) in &updates {
            out.push_str(&format_line(name, value));
            out.push('\n');
        }
        let tmp = path.with_extension("env.tmp");
        {
            use std::io::Write;
            let mut opts = std::fs::OpenOptions::new();
            opts.write(true).create(true).truncate(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                opts.mode(0o600);
            }
            let mut f = opts.open(&tmp)?;
            f.write_all(out.as_bytes())?;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600))?;
        }
        std::fs::rename(&tmp, path)?;
        Ok(())
    }
}

fn format_line(name: &str, value: &str) -> String {
    let needs_quotes = value.starts_with(['"', '\'']) || value.ends_with(['"', '\'']);
    if needs_quotes && !value.contains('"') {
        format!("{name}=\"{value}\"")
    } else {
        format!("{name}={value}")
    }
}

fn valid_name(s: &str) -> bool {
    let mut chars = s.chars();
    matches!(chars.next(), Some(c) if c.is_ascii_alphabetic() || c == '_')
        && chars.all(|c| c.is_ascii_alphanumeric() || c == '_')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_comments_export_quotes_and_reports_bad_lines() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("env");
        std::fs::write(
            &p,
            "# note\n\nexport A=one\nB = \"two words\"\nC='three'\nBAD\n9X=no\n",
        )
        .unwrap();
        let e = Env::load(&p);
        assert_eq!(e.get("A").as_deref(), Some("one"));
        assert_eq!(e.get("B").as_deref(), Some("two words"));
        assert_eq!(e.get("C").as_deref(), Some("three"));
        assert_eq!(e.issues().len(), 2);
        assert!(e.issues()[0].contains(":6:"));
        assert!(!e.issues().join(" ").contains("three"));
    }

    #[test]
    fn missing_file_is_empty() {
        let t = tempfile::tempdir().unwrap();
        let e = Env::load(&t.path().join("nope"));
        assert!(e.issues().is_empty());
        assert!(e.get("GIFBOX_TEST_NO_SUCH_ENV_912").is_none());
    }

    #[test]
    fn set_fields_merges_and_writes_private_file() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("config/env");
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(&p, "# keep me\nGIPHY_API_KEY=old\nOTHER=stays\n").unwrap();
        Env::set_fields(
            &p,
            &[
                ("GIPHY_API_KEY".into(), "new-secret-123".into()),
                ("TENOR_API_KEY".into(), "tenor secret".into()),
                ("NOT_ALLOWED".into(), "ignored".into()),
                ("OPENAI_API_KEY".into(), String::new()),
            ],
        )
        .unwrap();
        let text = std::fs::read_to_string(&p).unwrap();
        assert!(text.contains("# keep me"));
        assert!(text.contains("OTHER=stays"));
        assert!(!text.contains("old"));
        assert!(!text.contains("NOT_ALLOWED"));
        assert!(!text.contains("ignored"));
        let e = Env::load(&p);
        assert_eq!(e.get("GIPHY_API_KEY").as_deref(), Some("new-secret-123"));
        assert_eq!(e.get("TENOR_API_KEY").as_deref(), Some("tenor secret"));
        let status = e.field_status();
        assert!(status.iter().any(|(n, set)| *n == "GIPHY_API_KEY" && *set));
        assert!(status
            .iter()
            .any(|(n, set)| *n == "OPENAI_API_KEY" && !*set));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&p).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }
        let err = Env::set_fields(&p, &[("GIPHY_API_KEY".into(), "a\nb".into())]).unwrap_err();
        assert!(!err.to_string().contains("a\nb"));
    }

    #[test]
    fn clear_fields_drops_only_named_editable_values() {
        let t = tempfile::tempdir().unwrap();
        let p = t.path().join("config/env");
        std::fs::create_dir_all(p.parent().unwrap()).unwrap();
        std::fs::write(
            &p,
            "# keep\nGIPHY_API_KEY=secret-one\nOTHER=stays\nexport GIFBOX_FOLDER=/tmp/gifs\n",
        )
        .unwrap();
        Env::clear_fields(
            &p,
            &[
                "GIPHY_API_KEY".into(),
                "GIFBOX_FOLDER".into(),
                "NOT_ALLOWED".into(),
            ],
        )
        .unwrap();
        let text = std::fs::read_to_string(&p).unwrap();
        assert!(!text.contains("secret-one"));
        assert!(text.contains("# keep"));
        assert!(text.contains("OTHER=stays"));
        assert!(!text.contains("GIFBOX_FOLDER"));
        assert_eq!(Env::load(&p).get("GIPHY_API_KEY"), None);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&p).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o600);
        }
        Env::clear_fields(&t.path().join("missing"), &["GIPHY_API_KEY".into()]).unwrap();
    }
}
