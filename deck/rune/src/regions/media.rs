//! Media in the window (deck-media spec 1, 3, 15; A10; ADR NNNN): pictures under a thread's messages and
//! files dropped on the reply box. A picture is fetched over loopback with the deck secret, from the
//! descriptor's url alone (L3, L4), never read from a path, and decoded on Rune's image workers; the
//! fetch and the upload each run on a thread of their own, so the UI thread neither waits on the deck
//! nor decodes. `MediaCache` keeps each picture by media id across view refetches; the draw only reads
//! it, and `poll` starts and takes the work.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};

use rune::image::Image;
use rune::{El, ImageCache, Waker, col, el, row, text};
use serde::Deserialize;

use crate::app::State;
use crate::client::{self, Client, Error};
pub use crate::client::{Descriptor, Refusal};
use crate::theme::{self, space, type_};

/// The most files one reply carries (deck-media A2, E3), as the deck counts them.
pub const MAX_FILES: usize = 4;
/// §2a E5, as the web box says it (`deck/ui/js/media.mjs`).
pub const FOLDER: &str = "Folders can't be attached; drop the files inside.";
/// §2a E3.
pub const TOO_MANY: &str = "A reply takes at most 4 files.";
/// The widest a picture draws in a thread, in points; a smaller one draws at its own width.
const PICTURE_W: f32 = 480.0;

/// Where one dropped file stands.
#[derive(Debug, Clone, PartialEq)]
pub enum ChipState {
    Uploading,
    /// The deck took it: the reply carries its id.
    Taken(Descriptor),
    /// Not taken, in the deck's sentence or the window's own (E3, E5, E18); `retry` when it stopped
    /// on the way (E7).
    Refused {
        said: String,
        retry: bool,
    },
}

/// One file of the reply box: name, size and state (§4 Chip).
#[derive(Debug, Clone)]
pub struct Chip {
    /// This chip's own number for the window's session: an upload's answer finds it by this.
    pub key: u64,
    /// The thread it is uploaded to.
    pub item: String,
    pub path: PathBuf,
    pub name: String,
    pub size: Option<u64>,
    pub state: ChipState,
}

impl Chip {
    fn held(&self) -> bool {
        !matches!(self.state, ChipState::Refused { .. })
    }
}

/// A picture as the window holds it.
enum Shown {
    Fetching,
    /// `seen_ready` once a poll has seen it decoded, so the view runs again at its size.
    Picture {
        image: Image,
        seen_ready: bool,
    },
    /// The deck answered 404: cleanup removed it (E9).
    Removed,
    /// It could not be fetched, or did not decode (E10).
    Broken,
}

type Fetched = (String, Shown);
type Uploaded = (u64, Result<Descriptor, Refusal>);

/// The window's pictures by media id, and the answers its fetches and uploads leave for `poll`.
pub struct MediaCache {
    images: HashMap<String, Shown>,
    decoder: Option<Arc<ImageCache>>,
    fetched: (Sender<Fetched>, Receiver<Fetched>),
    uploaded: (Sender<Uploaded>, Receiver<Uploaded>),
}

impl Default for MediaCache {
    fn default() -> MediaCache {
        MediaCache {
            images: HashMap::new(),
            decoder: None,
            fetched: mpsc::channel(),
            uploaded: mpsc::channel(),
        }
    }
}

impl std::fmt::Debug for MediaCache {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("MediaCache")
            .field("images", &self.images.len())
            .finish_non_exhaustive()
    }
}

/// A size as the chip and the removed box say it: KB under a megabyte, else MB to one place
/// (`sizeLabel` in `deck/ui/render-media.mjs`).
pub fn size_label(bytes: u64) -> String {
    const MB: f64 = 1024.0 * 1024.0;
    if bytes as f64 >= MB {
        let mb = format!("{:.1}", bytes as f64 / MB);
        format!("{} MB", mb.strip_suffix(".0").unwrap_or(&mb))
    } else {
        format!("{} KB", ((bytes as f64 / 1024.0).round() as u64).max(1))
    }
}

