//! Small log file for problem reports. Every line is stripped of addresses,
//! because users paste logs in public tickets and stream URLs hold passwords.

use std::fs::{File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_FILE_BYTES: u64 = 1024 * 1024;
const MAX_LINE_CHARS: usize = 500;

static JOURNAL: OnceLock<Mutex<Journal>> = OnceLock::new();

struct Journal {
    path: PathBuf,
    file: File,
    written: u64,
}

impl Journal {
    fn open(path: PathBuf) -> std::io::Result<Self> {
        if let Some(folder) = path.parent() {
            std::fs::create_dir_all(folder)?;
        }
        let file = OpenOptions::new().create(true).append(true).open(&path)?;
        let written = file.metadata()?.len();
        Ok(Self {
            path,
            file,
            written,
        })
    }

    fn write(&mut self, line: &str) -> std::io::Result<()> {
        if self.written > MAX_FILE_BYTES {
            // The previous file is overwritten: two files at most.
            std::fs::rename(&self.path, self.path.with_extension("old.log"))?;
            *self = Self::open(self.path.clone())?;
        }
        self.file.write_all(line.as_bytes())?;
        self.written += line.len() as u64;
        Ok(())
    }
}

pub fn start(folder: &Path) {
    match Journal::open(folder.join("zkplayer.log")) {
        Ok(journal) => {
            let _ = JOURNAL.set(Mutex::new(journal));
        }
        Err(error) => eprintln!("[ZkPlayer] log file unavailable: {error}"),
    }
}

pub fn write(area: &str, message: &str) {
    let seconds = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs())
        .unwrap_or_default();
    let line = format!("{} [{area}] {}\n", format_utc(seconds), redact(message));
    if cfg!(debug_assertions) {
        eprint!("{line}");
    }
    if let Some(journal) = JOURNAL.get() {
        let mut journal = journal.lock().unwrap_or_else(|error| error.into_inner());
        if let Err(error) = journal.write(&line) {
            eprintln!("[ZkPlayer] log write failed: {error}");
        }
    }
}

/// Replaces every address by `<url>`, whatever surrounds it.
pub fn redact(text: &str) -> String {
    let mut redacted = String::with_capacity(text.len().min(MAX_LINE_CHARS));
    let mut rest = text;
    while let Some(index) = rest.find("://") {
        let scheme_start = rest[..index]
            .rfind(|c: char| !c.is_ascii_alphanumeric() && !matches!(c, '+' | '-' | '.'))
            .map_or(0, |position| {
                position + rest[position..].chars().next().map_or(1, char::len_utf8)
            });
        redacted.push_str(&rest[..scheme_start]);
        redacted.push_str("<url>");
        let tail = &rest[index..];
        let end = tail
            .find(|c: char| c.is_whitespace() || matches!(c, '\'' | '"' | '<' | '>'))
            .unwrap_or(tail.len());
        rest = &tail[end..];
    }
    redacted.push_str(rest);
    redacted
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .take(MAX_LINE_CHARS)
        .collect()
}

/// `2026-12-26T20:01:44Z`, without pulling a date library for one line.
fn format_utc(seconds: u64) -> String {
    let (days, time) = (seconds / 86_400, seconds % 86_400);
    // Days to civil date, from Howard Hinnant's public domain algorithm.
    let shifted = days + 719_468;
    let era = shifted / 146_097;
    let day_of_era = shifted % 146_097;
    let year_of_era =
        (day_of_era - day_of_era / 1_460 + day_of_era / 36_524 - day_of_era / 146_096) / 365;
    let day_of_year = day_of_era - (365 * year_of_era + year_of_era / 4 - year_of_era / 100);
    let month_index = (5 * day_of_year + 2) / 153;
    let day = day_of_year - (153 * month_index + 2) / 5 + 1;
    let month = if month_index < 10 {
        month_index + 3
    } else {
        month_index - 9
    };
    let year = year_of_era + era * 400 + u64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}Z",
        time / 3_600,
        time / 60 % 60,
        time % 60
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_addresses_wherever_they_are() {
        assert_eq!(
            redact("Error opening input file http://a.test/live/alice/s3cret/1.ts."),
            "Error opening input file <url>"
        );
        assert_eq!(
            redact("[hls] Opening 'https://a.test/x?password=s3cret' for reading, then http://b/c"),
            "[hls] Opening '<url>' for reading, then <url>"
        );
        assert_eq!(redact("é→http://a/b"), "é→<url>");
        assert_eq!(
            redact("nothing to hide: 12:34\nnext"),
            "nothing to hide: 12:34 next"
        );
    }

    #[test]
    fn formats_dates() {
        assert_eq!(format_utc(0), "1970-01-01T00:00:00Z");
        assert_eq!(format_utc(951_827_696), "2000-02-29T12:34:56Z");
        assert_eq!(format_utc(1_798_315_304), "2026-12-26T20:01:44Z");
    }

    #[test]
    fn keeps_two_files_at_most() {
        let folder = crate::test_support::temp_folder("journal");
        let mut journal = Journal::open(folder.join("zkplayer.log")).unwrap();
        journal.written = MAX_FILE_BYTES + 1;
        journal.write("after\n").unwrap();
        assert_eq!(
            std::fs::read_to_string(folder.join("zkplayer.log")).unwrap(),
            "after\n"
        );
        assert!(folder.join("zkplayer.old.log").exists());
    }
}
