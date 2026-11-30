// Shared paths and helpers for the simulated end-to-end tests.
const fs = require('fs'), path = require('path')

const ROOT = path.join(__dirname, '..', '..')
const PAYLOAD = path.join(ROOT, 'Scripts', 'RD-8')      // the files a user installs
const RUN = path.join(__dirname, '.run')                // scratch copy the test server and the bridge run from
const SHOTS = path.join(__dirname, '.shots')            // screenshots taken during the tests
const WEB_PORT = 8080, OSC_PORT = 9001

// fresh scratch copy of the installed files, without any state left by an earlier run
function prepare() {
    fs.rmSync(RUN, { recursive: true, force: true })
    fs.mkdirSync(RUN, { recursive: true }); fs.mkdirSync(SHOTS, { recursive: true })
    for (const f of ['rd8-session.json', 'rd8-theme.css', 'rd8-module.js', 'rd8-bridge.lua']) fs.copyFileSync(path.join(PAYLOAD, f), path.join(RUN, f))
}

// Chromium from Playwright, or the browser named by the CHROME environment variable
function launchBrowser() {
    const { chromium } = require('playwright')
    return chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--no-sandbox', '--disable-gpu'] })
}

module.exports = { ROOT, PAYLOAD, RUN, SHOTS, WEB_PORT, OSC_PORT, prepare, launchBrowser }
