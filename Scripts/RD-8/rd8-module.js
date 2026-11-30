/*
 * RD-8 custom module for Open Stage Control
 * ------------------------------------------
 * Sits between the RD-8 session and REAPER.
 *
 *   surface  --(widget messages, /rd/...)-->  this module  --(rd8_cmd.txt)-->   rd8-bridge.lua (inside REAPER)
 *   surface  <--(receive(), /rd/...)--------  this module  <--(rd8_state.json)-- rd8-bridge.lua
 *   surface  <--(meters, time)--------------  this module  <--(OSC, UDP)-------- REAPER's own OSC surface (optional)
 *
 * Everything you can press or move goes through the bridge script. REAPER's native OSC is only
 * used for the things that change all the time while playing: level meters and the time counter.
 *
 * This file and rd8-bridge.lua must stay in the same folder: they talk through two small files there.
 */

var fs = nativeRequire('fs'),
    path = nativeRequire('path')

// ---------------------------------------------------------------- settings you may want to change

var MAX_TRACKS = 32          // rows in the track list / send pins (must match the session and the bridge)
var STRIPS = 8               // mixer strips per bank
var SEND_SLOTS = 5           // send level knobs shown for the selected track
var HOLD_MS = 450            // after you touch a control, ignore REAPER's echo of it for this long
var POLL_MS = 30             // how often the bridge state file is checked

// ---------------------------------------------------------------- files

var DIR = __dirname
var STATE_FILE = path.join(DIR, 'rd8_state.json')
var CMD_FILE = path.join(DIR, 'rd8_cmd.txt')
var PREFS_FILE = 'rd8_prefs.json'
var SESSION_FILE = path.join(DIR, 'rd8-session.json')

// ---------------------------------------------------------------- state

var S = null                 // last state received from the bridge
var sent = {}                // address -> last value pushed to the surface
var holds = {}               // control key -> timestamp until which bridge values are ignored
var bank = 0                 // current mixer bank (0-based)
var sendPage = 0             // which group of send faders is shown (0-based)
var lastSendSel = -1, lastSendCount = 0, pinTapAt = 0
var prefs = { armSingle: 1 }
var lastSeq = null, lastSeqAt = 0, lastMtime = 0, lastSize = -1, lastRead = 0, reading = false
var bridgeAlive = false
var oscSeenAt = 0, oscTimeAt = 0
var playAnchor = null        // {pos, at, rate} used to run the counter between bridge updates
var lastSelSeen = -1
var inputBankPushed = null
var settleTimer = null
var pendingCmd = {}, pendingOrder = []
var catalogStr = ''
function newGen() { return ('00000000' + Math.floor(Math.random() * 0xffffffff).toString(16)).slice(-8) }
var gen = newGen()
var retryLines = []

try {
    var p = loadJSON(PREFS_FILE, function(){})
    if (p && typeof p === 'object') { if (p.armSingle !== undefined) prefs.armSingle = p.armSingle ? 1 : 0 }
} catch (e) {}

// ---------------------------------------------------------------- helpers

function esc(s) {
    // text that ends up inside widget html / advanced-syntax properties
    return String(s === undefined || s === null ? '' : s)
        .replace(/[{}]/g, function(c){ return c === '{' ? '(' : ')' })
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function plain(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[{}]/g, function(c){ return c === '{' ? '(' : ')' })
}

function pad2(n) { return (n < 10 ? '0' : '') + n }

function push(address, value, force) {
    if (!force && sent[address] === value) return
    sent[address] = value
    receive(address, value)
}

function pushHeld(key, address, value) {
    // skip while the user is (or just was) touching that control
    if (holds[key] && holds[key] > Date.now()) return
    push(address, value)
}

function hold(key, ms) {
    holds[key] = Date.now() + (ms || HOLD_MS)
    if (settleTimer) clearTimeout(settleTimer)
    settleTimer = setTimeout(function(){ settleTimer = null; render() }, (ms || HOLD_MS) + 60)
}

function fullPush(clientId) {
    // a client just opened the session: give it everything we know
    for (var address in sent) {
        if (clientId !== undefined) receive(address, sent[address], { clientId: clientId })
        else receive(address, sent[address])
    }
    repushInput()
}

function repushInput() {
    // the input buttons only accept a value once their list of inputs has arrived, so send it again a moment later
    setTimeout(function(){ if (sent['/rd/input'] !== undefined) receive('/rd/input', sent['/rd/input']) }, 120)
    setTimeout(function(){ if (sent['/rd/input'] !== undefined) receive('/rd/input', sent['/rd/input']) }, 600)
}

