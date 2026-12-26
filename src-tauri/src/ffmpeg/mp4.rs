//! Moves the start of a fragmented MP4 stream to zero and remembers where it was.
//!
//! After a jump, FFmpeg starts at the key frame before the requested position.
//! With `-copyts` the fragments say which one. Browsers expect a stream that
//! starts at zero, so the times are shifted here, by the same amount for sound
//! and image.

use std::collections::HashMap;
use std::ops::Range;

/// Index boxes are small; a larger one means we lost track of the structure.
const MAX_INDEX_BOX: u64 = 16 * 1024 * 1024;

#[derive(Default)]
pub struct Rebase {
    pending: Vec<u8>,
    /// Bytes of the current media box left to forward untouched.
    forward: u64,
    timescales: HashMap<u32, u32>,
    /// Decoding delay per track. FFmpeg writes the display time of the first
    /// image where its decoding time belongs, so films with B-frames would show
    /// their image late compared to the sound.
    delays: HashMap<u32, i64>,
    start: Option<f64>,
    /// Unexpected structure: everything is forwarded as is.
    lost: bool,
}

impl Rebase {
    /// Position of the stream in the film, in seconds, once known.
    pub fn start(&self) -> Option<f64> {
        self.start
    }

    pub fn is_lost(&self) -> bool {
        self.lost
    }

    pub fn push(&mut self, input: &[u8]) -> Vec<u8> {
        self.pending.extend_from_slice(input);
        let mut output = Vec::with_capacity(self.pending.len());
        let mut read = 0;
        while read < self.pending.len() {
            if self.lost {
                output.extend_from_slice(&self.pending[read..]);
                read = self.pending.len();
                break;
            }
            let available = &self.pending[read..];
            if self.forward > 0 {
                let count = self.forward.min(available.len() as u64) as usize;
                output.extend_from_slice(&available[..count]);
                self.forward -= count as u64;
                read += count;
                continue;
            }
            let Some(header) = Header::read(available) else {
                if available.len() >= 16 {
                    self.lost = true;
                    continue;
                }
                break;
            };
            if !matches!(&header.kind, b"moov" | b"moof") {
                self.forward = header.size;
                continue;
            }
            if header.size > MAX_INDEX_BOX {
                self.lost = true;
                continue;
            }
            let size = header.size as usize;
            if available.len() < size {
                break;
            }
            let mut index = available[..size].to_vec();
            if &header.kind == b"moov" {
                self.read_timescales(&index);
            } else {
                self.shift(&mut index);
            }
            output.extend_from_slice(&index);
            read += size;
        }
        self.pending.drain(..read);
        output
    }

    fn read_timescales(&mut self, moov: &[u8]) {
        for track in children(moov, 0..moov.len(), b"moov")
            .into_iter()
            .flat_map(|moov_body| children(moov, moov_body, b"trak"))
        {
            let id = children(moov, track.clone(), b"tkhd")
                .first()
                .and_then(|body| field_after_dates(&moov[body.clone()]));
            let timescale = children(moov, track, b"mdia")
                .into_iter()
                .flat_map(|media| children(moov, media, b"mdhd"))
                .next()
                .and_then(|body| field_after_dates(&moov[body]));
            if let (Some(id), Some(timescale @ 1..)) = (id, timescale) {
                self.timescales.insert(id, timescale);
            }
        }
    }

    fn shift(&mut self, moof: &mut [u8]) {
        let mut times = Vec::new();
        for track in children(moof, 0..moof.len(), b"moof")
            .into_iter()
            .flat_map(|body| children(moof, body, b"traf"))
        {
            let id = children(moof, track.clone(), b"tfhd")
                .first()
                .and_then(|body| read_u32(&moof[body.clone()], 4));
            let timescale = id.and_then(|id| self.timescales.get(&id).copied());
            let time = children(moof, track.clone(), b"tfdt")
                .first()
                .and_then(|body| DecodeTime::read(moof, body.clone()));
            if let (Some(id), Some(timescale), Some(mut time)) = (id, timescale, time) {
                time.value -= *self.delays.entry(id).or_insert_with(|| {
                    children(moof, track, b"trun")
                        .first()
                        .and_then(|body| first_display_delay(&moof[body.clone()]))
                        .map_or(0, i64::from)
                });
                times.push((f64::from(timescale), time));
            }
        }
        let start = match self.start {
            Some(start) => start,
            None => {
                let Some(first) = times
                    .iter()
                    .map(|(timescale, time)| time.value as f64 / timescale)
                    .reduce(f64::min)
                else {
                    self.lost = true;
                    return;
                };
                self.start = Some(first);
                first
            }
        };
        for (timescale, time) in times {
            let shifted = time.value - (start * timescale).round() as i64;
            time.write(moof, shifted.max(0));
        }
    }
}

