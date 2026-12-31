//! The Rune deck's local view state, never the store's (A4): what the user hid, folded, opened and
//! widened, kept in `rune-deck.json` beside the store (`~/.claude/pilot`) so it survives a restart. Ids,
//! names and numbers only: no secret and no message text is ever written here.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use rune::Tracked;
use serde::{Deserialize, Deserializer, Serialize};

use crate::app::ZOOMS;

const FILE: &str = "rune-deck.json";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(default)]
pub struct Prefs {
    /// The window's zoom, one of `app::ZOOMS` (A2); a file from before rune-polish S2 has none,
    /// which is 100 %, as is one it cannot read or one off the table's ends.
    #[serde(deserialize_with = "zoom_or_one")]
    pub zoom: f32,
    /// Each open thread the user marked seen, at the pilot's write count it had then.
    pub seen: Tracked<BTreeMap<String, u32>>,
    /// Each repository's folded rows.
    pub folds: Tracked<BTreeMap<String, BTreeSet<String>>>,
    pub open_panels: BTreeSet<String>,
    /// The side area's one width, every pane's; none until the user drags it. A file from before
    /// S28 carries per-panel `sizes` instead, which loading skips.
    pub side_width: Option<f32>,
    /// The side area was dragged below its minimum, so only the word tabs show.
    pub side_hidden: bool,
    /// Each pane's height the user dragged its border to; a pane not here is as tall as its
    /// contents.
    pub pane_heights: BTreeMap<String, f32>,
    /// The open panes folded to their heading row; a pane shut and opened again keeps its fold.
    pub folded_panels: BTreeSet<String>,
    pub hidden_reports: Tracked<BTreeSet<String>>,
    /// The archive list's sort as the user last pressed it; a file from before archive-page S18 has
    /// none, which is Date, newest first, as is one it cannot read (a column a later build added).
    #[serde(deserialize_with = "or_default")]
    pub archive_sort: ArchiveSort,
}

impl Default for Prefs {
    fn default() -> Prefs {
        Prefs {
            zoom: 1.0,
            seen: Tracked::default(),
            folds: Tracked::default(),
            open_panels: BTreeSet::new(),
            side_width: None,
            side_hidden: false,
            pane_heights: BTreeMap::new(),
            folded_panels: BTreeSet::new(),
            hidden_reports: Tracked::default(),
            archive_sort: ArchiveSort::default(),
        }
    }
}

/// The zoom as written when it is a number within the levels' ends, else 1: a zoom that cannot be
/// read costs the zoom, not every other pref with it.
fn zoom_or_one<'de, D: Deserializer<'de>>(d: D) -> Result<f32, D::Error> {
    let (min, max) = (ZOOMS[0], ZOOMS[ZOOMS.len() - 1]);
    Ok(serde_json::Value::deserialize(d)?
        .as_f64()
        .map(|k| k as f32)
        .filter(|k| (min..=max).contains(k))
        .unwrap_or(1.0))
}

/// The sort as written, or the default when it cannot be read: an unknown sort costs the sort, not
/// every other pref with it, which a failed `load` would.
fn or_default<'de, D: Deserializer<'de>>(d: D) -> Result<ArchiveSort, D::Error> {
    Ok(ArchiveSort::deserialize(serde_json::Value::deserialize(d)?).unwrap_or_default())
}

/// The archive list's sort: a column and whether it runs ascending.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ArchiveSort {
    pub column: Column,
    pub ascending: bool,
}

/// A column the archive list sorts by, pressed as `archive-sort-<column>`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Column {
    Date,
    Kind,
    Title,
}

impl Default for ArchiveSort {
    fn default() -> ArchiveSort {
        ArchiveSort {
            column: Column::Date,
            ascending: false,
        }
    }
}

impl Prefs {
    /// The prefs in `dir`; a missing, unreadable or malformed file is the default, never an error,
    /// since a lost fold is cheaper than a window that will not open.
    pub fn load(dir: &Path) -> Prefs {
        std::fs::read_to_string(dir.join(FILE))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default()
    }

    /// Writes the prefs beside a temporary copy and renames it over the file, so a crash mid-write
    /// leaves the last whole file rather than half of one.
    pub fn save(&self, dir: &Path) -> std::io::Result<()> {
        std::fs::create_dir_all(dir)?;
        let temp = dir.join(format!("{FILE}.tmp"));
        std::fs::write(&temp, serde_json::to_vec_pretty(self)?)?;
        std::fs::rename(&temp, dir.join(FILE))
    }
}

/// Where the prefs live: the store's dir as the client reads it, `PILOT_DECK_DIR` or `~/.claude/pilot`,
/// so a scratch deck's window keeps its prefs with the scratch store and never touches the user's.
pub fn dir() -> Option<PathBuf> {
    crate::client::deck_dir().ok()
}