// ---------------------------------------------------------------- commands to the bridge

function writeHeader() {
    try { fs.writeFileSync(CMD_FILE, '#RD8 ' + gen + '\n') } catch (e) { console.error('(RD-8) cannot write ' + CMD_FILE + ': ' + e.message) }
}

function appendLines(lines) {
    // if the file is briefly locked (virus scanner, REAPER reading it) keep the lines and try again at the next flush
    if (retryLines.length) { lines = retryLines.concat(lines); retryLines = [] }
    if (!lines.length) return
    try { fs.appendFileSync(CMD_FILE, lines.join('\n') + '\n') }
    catch (e) {
        retryLines = lines.slice(-200)
        if (!appendLines.warned) { appendLines.warned = true; console.error('(RD-8) cannot write ' + CMD_FILE + ': ' + e.message) }
    }
}

function flushPending() {
    if (!pendingOrder.length) { if (retryLines.length) appendLines([]); return }
    var lines = []
    for (var i = 0; i < pendingOrder.length; i++) lines.push(pendingCmd[pendingOrder[i]])
    pendingCmd = {}; pendingOrder = []
    appendLines(lines)
}

function cmd() {
    // discrete command: keep ordering with any queued fader moves, write immediately
    var line = Array.prototype.slice.call(arguments).join('\t')
    flushPending()
    appendLines([line])
}

function cmdSmooth(key) {
    // continuous control: only the latest value per control is written, every ~15 ms
    var line = Array.prototype.slice.call(arguments, 1).join('\t')
    if (pendingCmd[key] === undefined) pendingOrder.push(key)
    pendingCmd[key] = line
}

function rotateCmdFile() {
    // keep the command file small; only when nothing has been sent for a while
    try {
        var st = fs.statSync(CMD_FILE)
        if (st.size > 262144 && !pendingOrder.length && Date.now() - lastCmdAt > 3000) {
            gen = newGen()
            writeHeader()
        }
    } catch (e) {}
}
var lastCmdAt = 0

// ---------------------------------------------------------------- level scales

// REAPER reports meters and fader positions on its fader scale. The bridge sends the exact
// table (position -> dB) for this REAPER install; until then, use an approximation.
var scaleTable = null
function posToDb(v) {
    if (!(v > 0)) return -150
    if (scaleTable && scaleTable.length > 1) {
        var t = scaleTable
        if (v <= t[0][1]) return t[0][0]
        for (var i = 1; i < t.length; i++) {
            if (v <= t[i][1]) {
                var a = t[i - 1], b = t[i]
                return a[0] + (b[0] - a[0]) * (v - a[1]) / Math.max(1e-9, b[1] - a[1])
            }
        }
        return t[t.length - 1][0]
    }
    return 80 * Math.log(v / 0.716) / Math.LN10
}
function needle(v) {
    // classic VU geometry: deflection proportional to amplitude, 0 dB at ~71 %, +3 dB at full scale
    var d = Math.pow(10, posToDb(v) / 20) / Math.pow(10, 3 / 20)
    return Math.round(Math.max(0, Math.min(1.06, d)) * 1000) / 1000
}

// ---------------------------------------------------------------- time

function fmtTime(t) {
    if (!(t >= 0)) t = 0
    var ms = Math.floor(t * 1000 + 0.5), h = Math.floor(ms / 3600000)
    var m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60, r = ms % 1000
    if (m < 100) return pad2(m) + ':' + pad2(s) + '.' + (r < 10 ? '00' : r < 100 ? '0' : '') + r
    return h + ':' + pad2(m % 60) + ':' + pad2(s) + '.' + Math.floor(r / 100)
}

function tickTime() {
    if (!playAnchor) return
    if (Date.now() - oscTimeAt < 400) return           // REAPER's own OSC time feed is live: it wins
    var t = playAnchor.pos + (Date.now() - playAnchor.at) / 1000 * playAnchor.rate
    push('/rd/time', fmtTime(t))
}

// ---------------------------------------------------------------- rendering bridge state to the surface

function trackOf(strip) { return bank * STRIPS + strip }

function inputBankOf(code) {
    if (code === undefined || code === null || code < 0) return null
    if (code & 4096) return 2
    if (code & 1024) return 1
    return 0
}

