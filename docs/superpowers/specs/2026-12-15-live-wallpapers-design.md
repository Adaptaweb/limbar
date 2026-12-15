# Live wallpapers

Videos as the desktop's wallpaper, played by Crest itself, so no other program is needed. Windows only.

## Scope

- MP4, M4V and MOV files from a folder the user picks, looped, without sound, on every screen or one.
- A third source, "In motion", in the Wallpapers tool. A click applies; Off brings the picture back.
- Not included: a store, web pages, GIFs, programs, sound, and spanning one video over several screens (Span fills each).

## Engine (`src-tauri/src/wallpaper_live.rs`)

One thread owns the windows, the Direct3D device and the players, and ends when nothing is to play.

- **Window:** one per screen, a child of Explorer's desktop window directly below the icons (Progman on Windows 11 24H2 and
  later, the WorkerW behind the icons before). It is shown after its first frame, so a video that fails leaves the picture.
- **Video:** Media Foundation's media engine with hardware decoding, copied into a flip-model swap chain (the only kind
  composed there on 24H2). Screens with the same file share one player.
- **Pause, per screen:** a window covers it (full screen or maximised). For all: on battery, or while the PC is locked.
- **Recovery, checked every 250 ms:** Explorer restarted, screens changed, the system wallpaper stacked above, the device lost.
- It never makes a COM call to Explorer from its own thread: its windows are Explorer's children, and the two could wait on
  each other.

The desktop window and the covering rules are adapted from Screen+ (MIT, `licenses/ScreenPlus-MIT.txt`).

## Settings and data flow

`settings.wallpapers.live = { folder, all, screens }`: `screens[id]` wins over `all`, and `""` is off. Every window may change
it; the notch alone hands it to Rust (`wallpaper_live_apply`), at its start and after each change. Files that do not play come
back as `wallpaper://live`. Setting a picture turns the video off on that screen; the automatic change does not.

## Testing

Unit tests for the fit, the covering rule, which file a screen gets, the folder list and the saved settings. An ignored test
plays a real file on this PC's desktop.
