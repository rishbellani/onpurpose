// Checks that the packaged app and its video tools are made for the right Mac chip.
// node test/mac-arch.js <path to the app's program> [x64|arm64]
import fs from 'node:fs';
import path from 'node:path';
const [app, arch = process.arch] = process.argv.slice(2), un = path.join(path.dirname(app), '../Resources/app.asar.unpacked/node_modules');
const CHIPS = { 0x01000007: 'x64', 0x0100000c: 'arm64' };
let bad = false;
for (const f of [app, path.join(un, 'ffmpeg-static/ffmpeg'), path.join(un, `@ffprobe-installer/darwin-${arch}/ffprobe`)]) {
  const b = Buffer.alloc(8), h = fs.openSync(f); fs.readSync(h, b, 0, 8, 0); fs.closeSync(h);
  const chip = b.readUInt32LE(0) === 0xfeedfacf ? CHIPS[b.readUInt32LE(4)] : 'not a Mac program', runs = !!(fs.statSync(f).mode & 0o100);
  console.log(`${path.basename(f)}: ${chip}${runs ? '' : ', cannot be run'}`);
  if (chip !== arch || !runs) bad = true;
}
if (bad) { console.error(`Expected everything to be made for ${arch}.`); process.exit(1); }