/// The deck to talk to: the window's own, or the address in the environment, as `act::send` finds it.
fn deck_of(deck: Option<Arc<Client>>) -> client::Result<Arc<Client>> {
    match deck {
        Some(deck) => Ok(deck),
        None => Client::from_env().map(Arc::new),
    }
}

fn wake_up(wake: &Option<Waker>) {
    if let Some(wake) = wake {
        wake();
    }
}

/// Every picture the view's thread lists under a message: a descriptor that does not parse, is not
/// an image or names no media url is passed over.
fn pictures(view: &client::View) -> Vec<Descriptor> {
    let Some(messages) = view
        .regions
        .get("thread")
        .and_then(|thread| thread.get("messages"))
        .and_then(serde_json::Value::as_array)
    else {
        return Vec::new();
    };
    messages
        .iter()
        .filter_map(|message| message.get("files")?.as_array())
        .flatten()
        .filter_map(|file| Descriptor::deserialize(file).ok())
        .filter(|file| file.kind.starts_with("image/") && client::is_media_url(&file.url))
        .collect()
}

/// Fetches `file` on a thread of its own and leaves what it made for `poll`.
fn fetch(cache: &mut MediaCache, file: Descriptor, deck: Option<Arc<Client>>, wake: Option<Waker>) {
    let decoder = cache
        .decoder
        .get_or_insert_with(|| {
            let wake = wake.clone().unwrap_or_else(|| Arc::new(|| {}));
            Arc::new(ImageCache::new(wake))
        })
        .clone();
    cache.images.insert(file.id.clone(), Shown::Fetching);
    let fetched = cache.fetched.0.clone();
    let work = move || {
        let shown = match deck_of(deck).and_then(|deck| deck.get_bytes(&file.url)) {
            // Hashed here and decoded on Rune's image workers: nothing of it on the UI thread.
            Ok(bytes) => Shown::Picture {
                image: decoder.load(bytes),
                seen_ready: false,
            },
            Err(Error::Status(404)) => Shown::Removed,
            Err(err) => {
                eprintln!("pilot-deck: {} was not fetched: {err}", file.url);
                Shown::Broken
            }
        };
        // A closed window has no one to tell.
        let _ = fetched.send((file.id, shown));
        wake_up(&wake);
    };
    if let Err(err) = std::thread::Builder::new()
        .name("pilot-deck-media".into())
        .spawn(work)
    {
        eprintln!("pilot-deck: a picture's fetch did not start: {err}");
    }
}

/// Uploads `chip`'s file on a thread of its own: the read and the post both happen there.
fn upload(cache: &MediaCache, chip: &Chip, deck: Option<Arc<Client>>, wake: Option<Waker>) {
    let (uploaded, key, item, name, path) = (
        cache.uploaded.0.clone(),
        chip.key,
        chip.item.clone(),
        chip.name.clone(),
        chip.path.clone(),
    );
    let failed = uploaded.clone();
    let work = move || {
        let answer = std::fs::read(&path)
            .map_err(|err| Refusal::Stopped(format!("{name} could not be read: {err}")))
            .and_then(|bytes| {
                deck_of(deck)
                    .map_err(|err| Refusal::Stopped(err.to_string()))?
                    .upload(&item, &name, bytes)
            });
        let _ = uploaded.send((key, answer));
        wake_up(&wake);
    };
    if let Err(err) = std::thread::Builder::new()
        .name("pilot-deck-upload".into())
        .spawn(work)
    {
        let _ = failed.send((
            key,
            Err(Refusal::Stopped(format!("the upload did not start: {err}"))),
        ));
    }
}

/// Numbers chips across every box of the session.
static NEXT_CHIP: AtomicU64 = AtomicU64::new(1);

