// RD-8 drawing routines. This runs once (root widget, onPreload) and is shared by every canvas widget
// through globals.rd, so the session file stays small and the look lives in one place.
globals.rd = (function () {

    var INK = '#e9dfc7', INK_DIM = '#8f8775', ORANGE = '#e8642a', AMBER = '#f2a72e', RED = '#e03a2b', GREEN = '#86c440'

    function clamp(v) { v = +v; return v !== v ? 0 : v < 0 ? 0 : v > 1 ? 1 : v }

    function rr(ctx, x, y, w, h, r) {
        ctx.beginPath()
        ctx.moveTo(x + r, y)
        ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r)
        ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r)
        ctx.closePath()
    }

    // fader scale: [dB, position] pairs. REAPER's real table arrives from the bridge; this is the fallback.
    var DEF = [[-150, 0], [-60, 0.127], [-48, 0.18], [-36, 0.254], [-24, 0.359], [-18, 0.427], [-12, 0.507], [-6, 0.603], [0, 0.716], [6, 0.851], [12, 1]]
    var scaleRaw = null, scale = null
    function getScale(raw) {
        if (raw !== scaleRaw) {
            scaleRaw = raw
            try { var s = typeof raw === 'string' ? JSON.parse(raw) : raw; scale = (s && s.length > 2) ? s : null } catch (e) { scale = null }
        }
        return scale || DEF
    }
    function posOf(sc, db) { for (var i = 0; i < sc.length; i++) if (sc[i][0] === db) return sc[i][1]; return null }

    function geom(h) {
        var capH = Math.max(26, Math.min(44, h * 0.2)), pad = 6
        var top = pad + capH / 2, bot = h - pad - capH / 2
        return { capH: capH, top: top, bot: bot, travel: Math.max(20, bot - top) }
    }

    // ------------------------------------------------------------------ fader

    function fader(ctx, w, h, v, color, raw, wide) {
        v = clamp(v)
        var g = geom(h), sc = getScale(raw)
        var u = Math.max(0.6, Math.min(1.8, w / (wide ? 76 : 50)))      // drawing unit: 1 at the design size
        var capW = Math.max(16, Math.min((wide ? 44 : 30) * u, w * 0.52))
        var cx = Math.round(w - capW / 2 - 2)
        var left = cx - capW / 2

        // slot
        ctx.fillStyle = '#060606'
        rr(ctx, cx - 2.5 * u, g.top - 5, 5 * u, g.travel + 10, 2.5 * u); ctx.fill()
        ctx.strokeStyle = 'rgba(255,255,255,0.10)'; ctx.lineWidth = 1
        ctx.beginPath(); ctx.moveTo(cx + 3 * u, g.top - 4); ctx.lineTo(cx + 3 * u, g.bot + 4); ctx.stroke()

        // scale
        var marks = [12, 6, 0, -6, -12, -24, -48], i, p, y
        var labels = left >= w * 0.4
        ctx.textAlign = 'right'; ctx.textBaseline = 'middle'
        ctx.font = '600 ' + Math.max(6.5, 8.5 * u) + 'px "Barlow Condensed", sans-serif'
        for (i = 0; i < marks.length; i++) {
            p = posOf(sc, marks[i]); if (p === null) continue
            y = Math.round(g.bot - p * g.travel) + 0.5
            ctx.strokeStyle = marks[i] === 0 ? ORANGE : INK_DIM
            ctx.lineWidth = marks[i] === 0 ? 2 : 1
            ctx.beginPath(); ctx.moveTo(left - 3 * u, y); ctx.lineTo(left - (marks[i] === 0 ? 10 : 7) * u, y); ctx.stroke()
            if (labels) {
                ctx.fillStyle = marks[i] === 0 ? ORANGE : INK_DIM
                ctx.fillText(String(Math.abs(marks[i])), left - 12 * u, y)
            }
        }
        y = Math.round(g.bot) + 0.5
        ctx.strokeStyle = INK_DIM; ctx.lineWidth = 1
        ctx.beginPath(); ctx.moveTo(left - 3 * u, y); ctx.lineTo(left - 7 * u, y); ctx.stroke()

        // cap
        var cy = g.bot - v * g.travel, x = cx - capW / 2, ch = g.capH
        ctx.fillStyle = 'rgba(0,0,0,0.5)'
        rr(ctx, x + 1, cy - ch / 2 + 4, capW, ch, 3); ctx.fill()
        var gr = ctx.createLinearGradient(0, cy - ch / 2, 0, cy + ch / 2)
        gr.addColorStop(0, '#6a655d'); gr.addColorStop(0.08, '#4a4640'); gr.addColorStop(0.46, '#23211f')
        gr.addColorStop(0.54, '#1a1917'); gr.addColorStop(0.92, '#3d3a35'); gr.addColorStop(1, '#15140f')
        ctx.fillStyle = gr
        rr(ctx, x, cy - ch / 2, capW, ch, 3); ctx.fill()
        ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke()
        ctx.strokeStyle = 'rgba(255,255,255,0.13)'
        for (i = 1; i <= 3; i++) {
            ctx.beginPath(); ctx.moveTo(x + 3, Math.round(cy - i * ch * 0.11 - 2) + 0.5); ctx.lineTo(x + capW - 3, Math.round(cy - i * ch * 0.11 - 2) + 0.5); ctx.stroke()
            ctx.beginPath(); ctx.moveTo(x + 3, Math.round(cy + i * ch * 0.11 + 2) + 0.5); ctx.lineTo(x + capW - 3, Math.round(cy + i * ch * 0.11 + 2) + 0.5); ctx.stroke()
        }
        ctx.fillStyle = color || INK
        ctx.fillRect(x + 1, cy - 1.5, capW - 2, 3)
        ctx.fillStyle = 'rgba(255,255,255,0.35)'
        ctx.fillRect(x + 1, cy - 1.5, capW - 2, 1)
    }

    function faderTravel(h) { return geom(h).travel }

    // ------------------------------------------------------------------ LED ladder beside each fader

    function meter(ctx, w, h, v, raw) {
        v = clamp(v)
        var g = geom(h), sc = getScale(raw)
        var p0 = posOf(sc, 0), p6 = posOf(sc, -6)
        if (p0 === null) p0 = 0.716
        if (p6 === null) p6 = 0.603
        var n = Math.max(8, Math.floor(g.travel / 7)), gap = 1.5
        var sh = (g.travel - gap * (n - 1)) / n
        ctx.fillStyle = '#060606'
        rr(ctx, 0, g.top - 3, w, g.travel + 6, 2); ctx.fill()
        for (var i = 0; i < n; i++) {
            var mid = (i + 0.5) / n, y = g.bot - (i + 1) * sh - i * gap
            var on = v > 0.004 && v >= (i + 0.3) / n
            ctx.fillStyle = mid >= p0 ? RED : mid >= p6 ? AMBER : GREEN
            ctx.globalAlpha = on ? 1 : 0.13
            ctx.fillRect(2, y, w - 4, sh)
        }
        ctx.globalAlpha = 1
    }

    // ------------------------------------------------------------------ rotary knob

    function knob(ctx, w, h, v, color, center) {
        v = clamp(v)
        var r = Math.min(w, h) / 2 - 5, cx = w / 2, cy = h / 2, i, a
        ctx.lineCap = 'butt'
        for (i = 0; i <= 10; i++) {
            a = (135 + i * 27) * Math.PI / 180
            ctx.strokeStyle = (center && i === 5) ? ORANGE : INK_DIM
            ctx.lineWidth = (i % 5 === 0) ? 1.6 : 1
            ctx.beginPath()
            ctx.moveTo(cx + Math.cos(a) * (r + 1), cy + Math.sin(a) * (r + 1))
            ctx.lineTo(cx + Math.cos(a) * (r + 4), cy + Math.sin(a) * (r + 4))
            ctx.stroke()
        }
        var gr = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.4, r * 0.1, cx, cy, r)
        gr.addColorStop(0, '#4b4741'); gr.addColorStop(1, '#141312')
        ctx.fillStyle = gr
        ctx.beginPath(); ctx.arc(cx, cy, r * 0.93, 0, Math.PI * 2); ctx.fill()
        ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.stroke()
        gr = ctx.createLinearGradient(0, cy - r * 0.66, 0, cy + r * 0.66)
        gr.addColorStop(0, '#77716a'); gr.addColorStop(0.5, '#3a3733'); gr.addColorStop(1, '#22201d')
        ctx.fillStyle = gr
        ctx.beginPath(); ctx.arc(cx, cy, r * 0.64, 0, Math.PI * 2); ctx.fill()
        ctx.strokeStyle = 'rgba(0,0,0,0.7)'; ctx.stroke()
        a = (135 + v * 270) * Math.PI / 180
        ctx.strokeStyle = color || INK; ctx.lineWidth = Math.max(2, r * 0.13); ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(cx + Math.cos(a) * r * 0.22, cy + Math.sin(a) * r * 0.22)
        ctx.lineTo(cx + Math.cos(a) * r * 0.86, cy + Math.sin(a) * r * 0.86)
        ctx.stroke()
        ctx.lineCap = 'butt'
    }

    // ------------------------------------------------------------------ needle meter

    var VU_MARKS = [-20, -10, -7, -5, -3, -2, -1, 0, 1, 2, 3]
    function defl(db) { return Math.pow(10, db / 20) / Math.pow(10, 3 / 20) }

    function vu(ctx, w, h, target, st, tag) {
        target = +target || 0
        if (target < 0) target = 0; if (target > 1.06) target = 1.06
        var s = st.s || 0
        s += (target - s) * (target > s ? 0.38 : 0.1)
        if (s < 0.0005) s = 0
        st.s = s
        var now = Date.now()
        if (target > defl(0)) st.pk = now

        // face
        var gr = ctx.createLinearGradient(0, 0, 0, h)
        gr.addColorStop(0, '#f8efcf'); gr.addColorStop(1, '#e3cf93')
        ctx.fillStyle = gr
        rr(ctx, 0, 0, w, h, 4); ctx.fill()
        gr = ctx.createRadialGradient(w / 2, h * 1.05, h * 0.1, w / 2, h * 1.05, h * 1.05)
        gr.addColorStop(0, 'rgba(255,214,120,0.75)'); gr.addColorStop(1, 'rgba(255,214,120,0)')
        ctx.fillStyle = gr
        rr(ctx, 0, 0, w, h, 4); ctx.fill()

        var m = Math.min(w, h), SW = 0.6, R = Math.min(h * 1.05, (w / 2 - m * 0.2) / Math.sin(SW)), px = w / 2, py = h * 0.29 + R
        function ang(d) { return -Math.PI / 2 - SW + 2 * SW * d }
        var d0 = defl(0), i, a, d

        // arcs
        ctx.lineWidth = 1.4; ctx.strokeStyle = '#1c1915'
        ctx.beginPath(); ctx.arc(px, py, R, ang(defl(-20)), ang(d0)); ctx.stroke()
        ctx.lineWidth = Math.max(3, h * 0.04); ctx.strokeStyle = '#c8261a'
        ctx.beginPath(); ctx.arc(px, py, R - ctx.lineWidth / 2 + 0.7, ang(d0), ang(1)); ctx.stroke()

        // ticks and numbers
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'
        ctx.font = '600 ' + Math.max(8, m * 0.088) + 'px "Barlow Condensed", sans-serif'
        for (i = 0; i < VU_MARKS.length; i++) {
            d = defl(VU_MARKS[i]); a = ang(d)
            var red = VU_MARKS[i] > 0, len = m * 0.07
            ctx.strokeStyle = red ? '#c8261a' : '#1c1915'; ctx.lineWidth = 1.3
            ctx.beginPath()
            ctx.moveTo(px + Math.cos(a) * R, py + Math.sin(a) * R)
            ctx.lineTo(px + Math.cos(a) * (R + len), py + Math.sin(a) * (R + len))
            ctx.stroke()
            ctx.fillStyle = red ? '#c8261a' : '#1c1915'
            ctx.fillText(String(Math.abs(VU_MARKS[i])), px + Math.cos(a) * (R + len + m * 0.07), py + Math.sin(a) * (R + len + m * 0.07))
        }
        ctx.fillStyle = '#1c1915'
        ctx.font = '400 ' + Math.max(9, h * 0.1) + 'px "Michroma", sans-serif'
        ctx.fillText('VU', px, h * 0.47)
        ctx.font = '400 ' + Math.max(6, h * 0.055) + 'px "Michroma", sans-serif'
        ctx.fillStyle = '#6d6146'
        ctx.fillText(tag || '', px, h * 0.585)

        // peak lamp
        var lit = st.pk && now - st.pk < 900
        ctx.fillStyle = lit ? '#ff3a22' : '#6b2a20'
        ctx.beginPath(); ctx.arc(w - 13, h * 0.72, 3.4, 0, Math.PI * 2); ctx.fill()
        if (lit) { ctx.fillStyle = 'rgba(255,58,34,0.3)'; ctx.beginPath(); ctx.arc(w - 13, h * 0.72, 7, 0, Math.PI * 2); ctx.fill() }

        // needle
        a = ang(Math.min(1.04, s))
        var tip = R + m * 0.1
        ctx.strokeStyle = 'rgba(0,0,0,0.2)'; ctx.lineWidth = 2.4
        ctx.beginPath(); ctx.moveTo(px + 2, py + 2); ctx.lineTo(px + Math.cos(a) * tip + 2, py + Math.sin(a) * tip + 2); ctx.stroke()
        ctx.strokeStyle = '#161310'; ctx.lineWidth = 1.5
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a) * tip, py + Math.sin(a) * tip); ctx.stroke()
        ctx.fillStyle = '#1d1a16'
        ctx.beginPath(); ctx.arc(px, py, m * 0.045, 0, Math.PI * 2); ctx.fill()

        // pivot cover and bezel
        gr = ctx.createLinearGradient(0, h * 0.82, 0, h)
        gr.addColorStop(0, '#2a2622'); gr.addColorStop(1, '#141210')
        ctx.fillStyle = gr
        ctx.beginPath(); ctx.moveTo(0, h * 0.84); ctx.lineTo(w, h * 0.84); ctx.lineTo(w, h - 4); ctx.arcTo(w, h, w - 4, h, 4); ctx.lineTo(4, h); ctx.arcTo(0, h, 0, h - 4, 4); ctx.closePath(); ctx.fill()
        ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 2
        rr(ctx, 1, 1, w - 2, h - 2, 4); ctx.stroke()
    }

    return { fader: fader, faderTravel: faderTravel, meter: meter, knob: knob, vu: vu, clamp: clamp }
})()
