//! HTTP clients shared by the catalog and the streams.

use crate::journal;
use crate::stream_url::StreamUrl;
use reqwest::dns::{Addrs, Name, Resolve, Resolving};
use reqwest::{redirect, Client, Url};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::OnceLock;
use std::time::Duration;

const MAX_REDIRECTS: usize = 5;
const LOOKUP_TIMEOUT: Duration = Duration::from_secs(10);
const CATALOG_AGENT: &str = "IPTVSmarters/3.0.0 (VLC/3.0.18-git LibVLC/3.0.18)";
const STREAM_AGENT: &str = "VLC/3.0.18 LibVLC/3.0.18";

/// How close to the user's machine an address is.
///
/// A provider may not send the app to a closer place than the address the user
/// entered: a public server cannot reach the home network, and nothing can reach
/// this machine unless the user asked for it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Reach {
    Public,
    PrivateNetwork,
    ThisMachine,
}

impl Reach {
    pub fn of_ip(ip: IpAddr) -> Self {
        match ip {
            IpAddr::V4(ip) => Self::of_ipv4(ip),
            IpAddr::V6(ip) => {
                if let Some(mapped) = ip.to_ipv4_mapped() {
                    return Self::of_ipv4(mapped);
                }
                let first = ip.segments()[0];
                if ip.is_loopback()
                    || ip.is_unspecified()
                    || ip.is_multicast()
                    || first & 0xffc0 == 0xfe80
                {
                    Self::ThisMachine
                } else if first & 0xfe00 == 0xfc00 {
                    Self::PrivateNetwork
                } else {
                    Self::Public
                }
            }
        }
    }

    fn of_ipv4(ip: Ipv4Addr) -> Self {
        let [first, second, ..] = ip.octets();
        if ip.is_loopback()
            || ip.is_link_local()
            || ip.is_multicast()
            || ip.is_broadcast()
            || first == 0
        {
            Self::ThisMachine
        } else if ip.is_private() || (first == 100 && second & 0xc0 == 64) {
            Self::PrivateNetwork
        } else {
            Self::Public
        }
    }

    /// The farthest one: adding a local address to a public name must not open the
    /// way to that place.
    fn of_addresses(addresses: impl Iterator<Item = IpAddr>) -> Self {
        addresses.map(Self::of_ip).min().unwrap_or(Self::Public)
    }

    /// `None` when only a DNS lookup can tell.
    fn of_literal_host(url: &Url) -> Option<Self> {
        let host = url.host_str()?.trim_end_matches('.');
        if host.eq_ignore_ascii_case("localhost")
            || host.to_ascii_lowercase().ends_with(".localhost")
        {
            return Some(Self::ThisMachine);
        }
        let host = host.trim_start_matches('[').trim_end_matches(']');
        host.parse().ok().map(Self::of_ip)
    }

    pub fn allows(self, url: &StreamUrl) -> bool {
        self.allows_literal_host(url.as_url())
    }

    fn allows_literal_host(self, url: &Url) -> bool {
        Self::of_literal_host(url).is_none_or(|reach| reach <= self)
    }

    /// Reach of the address the user asked for.
    pub async fn of_entry(url: &StreamUrl) -> Self {
        if let Some(reach) = Self::of_literal_host(url.as_url()) {
            return reach;
        }
        let host = url.as_url().host_str().unwrap_or_default();
        let lookup = tokio::net::lookup_host((host, 0));
        match tokio::time::timeout(LOOKUP_TIMEOUT, lookup).await {
            Ok(Ok(addresses)) => Self::of_addresses(addresses.map(|address| address.ip())),
            // The request itself will report the failure.
            _ => Self::Public,
        }
    }
}

/// Drops addresses that are closer than allowed, after every lookup, so that a
/// name cannot pass a check and then point to this machine.
struct ReachResolver(Reach);

