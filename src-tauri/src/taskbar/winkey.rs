//! The Windows key pressed alone, for Crest's Start menu: while the bar and the menu are on (store.ts `startKeyWanted`) it opens the
//! menu on the bar of the monitor in front, in place of Windows' Start. And Win+V, for Crest's clipboard in place of Windows' history
//! (`clipKeyWanted`): Explorer holds that key, and giving it up would take a restart of Explorer (keys.rs).
//!
//! Windows offers no hotkey for the key alone, so this is the one low-level keyboard hook in Crest. It runs on a thread of its own that
//! does nothing else, as every key of the PC waits for its answer. It only tells a Windows key, a V with one held, and the
//! switcher's keys with Alt held, from any other key: which other key it was is not kept, stored or sent anywhere. Every other shortcut with the Windows key goes on to Windows
//! untouched.
//!
//! Explorer opens Start when the key comes up with no other key pressed since it went down. So the key coming up alone is held back, and
//! sent again behind a key code Windows assigns to nothing (`MASK`): Explorer sees a shortcut nobody has. With no bar to open the menu on
//! (hidden, or under a full-screen app) Crest presses the key for Windows, marked as its own (`OURS`) so the hook lets it by.
//!
//! Win+V never reaches Windows. The Windows key would then seem to come up alone, so the mask goes out with it too.
//!
//! And Alt+Tab, for Crest's switcher in place of Windows' (switcher.rs, store.ts `altTabWanted`): a Tab with Alt held is kept from Windows,
//! and while the switcher is open the arrows, Enter, Delete and Esc too. Alt itself always goes on to the app in front, behind the mask so its
//! coming up opens no menu there. With no bar to show the switcher, Crest presses the Tab for Windows, whose switcher then has every key until
//! Alt is let go. Ctrl+Alt+Tab stays Windows'.
//!
//! The hook dies with Crest, however it ends, and Windows has its key again at once. Windows shows it no key typed into a program running
//! as administrator: there the key opens Windows' Start.

use std::cell::RefCell;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::thread::JoinHandle;
use std::time::Duration;

use tauri::AppHandle;