function render() {
    var now = Date.now()
    push('/rd/bridge', bridgeAlive ? 1 : 0)
    push('/rd/osc', oscSeenAt ? 1 : 0)
    push('/rd/armmode', prefs.armSingle ? 1 : 0)

    if (!S) {
        push('/rd/msg', 'WAITING FOR REAPER BRIDGE')
        return
    }

    var n = Math.min(MAX_TRACKS, S.n || 0), tracks = S.tracks || []
    var sel = S.sel || 0
    var maxBank = Math.max(0, Math.floor((n - 1) / STRIPS))
    if (bank > maxBank) bank = maxBank

    // follow the selection into its bank when the selection changes
    if (sel !== lastSelSeen) {
        if (sel > 0) bank = Math.floor((sel - 1) / STRIPS)
        lastSelSeen = sel
        inputBankPushed = null
    }

    push('/rd/msg', bridgeAlive ? (S.warn || '') : 'BRIDGE OFFLINE')
    push('/rd/bank', bank)
    push('/rd/bank/label', pad2(bank * STRIPS + 1) + '-' + pad2(bank * STRIPS + STRIPS))
    push('/rd/count', n + (S.n > MAX_TRACKS ? '+' : ''))

    // transport lamps
    push('/rd/lamp/play', S.play ? 1 : 0)
    push('/rd/lamp/rec', S.rec ? 1 : 0)
    push('/rd/lamp/pause', S.pause ? 1 : 0)
    push('/rd/lamp/repeat', S.rep ? 1 : 0)
    push('/rd/lamp/click', S.click ? 1 : 0)
    push('/rd/beat', S.beat || '')

    // scale table for fader ticks (only changes with REAPER's fader preferences)
    if (S.scale && S.scale.length) {
        scaleTable = S.scale
        push('/rd/scale', JSON.stringify(S.scale))
    }

    // master
    if (S.master) {
        pushHeld('mvol', '/rd/master/vol', S.master.v)
        push('/rd/master/str', S.master.s || '')
    }

    // track list
    var i, t
    for (i = 1; i <= MAX_TRACKS; i++) {
        t = i <= n ? tracks[i - 1] : null
        push('/rd/trk/' + i + '/on', t ? 1 : 0)
        if (!t) { push('/rd/trk/' + i + '/sel', 0); push('/rd/pin/' + i + '/on', 0); push('/rd/pin/' + i, 0); continue }
        push('/rd/trk/' + i + '/name', esc(t.name))
        push('/rd/trk/' + i + '/col', t.col || '#8d8676')
        push('/rd/trk/' + i + '/arm', t.arm ? 1 : 0)
        push('/rd/trk/' + i + '/mute', t.mute ? 1 : 0)
        push('/rd/trk/' + i + '/solo', t.solo ? 1 : 0)
        pushHeld('sel', '/rd/trk/' + i + '/sel', t.sel ? 1 : 0)
    }

    // mixer strips
    for (i = 1; i <= STRIPS; i++) {
        var T = trackOf(i), a = '/rd/strip/' + i
        t = T <= n ? tracks[T - 1] : null
        push(a + '/on', t ? 1 : 0)
        push(a + '/num', pad2(T))
        if (!t) {
            push(a + '/name', ''); push(a + '/col', '#5b564d'); push(a + '/sel', 0)
            push(a + '/mute', 0); push(a + '/solo', 0); push(a + '/arm', 0); push(a + '/fx', 0)
            push(a + '/vol', 0); push(a + '/pan', 0.5); push(a + '/str', ''); push(a + '/nfx', ''); push(a + '/vu', 0)
            continue
        }
        push(a + '/name', esc(t.name))
        push(a + '/col', t.col || '#8d8676')
        push(a + '/sel', t.sel ? 1 : 0)
        pushHeld('mute:' + T, a + '/mute', t.mute ? 1 : 0)
        pushHeld('solo:' + T, a + '/solo', t.solo ? 1 : 0)
        pushHeld('arm:' + T, a + '/arm', t.arm ? 1 : 0)
        pushHeld('fx:' + T, a + '/fx', t.fx ? 1 : 0)
        pushHeld('vol:' + T, a + '/vol', t.v)
        pushHeld('pan:' + T, a + '/pan', t.p)
        push(a + '/str', t.vs || '')
        push(a + '/pans', t.ps || '')
        push(a + '/nfx', t.nfx ? String(t.nfx) : '')
    }

    // selected track bay
    var st = sel > 0 && sel <= n ? tracks[sel - 1] : null
    push('/rd/sel/on', st ? 1 : 0)
    push('/rd/sel/num', st ? pad2(sel) : '--')
    pushHeld('name', '/rd/sel/name', st ? plain(st.name) : '')
    push('/rd/sel/col', st ? (st.col || '#8d8676') : '#5b564d')
    pushHeld('arm:' + sel, '/rd/sel/arm', st && st.arm ? 1 : 0)
    pushHeld('mon', '/rd/sel/mon', st ? (st.mon || 0) : 0)
    pushHeld('fx:' + sel, '/rd/sel/fx', st && st.fx ? 1 : 0)
    push('/rd/sel/ins', st ? esc(st.ins || 'NO INPUT') : '')
    pushHeld('input', '/rd/input', st ? st['in'] : -1)

    // input catalogue (what the audio/MIDI hardware offers)
    if (S.inputs) {
        var cs = JSON.stringify(S.inputs)
        if (cs !== catalogStr) { catalogStr = cs; push('/rd/input/catalog', cs); repushInput() }
    }
    if (st && inputBankPushed === null) {
        var ib = inputBankOf(st['in'])
        if (ib !== null) { push('/rd/input/bank', ib, true); repushInput() }
        inputBankPushed = 1
    }

    // send pins (one per possible destination) and send level slots
    var prow = Math.max(1, Math.min(4, Math.ceil(n / 8))), ph = prow <= 2 ? 34 : prow === 3 ? 29 : 23
    push('/rd/pinrow', ph)
    push('/rd/pinh', prow * ph + (prow - 1) * 3)
    var sends = (st && S.sends) ? S.sends : [], k
    var sendPages = Math.max(1, Math.ceil(sends.length / SEND_SLOTS))
    if (sel !== lastSendSel) sendPage = 0                                         // another track: back to its first sends
    else if (sends.length > lastSendCount && Date.now() - pinTapAt < 2500) sendPage = sendPages - 1   // a pin just added a send: show it
    lastSendSel = sel; lastSendCount = sends.length
    if (sendPage > sendPages - 1) sendPage = sendPages - 1
    var sendBase = sendPage * SEND_SLOTS
    for (i = 1; i <= n; i++) {
        push('/rd/pin/' + i + '/on', 1)
        push('/rd/pin/' + i + '/self', (!st || i === sel) ? 1 : 0)
        var has = 0
        for (k = 0; k < sends.length; k++) if (sends[k].d === i) { has = 1; break }
        pushHeld('pin:' + i, '/rd/pin/' + i, has)
    }
    for (k = 1; k <= SEND_SLOTS; k++) {
        var sd = sends[sendBase + k - 1], b = '/rd/send/' + k
        push(b + '/on', sd ? 1 : 0)
        if (!sd) { push(b + '/name', ''); push(b + '/num', ''); push(b + '/str', ''); push(b + '/vol', 0); continue }
        var dn = sd.d > 0 && sd.d <= n ? tracks[sd.d - 1].name : '?'
        push(b + '/name', plain(dn))
        push(b + '/num', sd.d > 0 ? 'TO ' + pad2(sd.d) : 'TO ?')
        push(b + '/str', sd.s || '')
        pushHeld('send:' + (sendBase + k - 1), b + '/vol', sd.v)
    }
    push('/rd/send/page/on', sendPages > 1 ? 1 : 0)
    push('/rd/send/page/label', sends.length ? (sendBase + 1) + '-' + Math.min(sends.length, sendBase + SEND_SLOTS) + ' OF ' + sends.length : '')
}