impl Resolve for ReachResolver {
    fn resolve(&self, name: Name) -> Resolving {
        let limit = self.0;
        Box::pin(async move {
            let host = name.as_str().to_owned();
            // `localhost` targets are refused before the lookup. Seeing the name
            // here means the system proxy uses it, which is the user's choice.
            let is_proxy = host.eq_ignore_ascii_case("localhost");
            let allowed: Vec<SocketAddr> = tokio::net::lookup_host((host.as_str(), 0))
                .await?
                .filter(|address| is_proxy || Reach::of_ip(address.ip()) <= limit)
                .collect();
            if allowed.is_empty() {
                return Err("address refused: closer than the server the user entered".into());
            }
            Ok(Box::new(allowed.into_iter()) as Addrs)
        })
    }
}

fn redirect_policy(limit: Reach) -> redirect::Policy {
    redirect::Policy::custom(move |attempt| {
        if attempt.previous().len() > MAX_REDIRECTS {
            attempt.error("too many redirects")
        } else if !matches!(attempt.url().scheme(), "http" | "https")
            || !limit.allows_literal_host(attempt.url())
        {
            attempt.error("redirect refused")
        } else {
            attempt.follow()
        }
    })
}

fn builder(reach: Reach) -> reqwest::ClientBuilder {
    Client::builder()
        // Otherwise a redirect sends the full address, password included, to a
        // third-party server.
        .referer(false)
        .redirect(redirect_policy(reach))
        .dns_resolver(std::sync::Arc::new(ReachResolver(reach)))
        .tcp_keepalive(Duration::from_secs(30))
}

/// Client for catalogs. No total time limit: a large catalog on a slow line is
/// fine as long as data keeps coming.
pub fn catalog_client(reach: Reach) -> Result<&'static Client, FetchError> {
    static CLIENTS: [OnceLock<Client>; 3] = [const { OnceLock::new() }; 3];
    let slot = &CLIENTS[reach as usize];
    if let Some(client) = slot.get() {
        return Ok(client);
    }
    let client = builder(reach)
        .user_agent(CATALOG_AGENT)
        .connect_timeout(Duration::from_secs(15))
        .read_timeout(Duration::from_secs(20))
        .pool_idle_timeout(Duration::from_secs(90))
        .build()
        .map_err(FetchError::from)?;
    Ok(slot.get_or_init(|| client))
}

