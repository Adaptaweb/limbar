//! Clipboard history.
//!
//! A thread polls `GetClipboardSequenceNumber` (cheap, no window needed; on a Mac the pasteboard's change count) and
//! reads the content on every change. Password manager content is skipped.
//! History lives in memory only and is empty after a restart (privacy), but for the entries the user pinned: those are kept in
//! `clipboard-pins.bin` in the app data folder, encrypted with Windows DPAPI for this Windows user (vault.rs `protect`).

use std::io::Cursor;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use arboard::{Clipboard, ImageData};
use base64::Engine;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};
#[cfg(windows)]
use windows::core::w;
#[cfg(windows)]
use windows::Win32::Foundation::HGLOBAL;
#[cfg(windows)]
use windows::Win32::System::DataExchange::{
    CloseClipboard, GetClipboardData, GetClipboardSequenceNumber, IsClipboardFormatAvailable, OpenClipboard,
    RegisterClipboardFormatW,
};
#[cfg(windows)]
use windows::Win32::System::Memory::{GlobalLock, GlobalSize, GlobalUnlock};
#[cfg(windows)]
use windows::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL, VK_V};
#[cfg(windows)]
use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

use crate::now_ms;

// The Win32 name on a Mac too, so the call sites below are the same on both.
#[cfg(any(target_os = "macos", target_os = "linux"))]
#[allow(non_snake_case)]
unsafe fn GetClipboardSequenceNumber() -> u32 {
    crate::native::pasteboard_change_count()
}

const MAX_ITEMS: usize = 40;
/// Pinned entries stay past both limits, so they have one of their own.
const MAX_PINS: usize = 50;
/// Only the newest images are kept (stored as PNG, a screenshot is roughly 0.5–3 MB).
const MAX_IMAGES: usize = 8;
/// Texts above this (a whole log file) are not kept: 40 of them would sit in memory for days.
const MAX_TEXT_BYTES: usize = 2 * 1024 * 1024;
const THUMB_SIZE: u32 = 240;
const PREVIEW_CHARS: usize = 400;
const POLL: Duration = Duration::from_millis(300);
/// Larger image files are not loaded for a preview.
const MAX_THUMB_FILE_BYTES: u64 = 40 * 1024 * 1024;
/// Larger images (in pixels) are not kept: their RGBA copy and PNG encoding would take hundreds of MB.
const MAX_IMAGE_PIXELS: usize = 64_000_000;

enum Content {
    Text(String),
    Image(StoredImage),
    Files(Vec<PathBuf>),
}

/// A copied image, kept as PNG: raw RGBA held a 4K screenshot at 33 MB, so a few
/// screenshots in the history took hundreds of MB.
struct StoredImage {
    width: u32,
    height: u32,
    png: Vec<u8>,
    thumbnail: String,
}

impl StoredImage {
    fn new(img: ImageData<'_>) -> Option<Self> {
        if img.width.saturating_mul(img.height) > MAX_IMAGE_PIXELS {
            return None;
        }
        let rgba = image::RgbaImage::from_raw(img.width as u32, img.height as u32, img.bytes.into_owned())?;
        let thumbnail = thumbnail(&rgba)?;
        let mut png = Vec::new();
        // Fast compression: a 4K screenshot takes well under a second on the poll thread.
        let encoder = image::codecs::png::PngEncoder::new_with_quality(
            &mut png,
            image::codecs::png::CompressionType::Fast,
            image::codecs::png::FilterType::Adaptive,
        );
        rgba.write_with_encoder(encoder).ok()?;
        Some(Self { width: rgba.width(), height: rgba.height(), png, thumbnail })
    }

    fn rgba(&self) -> Option<image::RgbaImage> {
        Some(image::load_from_memory_with_format(&self.png, image::ImageFormat::Png).ok()?.to_rgba8())
    }
}

struct Entry {
    id: u64,
    content: Content,
    item: ClipItem,
}

/// What the frontend sees, without the full data.
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClipItem {
    id: u64,
    /// "text" | "link" | "image" | "files"
    kind: &'static str,
    text: String,
    /// PNG preview as a data URL (images and copied image files).
    thumbnail: Option<String>,
    /// Files: how many entries are folders (for the icon).
    folders: usize,
    /// Unix time in ms.
    copied_at: u64,
    /// Kept past the limits, a cleared history and a restart.
    pinned: bool,
}

#[derive(Default)]
pub struct ClipboardState {
    entries: Mutex<Vec<Entry>>,
    /// Last seen sequence number. Updated on our own copies so copying an entry back
    /// doesn't create a duplicate.
    last_seq: Mutex<u32>,
    next_id: Mutex<u64>,
    /// What gets recorded, see `Mode`. Set by the frontend from the enabled tools.
    mode: AtomicU8,
    /// Whether the pins' file may be written: not before it was read, nor while it could not be. Held as it is written, so an older
    /// list never lands over a newer one.
    pins_read: Mutex<bool>,
}

/// Recording modes. `ALL` is the default, so nothing is missed before the frontend reports.
/// Clipboard tool on: everything. Only Ask on (its quick actions use the latest text):
/// text only, so screenshots are never encoded. Both off: nothing is read.
const MODE_ALL: u8 = 0;
const MODE_TEXT: u8 = 1;
const MODE_OFF: u8 = 2;

