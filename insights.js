// Pure summaries of the notes: no page, storage or network access here.
const WEEK_DAYS = 7;
const SUGGESTIONS = 3;

export const keyOf = (text) => text.trim().replace(/\s+/g, ' ').toLowerCase();
const dayStart = (now, ago) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - ago);

// Notes from `days` days, ending `skip` days before today.
export function lastDays(notes, now, skip, days) {
  const from = dayStart(now, skip + days - 1);
  const to = dayStart(now, skip - 1);
  return notes.filter((n) => !n.deleted && new Date(n.created_at) >= from && new Date(n.created_at) < to);
}

// Repeats of the same words. Text and usual minutes come from the newest note.
export function groups(notes, aliases = {}) {
  const found = new Map();
  const live = notes.filter((n) => !n.deleted).sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const n of live) {
    const alias = aliases[keyOf(n.text)];
    const key = keyOf(alias ?? n.text);
    const group = found.get(key) ?? { key, text: (alias ?? n.text).trim(), count: 0, minutes: 0, usual: n.minutes };
    found.set(key, { ...group, count: group.count + 1, minutes: group.minutes + n.minutes });
  }
  return [...found.values()].sort((a, b) => b.minutes - a.minutes);
}

export function suggest(notes, typed) {
  const wanted = keyOf(typed);
  if (!wanted) return [];
  return groups(notes)
    .filter((g) => g.key.includes(wanted) && g.key !== wanted)
    .sort((a, b) => b.count - a.count)
    .slice(0, SUGGESTIONS);
}

export function daily(notes, now) {
  return Array.from({ length: WEEK_DAYS }, (_, i) => {
    const skip = WEEK_DAYS - 1 - i;
    const minutes = lastDays(notes, now, skip, 1).reduce((total, n) => total + n.minutes, 0);
    return { date: dayStart(now, skip), minutes };
  });
}
