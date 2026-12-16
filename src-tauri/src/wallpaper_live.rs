//! Live wallpapers: a video per screen, behind the desktop's icons, played by Crest itself (Windows only).
//!
//! One thread owns the windows, the Direct3D device and the players; it starts with the first video and ends when none is
//! wanted. Each screen has a window inside Explorer's desktop window, right below the icons. Media Foundation's media engine
//! decodes on the GPU and its frames go into the window's swap chain. Screens with the same file share one player. A window
//! shows up with its first frame, so a video that does not play leaves the picture Windows draws.
//!
//! A screen's video stands still while a window covers the screen, all of them on battery and while the PC is locked.
//!
//! The windows are children of Explorer's, so Explorer may wait on this thread: it never makes a COM call to Explorer itself
//! (the screens' ids are read on a thread of their own) and always gets back to its messages.
//!
//! Where the windows go, and which windows count as covering a screen, is adapted from Screen+ by the Screen+ contributors
//! (MIT, licenses/ScreenPlus-MIT.txt).

use std::collections::{BTreeSet, HashMap};

use serde::Deserialize;
use tauri::AppHandle;

/// What the settings ask for: a file for every screen, and a screen's own by its id, "" for none there.
#[derive(Deserialize, Clone, Debug, Default, PartialEq)]
pub struct Wanted {
    all: String,
    screens: HashMap<String, String>,
    fit: String,
}

impl Wanted {
    /// The file a screen plays, None for its picture.
    fn file(&self, screen: &str) -> Option<&str> {
        Some(self.screens.get(screen).unwrap_or(&self.all).as_str()).filter(|f| !f.is_empty())
    }

    /// Every file asked for, once.
    fn files(&self) -> Vec<String> {
        let files: BTreeSet<&String> = self.screens.values().chain([&self.all]).filter(|f| !f.is_empty()).collect();
        files.into_iter().cloned().collect()
    }

    fn nothing(&self) -> bool {
        self.files().is_empty()
    }
}

/// The videos the settings ask for; the notch alone calls it, at its start and after each change.
#[tauri::command]
pub fn wallpaper_live_apply(app: AppHandle, live: Wanted) {
    #[cfg(windows)]
    engine::apply(Some(app), live);
    #[cfg(not(windows))]
    let _ = (app, live.nothing(), live.file(""), live.fit);
}

/// The wanted files that do not play; `wallpaper://live` tells of changes.
#[tauri::command]
pub fn wallpaper_live_failed() -> Vec<String> {
    #[cfg(windows)]
    return engine::failed();
    #[cfg(not(windows))]
    Vec::new()
}

#[cfg(windows)]
mod engine {
    use std::collections::{BTreeSet, HashMap};
    use std::path::Path;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::mpsc::{channel, Receiver, TryRecvError};
    use std::sync::{Arc, Mutex, MutexGuard};
    use std::time::{Duration, Instant};

    use tauri::{AppHandle, Emitter};
    use windows::core::{implement, w, Interface, BOOL, BSTR, HSTRING, PCWSTR};
    use windows::Win32::Foundation::{COLORREF, E_FAIL, E_INVALIDARG, HMODULE, HWND, LPARAM, LRESULT, POINT, RECT, S_OK, WPARAM};
    use windows::Win32::Graphics::Direct3D::{D3D_DRIVER_TYPE, D3D_DRIVER_TYPE_HARDWARE, D3D_DRIVER_TYPE_WARP};
    use windows::Win32::Graphics::Direct3D11::{
        D3D11CreateDevice, ID3D11Device, ID3D11Multithread, ID3D11Texture2D, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_CREATE_DEVICE_VIDEO_SUPPORT, D3D11_SDK_VERSION,
    };
    use windows::Win32::Graphics::Dwm::{DwmFlush, DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows::Win32::Graphics::Dxgi::Common::{DXGI_ALPHA_MODE_IGNORE, DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_SAMPLE_DESC};
    use windows::Win32::Graphics::Dxgi::{
        IDXGIAdapter, IDXGIDevice, IDXGIFactory2, IDXGISwapChain1, DXGI_PRESENT, DXGI_SCALING_STRETCH, DXGI_SWAP_CHAIN_DESC1, DXGI_SWAP_EFFECT_FLIP_DISCARD,
        DXGI_USAGE_RENDER_TARGET_OUTPUT,
    };
    use windows::Win32::Graphics::Gdi::{EnumDisplayMonitors, GetMonitorInfoW, MapWindowPoints, RedrawWindow, HDC, HMONITOR, MONITORINFO, RDW_ALLCHILDREN, RDW_ERASE, RDW_INVALIDATE};
    use windows::Win32::Media::MediaFoundation::{
        CLSID_MFMediaEngineClassFactory, IMFAttributes, IMFDXGIDeviceManager, IMFMediaEngine, IMFMediaEngineClassFactory, IMFMediaEngineEx, IMFMediaEngineNotify,
        IMFMediaEngineNotify_Impl, MFCreateAttributes, MFCreateDXGIDeviceManager, MFCreateFile, MFShutdown, MFStartup, MFVideoNormalizedRect, MFARGB,
        MFSTARTUP_FULL, MF_ACCESSMODE_READ, MF_FILEFLAGS_NONE, MF_MEDIA_ENGINE_CALLBACK, MF_MEDIA_ENGINE_DXGI_MANAGER, MF_MEDIA_ENGINE_EVENT_CANPLAY,
        MF_MEDIA_ENGINE_EVENT_ERROR, MF_MEDIA_ENGINE_FORCEMUTE, MF_MEDIA_ENGINE_VIDEO_OUTPUT_FORMAT, MF_OPENMODE_FAIL_IF_NOT_EXIST, MF_VERSION,
    };
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED};
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
    use windows::Win32::UI::HiDpi::{SetThreadDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, EnumWindows, FindWindowExW, FindWindowW, GetClassNameW, GetLayeredWindowAttributes,
        GetWindow, GetWindowLongPtrW, GetWindowRect, GetWindowThreadProcessId, IsIconic, IsWindow, IsWindowVisible, MsgWaitForMultipleObjects, PeekMessageW,
        RegisterClassW, SendMessageTimeoutW, SetLayeredWindowAttributes, SetParent, SetWindowLongPtrW, SetWindowPos, ShowWindow, TranslateMessage, GWL_EXSTYLE,
        GWL_STYLE, GW_HWNDPREV, HWND_TOP, LAYERED_WINDOW_ATTRIBUTES_FLAGS, LWA_ALPHA, LWA_COLORKEY, MSG, PM_REMOVE, QS_ALLINPUT, SMTO_NORMAL, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SW_SHOWNA, WM_ERASEBKGND, WNDCLASSW, WS_CHILD, WS_CLIPCHILDREN, WS_CLIPSIBLINGS, WS_EX_LAYERED, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TRANSPARENT, WS_POPUP,
    };