#[tauri::command]
pub fn clipboard_list(state: State<'_, ClipboardState>) -> Vec<ClipItem> {
    items(&state)
}

/// `mode`: "all" | "text" | "off". Drops entries the new mode doesn't keep (frees the images).
#[tauri::command]
pub fn clipboard_mode(mode: &str, app: AppHandle, state: State<'_, ClipboardState>) {
    let mode = match mode {
        "off" => MODE_OFF,
        "text" => MODE_TEXT,
        _ => MODE_ALL,
    };
    if state.mode.swap(mode, Ordering::Relaxed) == mode {
        return;
    }
    let before = state.entries.lock().unwrap().len();
    state.entries.lock().unwrap().retain(|e| match mode {
        _ if e.item.pinned => true,
        MODE_OFF => false,
        MODE_TEXT => matches!(e.content, Content::Text(_)),
        _ => true,
    });
    if state.entries.lock().unwrap().len() != before {
        emit(&app, &state);
    }
}

#[tauri::command]
pub fn clipboard_copy(id: u64, app: AppHandle, state: State<'_, ClipboardState>) -> Result<(), String> {
    {
        let mut entries = state.entries.lock().unwrap();
        let index = entries.iter().position(|e| e.id == id).ok_or("Entry not found")?;
        let mut clipboard = Clipboard::new().map_err(|e| e.to_string())?;
        match &entries[index].content {
            Content::Text(t) => clipboard.set_text(t.clone()),
            Content::Image(img) => {
                let rgba = img.rgba().ok_or("Cannot read image")?;
                clipboard.set_image(ImageData { width: img.width as usize, height: img.height as usize, bytes: rgba.into_raw().into() })
            }
            Content::Files(files) => clipboard.set().file_list(files),
        }
        .map_err(|e| e.to_string())?;
        *state.last_seq.lock().unwrap() = unsafe { GetClipboardSequenceNumber() };

        // Move to the top with a fresh timestamp.
        let mut entry = entries.remove(index);
        entry.item.copied_at = now_ms();
        entries.insert(0, entry);
    }
    emit(&app, &state);
    Ok(())
}

/// Like `clipboard_copy`, then pastes the entry into the app that had the keyboard before the notch opened, as Win+V does; from a
/// bar's panel, into the app its Esc gives the keyboard back to (taskbar/tasks.rs `release`), as the notch notes only its own.
/// False when there is no such app, or a Mac has not allowed Crest to press keys: the entry is then only copied.
#[tauri::command]
pub fn clipboard_paste(id: u64, app: AppHandle, window: WebviewWindow, state: State<'_, ClipboardState>) -> Result<bool, String> {
    clipboard_copy(id, app.clone(), state)?;
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    if !crate::native::may_press_keys() {
        return Ok(false);
    }
    #[cfg(windows)]
    let back = if crate::taskbar::bar::is_bar_label(window.label()) { crate::taskbar::tasks::release() } else { crate::return_keyboard(&app) };
    // A Mac has no bar.
    #[cfg(not(windows))]
    let back = {
        let _ = window;
        crate::return_keyboard(&app)
    };
    let Some(target) = back else { return Ok(false) };
    // Off the main thread: a Mac brings the app forward only once that thread runs again.
    thread::spawn(move || {
        #[cfg(windows)]
        let front = || unsafe { GetForegroundWindow() }.0 as isize;
        #[cfg(any(target_os = "macos", target_os = "linux"))]
        let front = || crate::native::frontmost_pid() as isize;
        // Pressed only once the app is in front, or the keys would land in whatever is.
        if wait_for(Duration::from_millis(500), || front() == target) {
            press_paste();
        }
    });
    Ok(true)
}

/// Polls `ready` every 10 ms for up to `limit`: whether it held in time.
fn wait_for(limit: Duration, mut ready: impl FnMut() -> bool) -> bool {
    let end = Instant::now() + limit;
    loop {
        if ready() {
            return true;
        }
        if Instant::now() >= end {
            return false;
        }
        thread::sleep(Duration::from_millis(10));
    }
}

#[cfg(windows)]
fn press_paste() {
    unsafe { SendInput(&ctrl_v(), std::mem::size_of::<INPUT>() as i32) };
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
use crate::native::press_paste;

/// Ctrl+V as four key events. Virtual keys, so the keyboard layout doesn't matter.
#[cfg(windows)]
fn ctrl_v() -> [INPUT; 4] {
    let key = |vk, flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, dwFlags: flags, ..Default::default() } },
    };
    [key(VK_CONTROL, Default::default()), key(VK_V, Default::default()), key(VK_V, KEYEVENTF_KEYUP), key(VK_CONTROL, KEYEVENTF_KEYUP)]
}

#[tauri::command(async)]
pub fn clipboard_delete(id: u64, app: AppHandle, state: State<'_, ClipboardState>) {
    let pinned = {
        let mut entries = state.entries.lock().unwrap();
        let pinned = entries.iter().any(|e| e.id == id && e.item.pinned);
        entries.retain(|e| e.id != id);
        pinned
    };
    emit(&app, &state);
    if pinned {
        let _ = save_pins(&app, &state);
    }
}

