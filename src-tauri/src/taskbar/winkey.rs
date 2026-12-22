//! The Windows key pressed alone, for Crest's Start menu: while the bar and the menu are on (store.ts `startKeyWanted`) it opens the
//! menu on the bar of the monitor in front, in place of Windows' Start.
//!
//! Windows offers no hotkey for the key alone, so this is the one low-level keyboard hook in Crest. It runs on a thread of its own that
//! does nothing else, as every key of the PC waits for its answer. It only tells a Windows key from any other key: which other key it was
//! is not kept, stored or sent anywhere. Every shortcut with the Windows key goes on to Windows untouched.
//!
//! Explorer opens Start when the key comes up with no other key pressed since it went down. So the key coming up alone is held back, and
//! sent again behind a key code Windows assigns to nothing (`MASK`): Explorer sees a shortcut nobody has. With no bar to open the menu on
//! (hidden, or under a full-screen app) Crest presses the key for Windows, marked as its own (`OURS`) so the hook lets it by.
//!
//! The hook dies with Crest, however it ends, and Windows has its key again at once. Windows shows it no key typed into a program running
//! as administrator: there the key opens Windows' Start.

use std::cell::RefCell;
use std::sync::mpsc::{channel, Sender};
use std::sync::Mutex;
use std::thread::JoinHandle;

use tauri::AppHandle;
use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{GetCurrentThread, GetCurrentThreadId, SetThreadPriority, THREAD_PRIORITY_HIGHEST};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL,
    VK_LWIN, VK_MENU, VK_RWIN, VK_SHIFT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetMessageW, PeekMessageW, PostThreadMessageW, SetWindowsHookExW, UnhookWindowsHookEx, HC_ACTION, KBDLLHOOKSTRUCT, LLKHF_UP, MSG,
    PM_NOREMOVE, WH_KEYBOARD_LL, WM_QUIT,
};

/// Marks the keys Crest itself sends (`dwExtraInfo`), which the hook lets by.
pub(super) const OURS: usize = 0x4C49_4D42;
/// A virtual key Windows assigns to nothing.
const MASK: VIRTUAL_KEY = VIRTUAL_KEY(0xE8);

/// The Windows key held down, and whether nothing else was pressed with it.
#[derive(Default)]
struct Tap {
    down: Option<u16>,
    alone: bool,
}

impl Tap {
    /// The next key event; true when it is a Windows key coming up alone. `held`: Ctrl, Shift or Alt is down.
    fn step(&mut self, vk: u16, up: bool, held: impl FnOnce() -> bool) -> bool {
        let win = vk == VK_LWIN.0 || vk == VK_RWIN.0;
        match (win, up) {
            // Its own repeats come here too, never after another key: only the key pressed last repeats.
            (true, false) if self.down == Some(vk) && self.alone => {}
            (true, false) => {
                // With the other Windows key down it is no tap. One of its own seen going down but never up (Win+L locks before) is over.
                self.alone = self.down.is_none_or(|d| d == vk) && !held();
                self.down = Some(vk);
            }
            (true, true) => {
                let tap = self.down == Some(vk) && self.alone;
                *self = Tap::default();
                return tap;
            }
            (false, false) => self.alone = false,
            (false, true) => {}
        }
        false
    }
}

thread_local! {
    /// The hook's own thread runs it: no lock.
    static STATE: RefCell<(Tap, Option<Sender<()>>)> = const { RefCell::new((Tap { down: None, alone: false }, None)) };
}

/// The hook's thread by its id, while it runs.
static THREAD: Mutex<Option<(u32, JoinHandle<()>)>> = Mutex::new(None);

fn key(vk: VIRTUAL_KEY, flags: KEYBD_EVENT_FLAGS) -> INPUT {
    INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, dwFlags: flags, dwExtraInfo: OURS, ..Default::default() } } }
}

/// The held back key up again, behind the mask. False when Windows took none of it: then the real one goes on.
fn release(vk: u16) -> bool {
    let inputs = [key(MASK, KEYBD_EVENT_FLAGS(0)), key(MASK, KEYEVENTF_KEYUP), key(VIRTUAL_KEY(vk), KEYEVENTF_KEYUP | KEYEVENTF_EXTENDEDKEY)];
    let sent = unsafe { SendInput(&inputs, size_of::<INPUT>() as i32) };
    sent as usize == inputs.len()
}

