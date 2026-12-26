//! Builds FFmpeg command lines. Pure, so that every option is tested.

/// FFmpeg only ever reads our own relay, on this machine. Without this list it
/// also opens local files, network paths and raw sockets named by a stream.
const PROTOCOLS: &str = "http,tcp";

/// Containers providers really send. Playlist formats (HLS, DASH, concat, SDP)
/// are absent because they make FFmpeg open addresses chosen by the stream.
const FORMATS: &str = "matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,mpegts,mpeg,mpegvideo,avi,flv,\
live_flv,asf,rm,ogg,wav,mp3,aac,ac3,eac3,flac,dts,h264,hevc";

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Job<'a> {
    /// Address of our relay, never the provider's.
    pub source: &'a str,
    pub live: bool,
    pub encode_video: bool,
    pub copy_audio: bool,
    /// Position among the audio tracks. `None` lets FFmpeg choose.
    pub audio_track: Option<u32>,
    pub hardware_decoding: bool,
    pub start_at: f64,
}

impl Job<'_> {
    /// Fragments then carry their position in the film, which the reader needs
    /// (see `mp4::Rebase`).
    pub fn keeps_timestamps(&self) -> bool {
        !self.live && self.start_at > 0.0
    }
}

pub fn build(job: &Job) -> Vec<String> {
    let mut args: Vec<String> = Vec::with_capacity(80);
    let mut add = |values: &[&str]| args.extend(values.iter().map(|value| (*value).to_owned()));

    // `info` prints the duration and the tracks once; `nostats` avoids the rest.
    add(&[
        "-hide_banner",
        "-nostdin",
        "-loglevel",
        "info",
        "-nostats",
        "-protocol_whitelist",
        PROTOCOLS,
        "-format_whitelist",
        FORMATS,
    ]);

    if job.encode_video && job.hardware_decoding {
        add(&["-hwaccel", "auto"]);
    }
    if job.live {
        add(&[
            "-fflags",
            "+nobuffer+discardcorrupt",
            "-flags",
            "low_delay",
            "-max_delay",
            "500000",
            "-thread_queue_size",
            "512",
        ]);
    } else {
        // Providers cut connections every few megabytes; the packets damaged at
        // the seams must not derail the decoder.
        add(&["-fflags", "+discardcorrupt"]);
    }

    // The relay detects a stalled provider after 12 s and closes the connection;
    // this longer limit is a safety net.
    add(&[
        "-rw_timeout",
        "35000000",
        "-reconnect",
        "1",
        "-reconnect_streamed",
        "1",
        "-reconnect_on_network_error",
        "1",
        "-reconnect_delay_max",
        "5",
    ]);
    if job.live {
        add(&["-reconnect_at_eof", "1"]);
    }

    if job.keeps_timestamps() {
        // Before `-i`, so that FFmpeg jumps instead of downloading everything up
        // to this point. `-noaccurate_seek` makes sound and image start from the
        // same key frame; without it the copied image would start earlier.
        let position = format!("{:.3}", job.start_at);
        add(&[
            "-copyts",
            "-start_at_zero",
            "-noaccurate_seek",
            "-ss",
            &position,
        ]);
    }
    add(&["-i", job.source]);

    if let Some(track) = job.audio_track {
        // `V` skips cover art, which MKV files store as a video track.
        let audio = format!("0:a:{track}");
        add(&["-map", "0:V:0?", "-map", &audio]);
    }
    add(&["-sn", "-dn"]);

    if job.encode_video {
        add(&[
            "-c:v",
            "libx264",
            "-preset",
            "ultrafast",
            "-tune",
            "zerolatency",
            "-crf",
            "23",
            "-pix_fmt",
            "yuv420p",
            "-vf",
            "scale=w='min(1920,iw)':h='min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
            "-tag:v",
            "avc1",
        ]);
    } else {
        add(&["-c:v", "copy"]);
    }

    if job.copy_audio {
        add(&["-c:a", "copy"]);
    } else {
        // `async=1` keeps the re-encoded sound locked to the image on long films.
        add(&[
            "-c:a",
            "aac",
            "-b:a",
            "192k",
            "-ac",
            "2",
            "-af",
            "aresample=async=1",
        ]);
    }

    // Half-second fragments: waiting for the next key frame delays the first
    // image by several seconds.
    let flags = if job.keeps_timestamps() {
        add(&["-avoid_negative_ts", "disabled"]);
        "empty_moov+default_base_moof+frag_discont"
    } else {
        add(&["-avoid_negative_ts", "make_zero"]);
        "empty_moov+default_base_moof"
    };
    add(&[
        "-movflags",
        flags,
        "-frag_duration",
        "500000",
        "-f",
        "mp4",
        "pipe:1",
    ]);
    args
}

#[cfg(test)]
mod tests {
    use super::*;

    const FILM: Job = Job {
        source: "http://127.0.0.1:5000/s/token/session/source.mkv",
        live: false,
        encode_video: false,
        copy_audio: false,
        audio_track: None,
        hardware_decoding: true,
        start_at: 0.0,
    };

