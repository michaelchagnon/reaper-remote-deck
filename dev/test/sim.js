// Runs rd8-bridge.lua inside a real Lua 5.4 VM against mock_reaper.lua, ticking it ~30x/s like REAPER's defer,
// and plays the part of REAPER's OSC surface (meters, time). Controlled over stdin lines or as a module.
const fs = require('fs'), path = require('path');
const { LuaFactory } = require('wasmoon');
const osc = require('./osc.js');

async function start(opts = {}) {
  const dir = opts.dir || require('./common.js').RUN;
  const lua = await new LuaFactory().createEngine();
  const t0 = Date.now();
  lua.global.set('__now', () => (Date.now() - t0) / 1000);
  lua.global.set('__fs_read', (p) => { try { return fs.readFileSync(p, 'utf8'); } catch (e) { return undefined; } });
  lua.global.set('__fs_write', (p, s) => { fs.writeFileSync(p, s); });
  const script = path.join(dir, 'rd8-bridge.lua');
  lua.global.set('__script_path', script);
  await lua.doString(fs.readFileSync(path.join(__dirname, 'mock_reaper.lua'), 'utf8'));
  if (opts.pre) await lua.doString(opts.pre);
  await lua.doString(`__setup(${opts.tracks === undefined ? 7 : opts.tracks})`);
  lua.global.set('__code', fs.readFileSync(script, 'utf8'));
  await lua.doString(`local f, err = load(__code, "@" .. __script_path); if not f then error(err) end; f()`);
  const tick = lua.global.get('__tick'), dump = lua.global.get('__dump');
  let last = Date.now(), phase = 0;
  const timer = setInterval(() => {
    const now = Date.now(); tick((now - last) / 1000); last = now;
    if (opts.oscPort) {
      const st = JSON.parse(dump());
      if (st.play & 1) {
        phase += 0.2;
        for (let i = 1; i <= st.tracks.length; i++) osc.send(opts.oscPort, `/track/${i}/vu`, Math.max(0, 0.45 + 0.25 * Math.sin(phase + i)));
        osc.send(opts.oscPort, '/master/vu/L', 0.6 + 0.12 * Math.sin(phase)); osc.send(opts.oscPort, '/master/vu/R', 0.58 + 0.12 * Math.cos(phase * 1.1));
        osc.send(opts.oscPort, '/time', st.pos); osc.send(opts.oscPort, '/beat/str', '12.3.50');
      }
    }
  }, 33);
  return {
    lua, state: () => JSON.parse(dump()), run: (code) => lua.doString(code),
    stop: async () => { clearInterval(timer); await lua.doString('__quit()'); lua.global.close(); }
  };
}
module.exports = { start };
if (require.main === module) start({ tracks: parseInt(process.argv[2] || '7'), oscPort: 9001 }).then(() => console.log('mock REAPER + bridge running'));
