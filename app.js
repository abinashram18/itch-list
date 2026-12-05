import { isScriptUrl, newNote, sync } from './logic.js';
import { suggest } from './insights.js';
import { chip, render } from './views.js';

const NOTES_KEY = 'itch.notes';
const SETTINGS_KEY = 'itch.settings';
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
    draw();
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

function addNote(text, minutes) {
  const note = newNote(text, minutes, crypto.randomUUID(), new Date());
  store.update((notes) => [note, ...notes]);
  say(`Logged: ${note.text}, ${note.minutes} min.`);
  syncNow();
}

function removeNote(id) {
  if (!confirm('Delete this note?')) return;
  store.update((notes) => notes.map((n) => (n.id === id ? { ...n, deleted: true } : n)));
  syncNow();
}

function draw() {
  render(store.get(), { onAgain: (group) => addNote(group.text, group.usual), onDelete: removeNote });
}

function showSuggestions() {
  $('suggest').replaceChildren(...suggest(store.get(), $('text').value).map((group) => chip(
    `${group.text}, ${group.usual} min`,
    () => {
      $('text').value = group.text;
      $('minutes').value = group.usual;
      pressQuick(String(group.usual));
      $('suggest').replaceChildren();
    },
  )));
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

$('text').addEventListener('input', showSuggestions);

$('note-form').addEventListener('submit', (event) => {
  event.preventDefault();
  try {
    addNote($('text').value, $('minutes').value);
  } catch (err) {
    say(err.message);
    return;
  }
  event.target.reset();
  pressQuick('');
  $('suggest').replaceChildren();
});

for (const tab of document.querySelectorAll('nav button')) {
  tab.addEventListener('click', () => {
    for (const other of document.querySelectorAll('nav button')) {
      other.removeAttribute('aria-current');
      $(other.dataset.view).hidden = other !== tab;
    }
    tab.setAttribute('aria-current', 'page');
    window.scrollTo(0, 0);
  });
}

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
navigator.serviceWorker?.register('sw.js', { updateViaCache: 'none' }).catch((err) => say(`Offline mode unavailable: ${err.message}`));
draw();
syncNow();
