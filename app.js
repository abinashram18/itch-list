import { checkInput, isScriptUrl, newNote, sync } from './logic.js';
import { suggest } from './insights.js';
import { baseline, toCsv } from './features.js';
import { chip, render, TAGS } from './views.js';
import { setupAi, setupVoice, suggestFix } from './assist.js';

const NOTES_KEY = 'itch.notes';
const SETTINGS_KEY = 'itch.settings';
const TIMEOUT_MS = 45000;
const SCRIPT_VERSION = 2;
const MAX_TEXT = 500;
const $ = (id) => document.getElementById(id);
let syncing = false;
let again = false;
let filter = '';
let lastLogged = null;
let editing = null;
let fixing = null;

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

const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));
const aliases = () => read('itch.aliases', {});

const store = {
  get: () => read(NOTES_KEY, []),
  update(change) {
    write(NOTES_KEY, change(this.get()));
    draw();
  },
};

function say(message) {
  $('status').textContent = message;
}

async function send(request) {
  const settings = read(SETTINGS_KEY, null);
  if (!settings) throw new Error('add the URL and token under More first');
  // A string body goes as text/plain, which Apps Script accepts without a preflight request.
  const response = await fetch(settings.url, {
    method: 'POST',
    body: JSON.stringify({ ...request, token: settings.token }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`the script answered ${response.status}`);
  return response.json();
}

async function syncNow() {
  if (!read(SETTINGS_KEY, null)) {
    say('Notes stay on this phone until you add the URL and token under More.');
    return;
  }
  if (syncing) {
    again = true;
    return;
  }
  syncing = true;
  say('Syncing...');
  try {
    let result;
    do {
      again = false;
      result = await sync(store, send);
    } while (again);
    write('itch.fixes', result.fixes);
    write('itch.version', result.version);
    say('Synced with your Sheet.');
    draw();
  } catch (err) {
    say(`Not synced: ${err.message}. Your notes are kept on this phone.`);
  } finally {
    syncing = false;
  }
}

function addNote(text, minutes, tag) {
  const note = newNote(text, minutes, crypto.randomUUID(), new Date(), tag);
  lastLogged = note.id;
  $('undo').hidden = false;
  store.update((notes) => [note, ...notes]);
  syncNow();
}

function removeNote(id) {
  store.update((notes) => notes.map((n) => (n.id === id ? { ...n, deleted: true } : n)));
  syncNow();
}

function openEdit(id) {
  const note = store.get().find((n) => n.id === id);
  editing = id;
  $('edit-text').value = note.text;
  $('edit-minutes').value = note.minutes;
  $('edit-tag').value = note.tag ?? '';
  $('edit-dialog').showModal();
}

function openFix(group) {
  fixing = group;
  $('fix-form').reset();
  $('fix-status').textContent = '';
  $('fix-itch').textContent = `${group.text}: ${group.count} times, ${group.minutes} min`;
  $('fix-dialog').showModal();
}

async function changeFix(request) {
  const answer = await send(request);
  if (!answer.ok) throw new Error(answer.error === 'unknown action' ? 'update your Sheet script first' : answer.error);
  await syncNow();
}

function closeFix(id, result) {
  changeFix({ action: 'fix_close', id, result }).catch((err) => say(`Fix not saved: ${err.message}`));
}

function draw() {
  const state = {
    filter,
    aliases: aliases(),
    fixes: read('itch.fixes', []),
    rate: read('itch.rate', 0),
    oldScript: read('itch.version', SCRIPT_VERSION) < SCRIPT_VERSION,
  };
  render(store.get(), state, {
    onAgain: (group) => addNote(group.text, group.usual),
    onDelete: (id) => { if (confirm('Delete this note?')) removeNote(id); },
    onEdit: openEdit,
    onFix: openFix,
    onCloseFix: closeFix,
    onFilter: (tag) => { filter = tag; draw(); },
  });
}

function pressQuick(value) {
  for (const button of document.querySelectorAll('[data-minutes]')) {
    button.setAttribute('aria-pressed', String(button.dataset.minutes === value));
  }
}

function setMinutes(value) {
  $('minutes').value = value;
  pressQuick(String(value));
}

function showSuggestions() {
  $('suggest').replaceChildren(...suggest(store.get(), $('text').value).map((group) => chip(
    `${group.text}, ${group.usual} min`,
    () => {
      $('text').value = group.text;
      setMinutes(group.usual);
      $('suggest').replaceChildren();
    },
  )));
}

function fillNote({ text, minutes, tag }) {
  $('text').value = text;
  if (minutes !== null) setMinutes(minutes);
  $('tag').value = tag;
}

function show(view) {
  for (const tab of document.querySelectorAll('nav button')) {
    const current = tab.dataset.view === view;
    $(tab.dataset.view).hidden = !current;
    if (current) tab.setAttribute('aria-current', 'page');
    else tab.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
}

function downloadCsv() {
  const link = document.createElement('a');
  // The leading mark makes spreadsheet apps read Tamil correctly.
  link.href = URL.createObjectURL(new Blob(['﻿', toCsv(store.get())], { type: 'text/csv' }));
  link.download = 'itch-list.csv';
  link.click();
  URL.revokeObjectURL(link.href);
}

function setupCapture() {
  for (const button of document.querySelectorAll('[data-minutes]')) {
    button.addEventListener('click', () => setMinutes(button.dataset.minutes));
  }
  $('minutes').addEventListener('input', () => pressQuick($('minutes').value));
  $('text').addEventListener('input', showSuggestions);
  $('note-form').addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      addNote($('text').value, $('minutes').value, $('tag').value);
    } catch (err) {
      say(err.message);
      return;
    }
    event.target.reset();
    pressQuick('');
    $('suggest').replaceChildren();
  });
  $('undo').addEventListener('click', () => {
    removeNote(lastLogged);
    $('undo').hidden = true;
  });
}