// ---------------------------------------------------------------- reading the bridge state file

function onState(obj) {
    S = obj
    if (obj.seq !== lastSeq) { lastSeq = obj.seq; lastSeqAt = Date.now() }
    bridgeAlive = true
    if (obj.play || obj.rec) {
        playAnchor = { pos: obj.pos || 0, at: Date.now(), rate: obj.rate || 1 }
    } else {
        playAnchor = null
        if (Date.now() - oscTimeAt >= 400) push('/rd/time', fmtTime(obj.pos || 0))
    }
    render()
}

function poll() {
    if (reading) return
    reading = true
    fs.stat(STATE_FILE, function(err, st) {
        if (err) { reading = false; return }
        var now = Date.now()
        if (st.mtimeMs === lastMtime && st.size === lastSize && now - lastRead < 500) { reading = false; return }
        fs.readFile(STATE_FILE, 'utf8', function(err2, txt) {
            reading = false
            if (err2 || !txt) return
            var obj
            try { obj = JSON.parse(txt) } catch (e) { return }       // caught mid-write: try again next tick
            if (!obj || obj.rd8 !== 1) return
            lastMtime = st.mtimeMs; lastSize = st.size; lastRead = now
            if (obj.off) {                                           // the bridge said goodbye
                if (obj.seq !== lastSeq) { lastSeq = obj.seq; lastSeqAt = 0; bridgeAlive = false; playAnchor = null; render() }
                return
            }
            if (obj.seq === lastSeq) return
            onState(obj)
        })
    })
}