/// Everything but the pinned entries.
#[tauri::command]
pub fn clipboard_clear(app: AppHandle, state: State<'_, ClipboardState>) {
    state.entries.lock().unwrap().retain(|e| e.item.pinned);
    emit(&app, &state);
}

/// Pins an entry or lets go of it. Errors: "gone", "full" (`MAX_PINS`), "failed" (not written: it is pinned until Crest quits).
#[tauri::command(async)]
pub fn clipboard_pin(id: u64, on: bool, app: AppHandle, state: State<'_, ClipboardState>) -> Result<(), String> {
    {
        let mut entries = state.entries.lock().unwrap();
        if on && entries.iter().filter(|e| e.item.pinned).count() >= MAX_PINS {
            return Err("full".into());
        }
        entries.iter_mut().find(|e| e.id == id).ok_or("gone")?.item.pinned = on;
        trim(&mut entries);
    }
    emit(&app, &state);
    save_pins(&app, &state)
}

/// The entries whose whole text, or a file's whole path, holds every word of `query`: the list the page has carries only the start of
/// a long text.
#[tauri::command(async)]
pub fn clipboard_find(query: String, state: State<'_, ClipboardState>) -> Vec<u64> {
    let query = query.to_lowercase();
    let words: Vec<&str> = query.split_whitespace().collect();
    if words.is_empty() {
        return Vec::new();
    }
    let entries = state.entries.lock().unwrap();
    entries.iter().filter(|e| holds(&e.content, &words)).map(|e| e.id).collect()
}

fn holds(content: &Content, words: &[&str]) -> bool {
    let text = match content {
        Content::Text(t) => t.to_lowercase(),
        Content::Files(files) => files.iter().map(|p| p.display().to_string().to_lowercase()).collect::<Vec<_>>().join("\n"),
        Content::Image(_) => return false,
    };
    words.iter().all(|w| text.contains(w))
}

/// A pinned entry as the file has it; pictures as PNG in Base64.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedPin {
    copied_at: u64,
    content: SavedContent,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
enum SavedContent {
    Text(String),
    Image(String),
    Files(Vec<PathBuf>),
}

impl SavedPin {
    fn of(entry: &Entry) -> Self {
        let content = match &entry.content {
            Content::Text(t) => SavedContent::Text(t.clone()),
            Content::Image(img) => SavedContent::Image(base64::engine::general_purpose::STANDARD.encode(&img.png)),
            Content::Files(files) => SavedContent::Files(files.clone()),
        };
        Self { copied_at: entry.item.copied_at, content }
    }

    /// None for a picture that no longer reads.
    fn content(self) -> Option<Content> {
        Some(match self.content {
            SavedContent::Text(t) => Content::Text(t),
            SavedContent::Files(files) => Content::Files(files),
            SavedContent::Image(b64) => {
                let png = base64::engine::general_purpose::STANDARD.decode(b64).ok()?;
                let rgba = image::load_from_memory_with_format(&png, image::ImageFormat::Png).ok()?.to_rgba8();
                Content::Image(StoredImage { width: rgba.width(), height: rgba.height(), thumbnail: thumbnail(&rgba)?, png })
            }
        })
    }
}

fn pins_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = crate::portable::app_data_dir(app).ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    Some(dir.join("clipboard-pins.bin"))
}

fn save_pins(app: &AppHandle, state: &ClipboardState) -> Result<(), String> {
    let read = state.pins_read.lock().unwrap();
    if !*read {
        return Err("failed".into());
    }
    let pins: Vec<SavedPin> = state.entries.lock().unwrap().iter().filter(|e| e.item.pinned).map(SavedPin::of).collect();
    let path = pins_path(app).ok_or("failed")?;
    if pins.is_empty() {
        return match std::fs::remove_file(&path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err("failed".into()),
            _ => Ok(()),
        };
    }
    let plain = serde_json::to_vec(&pins).map_err(|_| "failed")?;
    crate::write_atomic(&path, &seal(&plain)?).map_err(|_| "failed".into())
}

/// The pins of earlier runs into the history, as Crest starts. A file that cannot be opened now is left alone, and so are the pins of
/// this run; one that does not decrypt (another Windows user's, a damaged one) is set aside.
fn load_pins(app: &AppHandle, state: &ClipboardState) {
    let Some(path) = pins_path(app) else { return };
    let cipher = match std::fs::read(&path) {
        Ok(cipher) => Some(cipher),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return eprintln!("clipboard: the pinned entries cannot be read now: {e}"),
    };
    if let Some(cipher) = cipher {
        match open(&cipher).ok().and_then(|plain| serde_json::from_slice::<Vec<SavedPin>>(&plain).ok()) {
            Some(pins) => {
                for pin in pins {
                    let copied_at = pin.copied_at;
                    let Some(content) = pin.content() else { continue };
                    let id = next_id(state);
                    let Some(mut item) = describe(id, &content) else { continue };
                    item.copied_at = copied_at;
                    item.pinned = true;
                    state.entries.lock().unwrap().push(Entry { id, content, item });
                }
            }
            None => {
                if std::fs::rename(&path, path.with_extension("unreadable")).is_err() {
                    return;
                }
            }
        }
    }
    *state.pins_read.lock().unwrap() = true;
    emit(app, state);
}

