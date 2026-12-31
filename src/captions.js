// Captions are stored as [{s, e, t}] with times in seconds.
import fs from 'node:fs';
import { FormData } from 'undici';
import { config } from './config.js';
import { raw, readJson } from './net.js';
import { ffmpeg } from './media.js';

const secs = (t) => t.replace(',', '.').split(':').reduce((a, b) => a * 60 + Number(b), 0);
const pad = (n, w = 2) => String(n).padStart(w, '0');

export function parseSubs(text) {
  const out = [];
  for (const block of text.replace(/\r/g, '').split(/\n{2,}/)) {
    const lines = block.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const m = lines[i].match(/([\d:]+[.,]?\d*)\s*-->\s*([\d:]+[.,]?\d*)/);
    const t = lines.slice(i + 1).join(' ').replace(/<[^>]+>/g, '').trim();
    if (m && t) out.push({ s: secs(m[1]), e: secs(m[2]), t });
  }
  return clean(out);
}
export const clean = (list) => (Array.isArray(list) ? list : [])
  .map((c) => ({ s: Math.max(0, Number(c.s)), e: Number(c.e), t: String(c.t ?? '').slice(0, 500).trim() }))
  .filter((c) => c.t && c.e > c.s).sort((a, b) => a.s - b.s).slice(0, 20000);

export function toSrt(list) {
  const f = (x) => { const ms = Math.round(x * 1000); return `${pad(Math.floor(ms / 3.6e6))}:${pad(Math.floor(ms / 6e4) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`; };
  return list.map((c, i) => `${i + 1}\n${f(c.s)} --> ${f(c.e)}\n${c.t}\n`).join('\n');
}
export const cut = (list, start, end) => list.filter((c) => c.e > start && c.s < end)
  .map((c) => ({ s: Math.max(0, c.s - start), e: Math.min(end, c.e) - start, t: c.t }));

/** Break long lines into short on-screen phrases, sharing the time by length. */
export function phrases(list, maxWords) {
  return list.flatMap((c) => {
    const words = c.t.split(/\s+/);
    const n = Math.ceil(words.length / maxWords);
    const step = (c.e - c.s) / words.length;
    return Array.from({ length: n }, (_, i) => {
      const part = words.slice(i * maxWords, (i + 1) * maxWords);
      const s = c.s + i * maxWords * step;
      return { s, e: s + part.length * step, t: part.join(' ') };
    });
  });
}

const assTime = (x) => { const cs = Math.round(x * 100); return `${Math.floor(cs / 360000)}:${pad(Math.floor(cs / 6000) % 60)}:${pad(Math.floor(cs / 100) % 60)}.${pad(cs % 100)}`; };
const assText = (t) => t.replace(/\\/g, '\u29f5').replace(/[{}]/g, (c) => (c === '{' ? '(' : ')')).replace(/\s*\n\s*/g, '\\N');
const assColor = (hex, alpha = '00') => `&H${alpha}${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();

/** One subtitle file carries both the headline and the captions. */
export function buildAss({ w, h, captions, headline, duration, cfg }) {
  const base = Math.min(w, h);
  const size = Math.round(base * 0.062 * (cfg.captionSize || 1));
  const margin = Math.round(w * 0.07);
  const style = cfg.captionStyle;
  const ink = assColor(cfg.captionColor), accent = assColor(cfg.accent);
  const box = style === 'box';
  const align = { bottom: 2, middle: 5, top: 8 }[cfg.captionPos];
  const st = (name, sz, color, back, border, al, mv) => `Style: ${name},Inter,${sz},${color},${color},${back},${back},-1,0,0,0,100,100,0,0,${border},${border === 3 ? Math.round(sz * 0.28) : Math.max(2, Math.round(sz * 0.09))},0,${al},${margin},${margin},${mv},1`;
  const ev = [];
  if (headline) ev.push(`Dialogue: 1,${assTime(0)},${assTime(duration || 36000)},Head,,0,0,0,,${assText(headline)}`);
  for (const c of phrases(captions || [], style === 'pop' ? 3 : 7)) {
    ev.push(`Dialogue: 0,${assTime(c.s)},${assTime(c.e)},Cap,,0,0,0,,${style === 'pop' ? assText(c.t).toUpperCase().replace(/\\N/gi, '\\N') : assText(c.t)}`);
  }
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${st('Cap', style === 'pop' ? Math.round(size * 1.25) : size, style === 'pop' ? accent : ink, assColor('#101010', box ? '30' : '00'), box ? 3 : 1, align, Math.round(h * 0.14))}
${st('Head', Math.round(base * 0.066), assColor(cfg.headlineColor), assColor(cfg.accent), 3, cfg.headlinePos === 'bottom' ? 2 : 8, Math.round(h * 0.07))}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${ev.join('\n')}
`;
}

/** Any server with the /v1/audio/transcriptions route works, including a self-hosted Whisper. */
export async function transcribe(file, tmp) {
  if (!config.whisperUrl) throw new Error('Automatic captions need a Whisper server (WHISPER_URL). You can still upload an SRT or VTT file.');
  const mp3 = `${tmp}.mp3`;
  try {
    await ffmpeg(['-i', file, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '48k', mp3]);
    const body = new FormData();
    body.set('file', await fs.openAsBlob(mp3, { type: 'audio/mpeg' }), 'audio.mp3');
    body.set('model', config.whisperModel);
    body.set('response_format', 'verbose_json');
    const res = await raw(config.whisperUrl, { method: 'POST', body, headers: config.whisperKey ? { authorization: `Bearer ${config.whisperKey}` } : {}, timeout: 60 * 60000 });
    const j = await readJson(res, 'Transcription');
    return clean((j.segments || []).map((x) => ({ s: x.start, e: x.end, t: x.text })));
  } finally { fs.rmSync(mp3, { force: true }); }
}
