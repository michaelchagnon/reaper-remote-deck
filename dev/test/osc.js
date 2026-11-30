// minimal OSC 1.0 encode/decode (messages + bundles) for tests
const dgram = require('dgram');
function pad(b) { const n = 4 - (b.length % 4); return Buffer.concat([b, Buffer.alloc(n === 4 ? 0 : n)]); }
function str(s) { return pad(Buffer.concat([Buffer.from(String(s), 'utf8'), Buffer.from([0])])); }
function encode(address, args) {
  let tags = ','; const parts = [];
  for (const a of args) {
    if (typeof a === 'object' && a && a.type) {
      tags += a.type;
      if (a.type === 'i') { const b = Buffer.alloc(4); b.writeInt32BE(a.value); parts.push(b); }
      else if (a.type === 'f') { const b = Buffer.alloc(4); b.writeFloatBE(a.value); parts.push(b); }
      else if (a.type === 's') parts.push(str(a.value));
    } else if (typeof a === 'number') { tags += 'f'; const b = Buffer.alloc(4); b.writeFloatBE(a); parts.push(b); }
    else { tags += 's'; parts.push(str(a)); }
  }
  return Buffer.concat([str(address), str(tags), ...parts]);
}
function readStr(buf, o) { let e = o; while (buf[e] !== 0) e++; const s = buf.toString('utf8', o, e); return [s, (e + 4) & ~3]; }
function decode(buf, out = []) {
  if (buf.toString('utf8', 0, 7) === '#bundle') {
    let o = 16; while (o < buf.length) { const n = buf.readInt32BE(o); o += 4; decode(buf.subarray(o, o + n), out); o += n; }
    return out;
  }
  let [address, o] = readStr(buf, 0); let tags; [tags, o] = readStr(buf, o); const args = [];
  for (const t of tags.slice(1)) {
    if (t === 'i') { args.push(buf.readInt32BE(o)); o += 4; }
    else if (t === 'f') { args.push(buf.readFloatBE(o)); o += 4; }
    else if (t === 's') { let s; [s, o] = readStr(buf, o); args.push(s); }
    else if (t === 'T') args.push(true); else if (t === 'F') args.push(false);
  }
  out.push({ address, args }); return out;
}
function send(port, address, ...args) { return new Promise(r => { const s = dgram.createSocket('udp4'); const b = encode(address, args); s.send(b, port, '127.0.0.1', () => { s.close(); r(); }); }); }
module.exports = { encode, decode, send };
if (require.main === module) { const [port, address, ...rest] = process.argv.slice(2); send(parseInt(port), address, ...rest.map(x => (x !== '' && !isNaN(x)) ? parseFloat(x) : x)).then(() => {}); }