    use super::Wanted;
    use crate::wallpaper::{fit_of, is_video, Fit};

    const CLASS: PCWSTR = w!("Crest.LiveWallpaper");
    /// How often the desktop, the screens and what covers them are looked at.
    const CHECK: Duration = Duration::from_millis(250);
    /// How long after a failure with Explorer or the GPU the next try comes.
    const RETRY: Duration = Duration::from_secs(1);
    /// How long after an answer without every screen they are asked for again.
    const ASK_AGAIN: Duration = Duration::from_secs(2);

    /// What is wanted, which change it is, whether the thread runs, and the files that failed since that change.
    #[derive(Default)]
    struct Shared {
        wanted: Wanted,
        change: u64,
        running: bool,
        failed: Vec<String>,
        app: Option<AppHandle>,
    }

    static SHARED: Mutex<Option<Shared>> = Mutex::new(None);

    fn shared() -> MutexGuard<'static, Option<Shared>> {
        SHARED.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn apply(app: Option<AppHandle>, wanted: Wanted) {
        let mut guard = shared();
        let s = guard.get_or_insert_with(Shared::default);
        s.app = app;
        s.wanted = wanted;
        s.change += 1;
        if !s.running && !s.wanted.nothing() {
            s.running = std::thread::Builder::new().name("live-wallpaper".into()).spawn(run).is_ok();
        }
    }

    pub fn failed() -> Vec<String> {
        shared().as_ref().map(|s| s.failed.clone()).unwrap_or_default()
    }

    fn tell(failed: Vec<String>) {
        let app = {
            let mut guard = shared();
            let Some(s) = guard.as_mut() else { return };
            if s.failed == failed {
                return;
            }
            s.failed = failed.clone();
            s.app.clone()
        };
        if let Some(app) = app {
            let _ = app.emit("wallpaper://live", failed);
        }
    }

