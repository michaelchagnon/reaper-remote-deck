// Runs the simulated end-to-end tests:
//   a real Open Stage Control server + the RD-8 module and layout, driven in a headless browser,
//   with rd8-bridge.lua running in a Lua VM against a mock of REAPER's script API (mock_reaper.lua).
//
// Needs the environment variable OSC_APP: the "resources/app" folder of an unzipped Open Stage Control
// (or the unzipped "node" package from the Open Stage Control download page).
//   OSC_APP=/path/to/open-stage-control/resources/app  node test/run.js [suite ...]
const { spawn } = require('child_process'), http = require('http'), path = require('path'), fs = require('fs')
const T = require('./common.js')

const SUITES = ['e2e-main.js', 'e2e-touch-and-edge-cases.js', 'e2e-many-sends.js']
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const up = () => new Promise(res => { const q = http.get({ host: '127.0.0.1', port: T.WEB_PORT, path: '/', timeout: 800 }, r => { r.resume(); res(true) }); q.on('error', () => res(false)); q.on('timeout', () => { q.destroy(); res(false) }) })

async function startServer() {
    const app = process.env.OSC_APP
    if (!app || !fs.existsSync(app)) { console.error('Set OSC_APP to the "resources/app" folder of Open Stage Control.'); process.exit(2) }
    const p = (f) => path.join(T.RUN, f)
    const log = fs.openSync(path.join(T.RUN, 'server.log'), 'w')
    const srv = spawn(process.execPath, [app, '--no-gui', '--no-qrcode', '--port', String(T.WEB_PORT), '--osc-port', String(T.OSC_PORT),
        '--load', p('rd8-session.json'), '--theme', p('rd8-theme.css'), '--custom-module', p('rd8-module.js'),
        '--client-options', 'hdpi=1', '--cache-dir', p('cache')], { stdio: ['ignore', log, log] })
    for (let i = 0; i < 40; i++) { if (await up()) { await sleep(1500); return srv } await sleep(500) }
    srv.kill(); console.error('Open Stage Control did not start, see ' + p('server.log')); process.exit(2)
}

(async () => {
    const want = process.argv.slice(2), results = []
    for (const suite of SUITES.filter(s => !want.length || want.some(w => s.includes(w)))) {
        console.log('\n=== ' + suite)
        T.prepare()
        const srv = await startServer()
        const code = await new Promise(res => spawn(process.execPath, [path.join(__dirname, suite)], { stdio: 'inherit' }).on('exit', res))
        srv.kill(); await sleep(800)
        results.push([suite, code])
    }
    console.log('\n' + results.map(([s, c]) => (c === 0 ? 'PASS ' : 'FAIL ') + s).join('\n'))
    process.exit(results.every(([, c]) => c === 0) ? 0 : 1)
})()
