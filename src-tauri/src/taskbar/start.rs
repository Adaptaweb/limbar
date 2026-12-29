//! Windows' own Start and its Win+X menu, opened from the bar's Start button, and Windows' Search, Task view, widgets, Show
//! desktop and On-Screen Keyboard from the bar's Windows buttons (Windows only).
//!
//! The button sends the Windows key, or Win+X for a right click, once Explorer's process may take the front: no taskbar window
//! is looked for, so it works with Windows' taskbar hidden. The Windows key opens Start on the main monitor alone, so the Start
//! button of another monitor's bar presses the one on Explorer's own taskbar there, hidden as it is, through UI Automation
//! (`press_start`), and sends the key when there is none. A click on the bar brings the
//! bar to the front, which closes Start before the click arrives: Windows says when Start shows and hides (`IAppVisibility`),
//! and a click that comes just after it hid only leaves it closed and gives the keyboard back to the app that had it (tasks.rs
//! `release`).
//!
//! While the bar runs, one MTA thread holds the visibility sink (`begin`, `end`), advised again for a restarted Explorer
//! (`rearm`) and every `RETRY_MS` while it cannot be. The sink runs on a COM thread: it only stores Start's state and wakes the
//! display poll, so it never waits.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex, MutexGuard};
use std::thread::JoinHandle;
use std::time::Instant;

use windows::core::{implement, w, BOOL, HSTRING, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HANDLE, HWND, WAIT_EVENT, WAIT_OBJECT_0, WAIT_TIMEOUT};
use windows::Win32::Graphics::Gdi::{MonitorFromWindow, HMONITOR, MONITOR_DEFAULTTONEAREST};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
use windows::Win32::Security::Authentication::Identity::{GetUserNameExW, NameDisplay};
use windows::Win32::System::Threading::{CreateEventW, SetEvent, WaitForMultipleObjects, INFINITE};
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Accessibility::{
    CUIAutomation, IUIAutomation, IUIAutomationTogglePattern, TreeScope_Descendants, UIA_AutomationIdPropertyId, UIA_TogglePatternId,
};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_A, VK_LWIN, VK_S, VK_SPACE, VK_TAB,
    VK_K, VK_W, VK_X,
};
use windows::Win32::UI::Shell::{
    AppVisibility, IAppVisibility, IAppVisibilityEvents, IAppVisibilityEvents_Impl, IShellDispatch4, Shell, ShellExecuteW,
    MONITOR_APP_VISIBILITY,
};
use windows::Win32::UI::WindowsAndMessaging::{AllowSetForegroundWindow, FindWindowExW, ASFW_ANY, SW_SHOWNORMAL};

use super::{bar, explorer, tasks};
use crate::launcher;

/// A click this soon after Start hid came while it showed: the click on the bar hid it on its way.
const JUST_CLOSED_MS: u64 = 500;
/// `CLOSED_AT` before Start has hidden once in this run.
const NEVER: u64 = u64::MAX;
/// Start is watched again this often while it cannot be (no Explorer yet at sign-in, say).
const RETRY_MS: u32 = 30_000;

/// Start shows now, as the sink last heard.
static OPEN: AtomicBool = AtomicBool::new(false);
/// When Start last hid, in ms since `BASE`.
static CLOSED_AT: AtomicU64 = AtomicU64::new(NEVER);
/// The monitor whose bar was last asked to open Start, until Start shows; 0 for the main one, where the Windows key opens it.
static ASKED: AtomicIsize = AtomicIsize::new(0);
/// The monitor Start last showed on, as `ASKED`.
static ON: AtomicIsize = AtomicIsize::new(0);
static BASE: LazyLock<Instant> = LazyLock::new(Instant::now);
/// The visibility thread's stop event and the thread, while it runs.
static THREAD: Mutex<Option<(isize, JoinHandle<()>)>> = Mutex::new(None);
/// The thread's re-arm event while it runs, else 0: read without a lock by the taskbar thread (`rearm`).
static REARM: AtomicIsize = AtomicIsize::new(0);

#[derive(Debug, PartialEq)]
enum Click {
    Open,
    Close,
}

/// A click on the Start button opens Start, unless Start shows or that click has just hidden it: then it only stays closed. A
/// click on another monitor's bar than the one Start showed on (`same` false) opens it there.
fn start_click(visible: bool, closed_ms_ago: Option<u64>, same: bool) -> Click {
    if !same {
        return Click::Open;
    }
    if visible || closed_ms_ago.is_some_and(|ms| ms <= JUST_CLOSED_MS) { Click::Close } else { Click::Open }
}