/// Files dropped on `item`'s reply box (spec 1): each gets a chip and uploads at once. A folder (E5)
/// and a file already attached (E18) get a red chip, and a fifth (E3) the box's note; none of them is
/// uploaded. Every other limit is the deck's, said on the chip in its own words (E1, E10).
pub fn drop_files(s: &mut State, item: &str, paths: &[PathBuf]) {
    let (deck, wake) = (s.pending.deck.clone(), s.pending.wake.clone());
    let (reply, cache) = (&mut s.regions.reply, &s.regions.media);
    reply.note = None;
    for path in paths {
        let name = path
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| path.display().to_string());
        let meta = std::fs::metadata(path).ok();
        let mut chip = Chip {
            key: NEXT_CHIP.fetch_add(1, Ordering::Relaxed),
            item: item.to_string(),
            path: path.clone(),
            name: name.clone(),
            size: meta
                .as_ref()
                .filter(|meta| meta.is_file())
                .map(|meta| meta.len()),
            state: ChipState::Uploading,
        };
        let refuse = |said: String| ChipState::Refused { said, retry: false };
        if meta.as_ref().is_some_and(|meta| meta.is_dir()) {
            chip.state = refuse(FOLDER.to_string());
        } else if reply
            .chips
            .iter()
            .any(|held| held.held() && held.path == *path)
        {
            chip.state = refuse(format!("{name} is already attached."));
        } else if reply.chips.iter().filter(|held| held.held()).count() >= MAX_FILES {
            reply.note = Some(TOO_MANY.to_string());
            continue;
        } else {
            upload(cache, &chip, deck.clone(), wake.clone());
        }
        reply.chips.push(chip);
    }
}

/// Retry on a chip that stopped (E7): it uploads again from its file.
pub fn retry(s: &mut State, key: u64) {
    let (deck, wake) = (s.pending.deck.clone(), s.pending.wake.clone());
    let (reply, cache) = (&mut s.regions.reply, &s.regions.media);
    if let Some(chip) = reply.chips.iter_mut().find(|chip| chip.key == key) {
        chip.state = ChipState::Uploading;
        upload(cache, chip, deck, wake);
    }
}

/// Remove on a chip: it leaves the box, and an upload still out is answered to no one.
pub fn remove(s: &mut State, key: u64) {
    s.regions.reply.chips.retain(|chip| chip.key != key);
}

/// The window's media work, from `app::poll`: starts a fetch for each picture of the view not yet
/// held, takes what fetches and uploads left, and says whether the window should draw again.
pub fn poll(s: &mut State) -> bool {
    let (deck, wake) = (s.pending.deck.clone(), s.pending.wake.clone());
    let cache = &mut s.regions.media;
    for file in pictures(&s.view) {
        if !cache.images.contains_key(&file.id) {
            fetch(cache, file, deck.clone(), wake.clone());
        }
    }
    let mut changed = false;
    while let Ok((id, shown)) = cache.fetched.1.try_recv() {
        cache.images.insert(id, shown);
        changed = true;
    }
    for shown in cache.images.values_mut() {
        if let Shown::Picture { image, seen_ready } = shown
            && !*seen_ready
            && image.is_ready()
        {
            *seen_ready = true;
            changed = true;
        }
    }
    let answers: Vec<Uploaded> = cache.uploaded.1.try_iter().collect();
    for (key, answer) in answers {
        let regions = &mut s.regions;
        let chip = std::iter::once(&mut regions.reply)
            .chain(regions.drafts.locals_mut())
            .flat_map(|local| local.chips.iter_mut())
            .find(|chip| chip.key == key);
        // A chip removed while its file was on the way: the answer is no one's.
        let Some(chip) = chip else { continue };
        let stopped = format!("Upload of {} stopped.", chip.name);
        chip.state = match answer {
            Ok(file) => ChipState::Taken(file),
            Err(Refusal::Said(said)) => ChipState::Refused {
                retry: said == stopped,
                said,
            },
            Err(Refusal::Stopped(why)) => {
                eprintln!("pilot-deck: {stopped} {why}");
                ChipState::Refused {
                    said: stopped,
                    retry: true,
                }
            }
        };
        changed = true;
    }
    changed
}

/// A quiet line in place of a picture: the removed box (E9) or the broken one (E10).
fn quiet_box(key: String, words: String, dark: bool) -> El {
    let k = theme::tokens(dark);
    theme::content(
        row()
            .key(key)
            .padding(space::pad)
            .border(1.0, k.rule)
            .radius(theme::radius::button)
            .child(text(words).font(type_::BODY).color(k.quiet).wrap()),
        dark,
    )
}

