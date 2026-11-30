--[[
  RD-8 bridge for REAPER
  ----------------------
  Run this script once in REAPER (Actions > Show action list > New action > Load ReaScript...)
  and leave it running. It is the link between the RD-8 Open Stage Control surface and REAPER
  for everything REAPER's own OSC cannot do: the track list, input selection, creating and
  removing sends, new/delete track, exclusive record arm and so on.

  It talks to rd8-module.js (the Open Stage Control custom module) through two small files
  that live next to this script:

      rd8_state.json   written here whenever something changes in the project
      rd8_cmd.txt      written by the surface, read here about 30 times a second

  Keep this script in the same folder as rd8-module.js.
  Running the action a second time stops the bridge.
]]

local MAX_TRACKS = 32        -- must match rd8-module.js and the session
local MAX_SENDS  = 64        -- sends reported for the selected track
local HEARTBEAT  = 1.0       -- seconds between state writes when nothing changes
local PLAYBEAT   = 0.25      -- seconds between state writes while playing (keeps the counter in sync)

local ACTION_STOP_DELETE = 40668   -- Transport: Stop (DELETE all recorded media)
local ACTION_METRONOME   = 40364   -- Options: Toggle metronome

-------------------------------------------------------------------------------- paths

local info = debug.getinfo(1, "S")
local script_path = info.source:match("^@?(.*[\\/])") or ""
local STATE_FILE = script_path .. "rd8_state.json"
local CMD_FILE   = script_path .. "rd8_cmd.txt"

-------------------------------------------------------------------------------- small helpers

local floor, min, max, log, fmt = math.floor, math.min, math.max, math.log, string.format

local function try(fn, ...)
  if not fn then return false end
  return pcall(fn, ...)
end

local function jstr(s)
  s = tostring(s or "")
  s = s:gsub('[%c"\\]', function(c)
    if c == '"' then return '\\"' elseif c == '\\' then return '\\\\' end
    return fmt("\\u%04x", c:byte())
  end)
  return '"' .. s .. '"'
end

local function jnum(v)
  if v ~= v or v == math.huge or v == -math.huge then return "0" end
  if v == floor(v) and v > -1e15 and v < 1e15 then return fmt("%d", v) end
  return fmt("%.5f", v)
end

local function db_of(vol)
  if vol < 1e-7 then return -150 end
  return 20 * log(vol, 10)
end

local function vol_to_norm(vol)
  if vol < 1e-7 then return 0 end
  local ok, s = try(reaper.DB2SLIDER, db_of(vol))
  if ok and s then return max(0, min(1, s / 1000)) end
  return max(0, min(1, 0.716 * vol ^ 0.25))
end

local function norm_to_vol(n)
  if n <= 0.0005 then return 0 end
  local ok, db = try(reaper.SLIDER2DB, n * 1000)
  if ok and db then return 10 ^ (db / 20) end
  return (n / 0.716) ^ 4
end

local function vol_str(vol)
  if vol < 1e-7 then return "-inf" end
  local db = db_of(vol)
  if db > -0.05 and db < 0.05 then return "0.0" end
  return fmt("%+.1f", db)
end

local function pan_str(p)
  local pc = floor(math.abs(p) * 100 + 0.5)
  if pc == 0 then return "C" end
  return (p < 0 and "L" or "R") .. pc
end

local function track_at(n)            -- 1-based project track number
  n = tonumber(n)
  if not n or n < 1 then return nil end
  return reaper.GetTrack(0, floor(n) - 1)
end

local function track_index(tr)        -- 1-based, 0 if unknown
  local ok, v = pcall(reaper.GetMediaTrackInfo_Value, tr, "IP_TRACKNUMBER")
  if ok and type(v) == "number" and v >= 1 then return floor(v) end
  return 0
end

-------------------------------------------------------------------------------- action name checks

local scrap_ok, warn = true, ""

local function action_text(id)
  local ok, section = try(reaper.SectionFromUniqueID, 0)
  if not ok then return nil end
  local ok2, text = try(reaper.kbd_getTextFromCmd, id, section)
  if ok2 and type(text) == "string" and text ~= "" then return text end
  return nil
end

