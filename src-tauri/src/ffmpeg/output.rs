//! Reads the duration and the audio tracks from what FFmpeg prints about its input.

use serde::Serialize;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct AudioTrack {
    /// Position among the audio tracks, as expected by `audioTrack`.
    pub index: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub language: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub codec: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct InputInfo {
    pub duration: Option<f64>,
    pub audio_tracks: Vec<AudioTrack>,
}

#[derive(Default)]
pub struct InfoReader {
    info: InputInfo,
    in_audio_track: bool,
    finished: bool,
}

impl InfoReader {
    /// Returns the complete description when `line` ends it.
    pub fn read(&mut self, line: &str) -> Option<InputInfo> {
        if self.finished {
            return None;
        }
        let line = line.trim();
        if line.starts_with("Stream mapping:") || line.starts_with("Output #") {
            self.finished = true;
            return Some(std::mem::take(&mut self.info));
        }
        if let Some(rest) = line.strip_prefix("Duration: ") {
            self.info.duration = parse_duration(rest);
        } else if line.starts_with("Stream #0:") {
            self.in_audio_track = false;
            if let Some((stream, description)) = line.split_once(": Audio: ") {
                self.in_audio_track = true;
                self.info.audio_tracks.push(AudioTrack {
                    index: self.info.audio_tracks.len() as u32,
                    language: parse_language(stream),
                    title: None,
                    codec: description
                        .split([' ', ','])
                        .next()
                        .filter(|codec| !codec.is_empty())
                        .map(str::to_owned),
                });
            }
        } else if self.in_audio_track {
            if let Some((key, value)) = line.split_once(':') {
                let value = value.trim();
                if key.trim_end().eq_ignore_ascii_case("title") && !value.is_empty() {
                    if let Some(track) = self.info.audio_tracks.last_mut() {
                        track.title = Some(value.chars().take(200).collect());
                    }
                }
            }
        }
        None
    }
}

/// `Stream #0:1[0x101](fre)` gives `fre`.
fn parse_language(stream: &str) -> Option<String> {
    let (_, language) = stream.strip_suffix(')')?.rsplit_once('(')?;
    (!language.is_empty() && language != "und").then(|| language.to_owned())
}

/// `01:02:03.50, start: 0.000000, bitrate: 3089 kb/s` gives 3723.5.
fn parse_duration(text: &str) -> Option<f64> {
    let mut parts = text.split([',', ' ']).next()?.split(':');
    let hours: f64 = parts.next()?.parse().ok()?;
    let minutes: f64 = parts.next()?.parse().ok()?;
    let seconds: f64 = parts.next()?.parse().ok()?;
    let total = hours * 3600.0 + minutes * 60.0 + seconds;
    (parts.next().is_none() && total > 0.0).then_some(total)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn read(log: &str) -> Option<InputInfo> {
        let mut reader = InfoReader::default();
        log.lines().find_map(|line| reader.read(line))
    }

    #[test]
    fn reads_duration() {
        assert_eq!(parse_duration("01:02:03.50, start: 0.0"), Some(3723.5));
        assert_eq!(parse_duration("N/A, bitrate: N/A"), None);
        assert_eq!(parse_duration("00:00:00.00, start: 0.0"), None);
    }

    /// Copied from FFmpeg 9.0.2.
    #[test]
    fn lists_audio_tracks_of_a_film() {
        let info = read(
            "Input #0, matroska,webm, from 'http://127.0.0.1:1/source.mkv':
  Metadata:
    title           : Le film
    ENCODER         : Lavf63.1.102
  Duration: 00:30:00.04, start: 0.000000, bitrate: 3089 kb/s
  Stream #0:0: Video: h264 (Constrained Baseline), yuv420p(tv, progressive), 1280x720 [SAR 1:1 DAR 16:9], 25 fps, 25 tbr, 1k tbn
    Metadata:
      title           : Image
  Stream #0:1(fre): Audio: ac3, 48000 Hz, mono, fltp, 192 kb/s (default)
    Metadata:
      title           : VF
      ENCODER         : Lavc63.1.102 ac3
  Stream #0:2(eng): Audio: dts (DTS-HD MA), 48000 Hz, 5.1(side), s32p (24 bit)
  Stream #0:3(und): Subtitle: subrip (srt)
    Metadata:
      title           : Forced
Stream mapping:
  Stream #0:1 -> #0:1 (ac3 (native) -> aac (native))",
        )
        .unwrap();
        assert_eq!(info.duration, Some(1800.04));
        assert_eq!(
            serde_json::to_string(&info.audio_tracks).unwrap(),
            r#"[{"index":0,"language":"fre","title":"VF","codec":"ac3"},{"index":1,"language":"eng","codec":"dts"}]"#
        );
    }

    #[test]
    fn reads_a_live_channel() {
        let info = read(
            "Input #0, mpegts, from 'http://127.0.0.1:1/source.ts':
  Duration: N/A, start: 1.400000, bitrate: N/A
  Program 1
  Stream #0:0[0x100]: Video: h264 (High) ([27][0][0][0] / 0x001B), yuv420p, 1920x1080
  Stream #0:1[0x101](und): Audio: aac (LC) ([15][0][0][0] / 0x000F), 48000 Hz, stereo, fltp, 130 kb/s
Stream mapping:",
        )
        .unwrap();
        assert_eq!(info.duration, None);
        assert_eq!(info.audio_tracks.len(), 1);
        assert_eq!(info.audio_tracks[0].language, None);
        assert_eq!(info.audio_tracks[0].codec.as_deref(), Some("aac"));
    }
}
