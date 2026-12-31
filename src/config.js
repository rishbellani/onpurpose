import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';

const env = process.env;
export const ROOT = path.resolve(import.meta.dirname, '..');
export const DATA = path.resolve(env.DATA_DIR || path.join(ROOT, 'data'));
export const MEDIA = path.join(DATA, 'media');
export const TMP = path.join(DATA, 'tmp');
for (const d of [DATA, MEDIA, TMP]) fs.mkdirSync(d, { recursive: true });

// The key encrypts platform tokens and signs media links. It is generated once
// and kept beside the database if APP_SECRET is not set.
function loadSecret() {
  if (env.APP_SECRET) return env.APP_SECRET;
  const file = path.join(DATA, 'secret.key');
  if (!fs.existsSync(file)) fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(file, 'utf8').trim();
}

export const config = {
  port: Number(env.PORT || 3000),
  publicUrl: (env.PUBLIC_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/$/, ''),
  secret: loadSecret(),
  maxUpload: Number(env.MAX_UPLOAD_MB || 4096) * 1024 * 1024,
  syncMinutes: Number(env.SYNC_MINUTES || 10),
  renderJobs: Number(env.RENDER_JOBS || 1),
  allowPrivateNet: env.ALLOW_PRIVATE_NET === '1',
  whisperUrl: env.WHISPER_URL || '',
  whisperKey: env.WHISPER_API_KEY || '',
  whisperModel: env.WHISPER_MODEL || 'whisper-1',
  linkedinVersion: env.LINKEDIN_VERSION || '202606',
  metaVersion: env.META_GRAPH_VERSION || 'v21.0',
};
export const isHttps = config.publicUrl.startsWith('https://');