function watchdog() {
    var alive = lastSeqAt > 0 && Date.now() - lastSeqAt < 4000
    if (alive !== bridgeAlive) {
        bridgeAlive = alive
        if (!alive) playAnchor = null
        render()
    }
    rotateCmdFile()
}

// ---------------------------------------------------------------- messages from the surface

function num(args, i) { return args[i] ? Number(args[i].value) : 0 }

function fromSurface(address, args) {
    var m, T, v
    lastCmdAt = Date.now()
    var sel = S ? (S.sel || 0) : 0

    if ((m = address.match(/^\/rd\/trk\/(\d+)\/sel$/))) {
        T = parseInt(m[1])
        // light the tapped row at once, the bridge confirms a moment later
        for (var i = 1; i <= MAX_TRACKS; i++) push('/rd/trk/' + i + '/sel', i === T ? 1 : 0, i === T)
        hold('sel', 350)
        cmd('sel', T)
        return
    }

    if ((m = address.match(/^\/rd\/strip\/(\d+)\/(vol|pan|mute|solo|arm|fx|pick)$/))) {
        T = trackOf(parseInt(m[1])); v = num(args, 0)
        if (!S || T > (S.n || 0)) return
        switch (m[2]) {
            case 'vol': hold('vol:' + T); cmdSmooth('vol:' + T, 'vol', T, v.toFixed(5)); break
            case 'pan': hold('pan:' + T); cmdSmooth('pan:' + T, 'pan', T, v.toFixed(5)); break
            case 'mute': sent[address] = v; hold('mute:' + T); cmd('mute', T, v ? 1 : 0); break
            case 'solo': sent[address] = v; hold('solo:' + T); cmd('solo', T, v ? 1 : 0); break
            case 'fx': sent[address] = v; hold('fx:' + T); cmd('fx', T, v ? 1 : 0); break
            case 'arm': sent[address] = v; hold('arm:' + T); cmd('arm', T, v ? 1 : 0, prefs.armSingle ? 1 : 0); break
            case 'pick': hold('sel', 350); cmd('sel', T); break
        }
        return
    }

    if (address === '/rd/master/vol') { hold('mvol'); cmdSmooth('mvol', 'mvol', num(args, 0).toFixed(5)); return }

    if (address === '/rd/sel/arm') { if (sel) { sent[address] = num(args, 0); hold('arm:' + sel); cmd('arm', sel, num(args, 0) ? 1 : 0, prefs.armSingle ? 1 : 0) } return }
    if (address === '/rd/sel/fx') { if (sel) { sent[address] = num(args, 0); hold('fx:' + sel); cmd('fx', sel, num(args, 0) ? 1 : 0) } return }
    if (address === '/rd/sel/mon') { if (sel) { sent[address] = num(args, 0); hold('mon'); cmd('mon', sel, Math.round(num(args, 0))) } return }
    if (address === '/rd/sel/fxshow') { if (sel) cmd('fxshow', sel); return }
    if (address === '/rd/sel/name') {
        if (sel) {
            var name = String(args[0] ? args[0].value : '').replace(/[\t\r\n]/g, ' ').slice(0, 120)
            hold('name', 800); cmd('name', sel, name)
        }
        return
    }

    if (address === '/rd/input') { if (sel) { sent[address] = num(args, 0); hold('input'); cmd('input', sel, Math.round(num(args, 0))) } return }
    if (address === '/rd/input/bank') { sent[address] = num(args, 0); repushInput(); return }

    if ((m = address.match(/^\/rd\/pin\/(\d+)$/))) {
        T = parseInt(m[1]); v = num(args, 0)
        if (sel && T !== sel) { sent[address] = v; hold('pin:' + T); if (v) pinTapAt = Date.now(); cmd('sendset', sel, T, v ? 1 : 0) }
        return
    }
    if ((m = address.match(/^\/rd\/send\/(\d+)\/vol$/))) {
        var idx = sendPage * SEND_SLOTS + parseInt(m[1]) - 1
        if (sel && S && S.sends && idx < S.sends.length) { hold('send:' + idx); cmdSmooth('send:' + idx, 'sendvol', sel, idx, num(args, 0).toFixed(5)) }
        return
    }
    if (address === '/rd/send/page/step') {
        var ns = (S && S.sends) ? S.sends.length : 0
        var maxPage = Math.max(0, Math.ceil(ns / SEND_SLOTS) - 1)
        sendPage = Math.max(0, Math.min(maxPage, sendPage + (args[0] && args[0].value < 0 ? -1 : 1)))
        render()
        return
    }

    if (address === '/rd/bank/step') {
        var n = S ? Math.min(MAX_TRACKS, S.n || 0) : 0
        var maxBank = Math.max(0, Math.floor((n - 1) / STRIPS))
        bank = Math.max(0, Math.min(maxBank, bank + (args[0] && args[0].value < 0 ? -1 : 1)))
        render()
        return
    }

    if (address === '/rd/armmode') {
        prefs.armSingle = num(args, 0) ? 1 : 0
        sent[address] = prefs.armSingle
        saveJSON(PREFS_FILE, prefs, function(){})
        return
    }

    if (address === '/rd/act') {
        var what = String(args[0] ? args[0].value : '')
        if (what === 'new') cmd('new', prefs.armSingle ? 1 : 0)
        else if (what === 'del') { if (sel) cmd('del', sel) }
        else if (/^[a-z]+$/.test(what)) cmd('act', what)
        return
    }
}

