import { isScriptUrl, newNote, sync, totals } from './logic.js';

const NOTES_KEY = 'itch.notes';
const SETTINGS_KEY = 'itch.settings';
const SHOWN = 30;
const TIMEOUT_MS = 20000;
const $ = (id) => document.getElementById(id);
let syncing = false;
let again = false;

function read(key, fallback) {
  const raw = localStorage.getItem(key);
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw);
  } catch (err) {
    localStorage.setItem(`${key}.damaged`, raw); // keep a copy before anything overwrites it
    say(`Stored data was unreadable and has been set aside: ${err.message}`);
    return fallback;
  }
}

const store = {
  get: () => read(NOTES_KEY, []),
  update(change) {
    localStorage.setItem(NOTES_KEY, JSON.stringify(change(this.get())));
    render();
  },
};

function say(message) {
  $('status').textContent = message;
}

async function send(request) {
  const { url, token } = read(SETTINGS_KEY, {});
  // A string body goes as text/plain, which Apps Script accepts without a preflight request.
  const response = await fetch(url, {
    method: 'POST',
    body: JSON.stringify({ ...request, token }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`the script answered ${response.status}`);
  return response.json();
}

async function syncNow() {
  if (!read(SETTINGS_KEY, null)) {
    say('Notes stay on this phone until you add the URL and token in Settings.');
    return;
  }
  if (syncing) {
    again = true;
    return;
  }
  syncing = true;
  say('Syncing...');
  try {
    do {
      again = false;
      await sync(store, send);
    } while (again);
    say('Synced with your Sheet.');
  } catch (err) {
    say(`Not synced: ${err.message}. Your notes are kept on this phone.`);
  } finally {
    syncing = false;
  }
}

function noteRow(note) {
  const row = document.createElement('li');
  const body = document.createElement('span');
  body.textContent = note.text;
  const meta = document.createElement('small');
  const state = { queued: ' · waiting to sync', rejected: ` · not accepted: ${note.error}`, saved: '' };
  meta.textContent = `${new Date(note.created_at).toLocaleString()} · ${note.minutes} min${state[note.status]}`;
  body.append(meta);
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.textContent = 'Delete';
  remove.addEventListener('click', () => {
    if (!confirm('Delete this note?')) return;
    store.update((notes) => notes.map((n) => (n.id === note.id ? { ...n, deleted: true } : n)));
    syncNow();
  });
  row.append(body, remove);
  return row;
}

function render() {
  const notes = store.get();
  const { today, week } = totals(notes, new Date());
  const waiting = notes.filter((n) => n.deleted || n.status === 'queued').length;
  $('totals').textContent = `Today ${today.count} · ${today.minutes} min | 7 days ${week.count} · ${week.minutes} min`
    + (waiting ? `   (${waiting} waiting to sync)` : '');
  $('notes').replaceChildren(...notes.filter((n) => !n.deleted).slice(0, SHOWN).map(noteRow));
}

function pressQuick(value) {
  for (const button of document.querySelectorAll('[data-minutes]')) {
    button.setAttribute('aria-pressed', String(button.dataset.minutes === value));
  }
}

for (const button of document.querySelectorAll('[data-minutes]')) {
  button.addEventListener('click', () => {
    $('minutes').value = button.dataset.minutes;
    pressQuick(button.dataset.minutes);
  });
}
$('minutes').addEventListener('input', () => pressQuick($('minutes').value));

$('note-form').addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    const note = newNote($('text').value, $('minutes').value, crypto.randomUUID(), new Date());
    store.update((notes) => [note, ...notes]);
  } catch (err) {
    say(err.message);
    return;
  }
  event.target.reset();
  pressQuick('');
  say('Saved on this phone.');
  syncNow();
});

$('settings-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const url = $('url').value.trim();
  if (!isScriptUrl(url)) {
    say('The URL must be your https://script.google.com/macros/s/.../exec address.');
    return;
  }
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ url, token: $('token').value.trim() }));
  $('token').value = '';
  $('settings').open = false;
  syncNow();
});

const settings = read(SETTINGS_KEY, null);
$('url').value = settings?.url ?? '';
$('settings').open = !settings;
window.addEventListener('online', syncNow);
document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
navigator.serviceWorker?.register('sw.js').catch((err) => say(`Offline mode unavailable: ${err.message}`));
render();
syncNow();