use super::switcher::{self, Act, Dir};
use windows::Win32::Foundation::{LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{GetCurrentThread, GetCurrentThreadId, SetThreadPriority, THREAD_PRIORITY_HIGHEST};
use windows::Win32::UI::Input::KeyboardAndMouse::{
    GetAsyncKeyState, SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_EXTENDEDKEY, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_CONTROL,
    VK_DELETE, VK_DOWN, VK_ESCAPE, VK_F4, VK_LEFT, VK_LMENU, VK_LWIN, VK_MENU, VK_RETURN, VK_RIGHT, VK_RMENU, VK_RWIN, VK_SHIFT, VK_TAB, VK_UP, VK_V,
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

/// The V of a Win+V Crest took: its repeats and its way up are Crest's too, or the app in front would type them.
#[derive(Default)]
struct Paste {
    down: bool,
}

impl Paste {
    /// The next event of the V key: whether Crest keeps it, and whether it is a new Win+V. `win`: a Windows key is held, and no Ctrl,
    /// Shift or Alt.
    fn step(&mut self, up: bool, win: impl FnOnce() -> bool) -> (bool, bool) {
        if up {
            return (std::mem::take(&mut self.down), false);
        }
        if self.down {
            return (true, false);
        }
        self.down = win();
        (self.down, self.down)
    }
}

/// The keys of the switcher Crest took, each until it comes up: its repeats and its way up are Crest's too.
#[derive(Default)]
struct Switch {
    taken: Vec<u16>,
}

impl Switch {
    /// The next key event: whether Crest keeps it, and what it does. `alt`: Alt is held, and no Ctrl or Windows key. `open`: the switcher is.
    fn step(&mut self, vk: u16, up: bool, open: bool, alt: impl FnOnce() -> bool, shift: impl FnOnce() -> bool) -> (bool, Option<Act>) {
        let is = |k: VIRTUAL_KEY| k.0 == vk;
        if up {
            if [VK_MENU, VK_LMENU, VK_RMENU].into_iter().any(is) {
                return (false, open.then_some(Act::Commit));
            }
            let had = self.taken.len();
            self.taken.retain(|&k| k != vk);
            return (self.taken.len() < had, None);
        }
        let held = self.taken.contains(&vk);
        let act = if is(VK_TAB) {
            alt().then(|| Act::Next { back: shift() })
        } else if !open {
            None
        } else if is(VK_LEFT) {
            Some(Act::Move(Dir::Left))
        } else if is(VK_RIGHT) {
            Some(Act::Move(Dir::Right))
        } else if is(VK_UP) {
            Some(Act::Move(Dir::Up))
        } else if is(VK_DOWN) {
            Some(Act::Move(Dir::Down))
        } else if is(VK_RETURN) {
            Some(Act::Commit)
        } else if is(VK_ESCAPE) {
            Some(Act::Cancel)
        } else if is(VK_DELETE) {
            // One window per press, however long it is held.
            return (self.take(vk), (!held).then_some(Act::Close));
        } else if is(VK_F4) {
            // Alt+F4 would close the app in front, behind the switcher.
            return (self.take(vk), None);
        } else {
            None
        };
        if act.is_some() {
            self.take(vk);
        }
        (act.is_some() || held, act)
    }

    fn take(&mut self, vk: u16) -> bool {
        if !self.taken.contains(&vk) {
            self.taken.push(vk);
        }
        true
    }
}

/// What the hook tells the worker.
enum Press {
    Start,
    Clipboard,
    Switch(Act),
}

/// Which of the three are Crest's now.
static START: AtomicBool = AtomicBool::new(false);
static CLIPS: AtomicBool = AtomicBool::new(false);
static TABS: AtomicBool = AtomicBool::new(false);
/// The switcher is open, as the keys heard so far leave it.
static SWITCHING: AtomicBool = AtomicBool::new(false);
/// Windows shows its own switcher instead, until Alt is let go: no key of it is Crest's.
static WINDOWS_OWN: AtomicBool = AtomicBool::new(false);

struct State {
    tap: Tap,
    paste: Paste,
    switch: Switch,
    tell: Option<Sender<Press>>,
}

thread_local! {
    /// The hook's own thread runs it: no lock.
    static STATE: RefCell<State> = const { RefCell::new(State { tap: Tap { down: None, alone: false }, paste: Paste { down: false }, switch: Switch { taken: Vec::new() }, tell: None }) };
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

/// The mask alone: the Windows key coming up later is then no tap for Explorer.
fn mask() {
    let _ = unsafe { SendInput(&[key(MASK, KEYBD_EVENT_FLAGS(0)), key(MASK, KEYEVENTF_KEYUP)], size_of::<INPUT>() as i32) };
}

fn tell(press: Press) {
    STATE.with(|s| s.borrow().tell.as_ref().map(|t| t.send(press)));
}

fn down(vk: VIRTUAL_KEY) -> bool {
    (unsafe { GetAsyncKeyState(vk.0 as i32) }) as u16 & 0x8000 != 0
}

unsafe extern "system" fn hook(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if code == HC_ACTION as i32 {
        let event = unsafe { &*(lparam.0 as *const KBDLLHOOKSTRUCT) };
        if event.dwExtraInfo != OURS {
            let vk = event.vkCode as u16;
            let up = event.flags.contains(LLKHF_UP);
            let held = || [VK_CONTROL, VK_SHIFT, VK_MENU].into_iter().any(down);
            let tap = STATE.with(|s| s.try_borrow_mut().is_ok_and(|mut s| s.tap.step(vk, up, held)));
            // Not borrowed while the keys are sent: they come through this hook too.
            if tap && START.load(Ordering::Relaxed) && release(vk) {
                tell(Press::Start);
                return LRESULT(1);
            }
            if vk == VK_V.0 {
                // The keys' state now, not `Tap`'s, which keeps a Windows key whose way up a lock screen took.
                let win = || CLIPS.load(Ordering::Relaxed) && (down(VK_LWIN) || down(VK_RWIN)) && !held();
                let (keep, new) = STATE.with(|s| s.try_borrow_mut().map_or((false, false), |mut s| s.paste.step(up, win)));
                if new {
                    mask();
                    tell(Press::Clipboard);
                }
                if keep {
                    return LRESULT(1);
                }
            }
            if switch_key(vk, up) {
                return LRESULT(1);
            }
        }
    }
    unsafe { CallNextHookEx(None, code, wparam, lparam) }
}

/// A key for the switcher, on the hook's thread; true when Crest keeps it.
fn switch_key(vk: u16, up: bool) -> bool {
    let open = SWITCHING.load(Ordering::Relaxed);
    let alt = || TABS.load(Ordering::Relaxed) && !WINDOWS_OWN.load(Ordering::Relaxed) && down(VK_MENU) && ![VK_CONTROL, VK_LWIN, VK_RWIN].into_iter().any(down);
    let (keep, act) = STATE.with(|s| s.try_borrow_mut().map_or((false, None), |mut s| s.switch.step(vk, up, open, alt, || down(VK_SHIFT))));
    if up && [VK_MENU, VK_LMENU, VK_RMENU].iter().any(|k| k.0 == vk) {
        WINDOWS_OWN.store(false, Ordering::Relaxed);
    }
    if let Some(act) = act {
        SWITCHING.store(!matches!(act, Act::Commit | Act::Cancel), Ordering::Relaxed);
        // Alt coming up later is then not Alt alone, which opens the app's menu.
        if !open {
            mask();
        }
        tell(Press::Switch(act));
    }
    keep
}

/// The page closed the switcher by itself (switcher.rs).
pub(super) fn switch_ended() {
    SWITCHING.store(false, Ordering::Relaxed);
}

/// A switcher's key, off the hook's thread: Windows' own switcher opens where Crest's cannot.
fn switched(app: &AppHandle, act: Act) {
    if switcher::act(app, act) {
        return;
    }
    SWITCHING.store(false, Ordering::Relaxed);
    let held = down(VK_MENU);
    WINDOWS_OWN.store(held, Ordering::Relaxed);
    super::start::press_alt_tab(held);
}

/// The worker's presses, in order. While the switcher is open it also looks whether Alt is still held: a lock screen or an app running as
/// administrator takes its way up, and the switcher would stay.
fn work(app: &AppHandle, presses: &Receiver<Press>) {
    loop {
        let press = if switcher::is_open() { presses.recv_timeout(Duration::from_millis(400)) } else { presses.recv().map_err(|_| RecvTimeoutError::Disconnected) };
        match press {
            Ok(Press::Start) => tapped(app),
            Ok(Press::Clipboard) => pasted(app),
            Ok(Press::Switch(act)) => switched(app, act),
            Err(RecvTimeoutError::Timeout) if !down(VK_MENU) => {
                SWITCHING.store(false, Ordering::Relaxed);
                switched(app, Act::Cancel);
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

/// The key pressed alone, off the hook's thread: Windows' Start closes if it shows, else the menu opens, or Windows' Start where no
/// bar can show the menu.
fn tapped(app: &AppHandle) {
    if super::start::open() || !super::keys::pressed(app, "start") {
        super::start::press_windows_key();
    }
}

/// Win+V, off the hook's thread: Crest's clipboard opens, or Windows' history where no bar can show it.
fn pasted(app: &AppHandle) {
    if !super::keys::pressed(app, "clipboard") {
        super::start::press_windows_v();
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
        let (tell, presses) = channel::<Press>();
        STATE.with(|s| *s.borrow_mut() = State { tap: Tap::default(), paste: Paste::default(), switch: Switch::default(), tell: Some(tell) });
        let worker = std::thread::spawn(move || work(&app, &presses));
        let _ = SetThreadPriority(GetCurrentThread(), THREAD_PRIORITY_HIGHEST);
        match GetModuleHandleW(None).and_then(|module| SetWindowsHookExW(WH_KEYBOARD_LL, Some(hook), Some(module.into()), 0)) {
            Ok(hook) => {
                while GetMessageW(&mut msg, None, 0, 0).0 > 0 {}
                let _ = UnhookWindowsHookEx(hook);
            }
            Err(e) => eprintln!("taskbar: the Windows key stays with Windows: {e}"),
        }
        // The worker ends with its sender.
        STATE.with(|s| s.borrow_mut().tell = None);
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

/// The notch only: whether the Windows key opens Crest's Start menu (`on`), Win+V Crest's clipboard (`clips`) and Alt+Tab
/// Crest's switcher (`tabs`).
#[tauri::command(async)]
pub fn taskbar_start_key(on: bool, clips: bool, tabs: bool, app: AppHandle) {
    START.store(on, Ordering::Relaxed);
    CLIPS.store(clips, Ordering::Relaxed);
    TABS.store(tabs, Ordering::Relaxed);
    if on || clips || tabs {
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
    fn a_v_is_crests_only_from_a_win_v_until_it_comes_up() {
        let mut paste = Paste::default();
        assert_eq!(paste.step(false, || false), (false, false));
        assert_eq!(paste.step(true, || false), (false, false));
        assert_eq!(paste.step(false, || true), (true, true));
        // Its repeats, and the V still down once the Windows key is up.
        assert_eq!(paste.step(false, || true), (true, false));
        assert_eq!(paste.step(false, || false), (true, false));
        assert_eq!(paste.step(true, || false), (true, false));
        assert_eq!(paste.step(false, || false), (false, false));
    }

    #[test]
    fn alt_tab_opens_steps_and_ends_with_alt() {
        let mut s = Switch::default();
        let next = |back| Some(Act::Next { back });
        let (tab, alt) = (VK_TAB.0, VK_LMENU.0);
        // A Tab without Alt is the app's, and so is an arrow while the switcher is closed.
        assert_eq!(s.step(tab, false, false, || false, || false), (false, None));
        assert_eq!(s.step(tab, true, false, || false, || false), (false, None));
        assert_eq!(s.step(VK_LEFT.0, false, false, || true, || false), (false, None));
        assert_eq!(s.step(tab, false, false, || true, || false), (true, next(false)));
        assert_eq!(s.step(tab, false, true, || true, || false), (true, next(false)));
        assert_eq!(s.step(tab, true, true, || true, || false), (true, None));
        assert_eq!(s.step(tab, false, true, || true, || true), (true, next(true)));
        // Alt goes on to the app, and the Tab still down stays Crest's until it comes up.
        assert_eq!(s.step(alt, true, true, || false, || false), (false, Some(Act::Commit)));
        assert_eq!(s.step(tab, false, false, || false, || false), (true, None));
        assert_eq!(s.step(tab, true, false, || false, || false), (true, None));
        assert_eq!(s.step(alt, true, false, || false, || false), (false, None));
    }

    #[test]
    fn the_open_switcher_takes_its_own_keys_and_no_other() {
        let mut s = Switch::default();
        assert_eq!(s.step(VK_DOWN.0, false, true, || true, || false), (true, Some(Act::Move(Dir::Down))));
        assert_eq!(s.step(VK_DOWN.0, false, true, || true, || false), (true, Some(Act::Move(Dir::Down))));
        assert_eq!(s.step(VK_DOWN.0, true, true, || true, || false), (true, None));
        // Held, Delete closes one window.
        assert_eq!(s.step(VK_DELETE.0, false, true, || true, || false), (true, Some(Act::Close)));
        assert_eq!(s.step(VK_DELETE.0, false, true, || true, || false), (true, None));
        assert_eq!(s.step(VK_F4.0, false, true, || true, || false), (true, None));
        assert_eq!(s.step(E, false, true, || true, || false), (false, None));
        // Its repeats after a cancel never reach Windows as Alt+Esc.
        assert_eq!(s.step(VK_ESCAPE.0, false, true, || true, || false), (true, Some(Act::Cancel)));
        assert_eq!(s.step(VK_ESCAPE.0, false, false, || true, || false), (true, None));
        assert_eq!(s.step(VK_ESCAPE.0, true, false, || true, || false), (true, None));
    }

    #[test]
    fn a_key_let_go_after_the_windows_key_went_down_and_a_lost_key_up_change_nothing() {
        assert_eq!(run(&[(E, false), (L, false), (E, true), (L, true)], false), [false, false, false, true]);
        // Win+L: the lock screen takes the keys coming up.
        assert_eq!(run(&[(L, false), (0x4C, false), (L, false), (L, true)], false), [false, false, false, true]);
    }
}
