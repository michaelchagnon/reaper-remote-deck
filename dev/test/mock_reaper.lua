-- A small stand-in for REAPER's ReaScript API, enough to run rd8-bridge.lua outside REAPER.
-- Tracks are plain integer handles so equality behaves like REAPER's track pointers.
local M = { tracks = {}, by_handle = {}, next_handle = 1001, play = 0, pos = 0, cursor = 0, rep = 0, click = 0, rate = 1,
            undo = {}, log = {}, deferred = nil, exit_fn = nil, deleted_takes = 0, dest_mode = "handle", n_inputs = 8 }
MOCK = M

local function new_track(name)
  local t = { handle = M.next_handle, name = name or "", color = 0, vol = 1, pan = 0, mute = 0, solo = 0, arm = 0, fxen = 1, nfx = 0,
              recinput = 0, recmon = 0, sel = false, sends = {} }
  M.next_handle = M.next_handle + 1
  M.by_handle[t.handle] = t
  return t
end
M.master = new_track("MASTER")
M.new_track = new_track

local function T(h)
  local t = M.by_handle[h]
  if not t then error("bad MediaTrack handle: " .. tostring(h), 2) end
  return t
end
local function index_of(t) for i, x in ipairs(M.tracks) do if x == t then return i end end return 0 end

local parm = { D_VOL = "vol", D_PAN = "pan", B_MUTE = "mute", I_SOLO = "solo", I_RECARM = "arm", I_FXEN = "fxen", I_RECINPUT = "recinput", I_RECMON = "recmon", I_CUSTOMCOLOR = "color" }

reaper = {}
function reaper.CountTracks() return #M.tracks end
function reaper.GetTrack(_, i) local t = M.tracks[i + 1]; return t and t.handle or nil end
function reaper.GetMasterTrack() return M.master.handle end
function reaper.GetTrackName(h) local t = T(h); if t == M.master then return true, "MASTER" end; return true, (t.name ~= "" and t.name or ("Track " .. index_of(t))) end
function reaper.GetMediaTrackInfo_Value(h, p)
  local t = T(h)
  if p == "IP_TRACKNUMBER" then return t == M.master and -1 or index_of(t) end
  local k = parm[p]; if not k then error("unknown parm " .. tostring(p)) end
  return t[k] + 0.0
end
function reaper.SetMediaTrackInfo_Value(h, p, v) local t = T(h); local k = parm[p]; if not k then error("unknown parm " .. tostring(p)) end; t[k] = v; return true end
function reaper.GetSetMediaTrackInfo_String(h, p, s, set) local t = T(h); if p ~= "P_NAME" then error("parm") end; if set then t.name = s end; return true, t.name end
function reaper.ColorFromNative(c) return c & 255, (c >> 8) & 255, (c >> 16) & 255 end
function reaper.IsTrackSelected(h) return T(h).sel end
function reaper.TrackFX_GetCount(h) return T(h).nfx end
function reaper.GetSelectedTrack(_, i) local k = 0; for _, t in ipairs(M.tracks) do if t.sel then if k == i then return t.handle end; k = k + 1 end end; return nil end
function reaper.SetOnlyTrackSelected(h) local t = T(h); for _, x in ipairs(M.tracks) do x.sel = (x == t) end end
function reaper.SetMixerScroll(h) T(h); return h end
function reaper.GetTrackNumSends(h, cat) if cat ~= 0 then return 0 end; return #T(h).sends end
function reaper.GetTrackSendInfo_Value(h, cat, j, p)
  local s = T(h).sends[j + 1]; if not s then return 0 end
  if p == "D_VOL" then return s.vol end
  if p == "P_DESTTRACK" then
    if M.dest_mode == "handle" then return s.dest.handle end
    return 1.2345e-310         -- what an unusable pointer-as-double would look like
  end
  error("send parm " .. tostring(p))