/// One file under a message (spec 1, 3): a picture once fetched and decoded, the removed box when the
/// deck no longer holds it (E9), "could not be shown" when it would not decode (E10), else its name and
/// size. The draw reads `cache` only; `poll` fetches.
pub fn media_el(file: &Descriptor, cache: &MediaCache, dark: bool) -> El {
    let key = format!("media-{}", file.id);
    let size = size_label(file.bytes);
    let named = || {
        let k = theme::tokens(dark);
        theme::content(
            text(format!("{} ({size})", file.name))
                .key(key.clone())
                .font(type_::CAPTION)
                .color(k.quiet),
            dark,
        )
    };
    if !file.kind.starts_with("image/") || !client::is_media_url(&file.url) {
        return named();
    }
    match cache.images.get(&file.id) {
        Some(Shown::Removed) => quiet_box(
            key,
            format!("{} ({size}) was removed when its ticket closed.", file.name),
            dark,
        ),
        Some(Shown::Broken) => quiet_box(key, format!("{} could not be shown.", file.name), dark),
        Some(Shown::Picture { image, .. }) if image.error().is_some() => {
            quiet_box(key, format!("{} could not be shown.", file.name), dark)
        }
        Some(Shown::Picture { image, .. }) => match image.size() {
            // Its own width up to `PICTURE_W`; the height follows its aspect.
            Some([w, _]) => el()
                .key(key)
                .role("image")
                .label(file.name.as_str())
                .help(format!("{} ({size})", file.name))
                .w((w as f32).min(PICTURE_W))
                .radius(theme::radius::button)
                .pixels(image.pixels()),
            None => named(),
        },
        Some(Shown::Fetching) | None => named(),
    }
}

/// The chips under the reply box, and its note (E3): each a name, a size, how it stands, and Retry or
/// Remove. A refused chip says why in red; the others still send.
pub fn chips_el(chips: &[Chip], note: Option<&str>, dark: bool) -> El {
    let k = theme::tokens(dark);
    let mut list = col().key("chips").gap(space::within);
    for chip in chips {
        let key = chip.key;
        let mut line = row()
            .key(format!("chip-{key}"))
            .gap(space::pad)
            .items_center()
            .child(theme::content(
                text(chip.name.as_str())
                    .font(type_::BODY)
                    .color(theme::tokens(dark).text),
                dark,
            ));
        if let Some(size) = chip.size {
            line = line.child(text(size_label(size)).font(type_::CAPTION).color(k.quiet));
        }
        let (why, ink, retries) = match &chip.state {
            ChipState::Uploading => (Some("Uploading…".to_string()), k.quiet, false),
            ChipState::Taken(_) => (None, k.quiet, false),
            ChipState::Refused { said, retry } => (Some(said.clone()), k.accent.red, *retry),
        };
        if let Some(why) = why {
            line = line.child(theme::content(
                text(why)
                    .key(format!("chip-{key}-why"))
                    .font(type_::BODY)
                    .color(ink)
                    .wrap(),
                dark,
            ));
        }
        let button = |label: &str, id: String| {
            theme::control(
                row()
                    .key(id)
                    .role("button")
                    .label(label)
                    .padding(space::pad)
                    .border(1.0, k.rule)
                    .child(
                        text(label)
                            .font(type_::CAPTION)
                            .color(theme::tokens(dark).text),
                    ),
                dark,
            )
        };
        if retries {
            line = line.child(
                button("Retry", format!("chip-{key}-retry"))
                    .on_press(move |s: &mut State| retry(s, key)),
            );
        }
        line = line.child(
            button("Remove", format!("chip-{key}-remove"))
                .on_press(move |s: &mut State| remove(s, key)),
        );
        list = list.child(line);
    }
    if let Some(note) = note {
        list = list.child(
            text(note)
                .key("chips-note")
                .font(type_::BODY)
                .color(k.quiet),
        );
    }
    list
}