do
  -- make sure the "stop and delete" action number really is that action in this REAPER version
  local t = action_text(ACTION_STOP_DELETE)
  if t and not t:lower():find("delete all recorded media", 1, true) then
    scrap_ok = false
    warn = "SCRAP/RETAKE OFF: ACTION " .. ACTION_STOP_DELETE .. " IS '" .. t .. "'"
  end
end

-------------------------------------------------------------------------------- inputs

local function short(name, n)
  name = tostring(name or ""):gsub("^%s+", ""):gsub("%s+$", "")
  if #name > n then name = name:sub(1, n) end
  return name
end

local function midi_dev_name(dev)
  if dev == 63 then return "ALL MIDI" end
  if dev == 62 then return "VIRTUAL KBD" end
  local ok, present, name = try(reaper.GetMIDIInputName, dev, "")
  if ok and name and name ~= "" then return name end
  return "MIDI " .. (dev + 1)
end

local function input_label(code)
  code = floor(code)
  if code < 0 then return "NO INPUT" end
  if code & 4096 ~= 0 then
    local chan, dev = code & 31, (code >> 5) & 63
    local s = short(midi_dev_name(dev), 16)
    if chan > 0 then s = s .. " CH" .. chan end
    return s
  end
  local ch = code & 1023
  if code & 2048 ~= 0 then return "MULTI " .. (ch + 1) .. "+" end
  if code & 1024 ~= 0 then return "IN " .. (ch + 1) .. "/" .. (ch + 2) end
  local ok, name = try(reaper.GetInputChannelName, ch)
  if ok and name and name ~= "" then return short(name, 16) end
  return "IN " .. (ch + 1)
end

local inputs_json, inputs_at = '[{"labels":["OFF"],"values":[-1]},{"labels":["OFF"],"values":[-1]},{"labels":["OFF"],"values":[-1]}]', -100

