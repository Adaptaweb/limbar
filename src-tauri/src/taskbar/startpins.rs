//! The apps pinned in Windows' own Start with the folders made there, for Crest's Start menu (`taskbar_start_import`). Read only.
//!
//! Windows keeps them in a file it encrypts, so they come from two places that each tell a part:
//!
//! - `Export-StartLayout`, Windows' documented command: every pinned app in Start's order, those of a folder where the folder stands,
//!   but no word of the folders.
//! - Start's own window through UI Automation, which answers while Start is closed: the pinned list's tiles as they stand, each app with
//!   its id and each folder with its name, but not what is in it.
//!
//! Put side by side (`plan`), the apps the command lists between two tiles are the folder's that stands there. A folder's tile also reads
//! out how many apps it has ("Games, folder with 10 items"), which tells folders next to each other apart. Where the two do not add up
//! the apps come without a folder, and without Start's window all of them do.

use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Serialize;
use tauri::{AppHandle, Manager};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_INPROC_SERVER};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{CUIAutomation8, IUIAutomation2, TreeScope_Children, TreeScope_Descendants, UIA_AutomationIdPropertyId};
use windows::Win32::UI::WindowsAndMessaging::{FindWindowExW, GetWindowThreadProcessId};

use super::{pins, start};
use crate::launcher::{self, App, LauncherState, APPS_PREFIX};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
/// Start's window is asked for no longer than this, ms: a suspended one may not answer.
const ANSWER_MS: u32 = 3000;

/// The pins in Start's order, a folder's apps together, and the folders by their apps' ids.
#[derive(Serialize)]
pub struct StartPins {
    pins: Vec<App>,
    folders: Vec<StartFolder>,
}

#[derive(Serialize, Debug, PartialEq)]
struct StartFolder {
    name: String,
    apps: Vec<String>,
}

/// A tile of Start's pinned list.
#[derive(Debug, PartialEq, Clone)]
enum Tile {
    App(String),
    /// Its name, and how many apps it says it has when that is written in digits.
    Folder(String, Option<usize>),
}

/// A folder's name and count out of what its tile reads out: the name, then in Windows' language that it is a folder of so many.
fn folder_tile(text: &str) -> Tile {
    let (name, rest) = text.char_indices().filter(|(_, c)| [',', '、', '،', '，'].contains(c)).last().map_or((text, ""), |(at, c)| (&text[..at], &text[at + c.len_utf8()..]));
    let digits: String = rest.chars().filter(char::is_ascii_digit).collect();
    Tile::Folder(name.trim().to_owned(), digits.parse().ok())
}

/// How many apps of a run each folder in it has. `known` as their tiles say; the ones that write their number as a word (two and three,
/// in some languages) share what is left. None when it does not add up.
fn shares(known: &[Option<usize>], run: usize) -> Option<Vec<usize>> {
    let left = run.checked_sub(known.iter().flatten().sum())?;
    let unknown = known.iter().filter(|k| k.is_none()).count();
    let each = match unknown {
        0 => 0,
        1 if (1..=10).contains(&left) => left,
        _ if left % unknown == 0 && (2..=3).contains(&(left / unknown)) => left / unknown,
        _ => return None,
    };
    Some(known.iter().map(|k| k.unwrap_or(each)).collect())
}

/// The folders, each with the places its apps have in `exported` (the ids Windows' command lists, None for one Crest does not know).
fn plan(tiles: &[Tile], exported: &[Option<String>]) -> Vec<(String, std::ops::Range<usize>)> {
    let mut out = Vec::new();
    let mut waiting: Vec<(&str, Option<usize>)> = Vec::new();
    let mut at = 0;
    let mut settle = |waiting: &mut Vec<(&str, Option<usize>)>, from: usize, to: usize| {
        let known: Vec<_> = waiting.iter().map(|w| w.1).collect();
        let mut from = from;
        for ((name, _), n) in waiting.drain(..).zip(shares(&known, to - from).unwrap_or_default()) {
            out.push((name.to_owned(), from..from + n));
            from += n;
        }
    };
    for tile in tiles {
        match tile {
            Tile::Folder(name, n) => waiting.push((name, *n)),
            // An app the command does not list, or lists by another id, is passed over: the folders round it still have their numbers.
            Tile::App(id) => {
                let Some(found) = exported[at..].iter().position(|e| e.as_deref().is_some_and(|e| e.eq_ignore_ascii_case(id))) else { continue };
                settle(&mut waiting, at, at + found);
                at += found + 1;
            }
        }
    }
    settle(&mut waiting, at, exported.len());
    out
}