#[cfg(windows)]
fn seal(plain: &[u8]) -> Result<Vec<u8>, String> {
    crate::vault::protect(plain)
}

#[cfg(windows)]
fn open(cipher: &[u8]) -> Result<Vec<u8>, String> {
    crate::vault::unprotect(cipher)
}

// Nothing to encrypt with here: the pins last until Crest quits.
#[cfg(not(windows))]
fn seal(_: &[u8]) -> Result<Vec<u8>, String> {
    Err("failed".into())
}

#[cfg(not(windows))]
fn open(_: &[u8]) -> Result<Vec<u8>, String> {
    Err("failed".into())
}

/// Large preview of an image entry (copied image or first image file).
#[derive(Serialize)]
pub struct Preview {
    src: String,
    width: u32,
    height: u32,
}

const PREVIEW_SIZE: u32 = 1400;

/// An entry's picture: a copied image's PNG, or the first image among copied files.
enum Picture {
    Png(Vec<u8>),
    File(PathBuf),
}

impl Picture {
    /// Copied out of the history, so the lock goes before the slow decode. None for text, an entry that is gone, files without an image.
    fn of(state: &ClipboardState, id: u64) -> Option<Self> {
        let entries = state.entries.lock().unwrap();
        match &entries.iter().find(|e| e.id == id)?.content {
            Content::Image(img) => Some(Self::Png(img.png.clone())),
            Content::Files(files) => files.iter().find(|p| is_image_file(p)).cloned().map(Self::File),
            Content::Text(_) => None,
        }
    }

    fn rgba(self) -> Option<image::RgbaImage> {
        Some(match self {
            Self::Png(png) => image::load_from_memory_with_format(&png, image::ImageFormat::Png).ok()?.to_rgba8(),
            Self::File(path) => image::open(path).ok()?.to_rgba8(),
        })
    }
}

#[tauri::command]
pub async fn clipboard_preview(id: u64, state: State<'_, ClipboardState>) -> Result<Option<Preview>, String> {
    let Some(source) = Picture::of(&state, id) else { return Ok(None) };
    tauri::async_runtime::spawn_blocking(move || {
        let rgba = source.rgba()?;
        let (width, height) = rgba.dimensions();
        let scale = (PREVIEW_SIZE as f32 / width.max(height) as f32).min(1.0);
        let (w, h) = (((width as f32 * scale) as u32).max(1), ((height as f32 * scale) as u32).max(1));
        let small = image::imageops::resize(&rgba, w, h, image::imageops::FilterType::Triangle);
        let mut png = Vec::new();
        small.write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png).ok()?;
        Some(Preview { src: format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)), width, height })
    })
    .await
    .map_err(|e| e.to_string())
}

/// What an image entry says in words: `what` "text" reads it with Windows' OCR, a line to a line; "qr" is the first QR code in it.
/// None for an entry without a picture, or nothing of that kind in it. Errors: "unsupported" (OCR off Windows), "no-ocr",
/// "failed", "unknown".
#[tauri::command]
pub async fn clipboard_read(id: u64, what: String, state: State<'_, ClipboardState>) -> Result<Option<String>, String> {
    let Some(picture) = Picture::of(&state, id) else { return Ok(None) };
    match what.as_str() {
        "qr" => tauri::async_runtime::spawn_blocking(move || picture.rgba().and_then(|img| qr_in(&img))).await.map_err(|e| e.to_string()),
        "text" => ocr_text(picture).await,
        _ => Err("unknown".into()),
    }
}

fn qr_in(img: &image::RgbaImage) -> Option<String> {
    crate::qr::decode(img.width() as usize, img.height() as usize, &crate::qr::luma_over_white(img.as_raw()))
}

#[cfg(windows)]
async fn ocr_text(picture: Picture) -> Result<Option<String>, String> {
    let read = move || picture.rgba().ok_or_else(|| "failed".to_string()).and_then(|img| crate::capture::find::read_picture(&img));
    let text = tauri::async_runtime::spawn_blocking(read).await.map_err(|e| e.to_string())??;
    Ok((!text.trim().is_empty()).then_some(text))
}

#[cfg(not(windows))]
async fn ocr_text(_: Picture) -> Result<Option<String>, String> {
    Err("unsupported".into())
}

/// Opens an image entry's QR code in the browser when it is a web link (`web_link`), read again here: the page never names the
/// address that opens. Errors: "no-qr", "not-a-link".
#[tauri::command]
pub async fn clipboard_open_qr(id: u64, state: State<'_, ClipboardState>) -> Result<(), String> {
    let picture = Picture::of(&state, id).ok_or("no-qr")?;
    let text = tauri::async_runtime::spawn_blocking(move || picture.rgba().and_then(|img| qr_in(&img))).await.map_err(|e| e.to_string())?.ok_or("no-qr")?;
    let url = web_link(&text).ok_or("not-a-link")?;
    crate::open_url(url.as_str())
}

