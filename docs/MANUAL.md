# Remote Deck for REAPER: manual

Setup is in the [README](../README.md#quick-start-windows-about-5-minutes). This page explains every control on the deck.

![The deck while recording](remote-deck-reaper-control-surface.png)

## Tracks (left)

- Tap a row to select that track in REAPER. The three small lamps on each row show armed, muted and soloed.
- **New track** adds a track at the end, selects it, arms it, and copies the input and monitor setting of the track that was selected before. With no track selected, REAPER's own default applies, which is normally monitoring **on**: the armed track passes its input straight to the outputs. Set Monitor to Off first if your speakers are up.
- **Delete** needs a double tap. It removes the selected track. Undo brings it back.
- **Arm mode**: `Single` means arming a track disarms the others (one take at a time). `Multi` is REAPER's normal behaviour.

## Selected track

- Tap the tape label to rename the track.
- **REC ARM** arms the selected track.
- **Monitor** sets whether you hear this track's input through REAPER. It only matters while the track is armed, and the track records the same either way.
  - `Off`: you do not hear the input through REAPER.
  - `On`: you hear the input whenever the track is armed.
  - `Auto`: REAPER's "not when playing" (tape style) mode. You hear the input, except during playback, when you hear what is already on the track instead.
- **FX ON** switches the track's effects on or to bypass. **Show FX** opens the FX chain window on the computer.

## Input select

Every input of your audio device as a button, in three banks: **Mono**, **Stereo** pairs and **MIDI**. One tap sets the record input of the selected track. The button of the current input is lit.

## Sends

- One numbered pin per track. Tap a pin to create a send from the selected track to that track. Tap it again to remove the send.
- The controls under **Levels** set the send levels, five at a time. With more than five sends, arrows and a label such as `1-5 OF 7` appear to page through them, and a send you just pinned jumps into view.
- The level controls are small faders while there is room. When several rows of pins squeeze the panel they turn into knobs: drag up/down or left/right.

## Mixer

- Eight strips at a time. Tap a strip's label to select the track.
- Each strip: pan (double-tap to centre), FX on/bypass with the number of effects, Mute, Solo, Arm, fader, level meter and a dB readout.
- The arrows page through the tracks eight at a time. The bank follows the selected track.
- The master fader is on the right.

## Transport

- **To start**, **Play**, **Stop**, **Record**, **Undo**, **Click** (metronome), **Loop**.
- **Scrap take** stops and deletes what was just recorded.
- **Retake** does the same and goes straight back into record from the same spot.
- Scrap take and Retake only act while REAPER is recording. The deleted recording is gone for good: they use REAPER's action "Transport: Stop (DELETE all recorded media)".

## Meters, counter and lamps

- Two needle VU meters show the master level. The counter shows the play position, with bars and beats below it.
- **BRIDGE** is lit while the REAPER script is running.
- **METERS** lights once REAPER's OSC feed has been seen (press play).

## Limits

- The first 32 tracks, 8 mixer strips at a time.
- Up to 64 sends per track, 5 level controls at a time.
- 32 mono inputs, 16 stereo pairs, 13 MIDI devices.
- With several tracks selected in REAPER, the selected-track panel shows the first one.
- The script acts on the project tab that is active in REAPER.
- Open Stage Control must run on the same computer as REAPER.

The numbers at the top of `rd8-module.js` and `rd8-bridge.lua` (and of `dev/build.js` if you rebuild the layout) set these limits.

## Files

| File | What it is |
|---|---|
| `Scripts/RD-8/Start RD-8.bat` | Starts Open Stage Control with everything below loaded (Windows) |
| `Scripts/RD-8/rd8-session.json` | The layout (an Open Stage Control session) |
| `Scripts/RD-8/rd8-theme.css` | The look (an Open Stage Control theme, fonts embedded) |
| `Scripts/RD-8/rd8-module.js` | Open Stage Control custom module: talks to the bridge, handles banks, meters and time |
| `Scripts/RD-8/rd8-bridge.lua` | REAPER script: track list, inputs, sends, new/delete track and every button press |
| `OSC/RD-8.ReaperOSC` | REAPER OSC pattern file: meters and time only |
| `rd8_state.json`, `rd8_cmd.txt`, `rd8_prefs.json` | Appear in the `RD-8` folder while the deck is running. The module and the script talk through them. Leave them alone |

## Ports

| Port | Used for | Where to change it |
|---|---|---|
| 8580 | The web page the tablet opens | `WEB_PORT` in `Start RD-8.bat` |
| 9000 | Meters and time from REAPER (OSC) | `OSC_PORT` in `Start RD-8.bat` and the Device port in REAPER's OSC settings |