/// A path of the command's, which starts with the variable of its folder ("%APPDATA%\...").
fn expand(path: &str, var: impl Fn(&str) -> Option<String>) -> Option<PathBuf> {
    match path.strip_prefix('%').and_then(|p| p.split_once('%')) {
        Some((name, rest)) => Some(PathBuf::from(var(name)? + rest)),
        None => Some(PathBuf::from(path)),
    }
}

/// What `Export-StartLayout` writes: a Start entry's id, or a shortcut in the Start menu's folders.
fn exported() -> Result<Vec<serde_json::Value>, String> {
    let file = std::env::temp_dir().join(format!("crest-start-{}.json", std::process::id()));
    let _ = std::fs::remove_file(&file);
    let run = Command::new(start::system_exe(std::env::var_os("SystemRoot"), r"WindowsPowerShell\v1.0\powershell.exe"))
        .args(["-NoProfile", "-NonInteractive", "-Command", "Export-StartLayout -Path $env:CREST_START_LAYOUT"])
        .env("CREST_START_LAYOUT", &file)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .status();
    let text = std::fs::read_to_string(&file);
    let _ = std::fs::remove_file(&file);
    run.map_err(|e| e.to_string())?;
    // Windows 10 writes XML, of tiles in groups: not read.
    let layout: serde_json::Value = serde_json::from_str(text.map_err(|e| e.to_string())?.trim_start_matches('\u{feff}')).map_err(|_| "unsupported")?;
    layout.get("pinnedList").and_then(|l| l.as_array()).cloned().ok_or_else(|| "unsupported".into())
}

/// The Start entry a line of the command's names. A shortcut's by its file's name when one entry alone is called so, else by what it
/// starts (pins.rs `shortcut`). Needs COM.
fn entry(apps: &[App], pin: &serde_json::Value) -> Option<App> {
    if let Some(id) = pin.get("packagedAppId").and_then(|v| v.as_str()) {
        return launcher::entries_for(apps, Some(id), "").into_iter().next();
    }
    let path = expand(pin.get("desktopAppLink")?.as_str()?, |name| std::env::var(name).ok())?;
    let stem = path.file_stem()?.to_str()?.to_lowercase();
    let mut named = apps.iter().filter(|a| a.id.starts_with(APPS_PREFIX) && a.name.to_lowercase() == stem);
    if let (Some(app), None) = (named.next(), named.next()) {
        return Some(app.clone());
    }
    let (id, own) = pins::shortcut(apps, Path::new(&path))?;
    own.is_none().then(|| apps.iter().find(|a| a.id == id).cloned())?
}

/// Start's window: it is there from sign-in on, hidden while Start is closed.
fn start_window() -> Option<HWND> {
    let mut last = None;
    loop {
        let hwnd = unsafe { FindWindowExW(None, last, w!("Windows.UI.Core.CoreWindow"), PCWSTR::null()) }.ok().filter(|h| !h.is_invalid())?;
        let mut pid = 0;
        unsafe { GetWindowThreadProcessId(hwnd, Some(&mut pid)) };
        if crate::mixer::process_path(pid).is_some_and(|p| Path::new(&p).file_name().is_some_and(|n| n.eq_ignore_ascii_case("StartMenuExperienceHost.exe"))) {
            return Some(hwnd);
        }
        last = Some(hwnd);
    }
}

/// The tiles of Start's pinned list; none when its window is not there or does not answer. Needs COM, and never on the main thread.
fn tiles() -> Vec<Tile> {
    let read = || -> windows::core::Result<Vec<Tile>> {
        let window = start_window().ok_or_else(windows::core::Error::empty)?;
        unsafe {
            let automation: IUIAutomation2 = CoCreateInstance(&CUIAutomation8, None, CLSCTX_INPROC_SERVER)?;
            automation.SetConnectionTimeout(ANSWER_MS)?;
            automation.SetTransactionTimeout(ANSWER_MS)?;
            let pinned = automation.CreatePropertyCondition(UIA_AutomationIdPropertyId, &VARIANT::from("PinnedList"))?;
            let list = automation.ElementFromHandle(window)?.FindFirst(TreeScope_Descendants, &pinned)?;
            let found = list.FindAll(TreeScope_Children, &automation.CreateTrueCondition()?)?;
            let mut out = Vec::new();
            for i in 0..found.Length()? {
                let tile = found.GetElement(i)?;
                let id = tile.CurrentAutomationId()?.to_string();
                // "tile-P~" before a Store app's id, "tile-W~" before a desktop app's; a folder has none.
                match id.split_once('~') {
                    Some((_, id)) => out.push(Tile::App(format!("{APPS_PREFIX}{id}"))),
                    None if id.is_empty() => out.push(folder_tile(&tile.CurrentName()?.to_string())),
                    None => {}
                }
            }
            Ok(out)
        }
    };
    read().unwrap_or_default()
}

