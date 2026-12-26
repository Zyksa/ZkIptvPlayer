use crate::error::CommandError;
use crate::http_client::{catalog_client, read_limited, FetchError, Reach};
use crate::stream_url::StreamUrl;

const MAX_CATALOG_BYTES: usize = 200 * 1024 * 1024;

impl From<FetchError> for CommandError {
    fn from(error: FetchError) -> Self {
        match error {
            FetchError::Status(status) => Self::http(status),
            FetchError::Timeout => Self::new("timeout"),
            FetchError::Network => Self::new("unreachable"),
            FetchError::TooLarge => Self::new("too_large"),
        }
    }
}

async fn fetch(url: &str, limit: usize) -> Result<Vec<u8>, CommandError> {
    let url = StreamUrl::parse(url)?;
    let client = catalog_client(Reach::of_entry(&url).await)?;
    let mut response = client
        .get(url.as_url().clone())
        .send()
        .await
        .map_err(FetchError::from)?;
    let status = response.status();
    if !status.is_success() {
        return Err(FetchError::Status(status.as_u16()).into());
    }
    Ok(read_limited(&mut response, limit).await?)
}

/// Returns the raw bytes: JSON encoding a 70 MB catalog would freeze the window.
#[tauri::command]
pub async fn fetch_provider(url: String) -> Result<tauri::ipc::Response, CommandError> {
    fetch(&url, MAX_CATALOG_BYTES)
        .await
        .map(tauri::ipc::Response::new)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{FakeProvider, Reply};

    /// 100 000 times the character `0`, compressed by gzip.
    const GZIPPED: &str = "1f8b08000000000002ffedc13101000000c2a04aeb9fce1a1e4001000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000af0685c24dc5a0860100";

    fn gzipped() -> Vec<u8> {
        (0..GZIPPED.len())
            .step_by(2)
            .map(|index| u8::from_str_radix(&GZIPPED[index..index + 2], 16).unwrap())
            .collect()
    }

    #[tokio::test]
    async fn accepts_compressed_catalogs_and_limits_the_real_size() {
        let provider = FakeProvider::start(|request| {
            assert!(request.header("accept-encoding").unwrap().contains("gzip"));
            Reply::bytes("application/json", gzipped()).with_header("Content-Encoding: gzip")
        });
        let body = fetch(&provider.url("/"), 100_000).await.unwrap();
        assert_eq!(body, "0".repeat(100_000).into_bytes());
        let error = fetch(&provider.url("/"), 99_999).await.unwrap_err();
        assert_eq!(error, CommandError::new("too_large"));
    }

    #[tokio::test]
    async fn reports_the_provider_status() {
        let provider = FakeProvider::start(|_| Reply::status(403));
        let error = fetch(&provider.url("/player_api.php"), 100)
            .await
            .unwrap_err();
        assert_eq!(error, CommandError::http(403));
        assert_eq!(
            serde_json::to_string(&error).unwrap(),
            r#"{"code":"http","status":403}"#
        );
    }

    #[tokio::test]
    async fn refuses_other_addresses_and_dead_servers() {
        for url in ["file:///C:/x", r"\\hote\x", "blob:blob:http://a/"] {
            let error = fetch(url, 100).await.unwrap_err();
            assert_eq!(
                serde_json::to_string(&error).unwrap(),
                r#"{"code":"invalid_url"}"#
            );
        }
        let error = fetch("http://127.0.0.1:1/x", 100).await.unwrap_err();
        assert_eq!(error, CommandError::new("unreachable"));
    }

    #[tokio::test]
    async fn stops_at_the_size_limit() {
        let provider = FakeProvider::start(|_| Reply::text("application/json", &"x".repeat(101)));
        assert_eq!(fetch(&provider.url("/"), 101).await.unwrap().len(), 101);
        let error = fetch(&provider.url("/"), 100).await.unwrap_err();
        assert_eq!(error, CommandError::new("too_large"));
    }
}