/// A QR code's text that opens: an http or https address with a host and no name or password before it (`user@` can pass
/// one site off as another). Anything else (a Wi-Fi network, a sign-in secret, another scheme) never opens.
fn web_link(text: &str) -> Option<reqwest::Url> {
    let url = reqwest::Url::parse(text.trim()).ok()?;
    let fine = matches!(url.scheme(), "http" | "https") && url.host_str().is_some_and(|h| !h.is_empty()) && url.username().is_empty() && url.password().is_none();
    fine.then_some(url)
}

/// Texts above this are not handed out for decoding (src/features/clipboard/decode.ts looks at 100 KB at most).
const MAX_DECODE_BYTES: usize = 100_000;

/// The whole text of a text or link entry, for the decode chips: the list only carries the first `PREVIEW_CHARS`
/// characters. None for other entries, entries that are gone and texts over `MAX_DECODE_BYTES`.
#[tauri::command]
pub fn clipboard_text(id: u64, state: State<'_, ClipboardState>) -> Option<String> {
    let entries = state.entries.lock().unwrap();
    match &entries.iter().find(|e| e.id == id)?.content {
        Content::Text(t) if t.len() <= MAX_DECODE_BYTES => Some(t.trim().to_string()),
        _ => None,
    }
}

/// Ctrl+V in Shelf/Converter: files from the clipboard as paths. A copied image
/// (screenshot) is saved as PNG under Pictures/Crest and that path is returned.
#[tauri::command]
pub async fn clipboard_paste_files(app: tauri::AppHandle) -> Result<Vec<String>, String> {
    // The Pictures known folder: moved by the user or by OneDrive backup, it is not always ~/Pictures.
    let pictures = tauri::Manager::path(&app).picture_dir().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut clipboard = Clipboard::new().map_err(|e| e.to_string())?;
        if let Ok(files) = clipboard.get().file_list() {
            // The Shelf takes files only, so a copied folder counts as nothing to paste (and not as a silent success).
            let files: Vec<_> = files.iter().filter(|p| p.is_file()).collect();
            if !files.is_empty() {
                return Ok(files.iter().map(|p| p.display().to_string()).collect());
            }
        }
        // Like the history: Office adds an image of the cells to text, so copied text wins and becomes a text card.
        if clipboard.get_text().is_ok_and(|t| !t.trim().is_empty() && !is_url(t.trim())) {
            return Ok(vec![]);
        }
        let Ok(img) = clipboard.get_image() else { return Ok(vec![]) };
        let rgba = image::RgbaImage::from_raw(img.width as u32, img.height as u32, img.bytes.into_owned()).ok_or("Cannot read image")?;
        let dir = pictures.join("Limbar");
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let stamp = local_stamp();
        let mut path = dir.join(format!("Pasted {stamp}.png"));
        for n in 2.. {
            if !path.exists() {
                break;
            }
            path = dir.join(format!("Pasted {stamp} ({n}).png"));
        }
        rgba.save(&path).map_err(|e| e.to_string())?;
        Ok(vec![path.display().to_string()])
    })
    .await
    .map_err(|e| e.to_string())?
}

/// "2026-10-04 22-41-03" in local time (for file names).
#[cfg(windows)]
fn local_stamp() -> String {
    use windows::Win32::System::SystemInformation::GetLocalTime;
    let t = unsafe { GetLocalTime() };
    format!("{:04}-{:02}-{:02} {:02}-{:02}-{:02}", t.wYear, t.wMonth, t.wDay, t.wHour, t.wMinute, t.wSecond)
}

#[cfg(not(windows))]
fn local_stamp() -> String {
    jiff::Zoned::now().strftime("%Y-%m-%d %H-%M-%S").to_string()
}

pub fn spawn(app: AppHandle) {
    thread::spawn(move || {
        let formats = PrivateFormats::register();
        let state = app.state::<ClipboardState>();
        load_pins(&app, &state);
        // Ignore whatever is already in the clipboard at startup.
        *state.last_seq.lock().unwrap() = unsafe { GetClipboardSequenceNumber() };

        loop {
            thread::sleep(POLL);
            let seq = unsafe { GetClipboardSequenceNumber() };
            if seq == *state.last_seq.lock().unwrap() {
                continue;
            }

            let mode = state.mode.load(Ordering::Relaxed);
            // Another app may hold the clipboard briefly; try again next round.
            let private = if mode == MODE_OFF { Some(true) } else { formats.is_private() };
            let content = match private {
                None => None,
                Some(true) => Some(None),
                Some(false) if mode == MODE_TEXT => read_text(),
                Some(false) => read_content(),
            };
            let Some(content) = content else { continue };
            *state.last_seq.lock().unwrap() = seq;

            if let Some(content) = content {
                add(&state, content);
                emit(&app, &state);
            }
        }
    });
}

/// Formats password managers (KeePass, 1Password, Bitwarden …) use to mark content
/// as "don't record".
#[cfg(windows)]
struct PrivateFormats {
    /// Presence alone means: don't record.
    exclude: [u32; 2],
    /// Only a DWORD value of 0 means: keep out of history.
    can_include: u32,
}

#[cfg(windows)]
impl PrivateFormats {
    fn register() -> Self {
        unsafe {
            Self {
                exclude: [
                    RegisterClipboardFormatW(w!("ExcludeClipboardContentFromMonitorProcessing")),
                    RegisterClipboardFormatW(w!("Clipboard Viewer Ignore")),
                ],
                can_include: RegisterClipboardFormatW(w!("CanIncludeInClipboardHistory")),
            }
        }
    }