end
function reaper.SetTrackSendInfo_Value(h, cat, j, p, v) local s = T(h).sends[j + 1]; if s and p == "D_VOL" then s.vol = v; return true end; return false end
function reaper.GetTrackSendName(h, j) local s = T(h).sends[j + 1]; if not s then return false, "" end; local _, n = reaper.GetTrackName(s.dest.handle); return true, n end
function reaper.CreateTrackSend(h, d) local t, dt = T(h), T(d); t.sends[#t.sends + 1] = { dest = dt, vol = 1 }; return #t.sends - 1 end
function reaper.RemoveTrackSend(h, cat, j) local t = T(h); if t.sends[j + 1] then table.remove(t.sends, j + 1); return true end; return false end
function reaper.InsertTrackAtIndex(i, defaults) local t = new_track(""); table.insert(M.tracks, i + 1, t) end
function reaper.DeleteTrack(h)
  local t = T(h); local i = index_of(t); table.remove(M.tracks, i); M.by_handle[h] = nil
  for _, x in ipairs(M.tracks) do for j = #x.sends, 1, -1 do if x.sends[j].dest == t then table.remove(x.sends, j) end end end
end
function reaper.TrackList_AdjustWindows() end
function reaper.GetPlayState() return M.play end
function reaper.GetPlayPosition() return M.pos end
function reaper.GetCursorPosition() return M.cursor end
function reaper.Master_GetPlayRate() return M.rate end
function reaper.format_timestr_pos(pos, buf, mode) local beats = pos * 2; return string.format("%d.%d.%02d", math.floor(beats / 4) + 1, math.floor(beats % 4) + 1, math.floor((beats % 1) * 100)) end
function reaper.GetSetRepeat(v) if v == -1 then return M.rep end; if v > 1 then M.rep = 1 - M.rep else M.rep = v end; return M.rep end
function reaper.GetToggleCommandState(id) if id == 40364 then return M.click end; return -1 end
function reaper.DB2SLIDER(db) if db <= -149 then return 0 end; return math.min(1000, 716 * (10 ^ (db / 20)) ^ 0.25) end
function reaper.SLIDER2DB(s) if s <= 0 then return -150 end; return 80 * math.log(s / 716, 10) end
function reaper.GetNumAudioInputs() return M.n_inputs end
function reaper.GetInputChannelName(ch) if ch < 2 then return "Mic/Line " .. (ch + 1) end; return "Line In " .. (ch + 1) end
function reaper.GetMaxMidiInputs() return 4 end
function reaper.GetMIDIInputName(dev, buf) if dev == 1 then return true, "Launchkey MK3" end; return false, "" end
function reaper.SectionFromUniqueID(id) return 77 end
function reaper.kbd_getTextFromCmd(id, section)
  if id == 40668 then return M.action_text or "Transport: Stop (DELETE all recorded media)" end
  return ""
end
function reaper.CSurf_OnVolumeChange(h, v, rel) T(h).vol = v; return v end
function reaper.CSurf_SetSurfaceVolume(h, v) T(h) end
function reaper.CSurf_OnPanChange(h, v, rel) T(h).pan = v; return v end
function reaper.CSurf_SetSurfacePan(h, v) T(h) end
function reaper.CSurf_OnRecArmChange(h, v) T(h).arm = v; return v ~= 0 end
function reaper.CSurf_SetSurfaceRecArm(h, v) T(h) end
function reaper.CSurf_OnMuteChange(h, v) T(h).mute = v; return v ~= 0 end
function reaper.CSurf_SetSurfaceMute(h, v) T(h) end
function reaper.CSurf_OnSoloChange(h, v) T(h).solo = v; return v ~= 0 end
function reaper.CSurf_SetSurfaceSolo(h, v) T(h) end
function reaper.TrackFX_Show(h, i, flag) T(h); M.log[#M.log + 1] = "fxshow " .. index_of(T(h)) end
function reaper.Undo_BeginBlock() end
function reaper.Undo_EndBlock(desc, flags) M.undo[#M.undo + 1] = desc end
function reaper.Undo_DoUndo2() M.log[#M.log + 1] = "undo"; return 1 end
function reaper.OnPlayButton() M.play = 1 end
function reaper.OnStopButton() M.play = 0; M.pos = M.cursor end
function reaper.CSurf_OnRecord() if M.play & 4 ~= 0 then M.play = 1 else M.play = 5; M.rec_from = M.cursor; M.pos = M.cursor end end
function reaper.CSurf_GoStart() M.cursor = 0; M.pos = 0 end
function reaper.Main_OnCommand(id)
  if id == 40668 then if M.play & 4 ~= 0 then M.deleted_takes = M.deleted_takes + 1 end; M.play = 0; M.pos = M.cursor
  elseif id == 40364 then M.click = 1 - M.click end
  M.log[#M.log + 1] = "action " .. id
end
function reaper.ShowConsoleMsg(s) M.log[#M.log + 1] = "console: " .. s; print("[reaper console] " .. s) end
function reaper.time_precise() return __now() end
function reaper.defer(fn) M.deferred = fn end
function reaper.atexit(fn) M.exit_fn = fn end
function reaper.get_action_context() return true, __script_path, 0, 55555, 0, 0, 0 end
function reaper.set_action_options(flag) M.action_options = flag end
function reaper.SetToggleCommandState() end
function reaper.RefreshToolbar2() end

-- file access through the host (the Lua VM here has no real filesystem)
io = { open = function(path, mode)
  if mode:find("r") then
    local data = __fs_read(path)
    if data == nil then return nil, "no such file" end
    local f, p = {}, 0
    function f:read(n) if p >= #data then return nil end; local s = data:sub(p + 1, p + n); p = p + #s; return s end
    function f:seek(whence, off) if whence == "end" then p = #data + (off or 0) elseif whence == "set" then p = off or 0 elseif whence == "cur" then p = p + (off or 0) end; return p end
    function f:close() end
    return f
  else
    local parts, f = {}, {}
    function f:write(...) for _, v in ipairs({ ... }) do parts[#parts + 1] = tostring(v) end; return f end
    function f:close() __fs_write(path, table.concat(parts)) end
    return f
  end
end }

-- test hooks
function __tick(dt)
  if M.play & 1 ~= 0 then M.pos = M.pos + dt * M.rate end
  local fn = M.deferred; M.deferred = nil
  if fn then fn() end
end
function __quit() if M.exit_fn then M.exit_fn() end end
local function q(s) return '"' .. tostring(s):gsub('[\\"]', '\\%0') .. '"' end
function __dump()
  local out = {}
  for i, t in ipairs(M.tracks) do
    local sends = {}
    for _, s in ipairs(t.sends) do sends[#sends + 1] = '{"d":' .. index_of(s.dest) .. ',"vol":' .. string.format("%.5f", s.vol) .. '}' end
    out[#out + 1] = string.format('{"name":%s,"vol":%.5f,"pan":%.4f,"mute":%d,"solo":%d,"arm":%d,"fxen":%d,"recinput":%d,"recmon":%d,"sel":%s,"sends":[%s]}',
      q(t.name), t.vol, t.pan, t.mute, t.solo, t.arm, t.fxen, math.floor(t.recinput), math.floor(t.recmon), tostring(t.sel), table.concat(sends, ","))
  end
  local lg = {}
  for _, l in ipairs(M.log) do lg[#lg + 1] = q(l) end
  local un = {}
  for _, l in ipairs(M.undo) do un[#un + 1] = q(l) end
  return string.format('{"play":%d,"pos":%.3f,"cursor":%.3f,"rep":%d,"click":%d,"deleted":%d,"mvol":%.5f,"opts":%s,"tracks":[%s],"log":[%s],"undo":[%s]}',
    M.play, M.pos, M.cursor, M.rep, M.click, M.deleted_takes, M.master.vol, tostring(M.action_options or "null"), table.concat(out, ","), table.concat(lg, ","), table.concat(un, ","))
end
function __setup(n)
  local names = { "Kick", "Snare", "Lead Vox", "Acoustic Gtr", "Bass DI", "Keys", "Verb Bus", "Drum Bus", "BVs" }
  local cols = { 0x2a64e8, 0x2ea7f2, 0x96a52f, 0, 0x40c486, 0xd05ac8, 0xe08b5a, 0, 0x2b3ae0 }   -- native (BGR on Windows)
  for i = 1, n do
    local t = new_track(names[(i - 1) % #names + 1] .. (i > #names and (" " .. i) or ""))
    local c = cols[(i - 1) % #cols + 1]; if c ~= 0 then t.color = c | 0x1000000 end
    t.nfx = (i - 1) % 3; t.recinput = (i == 3) and 0 or 1024; t.recmon = 1
    M.tracks[#M.tracks + 1] = t
  end
  if M.tracks[3] then M.tracks[3].sel = true; M.tracks[3].sends[1] = { dest = M.tracks[math.min(7, n)], vol = 0.5 } end
end