struct Header {
    kind: [u8; 4],
    size: u64,
    length: usize,
}

impl Header {
    /// `None` when the bytes are too few or do not describe a box.
    fn read(bytes: &[u8]) -> Option<Self> {
        let size = u64::from(read_u32(bytes, 0)?);
        let kind = bytes.get(4..8)?.try_into().ok()?;
        let (size, length) = if size == 1 {
            let large = bytes.get(8..16)?.try_into().ok()?;
            (u64::from_be_bytes(large), 16)
        } else {
            (size, 8)
        };
        (size >= length as u64).then_some(Self { kind, size, length })
    }
}

/// Contents of the boxes of one kind found directly inside `range`.
fn children(bytes: &[u8], range: Range<usize>, kind: &[u8; 4]) -> Vec<Range<usize>> {
    let mut found = Vec::new();
    let mut position = range.start;
    while let Some(header) = Header::read(&bytes[position..range.end]) {
        let Some(end) = usize::try_from(header.size)
            .ok()
            .and_then(|size| position.checked_add(size))
            .filter(|end| *end <= range.end)
        else {
            break;
        };
        if &header.kind == kind {
            found.push(position + header.length..end);
        }
        position = end;
    }
    found
}

fn read_u32(bytes: &[u8], offset: usize) -> Option<u32> {
    let bytes = bytes.get(offset..offset + 4)?.try_into().ok()?;
    Some(u32::from_be_bytes(bytes))
}

/// `tkhd` stores the track number, and `mdhd` the timescale, right after two
/// dates whose size depends on the version.
fn field_after_dates(body: &[u8]) -> Option<u32> {
    read_u32(body, if *body.first()? == 1 { 20 } else { 12 })
}

/// Time between decoding and showing the first sample of a `trun` box.
fn first_display_delay(body: &[u8]) -> Option<u32> {
    const DATA_OFFSET: u32 = 0x1;
    const FIRST_FLAGS: u32 = 0x4;
    const DURATION: u32 = 0x100;
    const SIZE: u32 = 0x200;
    const FLAGS: u32 = 0x400;
    const DISPLAY_DELAY: u32 = 0x800;
    let present = read_u32(body, 0)?;
    if present & DISPLAY_DELAY == 0 {
        return None;
    }
    let before = [DATA_OFFSET, FIRST_FLAGS, DURATION, SIZE, FLAGS]
        .iter()
        .filter(|field| present & **field != 0)
        .count();
    // After the flags and the number of samples.
    read_u32(body, 8 + 4 * before)
}

struct DecodeTime {
    offset: usize,
    wide: bool,
    value: i64,
}

impl DecodeTime {
    fn read(bytes: &[u8], body: Range<usize>) -> Option<Self> {
        let wide = *bytes.get(body.start)? == 1;
        let offset = body.start + 4;
        let value = if wide {
            // Signed: a sound track may start a few milliseconds before zero.
            i64::from_be_bytes(bytes.get(offset..offset + 8)?.try_into().ok()?)
        } else {
            i64::from(read_u32(bytes, offset)?)
        };
        (offset + if wide { 8 } else { 4 } <= body.end).then_some(Self {
            offset,
            wide,
            value,
        })
    }