local function build_inputs()
  local function bank(labels, values)
    local l, v = {}, {}
    for i = 1, #labels do l[i] = jstr(labels[i]); v[i] = jnum(values[i]) end
    return '{"labels":[' .. table.concat(l, ",") .. '],"values":[' .. table.concat(v, ",") .. ']}'
  end
  local okn, nin = try(reaper.GetNumAudioInputs)
  nin = (okn and nin) or 0
  local ml, mv, sl, sv, dl, dv = {"OFF"}, {-1}, {"OFF"}, {-1}, {"OFF", "ALL MIDI", "VIRTUAL KBD"}, {-1, 4096 + 63 * 32, 4096 + 62 * 32}
  for ch = 0, min(nin, 32) - 1 do
    local ok, name = try(reaper.GetInputChannelName, ch)
    name = (ok and name and name ~= "") and short(name, 12) or ("IN " .. (ch + 1))
    ml[#ml + 1] = name; mv[#mv + 1] = ch
  end
  for ch = 0, min(nin, 32) - 2, 2 do
    sl[#sl + 1] = (ch + 1) .. " / " .. (ch + 2); sv[#sv + 1] = 1024 + ch
  end
  local okm, nm = try(reaper.GetMaxMidiInputs)
  nm = (okm and nm) or 0
  for dev = 0, min(nm, 62) - 1 do
    local ok, present, name = try(reaper.GetMIDIInputName, dev, "")
    if ok and present and #dl < 16 then
      dl[#dl + 1] = short((name and name ~= "") and name or ("MIDI " .. (dev + 1)), 14); dv[#dv + 1] = 4096 + dev * 32
    end
  end
  inputs_json = "[" .. bank(ml, mv) .. "," .. bank(sl, sv) .. "," .. bank(dl, dv) .. "]"
end

-------------------------------------------------------------------------------- fader scale

local scale_json = "[]"

local function build_scale()
  local dbs = {-72, -60, -48, -42, -36, -30, -24, -18, -12, -9, -6, -3, 0, 3, 6, 9, 12}
  local parts, last = {"[-150,0]"}, 0
  for _, db in ipairs(dbs) do
    local ok, s = try(reaper.DB2SLIDER, db)
    if not ok or not s then return end
    local p = s / 1000
    if p > last + 0.0005 and p <= 1.0005 then
      parts[#parts + 1] = "[" .. db .. "," .. fmt("%.4f", min(1, p)) .. "]"
      last = p
    end
  end
  scale_json = "[" .. table.concat(parts, ",") .. "]"
end

-------------------------------------------------------------------------------- sends

local function send_dest_index(tr, j)
  local dest = reaper.GetTrackSendInfo_Value(tr, 0, j, "P_DESTTRACK")
  local idx = 0
  if dest ~= nil and dest ~= 0 then
    idx = track_index(dest)
    if idx == 0 then
      for k = 0, reaper.CountTracks(0) - 1 do
        if reaper.GetTrack(0, k) == dest then idx = k + 1 break end
      end
    end
  end
  if idx == 0 then
    -- last resort: match the send's name against track names
    local ok, has, sname = try(reaper.GetTrackSendName, tr, j, "")
    if ok and sname and sname ~= "" then
      for k = 0, reaper.CountTracks(0) - 1 do
        local _, tname = reaper.GetTrackName(reaper.GetTrack(0, k))
        if tname == sname then idx = k + 1 break end
      end
    end
  end
  return idx
end

-------------------------------------------------------------------------------- state -> json

local function first_selected()
  local tr = reaper.GetSelectedTrack(0, 0)
  if not tr then return 0, nil end
  return track_index(tr), tr
end

local function build_state()
  local n = reaper.CountTracks(0)
  local sel, seltr = first_selected()
  local parts = {}
  for i = 0, min(n, MAX_TRACKS) - 1 do
    local tr = reaper.GetTrack(0, i)
    local _, name = reaper.GetTrackName(tr)
    local col = ""
    local c = floor(reaper.GetMediaTrackInfo_Value(tr, "I_CUSTOMCOLOR"))
    if c & 0x1000000 ~= 0 then
      local r, g, b = reaper.ColorFromNative(c & 0xFFFFFF)
      col = fmt("#%02x%02x%02x", r, g, b)
    end
    local vol = reaper.GetMediaTrackInfo_Value(tr, "D_VOL")
    local pan = reaper.GetMediaTrackInfo_Value(tr, "D_PAN")
    local inp = floor(reaper.GetMediaTrackInfo_Value(tr, "I_RECINPUT"))
    parts[#parts + 1] = table.concat({
      '{"name":', jstr(name),
      ',"col":', jstr(col),
      ',"sel":', reaper.IsTrackSelected(tr) and "1" or "0",
      ',"arm":', reaper.GetMediaTrackInfo_Value(tr, "I_RECARM") > 0 and "1" or "0",
      ',"mute":', reaper.GetMediaTrackInfo_Value(tr, "B_MUTE") > 0 and "1" or "0",
      ',"solo":', reaper.GetMediaTrackInfo_Value(tr, "I_SOLO") > 0 and "1" or "0",
      ',"fx":', reaper.GetMediaTrackInfo_Value(tr, "I_FXEN") > 0 and "1" or "0",
      ',"nfx":', jnum(reaper.TrackFX_GetCount(tr)),
      ',"v":', fmt("%.4f", vol_to_norm(vol)),
      ',"vs":', jstr(vol_str(vol)),
      ',"p":', fmt("%.4f", (pan + 1) / 2),
      ',"ps":', jstr(pan_str(pan)),
      ',"in":', jnum(inp),
      ',"ins":', jstr(input_label(inp)),
      ',"mon":', jnum(floor(reaper.GetMediaTrackInfo_Value(tr, "I_RECMON"))),
      '}'})
  end

  local sends = {}
  if seltr then
    local ns = reaper.GetTrackNumSends(seltr, 0)
    for j = 0, min(ns, MAX_SENDS) - 1 do
      local v = reaper.GetTrackSendInfo_Value(seltr, 0, j, "D_VOL")
      sends[#sends + 1] = '{"d":' .. jnum(send_dest_index(seltr, j)) .. ',"v":' .. fmt("%.4f", vol_to_norm(v)) .. ',"s":' .. jstr(vol_str(v)) .. '}'
    end
  end

  local master = reaper.GetMasterTrack(0)
  local mvol = reaper.GetMediaTrackInfo_Value(master, "D_VOL")
  local ps = reaper.GetPlayState()
  local okc, click = try(reaper.GetToggleCommandState, ACTION_METRONOME)

  return table.concat({
    '"n":', jnum(n),
    ',"sel":', jnum(sel),
    ',"play":', (ps & 1 ~= 0) and "1" or "0",
    ',"pause":', (ps & 2 ~= 0) and "1" or "0",
    ',"rec":', (ps & 4 ~= 0) and "1" or "0",
    ',"rep":', reaper.GetSetRepeat(-1) > 0 and "1" or "0",
    ',"click":', (okc and click == 1) and "1" or "0",
    ',"warn":', jstr(warn),
    ',"master":{"v":', fmt("%.4f", vol_to_norm(mvol)), ',"s":', jstr(vol_str(mvol)), '}',
    ',"tracks":[', table.concat(parts, ","), ']',
    ',"sends":[', table.concat(sends, ","), ']',
    ',"scale":', scale_json,
    ',"inputs":', inputs_json,
  }), ps
end

-------------------------------------------------------------------------------- writing state

local seq, last_body, last_write = 0, nil, -100

local function write_state(body, ps, now)
  seq = seq + 1
  local playing = ps & 5 ~= 0
  local pos = playing and reaper.GetPlayPosition() or reaper.GetCursorPosition()
  local okb, beat = try(reaper.format_timestr_pos, pos, "", 2)
  local okr, rate = try(reaper.Master_GetPlayRate, 0)
  local f = io.open(STATE_FILE, "w")
  if not f then return false end            -- briefly locked by something else: the caller tries again next cycle
  f:write('{"rd8":1,"seq":', seq, ',"pos":', fmt("%.4f", pos), ',"rate":', fmt("%.4f", (okr and rate) or 1),
          ',"beat":', jstr(okb and beat or ""), ',', body, '}')
  f:close()
  last_write = now
  return true
end

-------------------------------------------------------------------------------- commands

local pending_record = 0     -- countdown (cycles) to start recording again after a retake

local function set_volume(tr, vol)
  local ok = try(reaper.CSurf_OnVolumeChange, tr, vol, false)
  if ok then try(reaper.CSurf_SetSurfaceVolume, tr, vol, nil)
  else reaper.SetMediaTrackInfo_Value(tr, "D_VOL", vol) end
end

local function set_pan(tr, pan)
  local ok = try(reaper.CSurf_OnPanChange, tr, pan, false)
  if ok then try(reaper.CSurf_SetSurfacePan, tr, pan, nil)
  else reaper.SetMediaTrackInfo_Value(tr, "D_PAN", pan) end
end

local function set_arm(tr, on)
  local ok = try(reaper.CSurf_OnRecArmChange, tr, on and 1 or 0)
  if not ok then reaper.SetMediaTrackInfo_Value(tr, "I_RECARM", on and 1 or 0) end
  try(reaper.CSurf_SetSurfaceRecArm, tr, on, nil)
end

local function arm_track(tr, on, exclusive)
  if on and exclusive then
    for k = 0, reaper.CountTracks(0) - 1 do
      local other = reaper.GetTrack(0, k)
      if other ~= tr and reaper.GetMediaTrackInfo_Value(other, "I_RECARM") > 0 then set_arm(other, false) end
    end
  end
  set_arm(tr, on)
end

local handlers = {}

handlers.sel = function(a)
  local tr = track_at(a[1]); if not tr then return end
  reaper.SetOnlyTrackSelected(tr)
  try(reaper.SetMixerScroll, tr)
end

handlers.vol = function(a)
  local tr = track_at(a[1]); if not tr then return end
  set_volume(tr, norm_to_vol(tonumber(a[2]) or 0))
end

handlers.mvol = function(a)
  set_volume(reaper.GetMasterTrack(0), norm_to_vol(tonumber(a[1]) or 0))
end

handlers.pan = function(a)
  local tr = track_at(a[1]); if not tr then return end
  local p = max(-1, min(1, (tonumber(a[2]) or 0.5) * 2 - 1))
  if math.abs(p) < 0.012 then p = 0 end
  set_pan(tr, p)
end

handlers.mute = function(a)
  local tr = track_at(a[1]); if not tr then return end
  local on = tonumber(a[2]) == 1
  local ok = try(reaper.CSurf_OnMuteChange, tr, on and 1 or 0)
  if not ok then reaper.SetMediaTrackInfo_Value(tr, "B_MUTE", on and 1 or 0) end
  try(reaper.CSurf_SetSurfaceMute, tr, on, nil)
end

handlers.solo = function(a)
  local tr = track_at(a[1]); if not tr then return end
  local on = tonumber(a[2]) == 1
  local ok = try(reaper.CSurf_OnSoloChange, tr, on and 1 or 0)
  if not ok then reaper.SetMediaTrackInfo_Value(tr, "I_SOLO", on and 1 or 0) end
  try(reaper.CSurf_SetSurfaceSolo, tr, on, nil)
end

handlers.arm = function(a)
  local tr = track_at(a[1]); if not tr then return end
  arm_track(tr, tonumber(a[2]) == 1, tonumber(a[3]) == 1)
end

handlers.fx = function(a)
  local tr = track_at(a[1]); if not tr then return end
  reaper.SetMediaTrackInfo_Value(tr, "I_FXEN", tonumber(a[2]) == 1 and 1 or 0)
end

handlers.fxshow = function(a)
  local tr = track_at(a[1]); if not tr then return end
  try(reaper.TrackFX_Show, tr, 0, 1)
end

handlers.mon = function(a)
  local tr = track_at(a[1]); if not tr then return end
  local v = floor(tonumber(a[2]) or 0)
  if v < 0 or v > 2 then v = 0 end
  reaper.SetMediaTrackInfo_Value(tr, "I_RECMON", v)
end

handlers.input = function(a)
  local tr = track_at(a[1]); if not tr then return end
  local code = floor(tonumber(a[2]) or -1)
  reaper.Undo_BeginBlock()
  reaper.SetMediaTrackInfo_Value(tr, "I_RECINPUT", code)
  reaper.Undo_EndBlock("RD-8: set track input", -1)
end

handlers.name = function(a)
  local tr = track_at(a[1]); if not tr then return end
  reaper.Undo_BeginBlock()
  reaper.GetSetMediaTrackInfo_String(tr, "P_NAME", a[2] or "", true)
  reaper.Undo_EndBlock("RD-8: rename track", -1)
end

handlers.sendset = function(a)
  local src, dst = track_at(a[1]), track_at(a[2])
  if not src or not dst or src == dst then return end
  local want, dnum = tonumber(a[3]) == 1, floor(tonumber(a[2]))
  reaper.Undo_BeginBlock()
  local found = false
  for j = reaper.GetTrackNumSends(src, 0) - 1, 0, -1 do
    if send_dest_index(src, j) == dnum then
      found = true
      if not want then reaper.RemoveTrackSend(src, 0, j) end
    end
  end
  if want and not found then reaper.CreateTrackSend(src, dst) end
  reaper.Undo_EndBlock(want and "RD-8: add send" or "RD-8: remove send", -1)
end

handlers.sendvol = function(a)
  local src = track_at(a[1]); if not src then return end
  local j = floor(tonumber(a[2]) or -1)
  if j < 0 or j >= reaper.GetTrackNumSends(src, 0) then return end
  reaper.SetTrackSendInfo_Value(src, 0, j, "D_VOL", norm_to_vol(tonumber(a[3]) or 0))
end

handlers.new = function(a)
  local exclusive = tonumber(a[1]) == 1
  local _, prev = first_selected()
  reaper.Undo_BeginBlock()
  local idx = reaper.CountTracks(0)
  reaper.InsertTrackAtIndex(idx, true)
  local tr = reaper.GetTrack(0, idx)
  if tr then
    if prev then
      -- a new take track usually records from the same input as the one before it
      reaper.SetMediaTrackInfo_Value(tr, "I_RECINPUT", reaper.GetMediaTrackInfo_Value(prev, "I_RECINPUT"))
      reaper.SetMediaTrackInfo_Value(tr, "I_RECMON", reaper.GetMediaTrackInfo_Value(prev, "I_RECMON"))
    end
    reaper.SetOnlyTrackSelected(tr)
    arm_track(tr, true, exclusive)
    try(reaper.SetMixerScroll, tr)
  end
  reaper.TrackList_AdjustWindows(false)
  reaper.Undo_EndBlock("RD-8: new track", -1)
end

handlers.del = function(a)
  local tr = track_at(a[1]); if not tr then return end
  local idx = floor(tonumber(a[1]))
  reaper.Undo_BeginBlock()
  reaper.DeleteTrack(tr)
  local n = reaper.CountTracks(0)
  if n > 0 then
    local nxt = reaper.GetTrack(0, min(idx, n) - 1)
    if nxt then reaper.SetOnlyTrackSelected(nxt) end
  end
  reaper.TrackList_AdjustWindows(false)
  reaper.Undo_EndBlock("RD-8: delete track", -1)
end

handlers.act = function(a)
  local what = a[1]
  local recording = reaper.GetPlayState() & 4 ~= 0
  if what == "play" then reaper.OnPlayButton()
  elseif what == "stop" then reaper.OnStopButton()
  elseif what == "rec" then reaper.CSurf_OnRecord()
  elseif what == "rtz" then reaper.CSurf_GoStart()
  elseif what == "undo" then reaper.Undo_DoUndo2(0)
  elseif what == "loop" then reaper.GetSetRepeat(2)
  elseif what == "click" then reaper.Main_OnCommand(ACTION_METRONOME, 0)
  elseif what == "scrap" then
    -- only meaningful while recording: stop and throw away what was just recorded
    if recording and scrap_ok then reaper.Main_OnCommand(ACTION_STOP_DELETE, 0) end
  elseif what == "retake" then
    -- scrap the take and go straight back into record from the same spot
    if recording and scrap_ok then
      reaper.Main_OnCommand(ACTION_STOP_DELETE, 0)
      pending_record = 4
    end
  end
end

-------------------------------------------------------------------------------- reading commands

local cmd_gen, cmd_offset, first_read = nil, 0, true

local function read_commands()
  local f = io.open(CMD_FILE, "rb")
  if not f then return end
  local head = f:read(14) or ""                    -- "#RD8 xxxxxxxx\n"
  local gen = head:match("^#RD8 (%x+)\n")
  if not gen then f:close() return end
  local size = f:seek("end")
  if gen ~= cmd_gen then
    cmd_gen = gen
    -- on our very first look, skip whatever is already there: those commands are stale
    cmd_offset = first_read and size or #head
  end
  first_read = false
  if size < cmd_offset then cmd_offset = #head end
  if size > cmd_offset then
    f:seek("set", cmd_offset)
    local data = f:read(size - cmd_offset) or ""
    local last_nl = data:match(".*()\n")
    if last_nl then
      cmd_offset = cmd_offset + last_nl
      for line in data:sub(1, last_nl):gmatch("([^\n]*)\n") do
        local parts = {}
        for field in (line .. "\t"):gmatch("([^\t]*)\t") do parts[#parts + 1] = field end
        local h = handlers[parts[1]]
        if h then
          table.remove(parts, 1)
          local ok, err = pcall(h, parts)
          if not ok then reaper.ShowConsoleMsg("RD-8 bridge: command '" .. line .. "' failed: " .. tostring(err) .. "\n") end
        end
      end
    end
  end
  f:close()
end

-------------------------------------------------------------------------------- main loop

local running, err_shown = true, false

local function cycle()
  local now = reaper.time_precise()
  read_commands()

  if pending_record > 0 then
    pending_record = pending_record - 1
    if pending_record == 0 and reaper.GetPlayState() & 4 == 0 then reaper.CSurf_OnRecord() end
  end

  if now - inputs_at > 3 then inputs_at = now; build_inputs(); build_scale() end

  local body, ps = build_state()
  local beat = (ps & 5 ~= 0) and PLAYBEAT or HEARTBEAT
  if body ~= last_body or now - last_write >= beat then
    if write_state(body, ps, now) then last_body = body end
  end
end

local function loop()
  if not running then return end
  local ok, err = xpcall(cycle, debug.traceback)
  if not ok and not err_shown then
    err_shown = true
    reaper.ShowConsoleMsg("RD-8 bridge error (the bridge keeps running):\n" .. tostring(err) .. "\n")
  end
  reaper.defer(loop)
end

local _, _, section_id, cmd_id = reaper.get_action_context()

local function set_toggle(on)
  if reaper.set_action_options then
    -- 1: running the action again stops this instance, 4/8: show the action as on/off
    reaper.set_action_options(on and 5 or 8)
  elseif cmd_id and cmd_id ~= 0 then
    reaper.SetToggleCommandState(section_id, cmd_id, on and 1 or 0)
    reaper.RefreshToolbar2(section_id, cmd_id)
  end
end

reaper.atexit(function()
  running = false
  set_toggle(false)
  local f = io.open(STATE_FILE, "w")
  if f then f:write('{"rd8":1,"seq":', seq + 1, ',"off":1}'); f:close() end
end)

set_toggle(true)
loop()
