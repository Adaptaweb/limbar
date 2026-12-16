//! The quick panel's Bluetooth page: the paired devices, with their connection and battery, from the same read of Windows'
//! device store the status alerts use (sysevents.rs `BT_PAIRED`). Never a watcher on association endpoints, which kept the
//! radio searching for devices and broke Bluetooth audio on some PCs (issue #48). Bars call it for the page; no other window (`bar::from_bar`).
//! `taskbar_battery_devices` adds the devices with a USB receiver (usb_batteries.rs) for the Device batteries widget.

use serde::Serialize;
use tauri::WebviewWindow;
use windows::core::{GUID, HSTRING};
use windows::Devices::Enumeration::{DeviceInformation, DeviceInformationKind};

use super::{bar, usb_batteries};
use crate::sysevents;

/// One row of the page.
#[derive(Serialize, Debug, PartialEq)]
pub struct BtRow {
    id: String,
    name: String,
    /// Windows' device categories ("Audio.Headphone", "Input.Mouse"), for the icon.
    categories: Vec<String>,
    connected: bool,
    battery: Option<u8>,
}

/// One row per device, connected first, then by name. Windows may keep a device as two nodes (classic and LE) in one container:
/// they make one row, the connected node's (else the first), connected if either is, with the battery the first one has.
fn rows(list: Vec<(BtRow, Option<GUID>)>) -> Vec<BtRow> {
    let mut merged: Vec<(BtRow, Option<GUID>)> = Vec::new();
    for (row, container) in list {
        match merged.iter_mut().find(|(_, c)| container.is_some() && *c == container) {
            Some((kept, _)) => {
                let (connected, battery) = (kept.connected || row.connected, kept.battery.or(row.battery));
                if row.connected && !kept.connected {
                    *kept = row;
                }
                kept.connected = connected;
                kept.battery = battery;
            }
            None => merged.push((row, container)),
        }
    }
    let mut rows: Vec<BtRow> = merged.into_iter().map(|(row, _)| row).collect();
    rows.sort_by_key(|r| (!r.connected, r.name.to_lowercase()));
    rows
}

/// The paired devices, read once from the device store (no watcher, no radio search); the battery only for connected ones.
#[tauri::command]
pub async fn taskbar_bt_devices(window: WebviewWindow) -> Result<Vec<BtRow>, String> {
    bar::from_bar(&window)?;
    crate::quick::blocking(paired).await.map_err(|_| "failed".to_string())?
}

/// A device of the Device batteries widget.
#[derive(Serialize, Debug, PartialEq)]
pub struct BatteryRow {
    #[serde(flatten)]
    device: BtRow,
    charging: bool,
    /// Off or asleep, with its receiver plugged in: `battery` is the last one read, if any.
    asleep: bool,
    /// Seconds since `battery` was read, for a device with a USB receiver.
    ago: Option<u64>,
}

/// The known USB receivers' devices, then the paired ones: for the notch, which feeds the widget and the closed row's part, for the
/// settings, which list them to choose from, and for the page a bar opens from the widget.
#[tauri::command]
pub async fn taskbar_battery_devices(window: WebviewWindow) -> Result<Vec<BatteryRow>, String> {
    if !matches!(window.label(), "notch" | "settings") {
        bar::from_bar(&window)?;
    }
    crate::quick::blocking(|| with_usb(usb_batteries::read(), paired())).await.map_err(|_| "failed".to_string())?
}

/// A PC without Bluetooth still has its receivers.
fn with_usb(usb: Vec<usb_batteries::UsbBattery>, paired: Result<Vec<BtRow>, String>) -> Result<Vec<BatteryRow>, String> {
    let paired = match paired {
        Err(e) if usb.is_empty() => return Err(e),
        list => list.unwrap_or_default(),
    };
    let usb = usb.into_iter().map(|u| BatteryRow {
        device: BtRow { id: u.id.into(), name: u.name.into(), categories: vec![u.category.into()], connected: true, battery: u.percent },
        charging: u.charging,
        asleep: u.asleep,
        ago: u.ago,
    });
    Ok(usb.chain(paired.into_iter().map(|device| BatteryRow { device, charging: false, asleep: false, ago: None })).collect())
}

fn paired() -> Result<Vec<BtRow>, String> {
    let all = DeviceInformation::FindAllAsyncWithKindAqsFilterAndAdditionalProperties(&HSTRING::from(sysevents::BT_PAIRED), &sysevents::bt_props(), DeviceInformationKind::Device)
        .and_then(|op| op.join())
        .map_err(|_| "failed".to_string())?;
    // A device whose read fails is left out.
    let list = all
        .into_iter()
        .filter_map(|d| {
            let id = d.Id().ok()?.to_string();
            let (connected, dev) = sysevents::read_device(&d)?;
            let battery = if connected { sysevents::battery(&dev.address, dev.container) } else { None };
            Some((BtRow { id, name: dev.name, categories: dev.categories, connected, battery }, dev.container))
        })
        .collect();
    Ok(rows(list))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(id: &str, name: &str, connected: bool, battery: Option<u8>) -> BtRow {
        BtRow { id: id.into(), name: name.into(), categories: vec![], connected, battery }
    }

    #[test]
    fn paired_devices_are_one_row_each_connected_first() {
        let buds = GUID::from_u128(1);
        let list = rows(vec![
            (row("a", "Mouse", false, None), None),
            (row("b", "Buds", false, None), Some(buds)), // the classic node
            (row("c", "Buds", true, Some(70)), Some(buds)), // the LE node of the same buds
            (row("d", "keyboard", true, None), None),
        ]);
        assert_eq!(
            list.iter().map(|r| (r.id.as_str(), r.connected, r.battery)).collect::<Vec<_>>(),
            [("c", true, Some(70)), ("d", true, None), ("a", false, None)]
        );
    }

    #[test]
    fn a_merged_device_keeps_the_battery_either_node_has() {
        let g = GUID::from_u128(2);
        let list = rows(vec![(row("x", "Pods", true, None), Some(g)), (row("y", "Pods", false, Some(40)), Some(g))]);
        assert_eq!(list, [BtRow { id: "x".into(), name: "Pods".into(), categories: vec![], connected: true, battery: Some(40) }]);
    }

    #[test]
    fn the_usb_devices_come_first_and_need_no_bluetooth() {
        let usb = || vec![usb_batteries::UsbBattery { id: "usb:g733", name: "G733", category: "Audio.Headset", percent: Some(60), charging: false, asleep: true, ago: Some(90) }];
        let list = with_usb(usb(), Ok(vec![row("a", "Mouse", true, Some(40))])).unwrap();
        assert_eq!(list.iter().map(|r| (r.device.id.as_str(), r.device.battery, r.asleep)).collect::<Vec<_>>(), [("usb:g733", Some(60), true), ("a", Some(40), false)]);
        assert_eq!(with_usb(usb(), Err("failed".into())).unwrap().len(), 1);
        assert_eq!(with_usb(vec![], Err("failed".into())), Err("failed".into()));
    }
}
