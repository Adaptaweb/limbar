//! The batteries of wireless devices with a USB receiver of their own, which Windows has no battery for: a short table of known
//! receivers (`MODELS`), each asked with its maker's read-only battery query. Nothing else is ever opened: a receiver is found by
//! the vendor and product id in its path, before any handle, and only its vendor collection is opened, never a keyboard's or a mouse's.
//!
//! The protocols come from open projects and from the devices themselves: AULA F75 from dellabeneta/Battray (MIT), G733 from
//! Sapd/HeadsetControl and krisgfx9/Wireless-Device-Battery-Monitor (GPL-3.0), Cyclone 2 from pedrosegato/gamesir-reverse-engineering
//! (MIT). The ML903's 4K dock answers the query Glorious, LAMZU and Arbiter receivers share.

use std::collections::HashMap;
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use windows::core::{HSTRING, PCWSTR};
use windows::Win32::Devices::DeviceAndDriverInstallation::{
    CM_Get_Device_Interface_ListW, CM_Get_Device_Interface_List_SizeW, CM_GET_DEVICE_INTERFACE_LIST_PRESENT, CR_SUCCESS,
};
use windows::Win32::Devices::HumanInterfaceDevice::{
    HidD_FreePreparsedData, HidD_GetFeature, HidD_GetHidGuid, HidD_GetPreparsedData, HidD_SetFeature, HidP_GetCaps, HIDP_CAPS, HIDP_STATUS_SUCCESS,
    PHIDP_PREPARSED_DATA,
};
use windows::Win32::Foundation::{CloseHandle, ERROR_IO_PENDING, GENERIC_READ, GENERIC_WRITE, HANDLE};
use windows::Win32::Storage::FileSystem::{CreateFileW, ReadFile, WriteFile, FILE_FLAG_OVERLAPPED, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
use windows::Win32::System::Threading::CreateEventW;
use windows::Win32::System::IO::{CancelIoEx, GetOverlappedResult, GetOverlappedResultEx, OVERLAPPED};

/// A second window asking within this gets the same answer: the devices are not asked twice.
const FRESH: Duration = Duration::from_secs(5);
/// How long a device may take to answer before it counts as asleep.
const ANSWER: Duration = Duration::from_millis(1500);

#[derive(Clone, Copy)]
enum Protocol {
    /// A 65-byte feature report, asked and read back.
    Feature,
    /// 20-byte reports with a checksum.
    Aula,
    /// HID++, which gives the battery's voltage.
    G733,
    /// One heartbeat, after which the controller sends its state for about a second.
    Cyclone,
}

struct Model {
    id: &'static str,
    name: &'static str,
    /// In Windows' words, as a Bluetooth device's, for the icon.
    category: &'static str,
    vendor: u16,
    products: &'static [u16],
    /// The product ids the receiver takes while its device is off: there is nobody to ask.
    alone: &'static [u16],
    /// The collection that answers: usage page and usage.
    usage: (u16, u16),
    protocol: Protocol,
}

const MODELS: [Model; 4] = [
    // 2869 is the same dock at another polling rate, with the same collections; only 2865 was tried.
    Model { id: "usb:ml903", name: "ML903", category: "Input.Mouse", vendor: 0x2022, products: &[0x2865, 0x2869], alone: &[], usage: (0xFFFF, 0), protocol: Protocol::Feature },
    Model { id: "usb:aula-f75", name: "AULA F75", category: "Input.Keyboard", vendor: 0x3554, products: &[0xFA09], alone: &[], usage: (0xFF02, 2), protocol: Protocol::Aula },
    Model { id: "usb:g733", name: "G733", category: "Audio.Headset", vendor: 0x046D, products: &[0x0AB5], alone: &[], usage: (0xFF43, 0x0202), protocol: Protocol::G733 },
    Model {
        id: "usb:cyclone-2",
        name: "GameSir Cyclone 2",
        category: "Input.Gaming",
        vendor: 0x3537,
        products: &[0x100B, 0x102A, 0x1053, 0x101D],
        alone: &[0x0575],
        usage: (0xFFF0, 0x40),
        protocol: Protocol::Cyclone,
    },
];

#[derive(Clone, Copy, Debug, PartialEq)]
struct Charge {
    percent: u8,
    charging: bool,
}

/// A known receiver that is plugged in. `charge` is the last one read while Crest runs, `asleep` when the device gave none now.
#[derive(Clone, Debug, PartialEq)]
pub(super) struct UsbBattery {
    pub id: &'static str,
    pub name: &'static str,
    pub category: &'static str,
    pub percent: Option<u8>,
    pub charging: bool,
    pub asleep: bool,
    /// Seconds since `percent` was read.
    pub ago: Option<u64>,
}

#[derive(Default)]
struct Last {
    read: Option<(Instant, Vec<UsbBattery>)>,
    percents: HashMap<&'static str, (u8, Instant)>,
}

static LAST: Mutex<Option<Last>> = Mutex::new(None);

/// The known receivers plugged in, in the table's order. Blocks for up to some seconds while a device does not answer.
pub(super) fn read() -> Vec<UsbBattery> {
    let mut guard = LAST.lock().unwrap_or_else(|e| e.into_inner());
    let last = guard.get_or_insert_default();
    if let Some((at, list)) = &last.read {
        if at.elapsed() < FRESH {
            return list.clone();
        }
    }
    let paths = hid_paths();
    let found: Vec<(&Model, Option<Charge>)> = thread::scope(|s| {
        let asked: Vec<_> = MODELS
            .iter()
            .filter(|m| paths.iter().any(|p| has_product(p, m.vendor, m.products) || has_product(p, m.vendor, m.alone)))
            .map(|m| {
                let paths = &paths;
                (m, s.spawn(move || paths.iter().filter(|p| has_product(p, m.vendor, m.products)).find_map(|p| ask(m, p))))
            })
            .collect();
        asked.into_iter().map(|(m, job)| (m, job.join().ok().flatten())).collect()
    });
    let list: Vec<UsbBattery> = found.into_iter().map(|(m, charge)| row(m, charge, &mut last.percents)).collect();
    last.read = Some((Instant::now(), list.clone()));
    list
}

/// A device that does not answer keeps the percentage it last gave.
fn row(m: &Model, charge: Option<Charge>, percents: &mut HashMap<&'static str, (u8, Instant)>) -> UsbBattery {
    if let Some(c) = charge {
        percents.insert(m.id, (c.percent, Instant::now()));
    }
    let last = percents.get(m.id);
    UsbBattery {
        id: m.id,
        name: m.name,
        category: m.category,
        percent: last.map(|l| l.0),
        charging: charge.is_some_and(|c| c.charging),
        asleep: charge.is_none(),
        ago: last.map(|l| l.1.elapsed().as_secs()),
    }
}

fn has_product(path: &str, vendor: u16, products: &[u16]) -> bool {
    let path = path.to_ascii_lowercase();
    products.iter().any(|p| path.contains(&format!("vid_{vendor:04x}&pid_{p:04x}")))
}

/// The paths of every HID collection present; reading them opens no device.
fn hid_paths() -> Vec<String> {
    unsafe {
        let guid = HidD_GetHidGuid();
        let mut len = 0u32;
        if CM_Get_Device_Interface_List_SizeW(&mut len, &guid, PCWSTR::null(), CM_GET_DEVICE_INTERFACE_LIST_PRESENT) != CR_SUCCESS {
            return Vec::new();
        }
        let mut buf = vec![0u16; len as usize];
        if CM_Get_Device_Interface_ListW(&guid, PCWSTR::null(), &mut buf, CM_GET_DEVICE_INTERFACE_LIST_PRESENT) != CR_SUCCESS {
            return Vec::new();
        }
        buf.split(|c| *c == 0).filter(|p| !p.is_empty()).map(String::from_utf16_lossy).collect()
    }
}

struct Handle(HANDLE);
impl Drop for Handle {
    fn drop(&mut self) {
        unsafe {
            let _ = CloseHandle(self.0);
        }
    }
}

fn open(path: &str, access: u32) -> Option<Handle> {
    unsafe { CreateFileW(&HSTRING::from(path), access, FILE_SHARE_READ | FILE_SHARE_WRITE, None, OPEN_EXISTING, FILE_FLAG_OVERLAPPED, None) }.ok().map(Handle)
}

/// The collection's usage page and usage, asked with no access to its reports.
fn usage(path: &str) -> Option<(u16, u16)> {
    let h = open(path, 0)?;
    unsafe {
        let mut data = PHIDP_PREPARSED_DATA::default();
        if !HidD_GetPreparsedData(h.0, &mut data) {
            return None;
        }
        let mut caps = HIDP_CAPS::default();
        let status = HidP_GetCaps(data, &mut caps);
        let _ = HidD_FreePreparsedData(data);
        (status == HIDP_STATUS_SUCCESS).then_some((caps.UsagePage, caps.Usage))
    }
}

/// The device's charge, None when the path is another of its collections or it does not answer.
fn ask(m: &Model, path: &str) -> Option<Charge> {
    if usage(path)? != m.usage {
        return None;
    }
    let h = open(path, GENERIC_READ.0 | GENERIC_WRITE.0)?;
    match m.protocol {
        Protocol::Feature => ask_feature(&h),
        Protocol::Aula => exchange(&h, &aula_query(), 20, aula_charge),
        Protocol::G733 => exchange(&h, &padded::<20>(&[0x11, 0xFF, 0x08, 0x0A]), 20, g733_charge),
        Protocol::Cyclone => exchange(&h, &padded::<64>(&[0x0F, 0xF2, 0x00]), 64, cyclone_charge),
    }
}

fn padded<const N: usize>(head: &[u8]) -> [u8; N] {
    let mut out = [0; N];
    out[..head.len()].copy_from_slice(head);
    out
}

fn ask_feature(h: &Handle) -> Option<Charge> {
    let mut query = [0u8; 65];
    (query[3], query[4], query[6]) = (0x02, 0x02, 0x83);
    // A mouse just waking answers only the second time.
    for wait in [150, 400] {
        if !unsafe { HidD_SetFeature(h.0, query.as_ptr().cast(), query.len() as u32) } {
            return None;
        }
        thread::sleep(Duration::from_millis(wait));
        let mut answer = [0u8; 65];
        if !unsafe { HidD_GetFeature(h.0, answer.as_mut_ptr().cast(), answer.len() as u32) } {
            return None;
        }
        if let Some(c) = feature_charge(&answer) {
            return Some(c);
        }
    }
    None
}

/// Status A1 is awake; A0 and A4 are a mouse waking or asleep, and 0 % one out of reach.
fn feature_charge(r: &[u8]) -> Option<Charge> {
    (r.len() >= 9 && r[1] == 0xA1 && r[4] == 0x02 && r[6] == 0x83 && (1..=100).contains(&r[8])).then(|| Charge { percent: r[8], charging: r[7] == 1 })
}

fn sum(r: &[u8]) -> u8 {
    r.iter().fold(0, |s, b| s.wrapping_add(*b))
}

fn aula_query() -> [u8; 20] {
    let mut q = padded::<20>(&[0x13, 0x05, 0x01]);
    q[19] = sum(&q[..19]);
    q
}

fn aula_charge(r: &[u8]) -> Option<Charge> {
    (r.len() == 20 && r[..2] == [0x13, 0x0A] && r[4..6] == [0x04, 0x05] && r[19] == sum(&r[..19]) && r[6] <= 100).then(|| Charge { percent: r[6], charging: r[7] & 0x10 != 0 })
}

/// The headset switched off makes the receiver answer with an error (FF in the third byte), which is no charge.
fn g733_charge(r: &[u8]) -> Option<Charge> {
    if r.len() < 7 || r[0] != 0x11 || r[2..4] != [0x08, 0x0A] {
        return None;
    }
    let mv = u16::from_be_bytes([r[4], r[5]]);
    (mv > 0).then(|| Charge { percent: g733_percent(mv), charging: r[6] == 3 })
}

/// The G733's discharge curve, millivolts at every 5 % from 100 down to 0; straight lines between them.
fn g733_percent(mv: u16) -> u8 {
    const CURVE: [u16; 21] =
        [4175, 4127, 4086, 4054, 4001, 3968, 3944, 3914, 3875, 3840, 3818, 3800, 3783, 3771, 3759, 3744, 3725, 3695, 3675, 3630, 3341];
    let Some(i) = CURVE.iter().position(|v| mv >= *v) else { return 0 };
    if i == 0 {
        return 100;
    }
    let (high, low) = (f32::from(CURVE[i - 1]), f32::from(CURVE[i]));
    (100.0 - 5.0 * i as f32 + 5.0 * (f32::from(mv) - low) / (high - low)).round() as u8
}

/// The state report also comes, all zeros, from a receiver without its controller.
fn cyclone_charge(r: &[u8]) -> Option<Charge> {
    (r.len() == 64 && r[0] == 0x12 && (1..=100).contains(&r[36])).then(|| Charge { percent: r[36], charging: r[35] == 1 })
}

/// Sends `query` and reads reports until one holds a charge, for at most `ANSWER`.
fn exchange(h: &Handle, query: &[u8], report: usize, parse: fn(&[u8]) -> Option<Charge>) -> Option<Charge> {
    let event = Handle(unsafe { CreateEventW(None, true, false, None) }.ok()?);
    let deadline = Instant::now() + ANSWER;
    let mut query = query.to_vec();
    transfer(h, &event, &mut query, true, deadline)?;
    let mut buf = vec![0u8; report];
    loop {
        let n = transfer(h, &event, &mut buf, false, deadline)?;
        if let Some(c) = parse(&buf[..n]) {
            return Some(c);
        }
    }
}

/// One overlapped write or read of `buf`, cancelled at `deadline`. It never returns while Windows may still touch the buffer.
fn transfer(h: &Handle, event: &Handle, buf: &mut [u8], write: bool, deadline: Instant) -> Option<usize> {
    let left = deadline.checked_duration_since(Instant::now())?;
    let mut ov = OVERLAPPED { hEvent: event.0, ..Default::default() };
    let mut n = 0u32;
    unsafe {
        let started = if write { WriteFile(h.0, Some(buf), None, Some(&mut ov)) } else { ReadFile(h.0, Some(buf), None, Some(&mut ov)) };
        if started.is_err_and(|e| e.code() != ERROR_IO_PENDING.to_hresult()) {
            return None;
        }
        if GetOverlappedResultEx(h.0, &ov, &mut n, left.as_millis() as u32, false).is_err() {
            let _ = CancelIoEx(h.0, Some(&ov));
            let _ = GetOverlappedResult(h.0, &ov, &mut n, true);
            return None;
        }
    }
    Some(n as usize)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bytes<const N: usize>(at: &[(usize, u8)]) -> [u8; N] {
        let mut r = [0; N];
        for (i, b) in at {
            r[*i] = *b;
        }
        r
    }

    #[test]
    fn a_receiver_is_known_by_its_path() {
        let path = r"\\?\HID#VID_2022&PID_2865&MI_02#a&103d8da0&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}";
        assert!(has_product(path, 0x2022, &[0x2869, 0x2865]));
        assert!(!has_product(path, 0x2022, &[0x2869]) && !has_product(path, 0x3554, &[0x2865]));
    }

    #[test]
    fn the_mouse_answers_awake_only() {
        // As the 4K dock answered.
        let awake = [(1, 0xA1), (3, 2), (4, 2), (6, 0x83), (8, 0x64)];
        assert_eq!(feature_charge(&bytes::<65>(&awake)), Some(Charge { percent: 100, charging: false }));
        let mut r = bytes::<65>(&awake);
        (r[7], r[8]) = (1, 40);
        assert_eq!(feature_charge(&r), Some(Charge { percent: 40, charging: true }));
        for (i, b) in [(1, 0xA4), (1, 0xA0), (6, 0x81), (8, 0), (8, 101)] {
            let mut r = bytes::<65>(&awake);
            r[i] = b;
            assert_eq!(feature_charge(&r), None);
        }
    }

    #[test]
    fn the_keyboard_is_asked_and_heard() {
        assert_eq!(aula_query(), bytes::<20>(&[(0, 0x13), (1, 5), (2, 1), (19, 0x19)]));
        // As the keyboard answered.
        let full = [(0, 0x13), (1, 0x0A), (2, 1), (4, 4), (5, 5), (6, 0x64), (7, 1), (19, 0x8C)];
        assert_eq!(aula_charge(&bytes::<20>(&full)), Some(Charge { percent: 100, charging: false }));
        let mut cable = bytes::<20>(&full);
        (cable[7], cable[19]) = (0x11, 0x9C);
        assert_eq!(aula_charge(&cable), Some(Charge { percent: 100, charging: true }));
        let mut broken = bytes::<20>(&full);
        broken[6] = 50; // the checksum no longer fits
        assert_eq!(aula_charge(&broken), None);
        // The first of its two messages names the device.
        assert_eq!(aula_charge(&bytes::<20>(&[(0, 0x13), (1, 5), (2, 1), (4, 0x0A), (5, 3), (10, 0xCD), (11, 1), (19, 0xF4)])), None);
    }

    #[test]
    fn the_headset_gives_its_voltage() {
        assert_eq!((g733_percent(4300), g733_percent(4175), g733_percent(3818), g733_percent(3341), g733_percent(3000)), (100, 100, 50, 0, 0));
        assert_eq!(g733_percent(3809), 48); // half way from 50 to 45
        let [hi, lo] = 3818u16.to_be_bytes();
        assert_eq!(g733_charge(&bytes::<20>(&[(0, 0x11), (1, 0xFF), (2, 8), (3, 0x0A), (4, hi), (5, lo), (6, 3)])), Some(Charge { percent: 50, charging: true }));
        // As the receiver answered with the headset off.
        assert_eq!(g733_charge(&bytes::<20>(&[(0, 0x11), (1, 0xFF), (2, 0xFF), (3, 8), (4, 0x0A), (5, 5)])), None);
    }

    #[test]
    fn the_controller_tells_its_state() {
        assert_eq!(cyclone_charge(&bytes::<64>(&[(0, 0x12), (35, 1), (36, 80)])), Some(Charge { percent: 80, charging: true }));
        assert_eq!(cyclone_charge(&bytes::<64>(&[(0, 0x12), (63, 0xCC)])), None); // the receiver alone
        assert_eq!(cyclone_charge(&bytes::<64>(&[(0, 0x10), (36, 80)])), None);
    }

    #[test]
    fn a_device_asleep_keeps_its_last_percentage() {
        let mut percents = HashMap::new();
        let m = &MODELS[2];
        let off = row(m, None, &mut percents);
        assert!(off.asleep && off.percent.is_none() && off.ago.is_none());
        let on = row(m, Some(Charge { percent: 70, charging: true }), &mut percents);
        assert!(!on.asleep && on.charging && on.percent == Some(70));
        let off = row(m, None, &mut percents);
        assert!(off.asleep && !off.charging && off.percent == Some(70) && off.ago.is_some());
    }

    #[test]
    #[ignore = "asks the devices plugged into this PC"]
    fn reads_this_pc() {
        let at = Instant::now();
        println!("{:#?} in {:?}", read(), at.elapsed());
    }
}