    fn run() {
        // SAFETY: this thread's own apartment, DPI context and Media Foundation, given back below.
        let started = unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
            // Missing on Windows N without the Media Feature Pack.
            crate::capture::media_foundation() && MFStartup(MF_VERSION, MFSTARTUP_FULL).is_ok()
        };
        if !started {
            tell(shared().as_ref().map(|s| s.wanted.files()).unwrap_or_default());
        }
        register_class();
        let mut stage = Stage::default();
        let mut checked: Option<Instant> = None;
        loop {
            pump();
            let (wanted, change) = {
                let mut guard = shared();
                let Some(s) = guard.as_mut() else { break };
                if !started || s.wanted.nothing() {
                    // Under the lock, so a change that comes now starts a new thread.
                    s.running = false;
                    if s.wanted.nothing() {
                        s.failed.clear();
                    }
                    break;
                }
                (s.wanted.clone(), s.change)
            };
            if stage.change != change {
                stage.change = change;
                // A file chosen again is tried again.
                stage.failed.clear();
                stage.players.retain(|_, p| !p.events.failed.load(Ordering::Relaxed));
                checked = None;
            }
            if checked.is_none_or(|at| at.elapsed() >= CHECK) {
                checked = Some(Instant::now());
                stage.check(&wanted);
                tell(stage.failed.iter().cloned().collect());
            }
            if stage.moving() {
                let before = Instant::now();
                // Once per composed frame; with the screens off it returns at once.
                let flushed = unsafe { DwmFlush() }.is_ok();
                if !flushed || before.elapsed() < Duration::from_millis(1) {
                    wait(8);
                }
                stage.draw(fit_of(&wanted.fit));
            } else {
                wait(if stage.starting() { 15 } else { 100 });
            }
        }
        drop(stage);
        // SAFETY: everything of the stage is gone.
        unsafe {
            if started {
                let _ = MFShutdown();
            }
            CoUninitialize();
        }
    }

    fn pump() {
        let mut msg = MSG::default();
        // SAFETY: this thread's own queue.
        while unsafe { PeekMessageW(&mut msg, None, 0, 0, PM_REMOVE) }.as_bool() {
            unsafe {
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        }
    }

    /// Waits, waking for messages, also the ones Explorer sends.
    fn wait(ms: u32) {
        unsafe { MsgWaitForMultipleObjects(None, false, ms, QS_ALLINPUT) };
    }

    fn register_class() {
        let class = WNDCLASSW {
            lpfnWndProc: Some(window_proc),
            hInstance: unsafe { GetModuleHandleW(None) }.map(Into::into).unwrap_or_default(),
            lpszClassName: CLASS,
            ..Default::default()
        };
        // Registered by an earlier run of the thread: this fails, and the class is there.
        unsafe { RegisterClassW(&class) };
    }

    extern "system" fn window_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        if msg == WM_ERASEBKGND {
            return LRESULT(1);
        }
        unsafe { DefWindowProcW(hwnd, msg, wparam, lparam) }
    }

    type Ids = Vec<(String, RECT)>;

    /// Everything on show.
    #[derive(Default)]
    struct Stage {
        change: u64,
        // Before the GPU and the players, which they use: fields go in this order.
        outputs: Vec<Output>,
        players: HashMap<String, Player>,
        gpu: Option<Gpu>,
        host: Option<Host>,
        failed: BTreeSet<String>,
        /// The screens by id, and the monitors' rectangles they were read for.
        ids: Ids,
        rects: Vec<RECT>,
        asked: Option<(Vec<RECT>, Receiver<Ids>)>,
        ask_after: Option<Instant>,
        retry: Option<Instant>,
    }

    impl Stage {
        fn moving(&self) -> bool {
            self.players.values().any(|p| p.playing)
        }

        /// A video is being opened: its first frame should not wait.
        fn starting(&self) -> bool {
            self.asked.is_some() || self.players.values().any(|p| !p.events.ready.load(Ordering::Relaxed) && !p.events.failed.load(Ordering::Relaxed))
        }

        fn check(&mut self, wanted: &Wanted) {
            if self.retry.is_some_and(|at| at > Instant::now()) {
                return;
            }
            self.retry = None;
            // Explorer restarted: its new desktop needs new windows.
            if self.host.as_ref().is_some_and(|h| !h.alive()) {
                self.outputs.clear();
                self.host = None;
            }
            if self.host.is_none() {
                self.host = Host::find();
            }
            if self.gpu.is_none() {
                self.gpu = Gpu::new().ok();
            }
            let monitors = monitors();
            self.read_ids(&monitors);
            let (Some(host), Some(gpu)) = (self.host.as_ref(), self.gpu.as_ref()) else {
                self.retry = Some(Instant::now() + RETRY);
                return;
            };

            for (file, p) in &self.players {
                if p.events.failed.load(Ordering::Relaxed) {
                    self.failed.insert(file.clone());
                }
            }
            let targets: Vec<(RECT, &str)> =
                self.ids.iter().filter_map(|(id, r)| Some((*r, wanted.file(id)?))).filter(|(_, f)| !self.failed.contains(*f)).collect();
            // What is on show for another screen, size or file goes.
            self.outputs.retain(|o| o.alive() && targets.iter().any(|(r, f)| *r == o.rect && *f == o.file));
            self.players.retain(|file, _| targets.iter().any(|(_, f)| f == file));

            for (rect, file) in &targets {
                if !self.players.contains_key(*file) {
                    match Player::open(gpu, file) {
                        Ok(p) => drop(self.players.insert(file.to_string(), p)),
                        Err(_) => {
                            self.failed.insert(file.to_string());
                            continue;
                        }
                    }
                }
                if !self.outputs.iter().any(|o| o.rect == *rect) {
                    match Output::new(gpu, host, *rect, file) {
                        Ok(o) => self.outputs.push(o),
                        Err(_) => self.retry = Some(Instant::now() + RETRY),
                    }
                }
            }

            let still = on_battery() || crate::sysevents::locked();
            let covered = covered(&monitors);
            for o in &mut self.outputs {
                host.keep_below_icons(o.hwnd, &o.rect);
                // A window that has shown nothing yet gets its first frame even under another one.
                o.still = o.shown && (still || monitors.iter().zip(&covered).any(|(m, c)| *c && m.full == o.rect));
            }
            for (file, p) in &mut self.players {
                let play = p.events.ready.load(Ordering::Relaxed) && self.outputs.iter().any(|o| o.file == *file && !o.still);
                p.play(play);
            }
        }

        /// Asks for the screens' ids when the monitors changed, on another thread (see the module's comment), and takes the answer.
        /// Right after the sign-in Windows may not know every screen yet and answer without it, so it is asked until none is missing.
        fn read_ids(&mut self, monitors: &[Monitor]) {
            let rects: Vec<RECT> = monitors.iter().map(|m| m.full).collect();
            if let Some((of, answer)) = &self.asked {
                match answer.try_recv() {
                    Ok(ids) => {
                        let all = knows_all(&ids, of);
                        self.rects = if all { of.clone() } else { Vec::new() };
                        self.ask_after = (!all).then(|| Instant::now() + ASK_AGAIN);
                        self.ids = ids;
                        self.asked = None;
                    }
                    Err(TryRecvError::Disconnected) => {
                        self.ask_after = Some(Instant::now() + ASK_AGAIN);
                        self.asked = None;
                    }
                    Err(TryRecvError::Empty) => {}
                }
            }
            if self.asked.is_none() && rects != self.rects && self.ask_after.is_none_or(|at| at <= Instant::now()) {
                let (tx, rx) = channel();
                std::thread::spawn(move || {
                    if let Ok(ids) = crate::wallpaper::screen_rects() {
                        let _ = tx.send(ids);
                    }
                });
                self.asked = Some((rects, rx));
            }
        }

        fn draw(&mut self, fit: Fit) {
            let mut lost = false;
            for (file, p) in &self.players {
                if !p.playing || !p.new_frame() {
                    continue;
                }
                let Some(video) = p.size() else { continue };
                for o in self.outputs.iter_mut().filter(|o| o.file == *file && !o.still) {
                    // A window Explorer took down with it fails too; the next look at the desktop makes it anew.
                    if o.show(&p.engine, video, fit).is_err() {
                        lost |= o.alive();
                    }
                }
            }
            if lost {
                // The GPU went away (a driver update, a switch): everything is made anew.
                self.outputs.clear();
                self.players.clear();
                self.gpu = None;
                self.retry = Some(Instant::now() + RETRY);
            }
        }
    }

    /// Whether the answer has an id for each monitor.
    pub(super) fn knows_all(ids: &[(String, RECT)], monitors: &[RECT]) -> bool {
        monitors.iter().all(|m| ids.iter().any(|(_, r)| r == m))
    }

    struct Gpu {
        device: ID3D11Device,
        factory: IDXGIFactory2,
        manager: IMFDXGIDeviceManager,
    }

    impl Gpu {
        fn new() -> windows::core::Result<Self> {
            let device = Self::device(D3D_DRIVER_TYPE_HARDWARE).or_else(|_| Self::device(D3D_DRIVER_TYPE_WARP))?;
            // SAFETY: plain calls on live objects.
            unsafe {
                // The decoder uses the device from its own threads.
                let _ = device.cast::<ID3D11Multithread>()?.SetMultithreadProtected(true);
                let adapter: IDXGIAdapter = device.cast::<IDXGIDevice>()?.GetAdapter()?;
                let factory = adapter.GetParent()?;
                let (mut token, mut manager) = (0, None);
                MFCreateDXGIDeviceManager(&mut token, &mut manager)?;
                let manager: IMFDXGIDeviceManager = manager.ok_or(E_FAIL)?;
                manager.ResetDevice(&device, token)?;
                Ok(Self { device, factory, manager })
            }
        }

        fn device(driver: D3D_DRIVER_TYPE) -> windows::core::Result<ID3D11Device> {
            let mut device = None;
            let flags = D3D11_CREATE_DEVICE_BGRA_SUPPORT | D3D11_CREATE_DEVICE_VIDEO_SUPPORT;
            unsafe { D3D11CreateDevice(None, driver, HMODULE::default(), flags, None, D3D11_SDK_VERSION, Some(&mut device), None, None) }?;
            Ok(device.ok_or(E_FAIL)?)
        }
    }

    /// What the media engine said, from its own threads.
    #[derive(Default)]
    struct Events {
        ready: AtomicBool,
        failed: AtomicBool,
    }

    #[implement(IMFMediaEngineNotify)]
    struct Notify(Arc<Events>);

    impl IMFMediaEngineNotify_Impl for Notify_Impl {
        fn EventNotify(&self, event: u32, _: usize, _: u32) -> windows::core::Result<()> {
            if event == MF_MEDIA_ENGINE_EVENT_CANPLAY.0 as u32 {
                self.0.ready.store(true, Ordering::Relaxed);
            } else if event == MF_MEDIA_ENGINE_EVENT_ERROR.0 as u32 {
                self.0.failed.store(true, Ordering::Relaxed);
            }
            Ok(())
        }
    }

    struct Player {
        engine: IMFMediaEngine,
        events: Arc<Events>,
        playing: bool,
    }

    impl Player {
        fn open(gpu: &Gpu, file: &str) -> windows::core::Result<Self> {
            let path = Path::new(file);
            if !path.is_absolute() || !is_video(path) {
                return Err(E_INVALIDARG.into());
            }
            let events = Arc::new(Events::default());
            // SAFETY: plain calls on live objects; the engine keeps its own references.
            unsafe {
                let mut attributes: Option<IMFAttributes> = None;
                MFCreateAttributes(&mut attributes, 3)?;
                let attributes = attributes.ok_or(E_FAIL)?;
                let notify: IMFMediaEngineNotify = Notify(events.clone()).into();
                attributes.SetUnknown(&MF_MEDIA_ENGINE_CALLBACK, &notify)?;
                attributes.SetUnknown(&MF_MEDIA_ENGINE_DXGI_MANAGER, &gpu.manager)?;
                attributes.SetUINT32(&MF_MEDIA_ENGINE_VIDEO_OUTPUT_FORMAT, DXGI_FORMAT_B8G8R8A8_UNORM.0 as u32)?;
                let factory: IMFMediaEngineClassFactory = CoCreateInstance(&CLSID_MFMediaEngineClassFactory, None, CLSCTX_INPROC_SERVER)?;
                let engine = factory.CreateInstance(MF_MEDIA_ENGINE_FORCEMUTE.0 as u32, &attributes)?;
                // From here on a failure shuts the engine down.
                let player = Self { engine, events, playing: false };
                player.engine.SetMuted(true)?;
                player.engine.SetLoop(true)?;
                player.engine.SetAutoPlay(false)?;
                // As a stream: as an address, a # or % in the file's name would be read as part of one.
                let stream = MFCreateFile(MF_ACCESSMODE_READ, MF_OPENMODE_FAIL_IF_NOT_EXIST, MF_FILEFLAGS_NONE, &HSTRING::from(file))?;
                // Loads by itself; Load() would look for the name as a file.
                let name = path.extension().map(|e| format!("video.{}", e.to_string_lossy())).unwrap_or_default();
                player.engine.cast::<IMFMediaEngineEx>()?.SetSourceFromByteStream(&stream, &BSTR::from(name))?;
                Ok(player)
            }
        }

        fn play(&mut self, on: bool) {
            if on != self.playing {
                let done = unsafe { if on { self.engine.Play() } else { self.engine.Pause() } };
                self.playing = on && done.is_ok();
            }
        }

        /// Whether a frame is due that has not been shown. Asked past the wrapper, which takes "no new frame" (S_FALSE) for a yes.
        fn new_frame(&self) -> bool {
            let mut at = 0i64;
            unsafe { (Interface::vtable(&self.engine).OnVideoStreamTick)(self.engine.as_raw(), &mut at) == S_OK }
        }

        fn size(&self) -> Option<(u32, u32)> {
            let (mut w, mut h) = (0, 0);
            unsafe { self.engine.GetNativeVideoSize(Some(&mut w), Some(&mut h)) }.ok()?;
            (w > 0 && h > 0).then_some((w, h))
        }
    }

    impl Drop for Player {
        fn drop(&mut self) {
            let _ = unsafe { self.engine.Shutdown() };
        }
    }

    /// A window of this thread inside Explorer's `parent`, destroyed with the value.
    struct Window {
        hwnd: HWND,
        parent: HWND,
    }

    impl Drop for Window {
        fn drop(&mut self) {
            // SAFETY: this thread's own window; the redraw brings the picture back where Windows does not do so by itself.
            unsafe {
                let _ = DestroyWindow(self.hwnd);
                let _ = RedrawWindow(Some(self.parent), None, None, RDW_INVALIDATE | RDW_ERASE | RDW_ALLCHILDREN);
            }
        }
    }

    /// A screen's window and its swap chain.
    struct Output {
        rect: RECT,
        file: String,
        swap: IDXGISwapChain1,
        hwnd: HWND,
        _window: Window,
        shown: bool,
        still: bool,
    }

    impl Output {
        fn new(gpu: &Gpu, host: &Host, rect: RECT, file: &str) -> windows::core::Result<Self> {
            let (w, h) = (rect.right - rect.left, rect.bottom - rect.top);
            // SAFETY: plain calls on this thread's own window and live objects.
            unsafe {
                let hwnd = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE, CLASS, w!(""), WS_POPUP, rect.left, rect.top, w, h, None, None, None, None)?;
                let window = Window { hwnd, parent: host.parent };
                host.take(hwnd, &rect)?;
                // The flip model: the desktop of Windows 11 24H2 and later shows nothing else (found by Screen+).
                let desc = DXGI_SWAP_CHAIN_DESC1 {
                    Width: w as u32,
                    Height: h as u32,
                    Format: DXGI_FORMAT_B8G8R8A8_UNORM,
                    SampleDesc: DXGI_SAMPLE_DESC { Count: 1, Quality: 0 },
                    BufferUsage: DXGI_USAGE_RENDER_TARGET_OUTPUT,
                    BufferCount: 2,
                    Scaling: DXGI_SCALING_STRETCH,
                    SwapEffect: DXGI_SWAP_EFFECT_FLIP_DISCARD,
                    AlphaMode: DXGI_ALPHA_MODE_IGNORE,
                    ..Default::default()
                };
                let swap = gpu.factory.CreateSwapChainForHwnd(&gpu.device, hwnd, &desc, None, None)?;
                Ok(Self { rect, file: file.to_string(), swap, hwnd, _window: window, shown: false, still: false })
            }
        }

        fn alive(&self) -> bool {
            unsafe { IsWindow(Some(self.hwnd)) }.as_bool()
        }

        fn show(&mut self, engine: &IMFMediaEngine, video: (u32, u32), fit: Fit) -> windows::core::Result<()> {
            let screen = ((self.rect.right - self.rect.left) as u32, (self.rect.bottom - self.rect.top) as u32);
            let (src, dst) = place(video, screen, fit);
            let black = MFARGB { rgbBlue: 0, rgbGreen: 0, rgbRed: 0, rgbAlpha: 255 };
            // SAFETY: plain calls on live objects of the same device.
            unsafe {
                let target: ID3D11Texture2D = self.swap.GetBuffer(0)?;
                engine.TransferVideoFrame(&target, Some(&src), &dst, Some(&black))?;
                self.swap.Present(0, DXGI_PRESENT(0)).ok()?;
                if !self.shown {
                    self.shown = true;
                    let _ = ShowWindow(self.hwnd, SW_SHOWNA);
                }
            }
            Ok(())
        }
    }

    /// The part of the video shown (0 to 1) and where on the screen: all of the screen with the sides cut off, or all of the video
    /// with bars. Span fills each screen: one video over several is not supported.
    pub(super) fn place(video: (u32, u32), screen: (u32, u32), fit: Fit) -> (MFVideoNormalizedRect, RECT) {
        let (vw, vh, sw, sh) = (video.0 as f64, video.1 as f64, screen.0 as f64, screen.1 as f64);
        let whole = MFVideoNormalizedRect { left: 0.0, top: 0.0, right: 1.0, bottom: 1.0 };
        let full = RECT { left: 0, top: 0, right: screen.0 as i32, bottom: screen.1 as i32 };
        if fit == Fit::Fit {
            let scale = (sw / vw).min(sh / vh);
            let (w, h) = ((vw * scale).round() as i32, (vh * scale).round() as i32);
            let (x, y) = ((full.right - w) / 2, (full.bottom - h) / 2);
            return (whole, RECT { left: x, top: y, right: x + w, bottom: y + h });
        }
        let scale = (sw / vw).max(sh / vh);
        let (cut_x, cut_y) = ((1.0 - sw / (vw * scale)) / 2.0, (1.0 - sh / (vh * scale)) / 2.0);
        (MFVideoNormalizedRect { left: cut_x as f32, top: cut_y as f32, right: (1.0 - cut_x) as f32, bottom: (1.0 - cut_y) as f32 }, full)
    }

    /// Explorer's window the videos go into, and its icons when they are in the same one.
    struct Host {
        parent: HWND,
        icons: Option<HWND>,
    }

    impl Host {
        fn find() -> Option<Self> {
            // SAFETY: plain window calls; the wait for Explorer is limited.
            unsafe {
                let progman = FindWindowW(w!("Progman"), None).ok()?;
                // Asks for the window behind the icons; nothing happens if it is there.
                SendMessageTimeoutW(progman, 0x052C, WPARAM(0xD), LPARAM(1), SMTO_NORMAL, 1000, None);
                let icons = child(Some(progman), None, w!("SHELLDLL_DefView"));
                // Windows 11 24H2 and later: the icons and the wallpaper are both in Progman.
                if icons.is_some() && child(Some(progman), None, w!("WorkerW")).is_some() {
                    return Some(Self { parent: progman, icons });
                }
                // Before: a top-level WorkerW behind the window with the icons.
                let mut holder = HWND::default();
                let _ = EnumWindows(Some(find_holder), LPARAM(&mut holder as *mut HWND as isize));
                if !holder.is_invalid() {
                    if let Some(parent) = child(None, Some(holder), w!("WorkerW")) {
                        return Some(Self { parent, icons: None });
                    }
                }
                icons.map(|_| Self { parent: progman, icons })
            }
        }

        fn alive(&self) -> bool {
            unsafe { IsWindow(Some(self.parent)).as_bool() && self.icons.is_none_or(|i| IsWindow(Some(i)).as_bool()) }
        }

        fn take(&self, hwnd: HWND, rect: &RECT) -> windows::core::Result<()> {
            // SAFETY: plain calls on this thread's own window.
            unsafe {
                let style = GetWindowLongPtrW(hwnd, GWL_STYLE) & !(WS_POPUP.0 as isize) | (WS_CHILD | WS_CLIPSIBLINGS | WS_CLIPCHILDREN).0 as isize;
                SetWindowLongPtrW(hwnd, GWL_STYLE, style);
                if self.icons.is_some() {
                    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, GetWindowLongPtrW(hwnd, GWL_EXSTYLE) | WS_EX_LAYERED.0 as isize);
                    SetLayeredWindowAttributes(hwnd, COLORREF(0), 255, LWA_ALPHA)?;
                }
                SetParent(hwnd, Some(self.parent))?;
            }
            self.put(hwnd, rect)
        }

        fn put(&self, hwnd: HWND, rect: &RECT) -> windows::core::Result<()> {
            let mut at = [POINT { x: rect.left, y: rect.top }];
            unsafe {
                MapWindowPoints(None, Some(self.parent), &mut at);
                let (w, h) = (rect.right - rect.left, rect.bottom - rect.top);
                SetWindowPos(hwnd, Some(self.icons.unwrap_or(HWND_TOP)), at[0].x, at[0].y, w, h, SWP_NOACTIVATE | SWP_FRAMECHANGED)
            }
        }

        /// Puts a window back when Windows stacked a new wallpaper window above it or moved the desktop under it.
        fn keep_below_icons(&self, hwnd: HWND, rect: &RECT) {
            let mut now = RECT::default();
            let moved = unsafe { GetWindowRect(hwnd, &mut now) }.is_ok() && now != *rect;
            if moved || self.icons.is_some() && self.buried(hwnd) {
                let _ = self.put(hwnd, rect);
            }
        }

        /// A WorkerW lies between the window and the icons.
        fn buried(&self, hwnd: HWND) -> bool {
            let mut above = unsafe { GetWindow(hwnd, GW_HWNDPREV) }.ok();
            while let Some(w) = above.filter(|w| Some(*w) != self.icons) {
                if class_of(w) == "WorkerW" {
                    return true;
                }
                above = unsafe { GetWindow(w, GW_HWNDPREV) }.ok();
            }
            false
        }
    }

    fn child(parent: Option<HWND>, after: Option<HWND>, class: PCWSTR) -> Option<HWND> {
        unsafe { FindWindowExW(parent, after, class, None) }.ok().filter(|h| !h.is_invalid())
    }

    extern "system" fn find_holder(top: HWND, out: LPARAM) -> BOOL {
        if child(Some(top), None, w!("SHELLDLL_DefView")).is_none() {
            return true.into();
        }
        // SAFETY: the HWND `Host::find` passed, alive for the enumeration.
        unsafe { *(out.0 as *mut HWND) = top };
        false.into()
    }

    fn class_of(hwnd: HWND) -> String {
        let mut name = [0u16; 96];
        let n = unsafe { GetClassNameW(hwnd, &mut name) };
        String::from_utf16_lossy(&name[..n.max(0) as usize])
    }

    #[derive(Clone, Copy)]
    pub(super) struct Monitor {
        pub full: RECT,
        pub work: RECT,
    }

    /// The monitors, always in the same order.
    fn monitors() -> Vec<Monitor> {
        extern "system" fn each(monitor: HMONITOR, _: HDC, _: *mut RECT, out: LPARAM) -> BOOL {
            let mut info = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
            // SAFETY: the vector below, alive for the enumeration.
            unsafe {
                if GetMonitorInfoW(monitor, &mut info).as_bool() {
                    (*(out.0 as *mut Vec<Monitor>)).push(Monitor { full: info.rcMonitor, work: info.rcWork });
                }
            }
            true.into()
        }
        let mut out: Vec<Monitor> = Vec::new();
        let _ = unsafe { EnumDisplayMonitors(None, None, Some(each), LPARAM(&mut out as *mut _ as isize)) };
        out.sort_by_key(|m| (m.full.left, m.full.top));
        out
    }

    /// A window covers a monitor when it fills it or all of it but the taskbar.
    pub(super) fn covers(window: &RECT, m: &Monitor) -> bool {
        let contains = |r: &RECT| window.left <= r.left && window.top <= r.top && window.right >= r.right && window.bottom >= r.bottom;
        contains(&m.full) || contains(&m.work)
    }

    /// For each monitor, whether a window covers it. Crest's own windows, the desktop, the taskbar and see-through windows do not.
    fn covered(monitors: &[Monitor]) -> Vec<bool> {
        // The test on a real PC can play under open windows.
        #[cfg(test)]
        if std::env::var_os("CREST_LIVE_COVERED").is_some() {
            return vec![false; monitors.len()];
        }
        struct Look<'a> {
            monitors: &'a [Monitor],
            covered: Vec<bool>,
        }
        extern "system" fn each(hwnd: HWND, look: LPARAM) -> BOOL {
            if let Some(r) = solid_rect(hwnd) {
                // SAFETY: the struct below, alive for the enumeration.
                let look = unsafe { &mut *(look.0 as *mut Look) };
                for (m, c) in look.monitors.iter().zip(look.covered.iter_mut()) {
                    *c |= covers(&r, m);
                }
            }
            true.into()
        }
        let mut look = Look { monitors, covered: vec![false; monitors.len()] };
        let _ = unsafe { EnumWindows(Some(each), LPARAM(&mut look as *mut _ as isize)) };
        look.covered
    }

    /// The frame of a window nothing shows through; None for any other.
    fn solid_rect(hwnd: HWND) -> Option<RECT> {
        const NEVER: [&str; 8] = [
            "Progman",
            "WorkerW",
            "Shell_TrayWnd",
            "Shell_SecondaryTrayWnd",
            "NotifyIconOverflowWindow",
            "Windows.UI.Core.CoreWindow",
            "XamlExplorerHostIslandWindow",
            "TopLevelWindowForOverflowXamlIsland",
        ];
        // SAFETY: plain reads of another window.
        unsafe {
            if !IsWindowVisible(hwnd).as_bool() || IsIconic(hwnd).as_bool() {
                return None;
            }
            let mut pid = 0;
            GetWindowThreadProcessId(hwnd, Some(&mut pid));
            if pid == std::process::id() {
                return None;
            }
            let mut cloaked = 0u32;
            if DwmGetWindowAttribute(hwnd, DWMWA_CLOAKED, &mut cloaked as *mut _ as *mut _, 4).is_ok() && cloaked != 0 {
                return None;
            }
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
            if ex & WS_EX_TRANSPARENT.0 != 0 {
                return None;
            }
            if ex & WS_EX_LAYERED.0 != 0 {
                let (mut alpha, mut flags) = (255u8, LAYERED_WINDOW_ATTRIBUTES_FLAGS(0));
                // Fails for a window with an alpha of its own per pixel.
                GetLayeredWindowAttributes(hwnd, None, Some(&mut alpha), Some(&mut flags)).ok()?;
                if flags.contains(LWA_COLORKEY) || flags.contains(LWA_ALPHA) && alpha < 250 {
                    return None;
                }
            }
            if NEVER.contains(&class_of(hwnd).as_str()) {
                return None;
            }
            let mut r = RECT::default();
            if DwmGetWindowAttribute(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, &mut r as *mut _ as *mut _, std::mem::size_of::<RECT>() as u32).is_err() {
                GetWindowRect(hwnd, &mut r).ok()?;
            }
            Some(r)
        }
    }

    fn on_battery() -> bool {
        let mut s = SYSTEM_POWER_STATUS::default();
        unsafe { GetSystemPowerStatus(&mut s) }.is_ok() && s.ACLineStatus == 0
    }

    /// The desktop's windows from the top, for the test on a real PC.
    #[cfg(test)]
    pub(super) fn describe() -> String {
        let Some(host) = Host::find() else { return "no desktop".into() };
        let mut out = format!("in {}, with the icons: {}, failed: {:?}\n", class_of(host.parent), host.icons.is_some(), failed());
        let mut at = None;
        while let Some(h) = child(Some(host.parent), at, PCWSTR::null()) {
            let mut r = RECT::default();
            let _ = unsafe { GetWindowRect(h, &mut r) };
            out += &format!("  {} {:?} visible={}\n", class_of(h), (r.left, r.top, r.right, r.bottom), unsafe { IsWindowVisible(h) }.as_bool());
            at = Some(h);
        }
        out + &format!("covered: {:?}\n", covered(&monitors()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_screens_own_file_wins_and_an_empty_one_is_its_picture() {
        let w = Wanted { all: "a.mp4".into(), screens: HashMap::from([("1".into(), "b.mp4".into()), ("2".into(), String::new())]), fit: "fill".into() };
        assert_eq!((w.file("1"), w.file("2"), w.file("3")), (Some("b.mp4"), None, Some("a.mp4")));
        assert!(!w.nothing());
        assert!(Wanted::default().nothing() && Wanted::default().file("1").is_none());
        assert!(Wanted { screens: HashMap::from([("1".into(), String::new())]), ..Default::default() }.nothing());
    }

    #[cfg(windows)]
    #[test]
    fn a_video_fills_the_screen_or_fits_into_it() {
        use super::engine::place;
        use crate::wallpaper::Fit;
        let close = |a: f32, b: f32| (a - b).abs() < 0.001;
        let (src, dst) = place((1920, 1080), (2560, 1440), Fit::Fill);
        assert!(close(src.left, 0.0) && close(src.top, 0.0) && close(src.right, 1.0) && close(src.bottom, 1.0));
        assert_eq!((dst.left, dst.top, dst.right, dst.bottom), (0, 0, 2560, 1440));
        // Twice as wide as the screen: a quarter goes on each side.
        let (src, dst) = place((2000, 500), (1000, 500), Fit::Fill);
        assert!(close(src.left, 0.25) && close(src.right, 0.75) && close(src.top, 0.0) && close(src.bottom, 1.0));
        assert_eq!((dst.right, dst.bottom), (1000, 500));
        let (src, dst) = place((2000, 500), (1000, 500), Fit::Fit);
        assert!(close(src.left, 0.0) && close(src.right, 1.0));
        assert_eq!((dst.left, dst.top, dst.right, dst.bottom), (0, 125, 1000, 375));
    }

    #[cfg(windows)]
    #[test]
    fn an_answer_without_every_screen_is_not_the_last() {
        use super::engine::knows_all;
        use windows::Win32::Foundation::RECT;
        let (main, left) = (RECT { left: 0, top: 0, right: 2560, bottom: 1440 }, RECT { left: -1920, top: 267, right: 0, bottom: 1347 });
        let id = |r: RECT| (String::from("id"), r);
        assert!(!knows_all(&[], &[left, main]));
        assert!(!knows_all(&[id(main)], &[left, main]));
        assert!(knows_all(&[id(main), id(left)], &[left, main]));
    }

    #[cfg(windows)]
    #[test]
    fn a_maximised_window_covers_only_its_own_screen() {
        use super::engine::{covers, Monitor};
        use windows::Win32::Foundation::RECT;
        let r = |left, top, right, bottom| RECT { left, top, right, bottom };
        let main = Monitor { full: r(0, 0, 2560, 1440), work: r(0, 0, 2560, 1392) };
        let left = Monitor { full: r(-1920, 267, 0, 1347), work: r(-1920, 267, 0, 1347) };
        assert!(covers(&r(0, 0, 2560, 1392), &main) && covers(&r(0, 0, 2560, 1440), &main) && covers(&r(-8, -8, 2568, 1400), &main));
        assert!(!covers(&r(0, 0, 2560, 1392), &left) && !covers(&r(100, 0, 2560, 1392), &main));
    }

    /// Plays CREST_LIVE_VIDEO on every screen of this PC for CREST_LIVE_SECONDS (10), under open windows too with CREST_LIVE_COVERED,
    /// then gives the desktop back.
    #[cfg(windows)]
    #[test]
    #[ignore = "plays a video on this PC's desktop"]
    fn plays_on_this_desktop() {
        let file = std::env::var("CREST_LIVE_VIDEO").expect("CREST_LIVE_VIDEO");
        let seconds = std::env::var("CREST_LIVE_SECONDS").ok().and_then(|s| s.parse().ok()).unwrap_or(10);
        engine::apply(None, Wanted { all: file, fit: "fill".into(), ..Default::default() });
        std::thread::sleep(std::time::Duration::from_secs(seconds));
        println!("{}", engine::describe());
        assert!(engine::failed().is_empty());
        engine::apply(None, Wanted::default());
        std::thread::sleep(std::time::Duration::from_secs(1));
        println!("{}", engine::describe());
    }
}