    /// `None` = the clipboard is held by another app right now (retry).
    fn is_private(&self) -> Option<bool> {
        let available = |f: u32| f != 0 && unsafe { IsClipboardFormatAvailable(f) }.is_ok();
        if self.exclude.iter().any(|&f| available(f)) {
            return Some(true);
        }
        if !available(self.can_include) {
            return Some(false);
        }
        Some(read_dword(self.can_include)? == Some(0))
    }
}

/// On a Mac the marks are pasteboard types, read on each change (macos/mod.rs).
#[cfg(any(target_os = "macos", target_os = "linux"))]
struct PrivateFormats;

#[cfg(any(target_os = "macos", target_os = "linux"))]
impl PrivateFormats {
    fn register() -> Self {
        PrivateFormats
    }

    fn is_private(&self) -> Option<bool> {
        Some(crate::native::pasteboard_is_private())
    }
}

/// `None` = the clipboard could not be opened; `Some(None)` = the format holds no DWORD.
#[cfg(windows)]
fn read_dword(format: u32) -> Option<Option<u32>> {
    unsafe {
        OpenClipboard(None).ok()?;
        let value = GetClipboardData(format).ok().and_then(|handle| {
            let global = HGLOBAL(handle.0);
            let ptr = GlobalLock(global) as *const u32;
            let value = (!ptr.is_null() && GlobalSize(global) >= 4).then(|| *ptr);
            let _ = GlobalUnlock(global);
            value
        });
        let _ = CloseClipboard();
        Some(value)
    }
}

/// `None` = not readable right now (retry), `Some(None)` = nothing useful.
fn read_content() -> Option<Option<Content>> {
    let mut clipboard = Clipboard::new().ok()?;
    if let Ok(files) = clipboard.get().file_list() {
        if !files.is_empty() {
            return Some(Some(Content::Files(files)));
        }
    }
    let text = clipboard.get_text().ok().filter(|t| !t.trim().is_empty());
    if text.as_ref().is_some_and(|t| t.len() > MAX_TEXT_BYTES) {
        return Some(None);
    }
    // Browsers often add the image URL as text on "Copy image", so the image wins.
    // Office adds an image of the cells to text, so text wins there, and that image is not even decoded.
    let image = match &text {
        Some(t) if !is_url(t.trim()) => None,
        _ => clipboard.get_image().ok(),
    };

    Some(match (text, image) {
        (Some(_), Some(img)) => StoredImage::new(img).map(Content::Image),
        (Some(t), None) => Some(Content::Text(t)),
        (None, Some(img)) => StoredImage::new(img).map(Content::Image),
        (None, None) => None,
    })
}

/// Text only (no files, no image is read or encoded).
fn read_text() -> Option<Option<Content>> {
    let mut clipboard = Clipboard::new().ok()?;
    Some(clipboard.get_text().ok().filter(|t| !t.trim().is_empty() && t.len() <= MAX_TEXT_BYTES).map(Content::Text))
}

fn is_url(text: &str) -> bool {
    !text.contains(char::is_whitespace)
        && (text.starts_with("http://") || text.starts_with("https://") || text.starts_with("www."))
}

/// The same text, or the same picture: copying an entry back from the history must not add it a second time. Pictures are
/// compared by size and PNG bytes, which is exact because the encoder gives the same bytes for the same pixels.
fn same(a: &Content, b: &Content) -> bool {
    match (a, b) {
        (Content::Text(a), Content::Text(b)) => a == b,
        (Content::Image(a), Content::Image(b)) => a.width == b.width && a.height == b.height && a.png == b.png,
        _ => false,
    }
}

fn add(state: &ClipboardState, content: Content) {
    // Same text or picture copied again: move the existing entry to the top.
    if matches!(content, Content::Text(_) | Content::Image(_)) {
        let mut entries = state.entries.lock().unwrap();
        if let Some(i) = entries.iter().position(|e| same(&e.content, &content)) {
            let mut entry = entries.remove(i);
            entry.item.copied_at = now_ms();
            entries.insert(0, entry);
            return;
        }
    }

    let id = next_id(state);
    // Outside the lock: a file thumbnail decodes an image and would block the history commands.
    let Some(item) = describe(id, &content) else { return };
    let mut entries = state.entries.lock().unwrap();
    entries.insert(0, Entry { id, content, item });
    trim(&mut entries);
}

fn next_id(state: &ClipboardState) -> u64 {
    let mut next = state.next_id.lock().unwrap();
    *next += 1;
    *next
}

/// The newest `MAX_ITEMS` entries, `MAX_IMAGES` pictures among them, and every pinned one, which counts for neither.
fn trim(entries: &mut Vec<Entry>) {
    let (mut kept, mut images) = (0, 0);
    entries.retain(|e| {
        if e.item.pinned {
            return true;
        }
        if matches!(e.content, Content::Image(_)) {
            images += 1;
            if images > MAX_IMAGES {
                return false;
            }
        }
        kept += 1;
        kept <= MAX_ITEMS
    });
}

