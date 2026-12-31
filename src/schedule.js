// Weekly slots are written in the workspace's own time zone: {day: 0-6, time: 'HH:MM'}.
const fmt = new Map();
function parts(ms, tz) {
  if (!fmt.has(tz)) fmt.set(tz, new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  return Object.fromEntries(fmt.get(tz).formatToParts(ms).map((p) => [p.type, Number(p.value)]));
}
const offset = (ms, tz) => { const p = parts(ms, tz); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000; };
export function validTz(tz) { if (typeof tz !== 'string' || !tz) return false; try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } }
export function toUtc(y, m, d, hh, mm, tz) {
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  const first = wall - offset(wall, tz);
  return wall - offset(first, tz);
}
/** The next free slots after `from`, skipping times in `taken`. */
export function nextSlots(slots, tz, from, count, taken = new Set()) {
  const out = [];
  if (!slots.length || count < 1) return out;
  const p = parts(from, tz);
  for (let i = 0; i < 3660 && out.length < count; i++) {
    const day = new Date(Date.UTC(p.year, p.month - 1, p.day + i));
    const today = slots.filter((s) => s.day === day.getUTCDay())
      .map((s) => toUtc(day.getUTCFullYear(), day.getUTCMonth() + 1, day.getUTCDate(), ...s.time.split(':').map(Number), tz)).sort((a, b) => a - b);
    for (const t of today) if (t > from && !taken.has(t) && !out.includes(t) && out.length < count) out.push(t);
  }
  return out;
}