/// Windows' Start pins and their folders, for the settings. Errors: "unsupported" (Windows 10's Start), else Windows' own words.
#[tauri::command]
pub async fn taskbar_start_import(app: AppHandle) -> Result<StartPins, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let apps = launcher::apps(&app.state::<LauncherState>(), true)?;
        let list = exported()?;
        launcher::on_sta(move || {
            let entries: Vec<Option<App>> = list.iter().map(|pin| entry(&apps, pin)).collect();
            let ids: Vec<Option<String>> = entries.iter().map(|e| e.as_ref().map(|a| a.id.clone())).collect();
            let folders = plan(&tiles(), &ids)
                .into_iter()
                .map(|(name, range)| StartFolder { name, apps: ids[range].iter().flatten().cloned().collect() })
                .filter(|f| !f.apps.is_empty())
                .collect();
            StartPins { pins: entries.into_iter().flatten().collect(), folders }
        })
        .ok_or_else(|| "failed".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app(id: &str) -> Tile {
        Tile::App(id.into())
    }
    fn ids(list: &str) -> Vec<Option<String>> {
        list.chars().map(|c| (c != '?').then(|| c.to_string())).collect()
    }
    fn plans(tiles: &[Tile], list: &str) -> Vec<(String, std::ops::Range<usize>)> {
        plan(tiles, &ids(list))
    }

    #[test]
    fn a_folders_tile_gives_its_name_and_number() {
        assert_eq!(folder_tile("IA LOCAL, carpeta con elementos 4"), Tile::Folder("IA LOCAL".into(), Some(4)));
        assert_eq!(folder_tile("Work, play, folder with 12 items"), Tile::Folder("Work, play".into(), Some(12)));
        assert_eq!(folder_tile("Música, carpeta con tres elementos"), Tile::Folder("Música".into(), None));
        assert_eq!(folder_tile("Games"), Tile::Folder("Games".into(), None));
    }

    #[test]
    fn the_apps_between_two_tiles_are_the_folders() {
        let games = Tile::Folder("Games".into(), Some(3));
        let dev = Tile::Folder("Dev".into(), Some(2));
        let few = Tile::Folder("Few".into(), None);
        assert_eq!(plans(&[games.clone(), app("d"), app("e")], "abcde"), [("Games".into(), 0..3)]);
        // One Crest does not know still counts.
        assert_eq!(plans(&[app("a"), games.clone(), app("e")], "ab?de"), [("Games".into(), 1..4)]);
        // Side by side, at the end; one without its number has the rest.
        assert_eq!(plans(&[app("a"), games.clone(), dev.clone()], "abcdef"), [("Games".into(), 1..4), ("Dev".into(), 4..6)]);
        assert_eq!(plans(&[few.clone(), games.clone(), app("f")], "abcdef"), [("Few".into(), 0..2), ("Games".into(), 2..5)]);
        // A list Start shows only the first rows of: what follows is loose.
        assert_eq!(plans(&[games.clone()], "abcdef"), [("Games".into(), 0..3)]);
        // Nothing that adds up, no folder; no tiles, none either.
        assert_eq!(plans(&[games, app("c")], "abc"), []);
        assert_eq!(plans(&[], "abc"), []);
    }

    #[test]
    fn the_commands_paths_open_their_variable() {
        let var = |name: &str| (name == "APPDATA").then(|| r"C:\Users\A\AppData\Roaming".to_string());
        assert_eq!(expand(r"%APPDATA%\M\x.lnk", var), Some(PathBuf::from(r"C:\Users\A\AppData\Roaming\M\x.lnk")));
        assert_eq!(expand(r"%NONE%\x.lnk", var), None);
        assert_eq!(expand(r"C:\x.lnk", var), Some(PathBuf::from(r"C:\x.lnk")));
    }
}
