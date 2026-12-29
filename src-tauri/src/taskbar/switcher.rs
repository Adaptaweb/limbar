//! Crest's own Alt+Tab, in place of Windows' (store.ts `altTabWanted`). The keyboard hook (winkey.rs) hears the keys and this module, on
//! the hook's worker, sends them on to the bar of the monitor in front, whose page draws the switcher and keeps what is chosen
//! (`taskbar://switch`). The windows go with the first key: those of every monitor, the last used first.
//!
//! The page never takes the keyboard: the app in front keeps it until another window is brought forward, so a cancel changes nothing.

use std::collections::HashSet;
use std::sync::Mutex;

use serde::Serialize;
use tauri::{AppHandle, Emitter, WebviewWindow};
use windows::Win32::Foundation::HWND;

use super::{bar, keys, tasks, winkey};

/// What a key does in the switcher.
#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Act {
    /// Tab, with Shift backwards: opens the switcher too.
    Next { back: bool },
    Move(Dir),
    /// Delete: closes the chosen window.
    Close,
    /// Alt let go: the chosen window comes forward.
    Commit,
    Cancel,
}

#[derive(Clone, Copy, PartialEq, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) enum Dir {
    Left,
    Right,
    Up,
    Down,
}

/// What the bar's page hears.
#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
enum Event {
    /// `front`: the first window is the one in front, so the switcher starts on the next.
    Open { windows: Vec<tasks::Recent>, front: bool, back: bool },
    Step { back: bool },
    Move { dir: Dir },
    Close,
    Commit,
    Cancel,
}

/// The bar whose page shows the switcher, and the windows it may draw live (preview.rs).
static OPEN: Mutex<Option<(String, HashSet<isize>)>> = Mutex::new(None);

fn open() -> std::sync::MutexGuard<'static, Option<(String, HashSet<isize>)>> {
    OPEN.lock().unwrap_or_else(|e| e.into_inner())
}

/// Whether bar `label`'s switcher may show `id`'s live picture: a window it was opened with, on any monitor, still of its process.
pub(super) fn shows(label: &str, id: isize) -> bool {
    open().as_ref().is_some_and(|(l, ids)| l == label && ids.contains(&id)) && tasks::listed_pid(id).is_some()
}

pub(super) fn is_open() -> bool {
    open().is_some()
}

/// One key, on the hook's worker. False when it should have opened the switcher and no bar can show it, or no window is open.
pub(super) fn act(app: &AppHandle, act: Act) -> bool {
    let Some(label) = open().as_ref().map(|(label, _)| label.clone()) else {
        return match act {
            Act::Next { back } => begin(app, back),
            _ => true,
        };
    };
    let event = match act {
        Act::Next { back } => Event::Step { back },
        Act::Move(dir) => Event::Move { dir },
        Act::Close => Event::Close,
        Act::Commit => Event::Commit,
        Act::Cancel => Event::Cancel,
    };
    if matches!(act, Act::Commit | Act::Cancel) {
        *open() = None;
        // The page brings the window forward, which Windows allows only to the sender of the last input.
        keys::last_input();
    }
    let _ = app.emit_to(label.as_str(), "taskbar://switch", event);
    true
}

fn begin(app: &AppHandle, back: bool) -> bool {
    let Some(label) = keys::bar_in_front() else { return false };
    let (windows, front) = tasks::recent();
    if windows.is_empty() {
        return false;
    }
    *open() = Some((label.clone(), windows.iter().map(|w| w.id()).collect()));
    app.emit_to(label.as_str(), "taskbar://switch", Event::Open { windows, front, back }).is_ok()
}

/// The page closed its switcher by itself: a window clicked, a click beside it, or its bar gone.
#[tauri::command]
pub fn taskbar_switch_end(window: WebviewWindow) -> Result<(), String> {
    bar::from_bar(&window)?;
    let mut open = open();
    if open.as_ref().is_some_and(|(label, _)| label == window.label()) {
        *open = None;
        winkey::switch_ended();
    }
    Ok(())
}

/// The windows by last use: the one in front, those that were in front since Crest started, the last first, then the rest as they
/// lie on the screen, and any other listed last. Only listed ones, each once.
pub(super) fn by_use(front: Option<isize>, used: &[isize], z_order: &[isize], listed: &[isize]) -> Vec<isize> {
    let mut seen = HashSet::new();
    front.iter().chain(used).chain(z_order).chain(listed).copied().filter(|h| listed.contains(h) && seen.insert(*h)).collect()
}

/// `id` last used now.
pub(super) fn used(list: &mut Vec<isize>, id: isize) {
    list.retain(|&h| h != id);
    list.insert(0, id);
    // Windows long gone.
    list.truncate(128);
}

/// Whether `hwnd` still stands.
pub(super) fn alive(id: isize) -> bool {
    unsafe { windows::Win32::UI::WindowsAndMessaging::IsWindow(Some(HWND(id as _))) }.as_bool()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_come_by_last_use_each_once() {
        assert_eq!(by_use(Some(3), &[3, 1], &[2, 1, 3, 9], &[1, 2, 3, 4]), [3, 1, 2, 4]);
        // The desktop in front: the last app comes first.
        assert_eq!(by_use(None, &[1, 7], &[2, 1], &[1, 2]), [1, 2]);
        assert!(by_use(Some(5), &[5], &[5], &[]).is_empty());
    }

    #[test]
    fn a_window_used_again_moves_to_the_front() {
        let mut list = vec![1, 2, 3];
        used(&mut list, 3);
        used(&mut list, 4);
        assert_eq!(list, [4, 3, 1, 2]);
        (0..300).for_each(|i| used(&mut list, i));
        assert_eq!(list.len(), 128);
    }

    #[test]
    fn the_page_reads_every_key() {
        let json = |e: Event| serde_json::to_value(e).unwrap();
        assert_eq!(json(Event::Open { windows: vec![], front: true, back: false }), serde_json::json!({ "kind": "open", "windows": [], "front": true, "back": false }));
        assert_eq!(json(Event::Move { dir: Dir::Left }), serde_json::json!({ "kind": "move", "dir": "left" }));
        assert_eq!(json(Event::Commit), serde_json::json!({ "kind": "commit" }));
    }

    #[test]
    fn the_end_refuses_any_window_but_a_bar_before_anything_else() {
        let src = include_str!("switcher.rs");
        let body = &src[src.find("pub fn taskbar_switch_end").unwrap()..];
        assert!(body[body.find('{').unwrap() + 1..].trim_start().starts_with("bar::from_bar(&window)?;"));
    }
}
