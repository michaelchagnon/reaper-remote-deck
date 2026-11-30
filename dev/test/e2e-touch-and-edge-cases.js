// Edge cases: touch input, scaled layout, odd track names, fallbacks.
const path = require('path'); const T = require('./common.js');
const fs = require('fs'); const sim = require('./sim.js');
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) { if (cond) { pass++; console.log('  ok   ' + name); } else { fail++; console.log('  FAIL ' + name + (extra !== undefined ? '  -> ' + JSON.stringify(extra) : '')); } }
const txt = (loc) => loc.evaluate(e => { const c = e.cloneNode(true); c.querySelectorAll('style').forEach(x => x.remove()); return c.textContent.trim(); });

(async () => {
  try { fs.unlinkSync(path.join(T.RUN, 'rd8_state.json')); } catch (e) {}
  let R = await sim.start({ tracks: 7 });
  const browser = await T.launchBrowser();
  // a 4:3 tablet with touch: the layout is scaled to 0.8
  const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); const logs = [];
  page.on('console', m => { if (m.type() === 'error') logs.push(m.text()); }); page.on('pageerror', e => logs.push('pageerror ' + e.message));
  await page.goto('http://127.0.0.1:8080/?hdpi=1'); await sleep(3000);
  const cdp = await ctx.newCDPSession(page);
  const touch = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts });
  const strip = (i) => page.locator('.rd-strip:not(.rd-master)').nth(i - 1);
  const box = (loc) => loc.boundingBox();
  const S = () => R.state();

  console.log('touch');
  let b = await box(page.locator('.rd-row').nth(5));
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await sleep(400);
  check('touch tap selects track 6', S().tracks[5].sel === true && S().tracks.filter(t => t.sel).length === 1);
  b = await box(strip(2).locator('.rd-mute'));
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await sleep(400);
  check('touch tap mutes', S().tracks[1].mute === 1);

  // drag two faders at once with two fingers, and check the cap follows the finger 1:1 on the scaled layout
  const f1 = await box(strip(1).locator('.canvas-container').nth(1)), f4 = await box(strip(4).locator('.canvas-container').nth(1));
  const geo = await page.evaluate(() => { return 1; });
  const x1 = f1.x + f1.width * 0.7, x4 = f4.x + f4.width * 0.7, y0 = f1.y + f1.height * 0.5;
  await touch('touchStart', [{ x: x1, y: y0, id: 1 }, { x: x4, y: y0, id: 2 }]);
  for (let k = 1; k <= 10; k++) { await touch('touchMove', [{ x: x1, y: y0 - k * 4, id: 1 }, { x: x4, y: y0 + k * 4, id: 2 }]); await sleep(16); }
  await touch('touchEnd', []); await sleep(900);
  const st = S();
  check('two-finger drag: fader 1 up, fader 4 down', st.tracks[0].vol > 1.05 && st.tracks[3].vol < 0.95, [st.tracks[0].vol, st.tracks[3].vol]);
  // expected change: 40 px of finger travel over the fader's travel (canvas height minus cap and padding)
  const capH = Math.max(26, Math.min(44, f1.height * 0.2)), travel = f1.height - 12 - capH;
  const expectPos = 0.716 + 40 / travel, gotPos = 0.716 * Math.pow(st.tracks[0].vol, 0.25);
  check('cap moves 1:1 with the finger on a scaled layout', Math.abs(expectPos - gotPos) < 0.012, { expectPos, gotPos, travel, h: f1.height });
  await page.screenshot({ path: path.join(T.SHOTS, 'e2e_touch.png') });

  console.log('odd track names');
  const names = ['A "quoted" <b>&{x}</b> ñ 日本 🎸', '123', 'true', '[1,2]', '@{root} OSC{/x} #{1+1}', "it's \\ back/slash", ''];
  for (let i = 0; i < names.length; i++) await R.run(`MOCK.tracks[${i + 1}].name = ${JSON.stringify(names[i]).replace(/\\u\{?/g, '\\\\u')}`.replace('\\\\u', '\\u'));
  await sleep(1200);
  const shown = []; for (let i = 0; i < 7; i++) shown.push(await txt(page.locator('.rd-row').nth(i).locator('.tape')));
  check('name with quotes/html/unicode shown literally', shown[0] === 'A "quoted" <b>&(x)</b> ñ 日本 🎸', shown[0]);
  check('numeric-looking name', shown[1] === '123', shown[1]);
  check('boolean-looking name', shown[2] === 'true', shown[2]);
  check('json-looking name', shown[3] === '[1,2]', shown[3]);
  check('advanced-syntax-looking name is inert', shown[4] === '@(root) OSC(/x) #(1+1)', shown[4]);
  check('backslash name', shown[5] === "it's \\ back/slash", shown[5]);
  check('unnamed track shows REAPER default', shown[6] === 'Track 7', shown[6]);
  check('no html injected by a track name', await page.locator('.rd-row .tape b').count() === 0);
  await page.screenshot({ path: path.join(T.SHOTS, 'e2e_names.png') });
  check('no browser errors', logs.length === 0, logs.slice(0, 5));

  console.log('send destination fallback (when REAPER hands back an unusable pointer)');
  await R.stop();
  R = await sim.start({ tracks: 7, pre: 'MOCK.dest_mode = "bogus"' }); await sleep(1500);
  const sj = JSON.parse(fs.readFileSync(path.join(T.RUN, 'rd8_state.json'), 'utf8'));
  check('send destination resolved by name', sj.sends.length === 1 && sj.sends[0].d === 7, sj.sends);

  console.log('action number safety check');
  await R.stop();
  R = await sim.start({ tracks: 3, pre: 'MOCK.action_text = "Something else entirely"' }); await sleep(1500);
  await R.run('reaper.CSurf_OnRecord()'); await sleep(300);
  const key = page.locator('.rd-key', { has: page.locator('.cap:text-is("Scrap take")') }); b = await box(key);
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await sleep(500);
  check('scrap refused when action 40668 is not the delete action', R.state().deleted === 0 && R.state().play === 5, R.state().play);
  check('warning shown on the surface', (await txt(page.locator('.rd-msg'))).indexOf('SCRAP/RETAKE OFF') === 0, await txt(page.locator('.rd-msg')));

  console.log('late client gets full state');
  await R.stop(); R = await sim.start({ tracks: 5 }); await sleep(1200);
  const p2 = await ctx.newPage(); await p2.goto('http://127.0.0.1:8080/?hdpi=1'); await sleep(3000);
  check('second client: 5 rows', await p2.locator('.rd-row:visible').count() === 5, await p2.locator('.rd-row:visible').count());
  check('second client: selection and input shown', await p2.locator('.rd-row.on').count() === 1 && await p2.locator('.rd-ingrid value.on').count() === 1);
  await R.stop();
  console.log(`\n${pass} passed, ${fail} failed`); await browser.close(); process.exit(fail ? 1 : 0);
})().catch(e => { console.error('TEST CRASH', e); process.exit(2); });
