// BİZ 2+2 — occurrence data model. The V1 "done" booleans remain canonical.
// Metadata is namespaced in the same map to preserve the deployed V1 Firestore rules.
export const META_KEY = '_biz22_v11';
export const RECORD_PREFIX = 'occ:';
export const PEOPLE = ['Kişi1', 'Kişi2', 'Ortak'];
export const OWNERS = ['Belirlenecek', 'Kişi1', 'Kişi2', 'Ortak', 'Dönüşümlü'];
export const todayKey = (date = new Date()) =>
  [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
export function parseDay(value) { return new Date(value + 'T12:00:00'); }
export const validDay = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(parseDay(value).getTime()) && todayKey(parseDay(value)) === value;
export function shiftDay(value, days) {
  const date = parseDay(value); date.setDate(date.getDate() + days); return todayKey(date);
}
export function weekStart(value) {
  const d = parseDay(value); return shiftDay(value, -((d.getDay() + 6) % 7));
}
export const monthStart = value => value.slice(0, 7) + '-01';
export function monthEnd(value) {
  const d = parseDay(value); return todayKey(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12));
}
export function dateRange(start, end) {
  if (!validDay(start) || !validDay(end) || start > end) return [];
  const result = [];
  for (let day = start; day <= end && result.length < 366; day = shiftDay(day, 1)) result.push(day);
  return result;
}
export function migrateState(state, date = todayKey()) {
  if (!state.done || typeof state.done !== 'object' || Array.isArray(state.done)) state.done = {};
  if (!validDay(state.done[META_KEY]?.trackingFrom)) state.done[META_KEY] = { trackingFrom: date, schema: 1 };
  return state;
}
export function trackingStart(state, fallback = todayKey()) {
  return validDay(state.done?.[META_KEY]?.trackingFrom) ? state.done[META_KEY].trackingFrom : fallback;
}
export const instanceKey = (id, date) => id + '@' + date;
export const recordKey = (id, date) => RECORD_PREFIX + instanceKey(id, date);
export function splitKey(key) {
  const pos = key.lastIndexOf('@');
  if (pos <= 0) return null;
  const date = key.slice(pos + 1);
  return validDay(date) ? [key.slice(0, pos), date] : null;
}
export function scheduledOn(task, day) {
  if (!task?.active || !validDay(day) || (validDay(task.scheduleFrom) && day < task.scheduleFrom)) return false;
  const d = parseDay(day);
  switch (task.frequency) {
    case 'Günlük': return true;
    case 'Haftalık': return d.getDay() === Number(task.day);
    case 'Haftada 2': return [Number(task.day), Number(task.day2)].includes(d.getDay());
    case 'Aylık': return d.getDate() === Math.min(Math.max(1, Number(task.monthDay) || 1), new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate());
    case 'Tek sefer': case 'İhtiyaç halinde': return task.date === day;
    default: return false;
  }
}
const knownOwner = value => OWNERS.includes(value) ? value : 'Belirlenecek';
const numberMinutes = val => val === null || val === '' || val === undefined ? null : Number.isFinite(Number(val)) && Number(val) >= 0 && Number(val) <= 1440 ? Number(val) : null;
export function occurrence(state, id, date) {
  if (!validDay(date)) return null;
  const task = state.tasks.find(t => t.id === id);
  const raw = state.done?.[recordKey(id, date)];
  const rec = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : null;
  const done = state.done?.[instanceKey(id, date)] === true;
  if (!task && !rec && !done) return null;
  const owner = knownOwner(rec?.owner ?? task?.owner);
  return {
    id, key: instanceKey(id, date), scheduledDate: date,
    dueDate: validDay(rec?.dueDate) ? rec.dueDate : date,
    title: String(rec?.title ?? task?.title ?? 'Eski sorumluluk'),
    category: String(rec?.category ?? task?.category ?? 'Diğer'),
    frequency: String(rec?.frequency ?? task?.frequency ?? ''),
    owner, plannedBy: knownOwner(rec?.plannedBy ?? owner),
    plannedMinutes: numberMinutes(rec?.plannedMinutes ?? task?.minutes) ?? 0,
    done, recorded: Boolean(rec), legacy: done && (!rec || !PEOPLE.includes(rec.completedBy) || !validDay(rec.completedDate)),
    completedBy: done && PEOPLE.includes(rec?.completedBy) ? rec.completedBy : null,
    completedDate: done && validDay(rec?.completedDate) ? rec.completedDate : null,
    recordedAt: done && typeof rec?.recordedAt === 'string' ? rec.recordedAt : null,
    actualMinutes: done ? numberMinutes(rec?.actualMinutes) : null,
  };
}
export function recordedOccurrences(state) {
  const keys = new Set();
  for (const [key, value] of Object.entries(state.done ?? {})) {
    if (key.startsWith(RECORD_PREFIX) && value && typeof value === 'object') keys.add(key.slice(RECORD_PREFIX.length));
    else if (value === true && splitKey(key)) keys.add(key);
  }
  return [...keys].map(key => {
    const parts = splitKey(key); return parts ? occurrence(state, ...parts) : null;
  }).filter(Boolean);
}
export function occurrencesForDate(state, date, records = recordedOccurrences(state)) {
  const found = new Map();
  for (const task of state.tasks) {
    if (scheduledOn(task, date)) {
      const o = occurrence(state, task.id, date);
      if (o.dueDate === date) found.set(o.key, o);
    }
  }
  for (const o of records) {
    if (o.dueDate === date) found.set(o.key, o);
  }
  return [...found.values()].sort((a,b) => Number(a.done) - Number(b.done) || a.title.localeCompare(b.title, 'tr') || a.scheduledDate.localeCompare(b.scheduledDate));
}
export function periodOccurrences(state, start, end) {
  const records = recordedOccurrences(state), byDay = new Map();
  for (const o of records) {
    if (o.dueDate >= start && o.dueDate <= end) {
      if (!byDay.has(o.dueDate)) byDay.set(o.dueDate, []);
      byDay.get(o.dueDate).push(o);
    }
  }
  return dateRange(start, end).flatMap(date => occurrencesForDate(state, date, byDay.get(date) || []));
}
export function applyOccurrence(state, id, date, changes, today = todayKey()) {
  const o = occurrence(state, id, date);
  if (!o || !validDay(date)) throw Error('Görev bulunamadı.');
  if (!o.recorded && !o.done && !scheduledOn(state.tasks.find(t=>t.id===id), date)) throw Error('Bu tarihte planlanmış görev yok.');
  const plannedBy = changes.plannedBy ?? o.plannedBy;
  const dueDate = changes.dueDate ?? o.dueDate;
  if (!OWNERS.includes(plannedBy) || !validDay(dueDate)) throw Error('Geçerli bir plan ve kişi seçin.');
  if (changes.action !== 'undo' && o.done && dueDate !== o.dueDate) throw Error('Tamamlanmış görevi ertelemek için önce tamamlamasını geri alın.');
  const rec = {title:o.title, category:o.category, frequency:o.frequency, owner:o.owner,
    plannedBy, plannedMinutes:o.plannedMinutes, dueDate,
    completedBy:o.completedBy, completedDate:o.completedDate, recordedAt:o.recordedAt, actualMinutes:o.actualMinutes};
  if (changes.action === 'complete') {
    if (!PEOPLE.includes(changes.completedBy)) throw Error('Tamamlayan kişiyi seçin.');
    if (!validDay(changes.completedDate) || changes.completedDate > today) throw Error('Tamamlanma tarihi bugün veya geçmiş bir tarih olmalı.');
    const actual = numberMinutes(changes.actualMinutes);
    if (changes.actualMinutes !== '' && changes.actualMinutes != null && actual === null) throw Error('Gerçek süre 0–1440 dakika arasında olmalı.');
    rec.completedBy = changes.completedBy; rec.completedDate = changes.completedDate;
    rec.recordedAt = changes.recordedAt || new Date().toISOString(); rec.actualMinutes = actual;
    state.done[instanceKey(id, date)] = true;
  } else if (changes.action === 'undo') {
    delete state.done[instanceKey(id, date)];
    rec.completedBy = null; rec.completedDate = null; rec.recordedAt = null; rec.actualMinutes = null;
  } else if (changes.action !== 'plan') throw Error('Bilinmeyen işlem.');
  state.done[recordKey(id, date)] = rec;
  return occurrence(state, id, date);
}
export function overdueOccurrences(state, today = todayKey(), lookbackDays = 90) {
  const start = trackingStart(state, today), windowStart = shiftDay(today, -lookbackDays);
  const generateFrom = start > windowStart ? start : windowStart;
  const candidates = new Map();
  for (const o of periodOccurrences(state, generateFrom, shiftDay(today, -1))) {
    if (!o.done) candidates.set(o.key, o);
  }
  // Explicitly edited instances remain visible even if older than the lookback window.
  for (const o of recordedOccurrences(state)) {
    if (!o.done && o.dueDate < today) candidates.set(o.key, o);
  }
  return [...candidates.values()].sort((a,b) => a.dueDate.localeCompare(b.dueDate) || a.title.localeCompare(b.title,'tr'));
}
export function completionHistory(state) {
  return recordedOccurrences(state).filter(o => o.done)
    .sort((a,b) => (b.completedDate || b.scheduledDate).localeCompare(a.completedDate || a.scheduledDate) || (b.recordedAt || '').localeCompare(a.recordedAt || ''));
}
export function summarizeLoad(state, start, end) {
  const blank = () => ({Kişi1:0,Kişi2:0,Ortak:0,Dönüşümlü:0,Belirlenecek:0});
  const planned = blank(), actual = blank();
  let unknownMinutes = 0, unknownPerson = 0, legacyOutside = 0, completedCount = 0;
  for (const o of periodOccurrences(state, start, end)) planned[o.plannedBy] += o.plannedMinutes;
  for (const o of completionHistory(state)) {
    if (!o.completedDate) {
      if (o.scheduledDate >= start && o.scheduledDate <= end) legacyOutside++;
      continue;
    }
    if (o.completedDate < start || o.completedDate > end) continue;
    completedCount++;
    if (!o.completedBy) unknownPerson++;
    if (o.actualMinutes === null) unknownMinutes++;
    if (o.completedBy && o.actualMinutes !== null) actual[o.completedBy] += o.actualMinutes;
  }
  return {planned, actual, unknownMinutes, unknownPerson, legacyOutside, completedCount};
}
// Prevent retroactive schedule generation for newly activated or rescheduled templates.
export function prepareTaskEdit(previous, next, today = todayKey()) {
  const keys = ['frequency','day','day2','monthDay','date'];
  const changed = !previous?.active || keys.some(key => String(previous[key] ?? '') !== String(next[key] ?? ''));
  if (next.active && changed) {
    // A one-time task can intentionally be planned back in time.
    next.scheduleFrom = ['Tek sefer','İhtiyaç halinde'].includes(next.frequency) && validDay(next.date) && next.date < today ? next.date : today;
  }
  return next;
}