unsafe extern "system" fn hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let event = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        if event.dwExtraInfo != OURS {
            let vk = event.vkCode as u16;
            let held = || [VK_CONTROL, VK_SHIFT, VK_MENU].iter().any(|k| unsafe { GetAsyncKeyState(k.0 as i32) } as u16 & 0x8000 != 0);
            let tap = STATE.with(|s| s.try_borrow_mut().is_ok_and(|mut s| s.0.step(vk, event.flags.contains(LLKHF_UP), held)));
            // Not borrowed while the keys are sent: they come through this hook too.
            if tap && release(vk) {
                STATE.with(|s| s.borrow().1.as_ref().map(|tell| tell.send(())));
                return LRESULT(1);
            }
        }
    }
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

/// The key pressed alone, off the hook's thread: Windows' Start closes if it shows, else the menu opens, or Windows' Start where no
/// bar can show the menu.
fn tapped(app: &AppHandle) {
    if super::start::open() || !super::keys::pressed(app, "start") {
        super::start::press_windows_key();
    }
}

fn begin(app: &AppHandle) {
    let mut thread = THREAD.lock().unwrap_or_else(|e| e.into_inner());
    if thread.is_some() {
        return;
    }
    let (ready, id) = channel();
    let app = app.clone();
    let handle = std::thread::spawn(move || unsafe {
        // Makes the thread's message queue, so `end` can post to it from here on.
        let mut msg = MSG::default();
        let _ = PeekMessageW(&mut msg, None, 0, 0, PM_NOREMOVE);
        let _ = ready.send(GetCurrentThreadId());
        let (tell, taps) = channel::<()>();
        STATE.with(|s| *s.borrow_mut() = (Tap::default(), Some(tell)));
        let worker = std::thread::spawn(move || taps.iter().for_each(|()| tapped(&app)));
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
        match GetModuleHandleW(None).and_then(|module| SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), Some(module.into()), 0)) {
            Ok(hook) => {
                while GetMessageW(&mut msg, None, 0, 0).0 > 0 {}
                let _ = UnhookWindowsHookEx(hook);
            }
            Err(e) => eprintln!("taskbar: the Windows key stays with Windows: {e}"),
        }
        // The worker ends with its sender.
        STATE.with(|s| s.borrow_mut().1 = None);
        drop(worker);
    });
    if let Ok(id) = id.recv() {
        *thread = Some((id, handle));
    }
}

/// Gives the key back to Windows. Without waiting: also at Crest's exit.
pub(crate) fn end() {
    if let Some((id, _)) = THREAD.lock().unwrap_or_else(|e| e.into_inner()).take() {
        let _ = unsafe { PostThreadMessageW(id, WM_QUIT, WPARAM(0), LPARAM(0)) };
    }
}

/// The notch only: whether the Windows key opens Crest's Start menu.
#[tauri::command(async)]
pub fn taskbar_start_key(on: bool, app: AppHandle) {
    if on {
        begin(&app);
    } else {
        end();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const L: u16 = VK_LWIN.0;
    const R: u16 = VK_RWIN.0;
    const E: u16 = 0x45;

    fn run(events: &[(u16, bool)], held: bool) -> Vec<bool> {
        let mut tap = Tap::default();
        events.iter().map(|&(vk, up)| tap.step(vk, up, || held)).collect()
    }

    #[test]
    fn only_the_windows_key_alone_is_a_tap() {
        assert_eq!(run(&[(L, false), (L, true)], false), [false, true]);
        assert_eq!(run(&[(R, false), (R, false), (R, false), (R, true)], false), [false, false, false, true]);
        assert_eq!(run(&[(L, false), (E, false), (E, true), (L, true)], false), [false; 4]);
        assert_eq!(run(&[(L, false), (E, false), (L, true), (E, true)], false), [false; 4]);
        // Ctrl, Shift or Alt already down: Windows' own shortcut.
        assert_eq!(run(&[(L, false), (L, true)], true), [false, false]);
        assert_eq!(run(&[(L, true)], false), [false]);
    }

    #[test]
    fn a_key_let_go_after_the_windows_key_went_down_and_a_lost_key_up_change_nothing() {
        assert_eq!(run(&[(E, false), (L, false), (E, true), (L, true)], false), [false, false, false, true]);
        // Win+L: the lock screen takes the keys coming up.
        assert_eq!(run(&[(L, false), (0x4C, false), (L, false), (L, true)], false), [false, false, false, true]);
    }
}
