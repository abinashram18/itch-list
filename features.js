// Pure rules behind search, patterns, export and the fix tracker.
import { groups, keyOf, lastDays } from './insights.js';

const DAY_MS = 86400000;
const TRIAL_DAYS = 14;
const AGENT_COUNT = 4;
const AGENT_MINUTES = 30;
const PARTS = [['Morning', 5, 12], ['Afternoon', 12, 17], ['Evening', 17, 21], ['Night', 21, 5]];

const sum = (notes) => notes.reduce((total, n) => total + n.minutes, 0);

export function search(notes, words, tag) {
  const wanted = keyOf(words);
  return notes.filter((n) => !n.deleted && (!tag || n.tag === tag) && keyOf(n.text).includes(wanted));
}

export function timeOfDay(notes) {
  const live = notes.filter((n) => !n.deleted);
  return PARTS.map(([name, from, to]) => {
    const inPart = (hour) => (from < to ? hour >= from && hour < to : hour >= from || hour < to);
    return { name, minutes: sum(live.filter((n) => inPart(new Date(n.created_at).getHours()))) };
  });
}

export function streak(notes, now) {
  const days = new Set(notes.filter((n) => !n.deleted).map((n) => new Date(n.created_at).toDateString()));
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (!days.has(day.toDateString())) day.setDate(day.getDate() - 1);
  let count = 0;
  while (days.has(day.toDateString())) {
    count += 1;
    day.setDate(day.getDate() - 1);
  }
  return count;
}

export const money = (minutes, hourlyRate) => Math.round((minutes / 60) * hourlyRate);

// A leading =, +, - or @ would run as a formula when the file is opened in a spreadsheet.
const cell = (value) => `"${String(value).replace(/^[=+\-@]/, "'$&").replace(/"/g, '""')}"`;

export function toCsv(notes) {
  const rows = notes.filter((n) => !n.deleted)
    .map((n) => [n.created_at, cell(n.text), n.minutes, cell(n.tag ?? '')].join(','));
  return ['created_at,text,minutes,tag', ...rows].join('\r\n');
}

export function agentCandidates(notes, now, aliases = {}) {
  return groups(lastDays(notes, now, 0, TRIAL_DAYS), aliases)
    .filter((g) => g.count >= AGENT_COUNT && g.minutes >= AGENT_MINUTES);
}

const ofItch = (notes, itch, aliases) => notes.filter(
  (n) => !n.deleted && keyOf(aliases[keyOf(n.text)] ?? n.text) === keyOf(itch),
);

// Minutes the itch cost in the 7 days before `now`.
export function baseline(notes, itch, now, aliases = {}) {
  const from = now.getTime() - 7 * DAY_MS;
  return sum(ofItch(notes, itch, aliases).filter((n) => {
    const time = Date.parse(n.created_at);
    return time >= from && time <= now.getTime();
  }));
}

export function fixStatus(fix, notes, now, aliases = {}) {
  const start = Date.parse(fix.started_at);
  const days = Math.floor((now.getTime() - start) / DAY_MS);
  const since = sum(ofItch(notes, fix.itch, aliases).filter((n) => Date.parse(n.created_at) > start));
  const weekly = Math.round(since / Math.max(days / 7, 1));
  return { days, weekly, due: days >= TRIAL_DAYS, halved: weekly <= fix.baseline_minutes / 2 };
}
