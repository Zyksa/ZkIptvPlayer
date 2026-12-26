use crate::stream_url::InvalidUrl;
use serde::Serialize;

/// What every command returns on failure: `{ "code": "...", "status": 403 }`.
/// The codes are those of `AppErrorCode` in `src/contracts/errors.ts`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct CommandError {
    pub code: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<u16>,
}

impl CommandError {
    pub const fn new(code: &'static str) -> Self {
        Self { code, status: None }
    }

    pub const fn http(status: u16) -> Self {
        Self {
            code: "http",
            status: Some(status),
        }
    }
}

impl From<InvalidUrl> for CommandError {
    fn from(_: InvalidUrl) -> Self {
        Self::new("invalid_url")
    }
}
