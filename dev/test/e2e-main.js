// End-to-end test: real Open Stage Control server + RD-8 module + session in headless Chrome,
// against the bridge script running in a Lua VM with a mock REAPER.
const path = require('path'); const T = require('./common.js');
const fs = require('fs');
const sim = require('./sim.js');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0; const fails = [];
function check(name, cond, extra) { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; fails.push(name); console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); } }

(async () => {
  try { fs.unlinkSync(path.join(T.RUN, 'rd8_state.json')); } catch (e) {}
  const R = await sim.start({ tracks: 7, oscPort: 9001 });
  const browser = await T.launchBrowser();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage(); const logs = [];
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', e => logs.push('[pageerror] ' + e.message));
  await page.goto('http://127.0.0.1:8080/?hdpi=1'); await sleep(3000);

  const center = async (loc) => { const b = await loc.boundingBox(); if (!b) throw new Error('no box for ' + loc); return { x: b.x + b.width / 2, y: b.y + b.height / 2, b }; };
  const tap = async (loc, wait = 320) => { const c = await center(loc); await page.mouse.click(c.x, c.y); await sleep(wait); };
  const dtap = async (loc, wait = 450) => { const c = await center(loc); await page.mouse.click(c.x, c.y); await sleep(90); await page.mouse.click(c.x, c.y); await sleep(wait); };
  const drag = async (loc, dx, dy, wait = 800, at) => { const c = await center(loc); const x = c.x, y = at === undefined ? c.y : c.b.y + at; await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 8 }); await page.mouse.up(); await sleep(wait); };
  const isOn = (loc) => loc.evaluate(e => e.classList.contains('on'));
  const row = (i) => page.locator('.rd-row').nth(i - 1);
  const strip = (i) => page.locator('.rd-strip:not(.rd-master)').nth(i - 1);
  const tkey = (cap) => page.locator('.rd-key', { has: page.locator(`.cap:text-is("${cap}")`) });
  const txt = (loc) => loc.evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('style').forEach(x => x.remove()); return c.textContent.trim(); });
  const S = () => R.state();

  console.log('initial sync');
  check('7 rows visible', await page.locator('.rd-row:visible').count() === 7, await page.locator('.rd-row:visible').count());
  check('row 3 lit (selected in REAPER)', await isOn(row(3)));
  check('row names from REAPER', (await txt(row(1).locator('.tape'))) === 'Kick' && (await txt(row(7).locator('.tape'))) === 'Verb Bus');
  check('strip 3 tape label', (await txt(strip(3).locator('.tape'))) === 'Lead Vox');
  check('bridge lamp lit', await page.locator('.rd-lamps i').first().evaluate(e => getComputedStyle(e).getPropertyValue('--o').trim()) === '1');
  check('selected number shows 03', (await txt(page.locator('.rd-selnum'))) === '03');
  check('input grid highlights Mic/Line 1', (await txt(page.locator('.rd-ingrid value.on'))) === 'Mic/Line 1', await page.locator('.rd-ingrid value.on').count());
  check('pin 7 lit (existing send 3->7)', await isOn(page.locator('.rd-pin').nth(6)));
  check('send slot 1 shows Verb Bus', (await txt(page.locator('.rd-slot').nth(0).locator('.rd-slotname'))) === 'Verb Bus');
  await page.screenshot({ path: path.join(T.SHOTS, 'e2e_1.png') });

  console.log('track select');
  await tap(row(5));
  check('REAPER: only track 5 selected', S().tracks.map(t => t.sel).join() === 'false,false,false,false,true,false,false', S().tracks.map(t => t.sel));
  check('row 5 lit, row 3 dark', await isOn(row(5)) && !(await isOn(row(3))));
  check('selected number shows 05', (await txt(page.locator('.rd-selnum'))) === '05');
  await tap(row(5));
  check('tapping the selected row again keeps it selected', await isOn(row(5)) && S().tracks[4].sel === true);
  await tap(strip(2).locator('.rd-scribble'));
  check('tapping a strip label selects that track', S().tracks[1].sel === true && S().tracks[4].sel === false);

  console.log('mute / solo / fx');
  await tap(strip(2).locator('.rd-mute')); check('mute on', S().tracks[1].mute === 1 && await isOn(strip(2).locator('.rd-mute')));
  await sleep(600); check('mute stays lit after echo', await isOn(strip(2).locator('.rd-mute')));
  await tap(strip(2).locator('.rd-mute')); check('mute off', S().tracks[1].mute === 0);
  await tap(strip(4).locator('.rd-solo')); check('solo on', S().tracks[3].solo === 1);
  await tap(strip(4).locator('.rd-solo')); check('solo off', S().tracks[3].solo === 0);
  await tap(strip(1).locator('.rd-fx')); check('fx bypassed', S().tracks[0].fxen === 0, S().tracks[0]);
  await tap(strip(1).locator('.rd-fx')); check('fx back on', S().tracks[0].fxen === 1);

  console.log('record arm, single / multi');
  await tap(strip(1).locator('.rd-arm')); check('arm track 1', S().tracks[0].arm === 1);
  await tap(strip(2).locator('.rd-arm')); await sleep(700);
  check('single mode: arming 2 disarms 1', S().tracks[0].arm === 0 && S().tracks[1].arm === 1, S().tracks.map(t => t.arm));
  check('strip 1 arm lamp went dark', !(await isOn(strip(1).locator('.rd-arm'))));
  await tap(page.locator('.rd-sw value:text-is("Multi")'));
  await tap(strip(1).locator('.rd-arm'));
  check('multi mode: both armed', S().tracks[0].arm === 1 && S().tracks[1].arm === 1, S().tracks.map(t => t.arm));
  await tap(page.locator('.rd-sw value:text-is("Single")'));
  await tap(strip(1).locator('.rd-arm')); await tap(strip(2).locator('.rd-arm'));
  check('disarmed again', S().tracks.every(t => t.arm === 0), S().tracks.map(t => t.arm));

  console.log('faders and knobs');
  const fader1 = strip(1).locator('.canvas-container').nth(1);
  const v0 = S().tracks[0].vol;
  await drag(fader1, 0, -40);
  const v1 = S().tracks[0].vol;
  check('fader up raises volume', v1 > v0 * 1.2, [v0, v1]);
  const rd = await txt(strip(1).locator('.rd-readout'));
  const db = 20 * Math.log10(v1);
  check('dB readout matches REAPER volume', Math.abs(parseFloat(rd) - db) < 0.11, [rd, db]);
  await drag(fader1, 0, 500);
  check('fader to bottom = -inf', S().tracks[0].vol === 0 && (await txt(strip(1).locator('.rd-readout'))) === '-inf', [S().tracks[0].vol, await txt(strip(1).locator('.rd-readout'))]);
  await R.run('MOCK.tracks[1].vol = 1');   // moved in REAPER
  await sleep(900);
  const fv = await page.evaluate(() => 1); // placeholder
  check('change made in REAPER shows on readout', (await txt(strip(1).locator('.rd-readout'))) === '0.0', await txt(strip(1).locator('.rd-readout')));
  const pan3 = strip(3).locator('.canvas-container').nth(0);
  await drag(pan3, 60, 0);
  check('pan knob right', S().tracks[2].pan > 0.4, S().tracks[2].pan);
  await dtap(pan3, 800);
  check('double-tap centres pan', Math.abs(S().tracks[2].pan) < 0.001, S().tracks[2].pan);
  const mfader = page.locator('.rd-master .canvas-container').first();
  await drag(mfader, 0, 30);
  check('master fader lowers master volume', S().mvol < 0.9, S().mvol);

  console.log('inputs and monitoring');
  await tap(row(3)); await sleep(400);
  await tap(page.locator('.rd-ingrid value:text-is("Mic/Line 2")'));
  check('mono input 2 set', S().tracks[2].recinput === 1, S().tracks[2].recinput);
  await tap(page.locator('.rd-sw value:text-is("Stereo")'));
  await tap(page.locator('.rd-ingrid value:text-is("3 / 4")'));
  check('stereo input 3/4 set', S().tracks[2].recinput === 1026, S().tracks[2].recinput);
  await sleep(700);
  check('stereo button stays lit', (await page.locator('.rd-ingrid value.on').count()) === 1 && (await txt(page.locator('.rd-ingrid value.on'))) === '3 / 4');
  check('input readout shows IN 3/4', (await txt(page.locator('.rd-lcd.rd-small').first())) === 'IN 3/4', await txt(page.locator('.rd-lcd.rd-small').first()));
  await tap(page.locator('.rd-sw value:text-is("MIDI")'));
  await tap(page.locator('.rd-ingrid value:text-is("ALL MIDI")'));
  check('all-MIDI input set', S().tracks[2].recinput === 6112, S().tracks[2].recinput);
  await tap(page.locator('.rd-ingrid value:text-is("OFF")'));
  check('input off', S().tracks[2].recinput === -1, S().tracks[2].recinput);
  await tap(page.locator('.rd-sw value:text-is("Mono")'));
  await tap(page.locator('.rd-ingrid value:text-is("Mic/Line 1")'));
  check('back to mono input 1', S().tracks[2].recinput === 0);
  await tap(page.locator('.rd-sw value:text-is("Auto")')); check('monitor auto', S().tracks[2].recmon === 2, S().tracks[2].recmon);
  await tap(page.locator('.rd-sw value:text-is("Off")')); check('monitor off', S().tracks[2].recmon === 0);
  await tap(page.locator('.rd-arm.rd-big')); check('big REC ARM arms selected track', S().tracks[2].arm === 1);
  await tap(page.locator('.rd-arm.rd-big')); check('and disarms', S().tracks[2].arm === 0);
  await tap(page.locator('.rd-key', { has: page.locator('label:text-is("Show FX")') })); check('show FX chain requested', S().log.includes('fxshow 3'), S().log);

  console.log('sends');
  await tap(page.locator('.rd-pin').nth(4));
  check('pin 5 creates send 3->5', S().tracks[2].sends.some(s => s.d === 5), S().tracks[2].sends);
  await sleep(500);
  check('slot 2 appears, named Bass DI', (await txt(page.locator('.rd-slot').nth(1).locator('.rd-slotname'))) === 'Bass DI', await txt(page.locator('.rd-slot').nth(1).locator('.rd-slotname')));
  const sv0 = S().tracks[2].sends[1].vol;
  await drag(page.locator('.rd-slot').nth(1).locator('.canvas-container'), 0, 30);
  check('send fader lowers send level', S().tracks[2].sends[1].vol < sv0 * 0.8, [sv0, S().tracks[2].sends[1].vol]);
  await page.screenshot({ path: path.join(T.SHOTS, 'e2e_2.png') });
  await tap(page.locator('.rd-pin').nth(4));
  check('pin 5 again removes the send', !S().tracks[2].sends.some(s => s.d === 5), S().tracks[2].sends);
  const selfPin = page.locator('.rd-pin').nth(2);
  await tap(selfPin);
  check('own pin does nothing', S().tracks[2].sends.length === 1 && !(await isOn(selfPin)), S().tracks[2].sends);

  console.log('rename');
  await tap(page.locator('.rd-tapein'), 400);
  await page.keyboard.press('Control+A'); await page.keyboard.type('Vox take 2'); await page.keyboard.press('Enter'); await sleep(700);
  check('track renamed in REAPER', S().tracks[2].name === 'Vox take 2', S().tracks[2].name);
  check('list shows new name', (await txt(row(3).locator('.tape'))) === 'Vox take 2');

  console.log('new track / delete track');
  await R.run('MOCK.tracks[3].recinput = 1'); await sleep(200);
  await tap(tkey('New track'), 700);
  let st = S();
  check('new track added at the end', st.tracks.length === 8, st.tracks.length);
  check('new track is the only selected one', st.tracks[7].sel === true && st.tracks.filter(t => t.sel).length === 1);
  check('new track armed (single mode: only it)', st.tracks[7].arm === 1 && st.tracks.filter(t => t.arm).length === 1, st.tracks.map(t => t.arm));
  check('new track inherits input of previous selection', st.tracks[7].recinput === 1, st.tracks[7].recinput);
  check('8 rows now', await page.locator('.rd-row:visible').count() === 8);
  check('row 8 lit', await isOn(row(8)));
  await tap(page.locator('.rd-key', { has: page.locator('.cap:text-is("Delete")') }), 700);
  check('single tap on delete does nothing', S().tracks.length === 8);
  await dtap(page.locator('.rd-key', { has: page.locator('.cap:text-is("Delete")') }), 800);
  st = S();
  check('double tap deletes selected track', st.tracks.length === 7, st.tracks.length);
  check('neighbour selected after delete', st.tracks[6].sel === true, st.tracks.map(t => t.sel));
  check('undo points created', st.undo.includes('RD-8: new track') && st.undo.includes('RD-8: delete track'), st.undo);

  console.log('transport');
  await tap(tkey('Play'), 500); check('play', S().play === 1);
  await sleep(1300);
  const t1 = await txt(page.locator('.rd-counter').first()); await sleep(600); const t2 = await txt(page.locator('.rd-counter').first());
  check('counter runs', t1 !== t2 && /^\d\d:\d\d\.\d\d\d$/.test(t2), [t1, t2]);
  check('play lamp lit', await tkey('Play').evaluate(e => getComputedStyle(e).getPropertyValue('--rd-lit').trim()) === '1');
  check('meters lamp lit by OSC feed', await page.locator('.rd-lamps i').nth(1).evaluate(e => getComputedStyle(e).getPropertyValue('--o').trim()) === '1');
  await page.screenshot({ path: path.join(T.SHOTS, 'e2e_3.png') });
  await tap(tkey('Stop'), 500); check('stop', S().play === 0);
  await tap(tkey('To start'), 400); check('to start', S().cursor === 0);
  await sleep(500); check('counter shows zero', (await txt(page.locator('.rd-counter').first())) === '00:00.000', await txt(page.locator('.rd-counter').first()));
  await tap(tkey('Scrap take'), 400); check('scrap ignored when not recording', S().deleted === 0 && !S().log.includes('action 40668'));
  await tap(tkey('Record'), 500); check('record', S().play === 5);
  check('record lamp lit', await tkey('Record').evaluate(e => getComputedStyle(e).getPropertyValue('--rd-lit').trim()) === '1');
  await sleep(600);
  await tap(tkey('Scrap take'), 500); check('scrap take: stopped, take deleted', S().play === 0 && S().deleted === 1, S());
  await tap(tkey('Record'), 500); await sleep(500);
  await tap(tkey('Retake'), 150); check('retake: take deleted', S().deleted === 2);
  await sleep(600); check('retake: recording again', S().play === 5, S().play);
  await tap(tkey('Stop'), 400);
  await tap(tkey('Loop'), 400); check('loop on', S().rep === 1);
  await tap(tkey('Loop'), 400); check('loop off', S().rep === 0);
  await tap(tkey('Click'), 400); check('metronome on', S().click === 1);
  await tap(tkey('Undo'), 400); check('undo sent', S().log.includes('undo'));

  console.log('banks');
  await R.run('for i = 1, 6 do local t = MOCK.new_track("Extra " .. i); MOCK.tracks[#MOCK.tracks + 1] = t end'); await sleep(700);
  check('13 rows', await page.locator('.rd-row:visible').count() === 13, await page.locator('.rd-row:visible').count());
  await tap(page.locator('.rd-key:has(.fa-caret-right)').last(), 500);
  check('bank label 09-16', (await txt(page.locator('.rd-lcd.rd-small').nth(2))) === '09-16', await txt(page.locator('.rd-lcd.rd-small').nth(2)));
  check('strip 1 now shows track 9', (await txt(strip(1).locator('.tape'))) === 'Extra 2', await txt(strip(1).locator('.tape')));
  await tap(strip(1).locator('.rd-mute'));
  check('mute on strip 1 hits track 9', S().tracks[8].mute === 1 && S().tracks[0].mute === 0);
  check('strips 6-8 inactive', await strip(6).evaluate(e => e.classList.contains('no-interaction')));
  await tap(row(2), 600);
  check('selecting track 2 flips bank back', (await txt(page.locator('.rd-lcd.rd-small').nth(2))) === '01-08');
  await page.screenshot({ path: path.join(T.SHOTS, 'e2e_4.png') });

  console.log('send paging');
  await tap(row(1), 600);
  await R.run('local t = MOCK.tracks; t[1].sends = {}; for i = 2, 8 do t[1].sends[#t[1].sends + 1] = { dest = t[i], vol = 1 } end'); await sleep(900);
  const slotName = (k) => txt(page.locator('.rd-slot').nth(k - 1).locator('.rd-slotname'));
  const pageLabel = () => txt(page.locator('.rd-lcd.rd-small').nth(1));
  check('7 sends: label shows 1-5 OF 7', (await pageLabel()) === '1-5 OF 7', await pageLabel());
  check('page 1 shows sends to tracks 2..6', (await slotName(1)) === S().tracks[1].name && (await slotName(5)) === S().tracks[5].name, [await slotName(1), await slotName(5)]);
  await tap(page.locator('.rd-key:has(.fa-caret-right)').first(), 500);
  check('next page: label 6-7 OF 7', (await pageLabel()) === '6-7 OF 7', await pageLabel());
  check('page 2 slot 1 is the send to track 7', (await slotName(1)) === S().tracks[6].name, await slotName(1));
  check('page 2 slot 3 is empty', (await slotName(3)) === '');
  await drag(page.locator('.rd-slot').nth(1).locator('.canvas-container'), 0, 30);
  check('fader on page 2 moves the 7th send only', S().tracks[0].sends[6].vol < 0.8 && S().tracks[0].sends[1].vol === 1, S().tracks[0].sends.map(s => s.vol));
  await tap(page.locator('.rd-key:has(.fa-caret-left)').first(), 500);
  check('back to page 1', (await pageLabel()) === '1-5 OF 7');
  await tap(page.locator('.rd-pin').nth(8), 900);
  check('adding an 8th send jumps to its page', (await pageLabel()) === '6-8 OF 8' && (await slotName(3)) === S().tracks[8].name, [await pageLabel(), await slotName(3)]);
  await tap(row(2), 700);
  check('other track: paging hidden, first page', !(await page.locator('.rd-key:has(.fa-caret-left)').first().isVisible()));
  await tap(row(1), 700);
  check('coming back starts on page 1', (await pageLabel()) === '1-5 OF 8', await pageLabel());

  console.log('bridge stops');
  await R.stop(); await sleep(1200);
  check('bridge lamp dark', await page.locator('.rd-lamps i').first().evaluate(e => getComputedStyle(e).getPropertyValue('--o').trim()) === '0');
  check('message says offline', (await txt(page.locator('.rd-msg'))) === 'BRIDGE OFFLINE', await txt(page.locator('.rd-msg')));

  console.log(`\n${pass} passed, ${fail} failed`); if (fail) console.log('FAILED: ' + fails.join(' | '));
  if (logs.length) console.log('browser log:\n' + logs.slice(0, 20).join('\n'));
  await browser.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(2); });