fn describe(id: u64, content: &Content) -> Option<ClipItem> {
    let copied_at = now_ms();
    Some(match content {
        Content::Text(t) => {
            let trimmed = t.trim();
            ClipItem {
                id,
                kind: if is_url(trimmed) { "link" } else { "text" },
                text: trimmed.chars().take(PREVIEW_CHARS).collect(),
                thumbnail: None,
                folders: 0,
                copied_at,
                pinned: false,
            }
        }
        Content::Image(img) => {
            ClipItem {
                id,
                kind: "image",
                text: format!("{} × {}", img.width, img.height),
                thumbnail: Some(img.thumbnail.clone()),
                folders: 0,
                copied_at,
                pinned: false,
            }
        }
        Content::Files(files) => {
            let names: Vec<String> = files
                .iter()
                .map(|p| p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| p.display().to_string()))
                .collect();
            // First image file as preview, so copied photos look like photos.
            let thumbnail = files.iter().find(|p| is_image_file(p)).and_then(|p| file_thumbnail(p));
            let folders = files.iter().filter(|p| p.is_dir()).count();
            ClipItem { id, kind: "files", text: names.join("\n"), thumbnail, folders, copied_at, pinned: false }
        }
    })
}

pub fn is_image_file(path: &Path) -> bool {
    path.extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .is_some_and(|e| crate::convert::IMAGE_IN.contains(&e.as_str()))
}

pub fn file_thumbnail(path: &Path) -> Option<String> {
    let meta = std::fs::metadata(path).ok()?;
    if meta.len() > MAX_THUMB_FILE_BYTES {
        return None;
    }
    // Decoding a cloud-only file would download it.
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const OFFLINE: u32 = 0x1000;
        const RECALL_ON_DATA_ACCESS: u32 = 0x40_0000;
        if meta.file_attributes() & (OFFLINE | RECALL_ON_DATA_ACCESS) != 0 {
            return None;
        }
    }
    thumbnail(&image::open(path).ok()?.to_rgba8())
}

pub(crate) fn thumbnail(rgba: &image::RgbaImage) -> Option<String> {
    let scale = (THUMB_SIZE as f32 / rgba.width().max(rgba.height()) as f32).min(1.0);
    let (w, h) = (((rgba.width() as f32 * scale) as u32).max(1), ((rgba.height() as f32 * scale) as u32).max(1));
    let small = image::imageops::thumbnail(rgba, w, h);
    let mut png = Vec::new();
    small.write_to(&mut Cursor::new(&mut png), image::ImageFormat::Png).ok()?;
    Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)))
}

fn items(state: &ClipboardState) -> Vec<ClipItem> {
    state.entries.lock().unwrap().iter().map(|e| e.item.clone()).collect()
}

fn emit(app: &AppHandle, state: &ClipboardState) {
    let _ = app.emit("clipboard://update", items(state));
}

#[cfg(test)]
mod tests {
    #[test]
    fn only_a_web_link_in_a_qr_code_opens() {
        let opens = |t: &str| super::web_link(t).map(|u| u.to_string());
        assert_eq!(opens(" https://example.com/menu?table=12 ").as_deref(), Some("https://example.com/menu?table=12"));
        assert_eq!(opens("http://192.168.1.20:8080/").as_deref(), Some("http://192.168.1.20:8080/"));
        for no in [
            "javascript:alert(1)",
            "file:///C:/Windows/System32/cmd.exe",
            "ms-settings:privacy",
            "otpauth://totp/Crest:me?secret=JBSWY3DPEHPK3PXP",
            "WIFI:S:Home;T:WPA;P:secret;;",
            "https://google.com@evil.example/",
            "https://user:pass@example.com/",
            "example.com",
            "",
        ] {
            assert!(opens(no).is_none(), "{no}");
        }
    }

    /// Windows' OCR on a real screenshot from the docs, light text on dark. Ignored by default: it needs an OCR language on the PC
    /// (`cargo test --lib ocr_reads -- --ignored`).
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn ocr_reads_a_screenshot_line_by_line() {
        let img = image::open(concat!(env!("CARGO_MANIFEST_DIR"), "/../docs/media/features/clipboard.png")).unwrap().to_rgba8();
        let text = crate::capture::find::read_picture(&img).unwrap();
        let lines: Vec<&str> = text.lines().collect();
        assert!(lines.contains(&"Clipboard") && lines.contains(&"Nothing copied yet"), "{text}");
    }

    #[test]
    fn the_same_text_or_picture_is_one_entry() {
        let image = |png: &[u8]| Content::Image(StoredImage { width: 2, height: 1, png: png.to_vec(), thumbnail: String::new() });
        assert!(same(&image(b"a"), &image(b"a")));
        assert!(!same(&image(b"a"), &image(b"b")), "other pixels");
        assert!(!same(&image(b"a"), &Content::Text("a".into())));
        assert!(same(&Content::Text("x".into()), &Content::Text("x".into())));
        let other_size = Content::Image(StoredImage { width: 1, height: 2, png: b"a".to_vec(), thumbnail: String::new() });
        assert!(!same(&image(b"a"), &other_size));
    }

    use super::*;

    fn entry(id: u64, content: Content, pinned: bool) -> Entry {
        let mut item = describe(id, &content).unwrap();
        item.pinned = pinned;
        Entry { id, content, item }
    }