    fn position(args: &[String], value: &str) -> usize {
        args.iter()
            .position(|arg| arg == value)
            .unwrap_or_else(|| panic!("{value} missing"))
    }

    fn value<'a>(args: &'a [String], option: &str) -> &'a str {
        &args[position(args, option) + 1]
    }

    #[test]
    fn restricts_protocols_and_formats_before_the_input() {
        for live in [false, true] {
            let args = build(&Job { live, ..FILM });
            let input = position(&args, "-i");
            assert_eq!(args[input + 1], FILM.source);
            for option in [
                "-protocol_whitelist",
                "-format_whitelist",
                "-rw_timeout",
                "-reconnect",
                "-reconnect_on_network_error",
            ] {
                assert!(position(&args, option) < input, "{option}");
            }
            let protocols: Vec<_> = value(&args, "-protocol_whitelist").split(',').collect();
            assert_eq!(protocols, ["http", "tcp"]);
            let formats: Vec<_> = value(&args, "-format_whitelist").split(',').collect();
            for playlist in ["hls", "dash", "concat", "sdp", "rtsp", "imf"] {
                assert!(!formats.contains(&playlist), "{playlist}");
            }
        }
    }

    #[test]
    fn seeks_before_opening_the_film() {
        let args = build(&Job {
            start_at: 900.5,
            ..FILM
        });
        let input = position(&args, "-i");
        assert!(position(&args, "-noaccurate_seek") < input);
        assert!(position(&args, "-ss") < input);
        assert_eq!(value(&args, "-ss"), "900.500");
        assert_eq!(args.iter().filter(|arg| *arg == "-ss").count(), 1);
        assert!(value(&args, "-movflags").contains("frag_discont"));
    }

    #[test]
    fn never_seeks_in_a_live_channel() {
        let args = build(&Job {
            live: true,
            start_at: 1800.0,
            ..FILM
        });
        assert!(!args.contains(&"-ss".to_owned()));
        assert_eq!(value(&args, "-reconnect_at_eof"), "1");
        assert_eq!(value(&args, "-frag_duration"), "500000");
        // Shortening the analysis made some channels fail.
        assert!(!args.contains(&"-probesize".to_owned()));
        assert!(!args.contains(&"-analyzeduration".to_owned()));
        assert!(!build(&FILM).contains(&"-reconnect_at_eof".to_owned()));
    }

    #[test]
    fn copies_or_encodes_as_asked() {
        let copy = build(&Job {
            copy_audio: true,
            ..FILM
        });
        assert_eq!(value(&copy, "-c:v"), "copy");
        assert_eq!(value(&copy, "-c:a"), "copy");
        assert!(!copy.contains(&"-af".to_owned()));
        assert!(!copy.contains(&"-hwaccel".to_owned()));

        let encode = build(&Job {
            encode_video: true,
            ..FILM
        });
        assert_eq!(value(&encode, "-c:v"), "libx264");
        assert_eq!(value(&encode, "-c:a"), "aac");
        assert!(value(&encode, "-vf").contains("min(1080,ih)"));
        assert!(position(&encode, "-hwaccel") < position(&encode, "-i"));
        let software = build(&Job {
            encode_video: true,
            hardware_decoding: false,
            ..FILM
        });
        assert!(!software.contains(&"-hwaccel".to_owned()));
    }

    #[test]
    fn selects_the_requested_audio_track() {
        let args = build(&Job {
            audio_track: Some(2),
            ..FILM
        });
        let maps: Vec<_> = args
            .windows(2)
            .filter(|pair| pair[0] == "-map")
            .map(|pair| pair[1].as_str())
            .collect();
        assert_eq!(maps, ["0:V:0?", "0:a:2"]);
        assert!(!build(&FILM).contains(&"-map".to_owned()));
    }

    /// Second barrier: even if an address escaped `StreamUrl`, FFmpeg itself must
    /// not open the user's files or raw sockets.
    #[test]
    fn ffmpeg_refuses_everything_but_the_relay() {
        use crate::test_support::{ffmpeg, run_ffmpeg, temp_folder};
        let Some(ffmpeg) = ffmpeg() else { return };
        let folder = temp_folder("local");
        let film = folder.join("film.mkv");
        let film = film.to_str().unwrap();
        run_ffmpeg(&ffmpeg, &["-f", "lavfi", "-i", "sine=d=1", film]);
        let file = format!("file:{film}");
        let list = format!("concat:{film}");
        for source in [film, &file, &list, "udp://127.0.0.1:9", "data:,x"] {
            let output = crate::ffmpeg::locate::hidden_command(&ffmpeg)
                .args(build(&Job { source, ..FILM }))
                .output()
                .unwrap();
            let log = String::from_utf8_lossy(&output.stderr);
            assert!(!output.status.success(), "{source}");
            assert!(output.stdout.is_empty(), "{source}");
            assert!(log.contains("not on whitelist"), "{source}: {log}");
        }
    }
}
