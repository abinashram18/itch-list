// Pure rules of the app: no page, storage or network access here.
const MAX_TEXT = 500;
const MAX_MINUTES = 600;
const BATCH = 50;
const WEEK_DAYS = 7;
const SCRIPT_URL = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;

export const isScriptUrl = (url) => SCRIPT_URL.test(url);

export function newNote(text, minutes, id, now) {
  const clean = text.trim();
  if (!clean || clean.length > MAX_TEXT) throw new Error(`Write 1 to ${MAX_TEXT} characters.`);
  const count = Number(minutes);
  if (String(minutes).trim() === '' || !Number.isInteger(count) || count < 0 || count > MAX_MINUTES) {
    throw new Error(`Minutes must be a whole number from 0 to ${MAX_MINUTES}.`);
  }
  return { id, created_at: now.toISOString(), text: clean, minutes: count, status: 'queued', deleted: false };
}

export function totals(notes, now) {
  const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (WEEK_DAYS - 1));
  const sum = (list) => ({ count: list.length, minutes: list.reduce((total, n) => total + n.minutes, 0) });
  const live = notes.filter((n) => !n.deleted);
  return {
    today: sum(live.filter((n) => new Date(n.created_at).toDateString() === now.toDateString())),
    week: sum(live.filter((n) => new Date(n.created_at) >= weekStart)),
  };
}

async function ask(send, request) {
  const answer = await send(request);
  if (!answer.ok && answer.error !== 'not found') throw new Error(answer.error);
  return answer;
}

async function sendQueued(store, send) {
  const queued = store.get().filter((n) => n.status === 'queued' && !n.deleted);
  for (let at = 0; at < queued.length; at += BATCH) {
    const batch = queued.slice(at, at + BATCH)
      .map(({ id, created_at, text, minutes }) => ({ id, created_at, text, minutes }));
    const { saved, rejected } = await ask(send, { action: 'save', notes: batch });
    const errors = new Map(rejected.map((r) => [r.id, r.error]));
    store.update((notes) => notes.map((n) => {
      if (saved.includes(n.id)) return { ...n, status: 'saved' };
      return errors.has(n.id) ? { ...n, status: 'rejected', error: errors.get(n.id) } : n;
    }));
  }
}

async function sendDeletes(store, send) {
  for (const { id } of store.get().filter((n) => n.deleted)) {
    await ask(send, { action: 'delete', id }); // 'not found' means it never reached the Sheet
    store.update((notes) => notes.filter((n) => n.id !== id));
  }
}

// What the Sheet holds wins for saved notes; unsent and rejected ones stay.
function merge(local, remote) {
  const kept = local.filter((n) => n.deleted || n.status !== 'saved');
  const keptIds = new Set(kept.map((n) => n.id));
  const fromSheet = remote.filter((r) => !keptIds.has(r.id)).map((r) => ({
    id: String(r.id), created_at: String(r.created_at), text: String(r.text),
    minutes: Number(r.minutes) || 0, status: 'saved', deleted: false,
  }));
  return [...kept, ...fromSheet].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// store: { get(), update(change) }. Changes apply to the latest notes, so typing during a sync is safe.
export async function sync(store, send) {
  await sendQueued(store, send);
  await sendDeletes(store, send);
  const { notes } = await ask(send, { action: 'list' });
  store.update((local) => merge(local, notes));
}