/// Each key down in order, then up in reverse, so a chord lets go of its last key first, marked as Crest's own (winkey.rs). Virtual keys, so the keyboard
/// layout does not matter.
fn keys(vks: &[VIRTUAL_KEY]) -> Vec<INPUT> {
    let key = |vk, flags| INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, dwFlags: flags, dwExtraInfo: super::winkey::OURS, ..Default::default() } } };
    vks.iter().map(|&vk| key(vk, KEYBD_EVENT_FLAGS(0))).chain(vks.iter().rev().map(|&vk| key(vk, KEYEVENTF_KEYUP))).collect()
}

/// Start shows now.
pub(crate) fn open() -> bool {
    OPEN.load(Ordering::SeqCst)
}

fn now_ms() -> u64 {
    BASE.elapsed().as_millis() as u64
}

/// How long ago Start hid, in ms; None until it has hidden once in this run.
fn closed_ms_ago() -> Option<u64> {
    Some(CLOSED_AT.load(Ordering::SeqCst)).filter(|&at| at != NEVER).map(|at| now_ms().saturating_sub(at))
}

fn thread() -> MutexGuard<'static, Option<(isize, JoinHandle<()>)>> {
    THREAD.lock().unwrap_or_else(|e| e.into_inner())
}

/// Starts watching Start unless the thread runs (mod.rs `start`). Without the watch every click opens Start.
pub(crate) fn begin() {
    let mut thread = thread();
    if thread.is_some() {
        return;
    }
    let Ok(stop) = (unsafe { CreateEventW(None, true, false, None) }) else { return };
    let Ok(rearm) = (unsafe { CreateEventW(None, false, false, None) }) else {
        let _ = unsafe { CloseHandle(stop) };
        return;
    };
    // As numbers: a HANDLE does not cross threads.
    let (stop, rearm) = (stop.0 as isize, rearm.0 as isize);
    REARM.store(rearm, Ordering::SeqCst);
    *thread = Some((stop, std::thread::spawn(move || watch(HANDLE(stop as _), HANDLE(rearm as _)))));
}

/// Explorer made its taskbars anew (mod.rs `TaskbarCreated`): the thread watches Start again, on the new Explorer. It only sets
/// an event, so the taskbar thread never waits; that thread has ended before `end` closes the event (mod.rs `stop`).
pub(crate) fn rearm() {
    let rearm = REARM.load(Ordering::SeqCst);
    if rearm != 0 {
        let _ = unsafe { SetEvent(HANDLE(rearm as _)) };
    }
}

/// Stops watching Start: the thread lets go of the sink and ends. With `join` false, at Crest's exit (mod.rs `shutdown`), it
/// is only told to: its `Unadvise` may wait on a hung Explorer, and Windows' taskbar is back by then.
pub(crate) fn end(join: bool) {
    let Some((stop, thread)) = thread().take() else { return };
    let stop = HANDLE(stop as _);
    let _ = unsafe { SetEvent(stop) };
    if !join {
        // The events stay open: the thread may still wait on them.
        return;
    }
    let _ = thread.join();
    let _ = unsafe { CloseHandle(stop) };
    let _ = unsafe { CloseHandle(HANDLE(REARM.swap(0, Ordering::SeqCst) as _)) };
    // Nothing hears Start any more: a bar built later must not find it still showing.
    OPEN.store(false, Ordering::SeqCst);
}

/// The visibility thread: the sink is advised until the stop event is set, then unadvised, all COM released before COM ends.
/// A re-arm unadvises it and advises it again on a new object; one not advised is tried again every `RETRY_MS`.
fn watch(stop: HANDLE, rearm: HANDLE) {
    let com = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.is_ok();
    {
        let sink: IAppVisibilityEvents = Sink.into();
        let mut advised = None;
        loop {
            if advised.is_none() {
                advised = advise(&sink);
            }
            let woke = unsafe { WaitForMultipleObjects(&[stop, rearm], false, if advised.is_some() { INFINITE } else { RETRY_MS }) };
            if woke == WAIT_EVENT(WAIT_OBJECT_0.0 + 1) {
                unadvise(advised.take());
                // What the old Explorer said no longer holds; `advise` reads it again.
                OPEN.store(false, Ordering::SeqCst);
            } else if woke != WAIT_TIMEOUT {
                // The stop event, or a failed wait, which would fail again at once.
                break;
            }
        }
        unadvise(advised);
    }
    if com {
        unsafe { CoUninitialize() };
    }
}

