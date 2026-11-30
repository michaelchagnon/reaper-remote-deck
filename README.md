# Remote Deck for REAPER

**A free touchscreen control surface for the REAPER DAW. Run a whole recording session from a tablet, or from any web browser: pick a track, pick an input, arm, record, scrap the take, go again.** Built on [Open Stage Control](https://openstagecontrol.ammd.net/), styled like a 1970s tape machine.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Launcher check (Windows)](https://github.com/michaelchagnon/reaper-remote-deck/actions/workflows/launcher-check.yml/badge.svg)](https://github.com/michaelchagnon/reaper-remote-deck/actions/workflows/launcher-check.yml)

![Remote Deck for REAPER: a retro touch control surface showing a track list, selected-track controls, input buttons, a send matrix, VU meters, a tape counter, an 8-channel mixer and large transport keys](docs/remote-deck-reaper-control-surface.png)

**[Download the latest version (zip)](https://github.com/michaelchagnon/reaper-remote-deck/releases/latest/download/reaper-remote-deck.zip)** · [Quick start](#quick-start-windows-about-5-minutes) · [Troubleshooting](#troubleshooting) · [FAQ](#faq) · [Manual](docs/MANUAL.md)

## What it is

Remote Deck (model name **RD-8**) is a ready-made layout for Open Stage Control plus a small script for REAPER. Open Stage Control runs on the same computer as REAPER and serves the deck as a web page, so the "remote" is whatever has a browser: a tablet on a music stand, a laptop, a second monitor with touch.

It is made for people who record themselves and do not want to walk back to the computer between takes.

## What you can do from the tablet

- **Tracks**: see every track, tap one to select it, rename it, add a **new track** with one tap, delete a track (double tap, undo brings it back)
- **Record**: arm a track, **Record**, Stop, **To start**, Play
- **Bad take?** **Scrap take** stops and deletes what you just recorded. **Retake** does the same and goes straight back into record from the same spot
- **Inputs**: every input of your audio interface as a big button (mono, stereo pairs, MIDI). One tap sets the record input of the selected track
- **Monitoring**: Off / On / Auto (tape style) for the selected track
- **Mixer**: 8 channel strips at a time with fader, pan, mute, solo, arm, FX on/bypass, level meters, plus the master fader. Arrows page through more tracks
- **Sends**: a patch-bay of numbered pins. Tap a pin to send the selected track to that track, then set the send level
- **Also**: undo, metronome, loop, needle VU meters and a tape counter

## Quick start (Windows, about 5 minutes)

You need: [REAPER](https://www.reaper.fm/) on a Windows PC, and a tablet or second device on the same network (optional, it also works in a browser on the PC itself).

**1. Get Open Stage Control (free)**

Download the Windows zip from the [Open Stage Control download page](https://openstagecontrol.ammd.net/download/) and unzip it in your **Downloads** folder. Do not move it for now: the launcher looks for it there.

**2. Get Remote Deck**

[Download reaper-remote-deck.zip](https://github.com/michaelchagnon/reaper-remote-deck/releases/latest/download/reaper-remote-deck.zip) and unzip it. Inside are two folders, `Scripts` and `OSC`, and a short `INSTALL.txt`.

**3. Copy the two folders into REAPER**

In REAPER choose **Options > Show REAPER resource path in explorer/finder**. A folder opens. Drag `Scripts` and `OSC` from the zip into it. Windows merges them with the folders that are already there.

**4. Start the bridge script in REAPER**

1. **Actions > Show action list**
2. **New action... > Load ReaScript...**
3. Open the `RD-8` folder and pick `rd8-bridge.lua`
4. With "Script: rd8-bridge.lua" selected in the list, click **Run**

**5. Let REAPER send meters and time**

1. **Options > Preferences > Control/OSC/web > Add**
2. Control surface mode: **OSC (Open Sound Control)**
3. Pattern config: **RD-8**
4. Mode: **Device IP/port [send only]**
5. Device IP: **127.0.0.1**, Device port: **9000**, then OK

**6. Start the deck**

In the resource folder from step 3, open `Scripts`, then `RD-8`, and double-click **Start RD-8.bat**. The deck opens in a window on the PC.

If Windows shows a security warning because the file was downloaded, choose **More info > Run anyway** (or right-click the file, **Properties**, tick **Unblock**).

On the tablet, open a browser and go to `http://YOUR-PC-ADDRESS:8580`. To find the address, open a Command Prompt on the PC, type `ipconfig` and use the **IPv4 Address** (for example `http://192.168.1.20:8580`). If Windows asks whether Open Stage Control may use the network, allow it for private networks.

That's it. Tap **New track**, pick an input, hit **Record**.

### Every time after that

1. Start REAPER and run **Script: rd8-bridge.lua** from the action list (REAPER also keeps it under recent actions in the Actions menu, and you can put it on a toolbar)
2. Double-click **Start RD-8.bat**

The **BRIDGE** lamp on the deck is lit while the script is running.

### macOS and Linux

Not tested yet. REAPER and Open Stage Control both run there, and nothing in the deck is Windows-only except the `.bat` launcher. Copy the two folders as in step 3, do steps 4 and 5, then start Open Stage Control yourself and fill in its launcher window: **load** = `rd8-session.json`, **custom-module** = `rd8-module.js`, **theme** = `rd8-theme.css`, **port** = `8580`, **osc-port** = `9000`, **client-options** = `hdpi=1`. If you try it, please [open an issue](https://github.com/michaelchagnon/reaper-remote-deck/issues) and say how it went.

## Troubleshooting

| What you see | What to do |
|---|---|
| "Open Stage Control was not found" when you start the `.bat` | Unzip Open Stage Control into Downloads, Desktop or Documents. Or open `Start RD-8.bat` in Notepad and put the full path to `open-stage-control.exe` on the `set "OSC_EXE="` line |
| "BRIDGE OFFLINE" or "WAITING FOR REAPER BRIDGE", empty track list | The script is not running in REAPER. Open the action list and run "Script: rd8-bridge.lua". It has to be started again each time REAPER starts |
| Everything works but the meters and counter do not move | Step 5 is missing or uses another port. The Device port must be 9000 and the mode "Device IP/port [send only]" |
| The deck looks plain, no retro styling | The theme did not load. Start it with `Start RD-8.bat` |
| Buttons do nothing | The custom module did not load. Start it with `Start RD-8.bat`, and keep all files together in the `RD-8` folder |
| The tablet cannot open the page | Check that the tablet is on the same network, that you used the PC's IPv4 address and port 8580, and that Windows Firewall allows Open Stage Control on private networks. Try `http://127.0.0.1:8580` on the PC first |
| You hear yourself with an echo | That is monitoring through REAPER with a slow audio driver. Set **Monitor** to Off, or use an ASIO driver with a small buffer |
| A new track howls through the speakers | The first track you create gets REAPER's default, which is normally monitoring on, so the microphone goes straight to the speakers. Set **Monitor** to Off before you turn the speakers up. Later new tracks copy the setting of the selected track |

More detail on every control is in the [manual](docs/MANUAL.md).

## FAQ

### How do I control REAPER from a tablet or phone?

Install Remote Deck as described above, then open `http://YOUR-PC-ADDRESS:8580` in the browser of any device on the same network. Nothing is installed on the tablet. The layout is designed for a tablet in landscape (1280 x 800 and up). It scales down to smaller screens, but on a phone the controls get small.

### Does it work on an iPad or an Android tablet?

It should: the tablet only needs a modern web browser, and the deck is tested with touch input in an automated Chromium browser at tablet sizes. It has not yet been tested by the author on a physical iPad or Android tablet over Wi-Fi. Reports are welcome in the [issues](https://github.com/michaelchagnon/reaper-remote-deck/issues).

### Is it free?

Yes. Remote Deck is open source under the MIT license. Open Stage Control is free and open source too (GPL-3.0). REAPER has its own license from Cockos.

### Do I need a MIDI controller or other hardware?

No. It is all software: REAPER, Open Stage Control, and a browser.

### Can Open Stage Control run on a different computer than REAPER?

No. Open Stage Control and REAPER must run on the same computer, because the deck and the REAPER script talk to each other through two small files in the `RD-8` folder. Tablets and other devices only open the web page.

### Why does it need a script in REAPER? Is OSC not enough?

REAPER's OSC support is good at transport, faders and meters, but it does not offer a way to list your audio inputs, choose a track's record input, or create sends. The `rd8-bridge.lua` script does those, and the rest of the button presses, through REAPER's scripting API. OSC is still used for the things that change many times a second: level meters and the time display.

### How many tracks, sends and inputs does it handle?

The first 32 tracks (8 mixer strips at a time), up to 64 sends per track (5 level controls at a time, with paging), 32 mono inputs, 16 stereo pairs and 13 MIDI devices.

### Who can control my REAPER when this is running?

Anyone on your network who opens the address. Open Stage Control is started without a password here, so use it on a network you trust.

### Is this related to the Behringer RD-8 drum machine?

No. "RD-8" here just stands for "Remote Deck, 8 channels". This project is not affiliated with Behringer.

### Can I change the layout or the look?

Yes. You can edit the session in Open Stage Control's own editor, or change the generator in [`dev/`](dev/README.md) and rebuild. The theme is plain CSS.

## How it works

```
 tablet / browser  <--- web page --->  Open Stage Control  <--- two small files --->  rd8-bridge.lua  <--->  REAPER
                                        + rd8-module.js                                (ReaScript)
                                              ^
                                              '------------- OSC: meters and time (port 9000) -------------- REAPER
```

- Everything you press or move goes from the web page to `rd8-module.js` inside Open Stage Control, which writes one line per action to `rd8_cmd.txt`.
- `rd8-bridge.lua` runs inside REAPER about 30 times a second, carries out those lines through REAPER's API, and writes the state of the project to `rd8_state.json` whenever it changes.
- The module reads that state and updates the page.
- REAPER's OSC output is used only for level meters and the time display.

## What has been tested

- **Live**: Windows, REAPER 7.74, Open Stage Control 1.31.2, deck opened in Chrome on the same PC. New track, select, rename, mute, solo, FX bypass, arm, faders, pan, input selection, monitor modes, sends, play, stop, record, scrap take, retake, delete, undo, loop, metronome, meters and counter were each checked against REAPER.
- **Automated**: 129 checks run the real Open Stage Control server and the real deck in a headless browser, with the bridge script running against a simulated REAPER (see [`dev/`](dev/README.md)). The Windows launcher is checked on every change by the workflow behind the badge at the top.
- **Not tested yet**: a physical tablet over Wi-Fi, macOS, Linux, MIDI inputs on real hardware.

## Feedback

Found a bug, or got it running on a setup that is not listed above? [Open an issue](https://github.com/michaelchagnon/reaper-remote-deck/issues). If the deck is useful to you, a star helps other REAPER users find it.

## License and credits

Remote Deck is released under the [MIT license](LICENSE).

- [Open Stage Control](https://openstagecontrol.ammd.net/) by Jean-Emmanuel Doucet, GPL-3.0. Not included here, you download it separately.
- Fonts embedded in the theme: Michroma, Barlow Condensed and DSEG7 Classic (SIL Open Font License 1.1), Permanent Marker (Apache License 2.0). Details in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

REAPER is a trademark of Cockos Incorporated. This is an independent project, not affiliated with or endorsed by Cockos, the Open Stage Control project, or Behringer.