/// Client for one playback session. Dropping it closes its idle connections,
/// which matters when the subscription allows a single one.
pub fn stream_client(reach: Reach) -> Result<Client, FetchError> {
    builder(reach)
        .user_agent(STREAM_AGENT)
        .connect_timeout(Duration::from_secs(10))
        .read_timeout(Duration::from_secs(12))
        // Decoding would remove `Content-Length` and break `Range`.
        .no_gzip()
        .no_brotli()
        .build()
        .map_err(FetchError::from)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FetchError {
    Status(u16),
    Timeout,
    Network,
    TooLarge,
}

impl From<reqwest::Error> for FetchError {
    fn from(error: reqwest::Error) -> Self {
        // `reqwest` prints the full address, so it is removed before logging.
        let error = error.without_url();
        let mut message = error.to_string();
        let mut source = std::error::Error::source(&error);
        while let Some(cause) = source {
            message.push_str(": ");
            message.push_str(&cause.to_string());
            source = cause.source();
        }
        journal::write("http", &message);
        if error.is_timeout() {
            Self::Timeout
        } else {
            Self::Network
        }
    }
}

/// Reads a body with a limit that also applies to the decompressed size.
pub async fn read_limited(
    response: &mut reqwest::Response,
    limit: usize,
) -> Result<Vec<u8>, FetchError> {
    let announced = response.content_length().unwrap_or(0);
    if announced > limit as u64 {
        return Err(FetchError::TooLarge);
    }
    let mut body = Vec::with_capacity(announced as usize);
    while let Some(chunk) = response.chunk().await? {
        if body.len() + chunk.len() > limit {
            return Err(FetchError::TooLarge);
        }
        body.extend_from_slice(&chunk);
    }
    Ok(body)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{FakeProvider, Reply};

    #[test]
    fn classifies_addresses() {
        for (ip, reach) in [
            ("127.0.0.1", Reach::ThisMachine),
            ("127.9.9.9", Reach::ThisMachine),
            ("0.0.0.0", Reach::ThisMachine),
            ("169.254.169.254", Reach::ThisMachine),
            ("::1", Reach::ThisMachine),
            ("::ffff:127.0.0.1", Reach::ThisMachine),
            ("fe80::1", Reach::ThisMachine),
            ("192.168.1.10", Reach::PrivateNetwork),
            ("10.0.0.1", Reach::PrivateNetwork),
            ("172.31.0.1", Reach::PrivateNetwork),
            ("100.64.0.1", Reach::PrivateNetwork),
            ("fd00::1", Reach::PrivateNetwork),
            ("93.184.216.34", Reach::Public),
            ("172.32.0.1", Reach::Public),
            ("2606:4700::1111", Reach::Public),
        ] {
            assert_eq!(Reach::of_ip(ip.parse().unwrap()), reach, "{ip}");
        }
    }

    #[test]
    fn a_name_with_a_public_address_never_opens_the_home_network() {
        for (addresses, reach) in [
            (vec!["93.184.216.34", "127.0.0.1"], Reach::Public),
            (vec!["192.168.1.10", "2606:4700::1111"], Reach::Public),
            (vec!["127.0.0.1", "192.168.1.10"], Reach::PrivateNetwork),
            (vec!["::1", "127.0.0.1"], Reach::ThisMachine),
            (vec![], Reach::Public),
        ] {
            let parsed = addresses.iter().map(|ip| ip.parse().unwrap());
            assert_eq!(Reach::of_addresses(parsed), reach, "{addresses:?}");
        }
    }

    #[test]
    fn a_public_server_cannot_point_to_a_closer_place() {
        // The URL parser normalizes the decimal, hexadecimal and short forms.
        for host in [
            "127.0.0.1",
            "2130706433",
            "0x7f.1",
            "[::1]",
            "localhost",
            "LOCALHOST.",
            "x.localhost",
            "192.168.1.1",
            "169.254.169.254",
        ] {
            let url = StreamUrl::parse(&format!("http://{host}/x")).unwrap();
            assert!(!Reach::Public.allows(&url), "{host}");
            assert!(Reach::ThisMachine.allows(&url), "{host}");
        }
        let box_address = StreamUrl::parse("http://192.168.1.1/x").unwrap();
        assert!(Reach::PrivateNetwork.allows(&box_address));
        let local = StreamUrl::parse("http://127.0.0.1/x").unwrap();
        assert!(!Reach::PrivateNetwork.allows(&local));
    }

    #[tokio::test]
    async fn names_that_resolve_to_this_machine_are_refused() {
        let blocked = ReachResolver(Reach::Public)
            .resolve("localhost.localdomain".parse().unwrap())
            .await;
        // Either unknown or refused, never an address.
        assert!(blocked.is_err());
    }

    /// The provider listens on this machine, so the policy is exercised with a
    /// client limited to the home network, reached through a proxy-free literal.
    #[tokio::test]
    async fn redirects_are_limited_in_number_and_destination() {
        let provider = FakeProvider::start(|request| {
            match request.path.trim_start_matches('/').parse::<u32>() {
                Ok(0) => Reply::text("text/plain", "arrived"),
                Ok(left) => Reply::redirect(&format!("/{}", left - 1)),
                Err(_) => Reply::redirect("http://127.0.0.1:1/x"),
            }
        });
        let client = stream_client(Reach::ThisMachine).unwrap();
        let five = client.get(provider.url("/5")).send().await.unwrap();
        assert_eq!(five.text().await.unwrap(), "arrived");
        assert!(client.get(provider.url("/6")).send().await.is_err());

        // The first hop is not a redirect, so only the second one is judged.
        let limited = stream_client(Reach::PrivateNetwork).unwrap();
        assert!(limited.get(provider.url("/1")).send().await.is_err());
        assert_eq!(provider.requests_to("/0"), 1);
    }

    #[tokio::test]
    async fn redirects_never_carry_the_previous_address() {
        let provider = FakeProvider::start(|request| {
            if request.path.starts_with("/live") {
                Reply::redirect("/cdn")
            } else {
                Reply::text("text/plain", "ok")
            }
        });
        let client = stream_client(Reach::ThisMachine).unwrap();
        client
            .get(provider.url("/live/alice/s3cret/1.ts"))
            .send()
            .await
            .unwrap();
        let last = provider.last_request().unwrap();
        assert_eq!(last.path, "/cdn");
        assert_eq!(last.header("referer"), None);
    }
}