/// Watches Start with `sink`, then reads whether it shows now: the sink hears only changes. None when it cannot be watched;
/// until it is, every click opens Start.
fn advise(sink: &IAppVisibilityEvents) -> Option<(IAppVisibility, u32)> {
    let advised = unsafe { CoCreateInstance::<_, IAppVisibility>(&AppVisibility, None, CLSCTX_INPROC_SERVER) }
        .and_then(|visibility| unsafe { visibility.Advise(sink) }.map(|cookie| (visibility, cookie)))
        .inspect_err(|e| eprintln!("taskbar: Start's visibility not watched, every click opens it: {e}"))
        .ok()?;
    if let Ok(visible) = unsafe { advised.0.IsLauncherVisible() } {
        OPEN.store(visible.as_bool(), Ordering::SeqCst);
    }
    Some(advised)
}

fn unadvise(advised: Option<(IAppVisibility, u32)>) {
    if let Some((visibility, cookie)) = advised {
        let _ = unsafe { visibility.Unadvise(cookie) };
    }
}

/// Runs on a COM thread: it only stores Start's state, never waits.
#[implement(IAppVisibilityEvents)]
struct Sink;

impl IAppVisibilityEvents_Impl for Sink_Impl {
    fn AppVisibilityOnMonitorChanged(&self, _: HMONITOR, _: MONITOR_APP_VISIBILITY, _: MONITOR_APP_VISIBILITY) -> windows::core::Result<()> {
        Ok(())
    }

    fn LauncherVisibilityChange(&self, visible: BOOL) -> windows::core::Result<()> {
        let visible = visible.as_bool();
        // Before `OPEN`, so a click that reads Start hidden also reads when.
        if !visible {
            CLOSED_AT.store(now_ms(), Ordering::SeqCst);
        } else {
            ON.store(ASKED.swap(0, Ordering::SeqCst), Ordering::SeqCst);
        }
        OPEN.store(visible, Ordering::SeqCst);
        // The bars' hold and their place over a full-screen app follow Start at once (taskbar/front.rs `poll`); unpark never waits.
        crate::display::wake();
        // Start is SearchHost's window on recent builds: the bars stepped aside for it come back (search.rs `retell`). Only a post.
        super::start_changed();
        // No release here: it would land mid-click, and the bar item clicked would find an app already in front. The Start
        // button's own click gives the keyboard back (`taskbar_shell`).
        Ok(())
    }
}

/// One of Windows' programs (`exe`) by its full path in `root`'s System32 (`SystemRoot`), never the bare name, which
/// ShellExecute would look up beside crest.exe first, a folder a portable copy may leave writable.
pub(super) fn system_exe(root: Option<std::ffi::OsString>, exe: &str) -> PathBuf {
    PathBuf::from(root.unwrap_or_else(|| r"C:\Windows".into())).join("System32").join(exe)
}

/// Explorer's own taskbar on `monitor`, one other than the main.
fn other_taskbar(monitor: isize) -> Option<HWND> {
    let shell = explorer::shell_pid();
    explorer::windows_of(w!("Shell_SecondaryTrayWnd")).into_iter().find(|&hwnd| {
        crate::display::window_pid(hwnd) == shell && unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST) }.0 as isize == monitor
    })
}

/// Presses the Start button of Explorer's taskbar on `monitor`, which opens Start there, the taskbar hidden or not. False when
/// there is none to press: Windows shows its taskbar on the main monitor alone, or draws it without XAML (Windows 10). It waits
/// on Explorer, so never on the main thread.
fn press_start(monitor: isize) -> bool {
    let press = || -> windows::core::Result<()> {
        let taskbar = other_taskbar(monitor).ok_or_else(windows::core::Error::empty)?;
        unsafe {
            // The taskbar's own element does not reach into its XAML: the island's window does.
            let island = FindWindowExW(Some(taskbar), None, w!("Windows.UI.Composition.DesktopWindowContentBridge"), PCWSTR::null())?;
            let automation: IUIAutomation = CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER)?;
            let id = automation.CreatePropertyCondition(UIA_AutomationIdPropertyId, &VARIANT::from("StartButton"))?;
            let button = automation.ElementFromHandle(island)?.FindFirst(TreeScope_Descendants, &id)?;
            button.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId)?.Toggle()
        }
    };
    press().is_ok()
}