    #[test]
    fn pinned_entries_outlive_the_limits_and_count_for_none() {
        let text = |id: u64, pinned| entry(id, Content::Text(format!("t{id}")), pinned);
        let mut entries: Vec<Entry> = (0..60).map(|id| text(id, id >= 58)).collect();
        trim(&mut entries);
        assert_eq!(entries.len(), MAX_ITEMS + 2);
        assert!(entries.iter().any(|e| e.id == 59) && !entries.iter().any(|e| e.id == 40));
        let image = |id: u64| entry(id, Content::Image(StoredImage { width: 1, height: 1, png: vec![id as u8], thumbnail: String::new() }), id == 0);
        let mut entries: Vec<Entry> = (0..12).map(image).collect();
        trim(&mut entries);
        assert_eq!(entries.len(), MAX_IMAGES + 1);
    }

    #[test]
    fn a_pin_comes_back_as_it_was() {
        let img = StoredImage::new(ImageData { width: 2, height: 1, bytes: vec![1, 2, 3, 255, 4, 5, 6, 255].into() }).unwrap();
        for content in [Content::Text("  hola\n".into()), Content::Image(img), Content::Files(vec![PathBuf::from("C:/a/b.txt")])] {
            let before = entry(1, content, true);
            let json = serde_json::to_vec(&SavedPin::of(&before)).unwrap();
            let after = serde_json::from_slice::<SavedPin>(&json).unwrap();
            assert_eq!(after.copied_at, before.item.copied_at);
            match (after.content().unwrap(), &before.content) {
                (Content::Files(a), Content::Files(b)) => assert_eq!(&a, b),
                (a, b) => assert!(same(&a, b)),
            }
        }
    }

    #[test]
    fn a_search_reads_the_whole_text_and_the_whole_path() {
        let long = Content::Text(format!("{} Factura FINAL", "x ".repeat(PREVIEW_CHARS)));
        assert!(holds(&long, &["final", "factura"]) && !holds(&long, &["final", "otra"]));
        assert!(holds(&Content::Files(vec![PathBuf::from("C:/Docs/Informe.pdf")]), &["docs", "informe"]));
    }

    /// A UI-like tile: flat panels with rows of pseudo-random "glyphs" (fixed seed), like a window of text.
    fn ui_tile() -> image::RgbaImage {
        let mut seed = 0x2545_f491u32;
        let mut next = move || { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; seed };
        let glyphs: Vec<u32> = (0..64 * 40).map(|_| next()).collect();
        image::RgbaImage::from_fn(512, 320, |x, y| {
            let panel = if x < 140 { [32, 33, 38, 255] } else { [24, 24, 28, 255] };
            let (col, row) = (x / 8, y / 8);
            let ink = y % 8 < 6 && x % 8 < 6 && glyphs[(row * 64 + col) as usize % glyphs.len()] % 3 != 0;
            image::Rgba(if ink && y > 24 { [220, 222, 228, 255] } else { panel })
        })
    }

    /// A 4K "screenshot" tiled from a UI-like tile: round trip is lossless and far smaller than RGBA.
    #[test]
    fn stored_image_is_lossless_and_compact() {
        let tile = ui_tile();
        let (w, h) = (3840, 2160);
        let shot = image::RgbaImage::from_fn(w, h, |x, y| *tile.get_pixel(x % tile.width(), y % tile.height()));
        let raw = shot.as_raw().len();

        let started = std::time::Instant::now();
        let stored = StoredImage::new(ImageData { width: w as usize, height: h as usize, bytes: shot.as_raw().clone().into() }).unwrap();
        let encode = started.elapsed();
        let started = std::time::Instant::now();
        let back = stored.rgba().unwrap();
        let decode = started.elapsed();

        println!("raw {} MB → png {:.2} MB, encode {encode:?}, decode {decode:?}", raw / 1_048_576, stored.png.len() as f64 / 1_048_576.0);
        assert_eq!((stored.width, stored.height), (w, h));
        assert!(back == shot, "pixels changed");
        assert!(stored.png.len() * 5 < raw, "not compressed enough");
        assert!(stored.thumbnail.starts_with("data:image/png;base64,"));
    }

    #[test]
    fn wait_for_stops_once_ready() {
        let mut polls = 0;
        assert!(wait_for(Duration::from_secs(5), || {
            polls += 1;
            polls == 3
        }));
        assert_eq!(polls, 3);
    }

    #[test]
    fn wait_for_gives_up_after_the_limit() {
        let started = std::time::Instant::now();
        assert!(!wait_for(Duration::from_millis(60), || false));
        assert!(started.elapsed() >= Duration::from_millis(60));
    }

    /// V let go before Ctrl: the other way round the app sees a plain "v" typed.
    #[cfg(windows)]
    #[test]
    fn ctrl_v_lets_go_of_v_before_ctrl() {
        let keys: Vec<_> = ctrl_v().iter().map(|i| unsafe { (i.Anonymous.ki.wVk, i.Anonymous.ki.dwFlags.contains(KEYEVENTF_KEYUP)) }).collect();
        assert_eq!(keys, [(VK_CONTROL, false), (VK_V, false), (VK_V, true), (VK_CONTROL, true)]);
    }
}