    fn write(&self, bytes: &mut [u8], value: i64) {
        if self.wide {
            bytes[self.offset..self.offset + 8].copy_from_slice(&value.to_be_bytes());
        } else {
            let value = u32::try_from(value).unwrap_or(u32::MAX);
            bytes[self.offset..self.offset + 4].copy_from_slice(&value.to_be_bytes());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn atom(kind: &[u8; 4], body: &[u8]) -> Vec<u8> {
        let mut bytes = ((body.len() + 8) as u32).to_be_bytes().to_vec();
        bytes.extend_from_slice(kind);
        bytes.extend_from_slice(body);
        bytes
    }

    fn track(id: u32, timescale: u32) -> Vec<u8> {
        let after_dates = |value: u32| [&[0u8; 12][..], &value.to_be_bytes()].concat();
        let media = atom(b"mdia", &atom(b"mdhd", &after_dates(timescale)));
        atom(b"trak", &[atom(b"tkhd", &after_dates(id)), media].concat())
    }

    fn fragment(times: &[(u32, i64)]) -> Vec<u8> {
        let tracks: Vec<u8> = times
            .iter()
            .flat_map(|(id, time)| {
                let header = atom(b"tfhd", &[&[0u8; 4][..], &id.to_be_bytes()].concat());
                let decode = atom(
                    b"tfdt",
                    &[&[1u8, 0, 0, 0][..], &time.to_be_bytes()].concat(),
                );
                atom(b"traf", &[header, decode].concat())
            })
            .collect();
        [
            atom(b"moof", &tracks),
            atom(b"mdat", b"moof is just data here"),
        ]
        .concat()
    }

    fn film(first: &[(u32, i64)], second: &[(u32, i64)]) -> Vec<u8> {
        [
            atom(b"ftyp", b"iso5"),
            atom(b"moov", &[track(1, 1_000), track(2, 48_000)].concat()),
            fragment(first),
            fragment(second),
        ]
        .concat()
    }

    #[test]
    fn shifts_both_tracks_by_the_same_time() {
        let input = film(
            &[(1, 900_500), (2, 900 * 48_000)],
            &[(1, 901_000), (2, 901 * 48_000)],
        );
        let expected = film(&[(1, 500), (2, 0)], &[(1, 1_000), (2, 48_000)]);
        for size in [1, 7, 64, input.len()] {
            let mut rebase = Rebase::default();
            let output: Vec<u8> = input
                .chunks(size)
                .flat_map(|chunk| rebase.push(chunk))
                .collect();
            assert_eq!(output, expected, "chunks of {size}");
            assert_eq!(rebase.start(), Some(900.0));
        }
    }

    #[test]
    fn removes_the_decoding_delay_that_ffmpeg_counts_twice() {
        let samples = |delay: u32| {
            let fields = [0x0000_0a05u32, 1, 64, 0, 500, delay];
            atom(b"trun", &fields.map(u32::to_be_bytes).concat())
        };
        let track = |id: u32, time: i64, rest: Vec<u8>| {
            let header = atom(b"tfhd", &[&[0u8; 4][..], &id.to_be_bytes()].concat());
            let decode = atom(
                b"tfdt",
                &[&[1u8, 0, 0, 0][..], &time.to_be_bytes()].concat(),
            );
            atom(b"traf", &[header, decode, rest].concat())
        };
        let film = |image: i64, sound: i64, delay: u32| {
            let tracks = [track(1, image, samples(delay)), track(2, sound, Vec::new())];
            atom(b"moof", &tracks.concat())
        };
        let mut rebase = Rebase::default();
        rebase.push(&atom(
            b"moov",
            &[super::tests::track(1, 1_000), super::tests::track(2, 1_000)].concat(),
        ));
        assert_eq!(rebase.push(&film(900_080, 900_010, 80)), film(0, 10, 80));
        assert_eq!(rebase.start(), Some(900.0));
        // The delay of the first image applies to the whole film.
        assert_eq!(
            rebase.push(&film(901_080, 901_010, 40)),
            film(1_000, 1_010, 40)
        );
    }

    #[test]
    fn accepts_a_sound_track_that_starts_before_zero() {
        let mut rebase = Rebase::default();
        let output = rebase.push(&film(&[(1, 0), (2, -4_800)], &[(1, 1_000)]));
        assert_eq!(output, film(&[(1, 100), (2, 0)], &[(1, 1_100)]));
        assert_eq!(rebase.start(), Some(-0.1));
    }

    #[test]
    fn forwards_anything_it_does_not_understand() {
        let mut rebase = Rebase::default();
        let input = [vec![0u8; 40], b"not a film".to_vec()].concat();
        assert_eq!(rebase.push(&input), input);
        assert!(rebase.is_lost());
        assert_eq!(rebase.push(b"more"), b"more");
    }
}