/// The monitor of a bar other than the main one's, as a number; 0 for the main bar's.
fn other_monitor(window: &tauri::WebviewWindow) -> isize {
    if window.label() == bar::LABEL {
        return 0;
    }
    window.hwnd().map_or(0, |hwnd| unsafe { MonitorFromWindow(HWND(hwnd.0), MONITOR_DEFAULTTONEAREST) }.0 as isize)
}

/// The bar's Start button and Windows buttons (`shell`), from the bar of any monitor.
#[tauri::command]
pub fn taskbar_shell(action: String, window: tauri::WebviewWindow) -> Result<(), String> {
    shell(&action, other_monitor(&window))
}

/// The Start button: "start" opens Windows' Start, unless that click hid it (`start_click`): then the keyboard goes back to
/// the app (tasks.rs `release`), the click being handled. "winx" opens its Win+X menu, "quick" its quick settings (Win+A),
/// "taskmgr" Task Manager. The Windows buttons: "search" Search (Win+S), "taskview" Task view (Win+Tab), "widgets" Windows'
/// widgets (Win+W), "input" Windows' input language switcher (Win+Space), "desktop" shows or hides the desktop (`IShellDispatch4::ToggleDesktop`),
/// "keyboard" Windows' On-Screen Keyboard (osk.exe), "account" Windows' settings page about the account. Sync, on the main thread: nothing waits; Task Manager, the On-Screen
/// Keyboard, Show desktop and Start on another monitor (`monitor`, 0 for the main one) run on a thread of their own.
fn shell(action: &str, monitor: isize) -> Result<(), String> {
    let vks: &[VIRTUAL_KEY] = match action {
        "taskmgr" | "keyboard" => {
            // ShellExecute wants COM, and where Task Manager's manifest asks for elevation (older builds) it may wait on the
            // UAC prompt: never on the main thread. The On-Screen Keyboard's manifest asks for UI access, which only ShellExecute
            // grants. An open one only comes to the front, which `ASFW_ANY` lets it do. Nothing reports back: a refusal changes
            // nothing, as for Start.
            let file = system_exe(std::env::var_os("SystemRoot"), if action == "taskmgr" { "Taskmgr.exe" } else { "osk.exe" });
            std::thread::spawn(move || {
                launcher::on_sta(move || unsafe {
                    let _ = AllowSetForegroundWindow(ASFW_ANY);
                    let _ = ShellExecuteW(None, w!("open"), &HSTRING::from(file.as_os_str()), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL);
                })
            });
            return Ok(());
        }
        "account" => {
            // Windows' settings page about who is signed in, from Crest's Start menu: off the main thread, as Task Manager.
            std::thread::spawn(|| {
                launcher::on_sta(|| unsafe {
                    let _ = AllowSetForegroundWindow(ASFW_ANY);
                    let _ = ShellExecuteW(None, w!("open"), w!("ms-settings:yourinfo"), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL);
                })
            });
            return Ok(());
        }
        "desktop" => {
            // The Shell object is COM, and Explorer shows the desktop: on a thread of its own, Explorer let take the front.
            // Nothing reports back, as for Task Manager.
            std::thread::spawn(|| {
                launcher::on_sta(|| unsafe {
                    if let Ok(shell) = CoCreateInstance::<_, IShellDispatch4>(&Shell, None, CLSCTX_INPROC_SERVER) {
                        let _ = AllowSetForegroundWindow(ASFW_ANY);
                        let _ = shell.ToggleDesktop();
                    }
                })
            });
            return Ok(());
        }
        "start" if start_click(open(), closed_ms_ago(), ON.load(Ordering::SeqCst) == monitor) == Click::Close => {
            tasks::release();
            return Ok(());
        }
        "start" if monitor != 0 => {
            ASKED.store(monitor, Ordering::SeqCst);
            let _ = unsafe { AllowSetForegroundWindow(explorer::shell_pid()) };
            std::thread::spawn(move || {
                if launcher::on_sta(move || press_start(monitor)) != Some(true) {
                    ASKED.store(0, Ordering::SeqCst);
                    let _ = send(&[VK_LWIN]);
                }
            });
            return Ok(());
        }
        "start" => {
            ASKED.store(0, Ordering::SeqCst);
            &[VK_LWIN]
        }
        "winx" => &[VK_LWIN, VK_X],
        "quick" => &[VK_LWIN, VK_A],
        "search" => &[VK_LWIN, VK_S],
        "taskview" => &[VK_LWIN, VK_TAB],
        "widgets" => &[VK_LWIN, VK_W],
        "input" => &[VK_LWIN, VK_SPACE],
        "cast" => &[VK_LWIN, VK_K],
        _ => return Err("unknown".into()),
    };
    // Start, the menu, Search, Task view, the widgets and the language switcher are Explorer's: it may take the front from Crest.
    let _ = unsafe { AllowSetForegroundWindow(explorer::shell_pid()) };
    send(vks)
}

