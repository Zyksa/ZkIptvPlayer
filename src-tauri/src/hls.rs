//! Rewrites HLS playlists so that every entry points to the local proxy.

use crate::session::Session;
use crate::stream_url::StreamUrl;

/// `base` is the address the playlist finally came from, after redirects.
/// `folder` is the path under which the proxy serves numbered entries.
pub fn rewrite(playlist: &str, base: &StreamUrl, session: &Session, folder: &str) -> String {
    rewrite_with(playlist, |entry| {
        base.join(entry)
            .ok()
            .and_then(|url| session.register(url))
            .map_or_else(
                // Answered by a 404: the player skips the entry.
                || format!("{folder}/refused"),
                |number| format!("{folder}/{number}"),
            )
    })
}

fn rewrite_with(playlist: &str, mut replace: impl FnMut(&str) -> String) -> String {
    let mut output = String::with_capacity(playlist.len());
    for line in playlist.lines() {
        let entry = line.trim();
        if entry.starts_with('#') {
            rewrite_attributes(line, &mut output, &mut replace);
        } else if !entry.is_empty() {
            output.push_str(&replace(entry));
        }
        output.push('\n');
    }
    output
}

/// Keys, initialization segments and alternative tracks are given as `URI="…"`.
fn rewrite_attributes(line: &str, output: &mut String, replace: &mut impl FnMut(&str) -> String) {
    const ATTRIBUTE: &str = "URI=\"";
    let mut rest = line;
    while let Some(index) = rest.find(ATTRIBUTE) {
        let (before, value) = rest.split_at(index + ATTRIBUTE.len());
        let (value, after) = value.split_at(value.find('"').unwrap_or(value.len()));
        output.push_str(before);
        // Embedded keys hold their own content: there is nothing to fetch.
        if value.starts_with("data:") {
            output.push_str(value);
        } else {
            output.push_str(&replace(value));
        }
        rest = after;
    }
    output.push_str(rest);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rewrites_every_address() {
        let playlist = "#EXTM3U\r\n\
            #EXT-X-KEY:METHOD=AES-128,URI=\"keys/key.bin\",IV=0x1\r\n\
            #EXT-X-KEY:METHOD=AES-128,URI=\"data:text/plain;base64,AAAA\"\r\n\
            #EXT-X-MEDIA:TYPE=AUDIO,URI=\"fr.m3u8\",NAME=\"URI\"\r\n\
            #EXTINF:6,\r\n\
            seg-1.ts?token=a&b=c\r\n";
        let mut seen = Vec::new();
        let output = rewrite_with(playlist, |entry| {
            seen.push(entry.to_owned());
            format!("/r/{}", seen.len() - 1)
        });
        assert_eq!(seen, ["keys/key.bin", "fr.m3u8", "seg-1.ts?token=a&b=c"]);
        assert_eq!(
            output,
            "#EXTM3U\n\
            #EXT-X-KEY:METHOD=AES-128,URI=\"/r/0\",IV=0x1\n\
            #EXT-X-KEY:METHOD=AES-128,URI=\"data:text/plain;base64,AAAA\"\n\
            #EXT-X-MEDIA:TYPE=AUDIO,URI=\"/r/1\",NAME=\"URI\"\n\
            #EXTINF:6,\n\
            /r/2\n"
        );
    }

    #[test]
    fn survives_an_unfinished_attribute() {
        let output = rewrite_with("#EXT-X-MAP:URI=\"init.mp4", |_| "/r/0".to_owned());
        assert_eq!(output, "#EXT-X-MAP:URI=\"/r/0\n");
    }
}