function saveEdit(event) {
  event.preventDefault();
  let changes;
  try {
    changes = { ...checkInput($('edit-text').value, $('edit-minutes').value), tag: $('edit-tag').value };
  } catch (err) {
    say(err.message);
    return;
  }
  const status = (n) => (n.status === 'saved' || n.status === 'edited' ? 'edited' : 'queued');
  store.update((notes) => notes.map((n) => (n.id === editing ? { ...n, ...changes, status: status(n) } : n)));
  $('edit-dialog').close();
  syncNow();
}

async function saveFix(event) {
  event.preventDefault();
  const fix = {
    id: crypto.randomUUID(), itch: fixing.text, fix: $('fix-text').value, rung: $('fix-rung').value,
    baseline_minutes: baseline(store.get(), fixing.text, new Date(), aliases()),
  };
  try {
    await changeFix({ action: 'fix_add', fix });
    $('fix-dialog').close();
  } catch (err) {
    $('fix-status').textContent = `Not saved: ${err.message}`;
  }
}

function setupDialogs() {
  for (const button of document.querySelectorAll('[data-close]')) {
    button.addEventListener('click', () => button.closest('dialog').close());
  }
  $('edit-form').addEventListener('submit', saveEdit);
  $('fix-suggest').addEventListener('click', () => suggestFix(send, fixing));
  $('fix-form').addEventListener('submit', saveFix);
}

function saveSettings(event) {
  event.preventDefault();
  const url = $('url').value.trim();
  if (!isScriptUrl(url)) {
    say('The URL must be your https://script.google.com/macros/s/.../exec address.');
    return;
  }
  write(SETTINGS_KEY, { url, token: $('token').value.trim() });
  $('token').value = '';
  $('settings').open = false;
  syncNow();
}

function switchTheme() {
  const set = document.documentElement.dataset.theme;
  const dark = set ? set === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = dark ? 'light' : 'dark';
  write('itch.theme', document.documentElement.dataset.theme);
}

function setupMore() {
  $('settings-form').addEventListener('submit', saveSettings);
  $('export').addEventListener('click', downloadCsv);
  $('theme').addEventListener('click', switchTheme);
  $('rate').value = read('itch.rate', '') || '';
  $('rate').addEventListener('input', () => {
    write('itch.rate', Math.max(Number($('rate').value) || 0, 0));
    draw();
  });
  setupAi({
    send,
    getNotes: () => store.get(),
    onMerge: (found) => { write('itch.aliases', { ...aliases(), ...found }); draw(); },
    onUnmerge: () => { write('itch.aliases', {}); draw(); say('Merging undone.'); },
  });
}

// Home screen shortcuts and "Share to Itch List" arrive as address parameters. Nothing is logged by itself.
function openFromAddress() {
  const params = new URLSearchParams(location.search);
  const shared = [params.get('title'), params.get('text')].filter(Boolean).join(' ').slice(0, MAX_TEXT);
  const go = params.get('go');
  if (shared) $('text').value = shared;
  if (go === 'voice') say('Tap Speak to start.');
  if (go || shared) $(go === 'voice' ? 'mic' : 'text').focus();
  if (location.search) history.replaceState(null, '', location.pathname);
}

function start() {
  for (const id of ['tag', 'edit-tag']) {
    $(id).replaceChildren(new Option('no tag', ''), ...TAGS.map((tag) => new Option(tag)));
  }
  for (const tab of document.querySelectorAll('nav button')) tab.addEventListener('click', () => show(tab.dataset.view));
  $('q').addEventListener('input', draw);
  setupCapture();
  setupDialogs();
  setupMore();
  setupVoice({ send, say, fillNote, getNotes: () => store.get() });
  $('lang').value = read('itch.lang', '');
  $('lang').addEventListener('change', () => write('itch.lang', $('lang').value));
  const theme = read('itch.theme', null);
  if (theme) document.documentElement.dataset.theme = theme;
  const settings = read(SETTINGS_KEY, null);
  $('url').value = settings?.url ?? '';
  $('settings').open = !settings;
  window.addEventListener('online', syncNow);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
  navigator.serviceWorker?.register('sw.js', { updateViaCache: 'none' })
    .catch((err) => say(`Offline mode unavailable: ${err.message}`));
  draw();
  openFromAddress();
  syncNow();
}

start();
