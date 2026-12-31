import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { TMP } from './config.js';
import { id } from './util.js';
import { buildAss, cut } from './captions.js';

// The desktop app ships its own copies and says where they are.
const TOOLS = { ffmpeg: process.env.FFMPEG_PATH || 'ffmpeg', ffprobe: process.env.FFPROBE_PATH || 'ffprobe' };
function exec(cmd, args, { cwd, keep = 'stderr', onOut, signal } = {}) {
  return new Promise((ok, no) => {
    const p = spawn(TOOLS[cmd], args, { cwd, signal, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', (d) => { if (onOut) onOut(d); else out += d; });
    p.stderr.on('data', (d) => { err += d; if (keep !== 'all' && err.length > 20000) err = err.slice(-10000); });
    p.on('error', no);
    p.on('close', (c) => (c === 0 ? ok({ out, err }) : no(new Error(`${cmd} failed: ${err.trim().split('\n').slice(-3).join(' ').slice(0, 400)}`))));
  });
}
// Files come from outside, so only plain local files may be opened: a playlist
// inside an upload must not make ffmpeg fetch other addresses.
const LOCAL = ['-protocol_whitelist', 'file,pipe'];
export const ffmpeg = (args, o) => exec('ffmpeg', ['-hide_banner', '-nostdin', '-y', ...args.flatMap((a) => (a === '-i' ? [...LOCAL, a] : [a]))], o);

export async function probe(file) {
  const { out } = await exec('ffprobe', ['-v', 'error', ...LOCAL, '-print_format', 'json', '-show_format', '-show_streams', file]);
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const cover = j.streams.some((s) => s.disposition?.attached_pic);
  const a = j.streams.find((s) => s.codec_type === 'audio');
  const still = v && !a && /image2|_pipe|^gif$/.test(j.format.format_name);
  if (!v && !a) throw new Error('This file has no picture or sound that can be used.');
  const rot = Math.abs(Number(v?.side_data_list?.find((d) => d.rotation != null)?.rotation || 0)) % 180 === 90;
  return {
    kind: still ? 'image' : v ? 'video' : 'audio', hasAudio: !!a, cover,
    duration: still ? null : Number(j.format.duration) || null,
    width: v ? (rot ? v.height : v.width) : null, height: v ? (rot ? v.width : v.height) : null,
  };
}
export async function thumbnail(file, info, out) {
  if (info.kind === 'audio' && !info.cover) return false;
  const at = info.kind === 'video' ? ['-ss', String(Math.min(2, (info.duration || 0) / 4))] : [];
  await ffmpeg([...at, '-i', file, '-an', '-frames:v', '1', '-vf', "scale='min(720,iw)':-2", '-q:v', '4', out]);
  return fs.existsSync(out);
}

/** Loudness over time, for drawing a waveform: one byte per step. */
export async function peaks(file, perSecond = 20, { signal } = {}) {
  const rate = 4000, step = rate / perSecond, out = [];
  let top = 0, n = 0;
  await exec('ffmpeg', ['-v', 'error', '-nostdin', ...LOCAL, '-i', file, '-vn', '-ac', '1', '-ar', String(rate), '-f', 'u8', 'pipe:1'], { signal, onOut: (d) => {
    for (const b of d) { const v = Math.abs(b - 128); if (v > top) top = v; if (++n === step) { out.push(top * 2 > 255 ? 255 : top * 2); top = 0; n = 0; } }
  } });
  return Uint8Array.from(out);
}
/** A small copy any browser window can play, for formats it cannot. */
export async function proxy(file, out, { signal } = {}) {
  await ffmpeg(['-i', file, '-map', '0:v:0?', '-map', '0:a:0?', '-vf', "scale=-2:'min(720,ih)',format=yuv420p", '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '26', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-f', 'mp4', out], { signal });
}

/** Split at natural pauses into pieces between min and max seconds. */
export async function suggestClips(file, duration, { min = 20, max = 60 } = {}) {
  const { err } = await exec('ffmpeg', ['-hide_banner', '-nostdin', ...LOCAL, '-i', file, '-vn', '-af', 'silencedetect=noise=-32dB:d=0.45', '-f', 'null', '-'], { keep: 'all' });
  const pauses = [];
  let s = null;
  for (const m of err.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    if (m[1] === 'start') s = Number(m[2]);
    else if (s != null) { pauses.push((s + Number(m[2])) / 2); s = null; }
  }
  return planClips(pauses, duration, min, max);
}
export function planClips(pauses, duration, min, max) {
  const out = [];
  let start = 0;
  while (duration - start >= min) {
    const options = pauses.filter((p) => p >= start + min && p <= start + max);
    const end = options.length ? options.at(-1) : Math.min(duration, start + max);
    out.push({ start: +start.toFixed(2), end: +end.toFixed(2), natural: options.length > 0 || end === duration });
    start = end;
  }
  return out;
}

export const SIZES = { '9:16': [1080, 1920], '4:5': [1080, 1350], '1:1': [1080, 1080], '16:9': [1920, 1080] };
export const DEFAULTS = {
  aspect: '9:16', fit: 'blur', background: '#14211b', accent: '#ff5a36', output: 'media',
  captions: true, captionStyle: 'outline', captionPos: 'bottom', captionColor: '#ffffff', captionSize: 1,
  headline: '', headlinePos: 'top', headlineColor: '#ffffff', progress: false, logo: false, logoPos: 'tr', loudness: true,
};
const pick = (v, list, d) => (list.includes(v) ? v : d);
const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
export function cleanTemplate(c = {}) {
  const d = DEFAULTS;
  return {
    aspect: pick(c.aspect, ['original', ...Object.keys(SIZES)], d.aspect), fit: pick(c.fit, ['blur', 'crop', 'pad'], d.fit),
    background: hex(c.background, d.background), accent: hex(c.accent, d.accent), output: pick(c.output, ['media', 'audio'], d.output),
    captions: c.captions !== false, captionStyle: pick(c.captionStyle, ['outline', 'box', 'pop'], d.captionStyle), captionPos: pick(c.captionPos, ['bottom', 'middle', 'top'], d.captionPos),
    captionColor: hex(c.captionColor, d.captionColor), captionSize: Math.min(2, Math.max(0.5, Number(c.captionSize) || 1)),
    headline: String(c.headline || '').slice(0, 200), headlinePos: pick(c.headlinePos, ['top', 'bottom'], d.headlinePos), headlineColor: hex(c.headlineColor, d.headlineColor),
    progress: !!c.progress, logo: !!c.logo, logoPos: pick(c.logoPos, ['tl', 'tr', 'bl', 'br'], d.logoPos), loudness: c.loudness !== false,
  };
}
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/**
 * Render one post. Returns the path of a new file; the caller deletes it.
 * src: {file, kind, width, height, duration, hasAudio, start, end, captions, cover, logo, headline}
 */
export async function render(src, cfg, preview, { onProgress, signal, font } = {}) {
  const dir = path.join(TMP, `r-${id()}`);
  fs.mkdirSync(dir);
  try {
    const start = src.start || 0, end = src.end || src.duration || 0, len = Math.max(0, end - start);
    const trim = src.kind === 'image' ? [] : [...(start ? ['-ss', String(start)] : []), ...(len ? ['-t', String(preview ? Math.min(preview, len) : len)] : [])];
    const done = (name) => { const f = path.join(TMP, `${id()}${path.extname(name)}`); fs.renameSync(path.join(dir, name), f); return f; };
    const run = (args) => ffmpeg(onProgress ? ['-progress', 'pipe:1', '-nostats', ...args] : args, { cwd: dir, signal, onOut: onProgress && ((d) => { const m = /out_time_us=(\d+)/.exec(String(d)); if (m && len) onProgress(Math.min(1, m[1] / 1e6 / len)); }) });
    const af = cfg.loudness ? ['-af', 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000'] : [];
    if (cfg.output === 'audio' && src.kind !== 'image') {
      if (src.kind === 'video' && !src.hasAudio) throw new Error('This video has no sound to export.');
      await run([...trim, '-i', src.file, '-vn', ...af, '-c:a', 'libmp3lame', '-b:a', '160k', 'out.mp3']);
      return done('out.mp3');
    }
    let [w, h] = SIZES[cfg.aspect] || [];
    if (!w) {
      if (src.kind === 'audio') [w, h] = SIZES['1:1'];
      else { const k = Math.min(1, 1920 / Math.max(src.width, src.height)); w = even(src.width * k); h = even(src.height * k); }
    }
    const inputs = [...trim, '-i', src.file];
    let n = 1;
    const g = [];
    if (src.kind === 'audio') {
      g.push(`color=c=${cfg.background}:s=${w}x${h}:r=30[base]`);
      g.push(`[0:a]aformat=channel_layouts=mono,showwaves=s=${even(w * 0.84)}x${even(h * 0.16)}:mode=cline:rate=30:colors=${cfg.accent}:scale=sqrt[wave]`);
      let cur = 'base';
      if (src.cover) {
        inputs.push('-loop', '1', '-i', src.cover);
        const c = even(Math.min(w, h) * 0.46);
        g.push(`[${n++}:v]scale=${c}:${c}:force_original_aspect_ratio=increase,crop=${c}:${c},setsar=1[art]`, `[base][art]overlay=(W-w)/2:H*0.40-h/2:shortest=0[b1]`);
        cur = 'b1';
      }
      g.push(`[${cur}][wave]overlay=(W-w)/2:${src.cover ? 'H*0.69' : 'H*0.44'}-h/2:shortest=1[v0]`);
    } else {
      const s = `scale=${w}:${h}:force_original_aspect_ratio`;
      if (cfg.aspect === 'original') g.push(`[0:v]scale=${w}:${h},setsar=1[v0]`);
      else if (cfg.fit === 'crop') g.push(`[0:v]${s}=increase,crop=${w}:${h},setsar=1[v0]`);
      else if (cfg.fit === 'pad') g.push(`[0:v]${s}=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=${cfg.background},setsar=1[v0]`);
      else g.push('[0:v]split[a][b]', `[a]${s}=increase,crop=${w}:${h},scale=iw/4:ih/4,boxblur=10:2,scale=${w}:${h},eq=brightness=-0.08,setsar=1[bg]`, `[b]${s}=decrease,setsar=1[fg]`, '[bg][fg]overlay=(W-w)/2:(H-h)/2[v0]');
    }
    let cur = 'v0';
    const next = (f) => { const o = `x${g.length}`; g.push(`[${cur}]${f}[${o}]`); cur = o; };
    const caps = cfg.captions && src.captions?.length && src.kind !== 'image' ? cut(src.captions, start, end || Infinity) : [];
    if (caps.length || src.headline) {
      fs.writeFileSync(path.join(dir, 't.ass'), buildAss({ w, h, captions: caps, headline: src.headline, duration: len, cfg }));
      if (font) fs.copyFileSync(font, path.join(dir, 'caption-font.otf'));
      next(font ? 'ass=t.ass:fontsdir=.' : 'ass=t.ass');
    }
    if (cfg.progress && len) {
      const bar = Math.max(8, even(h * 0.008));
      g.push(`color=c=${cfg.accent}:s=${w}x${bar}:r=30[bar]`, `[${cur}][bar]overlay=x='-W+W*t/${len}':y=H-h:shortest=1[p]`);
      cur = 'p';
    }
    if (cfg.logo && src.logo) {
      inputs.push('-i', src.logo);
      const m = Math.round(w * 0.045);
      g.push(`[${n++}:v]scale=${even(w * 0.15)}:-2[lg]`, `[${cur}][lg]overlay=x=${cfg.logoPos[1] === 'l' ? m : `W-w-${m}`}:y=${cfg.logoPos[0] === 't' ? m : `H-h-${m}`}[lo]`);
      cur = 'lo';
    }
    if (src.kind === 'image') {
      await run([...inputs, '-filter_complex', g.join(';'), '-map', `[${cur}]`, '-frames:v', '1', '-q:v', '2', 'out.jpg']);
      return done('out.jpg');
    }
    next('format=yuv420p');
    await run([...inputs, '-filter_complex', g.join(';'), '-map', `[${cur}]`, '-map', '0:a?', ...(src.kind === 'audio' || src.hasAudio ? af : []),
      '-r', '30', '-c:v', 'libx264', '-preset', preview ? 'ultrafast' : 'veryfast', '-crf', preview ? '28' : '20', '-c:a', 'aac', '-b:a', '160k', '-shortest', '-movflags', '+faststart', 'out.mp4']);
    return done('out.mp4');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