/// The name of who is signed in, for Crest's Start menu: the one Windows shows, else the account's own (`USERNAME`).
#[tauri::command(async)]
pub fn taskbar_user() -> String {
    let mut buf = [0u16; 256];
    let mut len = buf.len() as u32;
    let shown = unsafe { GetUserNameExW(NameDisplay, Some(PWSTR(buf.as_mut_ptr())), &mut len) };
    let name = if shown { String::from_utf16_lossy(&buf[..(len as usize).min(buf.len())]) } else { String::new() };
    let name = name.trim_end_matches('\0').trim();
    if name.is_empty() { std::env::var("USERNAME").unwrap_or_default() } else { name.to_string() }
}

/// The Windows key for Windows itself, which opens or closes its Start on the main monitor (winkey.rs).
pub(super) fn press_windows_key() {
    ASKED.store(0, Ordering::SeqCst);
    let _ = unsafe { AllowSetForegroundWindow(explorer::shell_pid()) };
    let _ = send(&[VK_LWIN]);
}

/// Win+V for Windows itself, which opens its clipboard history (winkey.rs).
pub(super) fn press_windows_v() {
    let _ = send(&[VK_LWIN, windows::Win32::UI::Input::KeyboardAndMouse::VK_V]);
}

/// Alt+Tab for Windows itself (winkey.rs): only the Tab while Alt is still held, which keeps Windows' switcher open until it is let go.
pub(super) fn press_alt_tab(held: bool) {
    use windows::Win32::UI::Input::KeyboardAndMouse::{VK_MENU, VK_TAB};
    let _ = send(if held { &[VK_TAB] } else { &[VK_MENU, VK_TAB] });
}

