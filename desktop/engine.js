// The video engine lives in ../src and is shared with the server version.
import fs from 'node:fs';
import path from 'node:path';
const here = import.meta.dirname, src = path.join(here, '../src'), out = path.join(here, 'engine');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, 'platforms'), { recursive: true });
for (const f of ['config.js', 'util.js', 'net.js', 'media.js', 'captions.js', 'phrases.js', 'platforms/open.js', 'platforms/util.js']) fs.copyFileSync(path.join(src, f), path.join(out, f));
fs.copyFileSync(path.join(src, 'phrases.js'), path.join(here, 'ui/phrases.js'));
fs.copyFileSync(path.join(here, 'assets/caption-font.otf'), path.join(here, 'ui/fonts/caption.otf'));

// npm no longer runs the script that marks this tool as a program.
const probes = path.join(here, 'node_modules/@ffprobe-installer');
for (const d of fs.existsSync(probes) ? fs.readdirSync(probes) : []) { const f = path.join(probes, d, 'ffprobe'); if (d !== 'ffprobe' && fs.existsSync(f)) fs.chmodSync(f, 0o755); }
