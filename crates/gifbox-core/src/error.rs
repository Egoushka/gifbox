use std::fmt;

#[derive(Debug)]
pub enum Error {
    Msg(String),
    /// A definition file failed to parse or validate.
    Def {
        file: String,
        msg: String,
    },
    /// A `${NAME}` in a definition has no value. Carries the name, never a value.
    MissingEnv(String),
    Http(String),
    Io(std::io::Error),
    Db(rusqlite::Error),
    Json(serde_json::Error),
    Image(String),
}

pub type Result<T> = std::result::Result<T, Error>;

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Error::Msg(m) => write!(f, "{m}"),
            Error::Def { file, msg } => write!(f, "{file}: {msg}"),
            Error::MissingEnv(n) => write!(f, "environment variable {n} is not set"),
            Error::Http(m) => write!(f, "http: {m}"),
            Error::Io(e) => write!(f, "io: {e}"),
            Error::Db(e) => write!(f, "db: {e}"),
            Error::Json(e) => write!(f, "json: {e}"),
            Error::Image(m) => write!(f, "image: {m}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Error::Io(e)
    }
}
impl From<rusqlite::Error> for Error {
    fn from(e: rusqlite::Error) -> Self {
        Error::Db(e)
    }
}
impl From<serde_json::Error> for Error {
    fn from(e: serde_json::Error) -> Self {
        Error::Json(e)
    }
}

pub fn msg(s: impl Into<String>) -> Error {
    Error::Msg(s.into())
}