/// Presses `vks` together and lets go.
fn send(vks: &[VIRTUAL_KEY]) -> Result<(), String> {
    let inputs = keys(vks);
    // Fewer sent: another program's input in between, or a window that blocks it (UIPI).
    if (unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) } as usize) < inputs.len() {
        return Err("failed".into());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_programs_open_by_their_full_path_in_system32() {
        use std::path::PathBuf;
        assert_eq!(system_exe(Some(r"D:\Win".into()), "Taskmgr.exe"), PathBuf::from(r"D:\Win\System32\Taskmgr.exe"));
        assert_eq!(system_exe(None, "Taskmgr.exe"), PathBuf::from(r"C:\Windows\System32\Taskmgr.exe"));
        assert_eq!(system_exe(Some(r"D:\Win".into()), "osk.exe"), PathBuf::from(r"D:\Win\System32\osk.exe"));
        assert_eq!(system_exe(None, "osk.exe"), PathBuf::from(r"C:\Windows\System32\osk.exe"));
    }

    #[test]
    fn task_manager_and_the_keyboard_start_off_the_main_thread() {
        // The module's code above its tests, read as text: the arm spawns, runs COM's STA there, lets the program take the front, then opens it; no key, no Command.
        let src = include_str!("start.rs");
        let code = &src[..src.find("#[cfg(test)]").unwrap()];
        let arm = &code[code.find("\"taskmgr\" | \"keyboard\" =>").unwrap()..];
        let arm = &arm[..arm.find("\"start\"").unwrap()];
        let at = |s: &str| arm.find(s).unwrap_or_else(|| panic!("{s} missing"));
        assert!(at("std::thread::spawn") < at("launcher::on_sta"));
        assert!(at("launcher::on_sta") < at("AllowSetForegroundWindow(ASFW_ANY)"));
        assert!(at("AllowSetForegroundWindow(ASFW_ANY)") < at("ShellExecuteW"));
        assert!(!arm.contains("SendInput") && !arm.contains("Command::new"));
    }

    fn pairs(inputs: &[INPUT]) -> Vec<(VIRTUAL_KEY, KEYBD_EVENT_FLAGS)> {
        inputs.iter().map(|i| unsafe { (i.Anonymous.ki.wVk, i.Anonymous.ki.dwFlags) }).collect()
    }

    #[test]
    fn a_click_while_start_was_just_open_only_closes_it() {
        assert_eq!(start_click(true, None, true), Click::Close);
        assert_eq!(start_click(false, Some(120), true), Click::Close);
        assert_eq!(start_click(false, Some(JUST_CLOSED_MS + 1), true), Click::Open);
        assert_eq!(start_click(false, None, true), Click::Open);
    }

    #[test]
    fn a_click_on_another_monitors_bar_opens_start_there_though_it_just_closed() {
        assert_eq!(start_click(false, Some(120), false), Click::Open);
        assert_eq!(start_click(true, None, false), Click::Open);
    }

    #[test]
    fn start_on_another_monitor_is_pressed_off_the_main_thread_with_the_key_to_fall_back_on() {
        let src = include_str!("start.rs");
        let code = &src[..src.find("#[cfg(test)]").unwrap()];
        let arm = &code[code.find("\"start\" if monitor != 0 =>").unwrap()..];
        let arm = &arm[..arm.find("\"winx\"").unwrap()];
        let at = |s: &str| arm.find(s).unwrap_or_else(|| panic!("{s} missing"));
        assert!(at("AllowSetForegroundWindow") < at("std::thread::spawn"));
        assert!(at("std::thread::spawn") < at("launcher::on_sta"));
        assert!(at("press_start(monitor)") < at("send(&[VK_LWIN])"));
    }

    #[test]
    fn the_windows_key_goes_down_then_up() {
        assert_eq!(pairs(&keys(&[VK_LWIN])), [(VK_LWIN, KEYBD_EVENT_FLAGS(0)), (VK_LWIN, KEYEVENTF_KEYUP)]);
    }

    #[test]
    fn win_x_lets_go_of_x_before_the_windows_key() {
        assert_eq!(
            pairs(&keys(&[VK_LWIN, VK_X])),
            [(VK_LWIN, KEYBD_EVENT_FLAGS(0)), (VK_X, KEYBD_EVENT_FLAGS(0)), (VK_X, KEYEVENTF_KEYUP), (VK_LWIN, KEYEVENTF_KEYUP)]
        );
    }

    #[test]
    fn show_desktop_toggles_off_the_main_thread() {
        // As Task Manager's arm: a thread, COM's STA there, Explorer let take the front, then the toggle; no key, no Command.
        let src = include_str!("start.rs");
        let code = &src[..src.find("#[cfg(test)]").unwrap()];
        let arm = &code[code.find("\"desktop\" =>").unwrap()..];
        let arm = &arm[..arm.find("\"start\"").unwrap()];
        let at = |s: &str| arm.find(s).unwrap_or_else(|| panic!("{s} missing"));
        assert!(at("std::thread::spawn") < at("launcher::on_sta"));
        assert!(at("launcher::on_sta") < at("AllowSetForegroundWindow(ASFW_ANY)"));
        assert!(at("AllowSetForegroundWindow(ASFW_ANY)") < at("ToggleDesktop"));
        assert!(!arm.contains("SendInput") && !arm.contains("Command::new"));
    }

    #[test]
    fn search_task_view_widgets_and_input_let_go_of_their_key_before_the_windows_key() {
        for vk in [VK_S, VK_TAB, VK_W, VK_SPACE] {
            assert_eq!(pairs(&keys(&[VK_LWIN, vk])), [(VK_LWIN, KEYBD_EVENT_FLAGS(0)), (vk, KEYBD_EVENT_FLAGS(0)), (vk, KEYEVENTF_KEYUP), (VK_LWIN, KEYEVENTF_KEYUP)]);
        }
    }

    #[test]
    fn an_unknown_action_is_refused() {
        assert!(shell("nope", 0).is_err());
    }

    #[test]
    fn win_a_lets_go_of_a_before_the_windows_key() {
        assert_eq!(
            pairs(&keys(&[VK_LWIN, VK_A])),
            [(VK_LWIN, KEYBD_EVENT_FLAGS(0)), (VK_A, KEYBD_EVENT_FLAGS(0)), (VK_A, KEYEVENTF_KEYUP), (VK_LWIN, KEYEVENTF_KEYUP)]
        );
    }
}