// ---------------------------------------------------------------- module interface

var timers = []

function start() {
    writeHeader()
    timers.push(setInterval(poll, POLL_MS))
    timers.push(setInterval(flushPending, 15))
    timers.push(setInterval(watchdog, 1000))
    timers.push(setInterval(tickTime, 40))
    poll()
}

app.on('sessionOpened', function(data, client) {
    render()
    fullPush(client && client.id)
})

module.exports = {

    init: function() {
        start()
        console.log('(RD-8) module ready, bridge folder: ' + DIR)
    },

    reload: function() {
        // this file was just changed on disk (an update): start again and have every open surface
        // load the session file again too, so layout and module always match
        start()
        receive('/SESSION/OPEN', SESSION_FILE)
    },

    oscInFilter: function(data) {
        // messages coming from REAPER's OSC surface: meters and time
        var address = data.address, args = data.args, m

        if ((m = address.match(/^\/track\/(\d+)\/vu$/))) {
            oscSeenAt = Date.now()
            var T = parseInt(m[1]), strip = T - bank * STRIPS
            if (strip >= 1 && strip <= STRIPS) receive('/rd/strip/' + strip + '/vu', args[0] ? args[0].value : 0)
            if (sent['/rd/osc'] !== 1) push('/rd/osc', 1)
            return
        }
        if (address === '/master/vu/L' || address === '/master/vu/R') {
            oscSeenAt = Date.now()
            receive('/rd/master/vu/' + address.slice(-1), needle(args[0] ? args[0].value : 0))
            if (sent['/rd/osc'] !== 1) push('/rd/osc', 1)
            return
        }
        if (address === '/time') {
            oscSeenAt = oscTimeAt = Date.now()
            push('/rd/time', fmtTime(args[0] ? args[0].value : 0))
            if (sent['/rd/osc'] !== 1) push('/rd/osc', 1)
            return
        }
        if (address === '/beat/str') {
            oscSeenAt = Date.now()
            push('/rd/beat', String(args[0] ? args[0].value : ''))
            return
        }

        return data
    },

    oscOutFilter: function(data) {
        // messages coming from the widgets
        if (data.address.indexOf('/rd/') === 0) {
            try { fromSurface(data.address, data.args || []) } catch (e) { console.error('(RD-8) ' + e.message) }
            return                                     // handled here, nothing goes out over OSC
        }
        return data
    },

    unload: function() {
        for (var i = 0; i < timers.length; i++) clearInterval(timers[i])
        timers = []
        if (settleTimer) clearTimeout(settleTimer)
    }

}
