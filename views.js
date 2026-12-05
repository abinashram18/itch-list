// Draws the notes. Text from notes is only ever set with textContent.
import { totals } from './logic.js';
import { daily, groups, lastDays } from './insights.js';
import { agentCandidates, fixStatus, money, search, streak, timeOfDay } from './features.js';

export const TAGS = ['phone', 'home', 'work', 'money', 'travel', 'other'];
const SHOWN = 60;
const SLIPS = 6;
const AGAIN = 4;
const STACK = 3;
const COLOURS = ['gold', 'teal', 'rose', 'lilac'];
const $ = (id) => document.getElementById(id);
const sum = (list) => list.reduce((total, n) => total + n.minutes, 0);

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function chip(text, run) {
  const button = el('button', 'chip', text);
  button.type = 'button';
  button.addEventListener('click', run);
  return button;
}

// Same words, same colour, on every visit.
const colourOf = (key) => COLOURS[[...key].reduce((hash, c) => (hash * 31 + c.codePointAt(0)) >>> 0, 0) % COLOURS.length];

function slip(group) {
  const node = el('div', `slip ${colourOf(group.key)}`);
  for (let i = Math.min(group.count - 1, STACK); i > 0; i -= 1) {
    const under = el('div', 'under');
    under.style.transform = `translate(${i * 3}px, ${i * 4}px) rotate(${i * 0.5}deg)`;
    node.append(under);
  }
  const face = el('div', 'face');
  const words = el('div');
  words.append(el('b', '', group.text), el('span', '', group.count > 1 ? `${group.count} times` : 'once'));
  face.append(words, el('span', 'time', `${group.minutes} min`));
  node.append(face);
  return node;
}

const empty = (text) => el('p', 'empty', text);
const fill = (id, nodes, fallback) => $(id).replaceChildren(...(nodes.length ? nodes : [empty(fallback)]));

function slipWithFix(group, onFix) {
  const actions = el('div', 'actions');
  actions.append(chip('Try a fix', () => onFix(group)));
  return [slip(group), actions];
}

function renderHeader(notes, state, now) {
  const { today, week } = totals(notes, now);
  const waiting = notes.filter((n) => n.deleted || n.status === 'queued' || n.status === 'edited').length;
  const cost = state.rate ? ` (₹${money(week.minutes, state.rate)})` : '';
  const days = streak(notes, now);
  $('total').textContent = `${week.minutes} min${cost}`;
  $('today').textContent = `today ${today.minutes} min${days > 1 ? `, ${days} days running` : ''}${waiting ? `, ${waiting} to sync` : ''}`;
}

function renderLog(notes, state, now, handlers) {
  const week = groups(lastDays(notes, now, 0, 7), state.aliases).slice(0, SLIPS);
  fill('slips', week.map(slip), 'Nothing yet. Log the next thing that annoys you.');
  const repeats = groups(notes, state.aliases).filter((g) => g.count > 1).sort((a, b) => b.count - a.count).slice(0, AGAIN);
  $('again').replaceChildren(...repeats.map((g) => chip(g.text, () => handlers.onAgain(g))));
  $('again-block').hidden = repeats.length === 0;
}

function dayColumn(day, top) {
  const column = el('div');
  const bar = el('span');
  bar.style.height = `${(day.minutes / top) * 70}%`;
  column.append(el('b', '', String(day.minutes)), bar, el('small', '', day.date.toLocaleDateString(undefined, { weekday: 'short' })));
  return column;
}

function partRow(part, top) {
  const row = el('div', 'part');
  const bar = el('i');
  bar.style.width = `${(part.minutes / top) * 40}%`;
  row.append(el('span', '', part.name), bar, el('span', '', `${part.minutes} min`));
  return row;
}

function fixCard(fix, notes, state, now, onClose) {
  const status = fixStatus(fix, notes, now, state.aliases);
  const result = status.halved ? 'It at least halved.' : 'It has not halved.';
  const verdict = status.due ? result : `Day ${status.days} of 14.`;
  const card = el('div', 'panel');
  card.append(el('b', '', fix.itch), el('div', '', fix.fix),
    el('small', '', `Before: ${fix.baseline_minutes} min a week. Since: ${status.weekly} min a week. ${verdict}`));
  const actions = el('div', 'row');
  actions.append(chip('Worked', () => onClose(fix.id, 'worked')), chip('Did not work', () => onClose(fix.id, 'failed')),
    chip('Drop', () => onClose(fix.id, 'dropped')));
  card.append(actions);
  return card;
}

function renderCharts(notes, now) {
  const week = lastDays(notes, now, 0, 7);
  const before = lastDays(notes, now, 7, 7);
  $('compare').textContent = `Last 7 days: ${sum(week)} min. `
    + (before.length ? `The 7 days before: ${sum(before)} min.` : 'No notes from the week before yet.');
  const days = daily(notes, now);
  const top = Math.max(...days.map((d) => d.minutes), 1);
  $('bars').replaceChildren(...days.map((d) => dayColumn(d, top)));
  const parts = timeOfDay(notes);
  const most = Math.max(...parts.map((p) => p.minutes), 1);
  $('parts').replaceChildren(...parts.map((p) => partRow(p, most)));
}

function renderActions(notes, state, now, handlers) {
  const worst = groups(lastDays(notes, now, 0, 7), state.aliases).filter((g) => g.count > 1).slice(0, 1);
  fill('worst', worst.flatMap((g) => slipWithFix(g, handlers.onFix)), 'No repeats in the last 7 days.');
  const agents = agentCandidates(notes, now, state.aliases);
  $('agent-block').hidden = agents.length === 0;
  $('agents').replaceChildren(...agents.flatMap((g) => slipWithFix(g, handlers.onFix)));
  const open = state.fixes.filter((f) => !f.closed_at);
  fill('fixes', open.map((f) => fixCard(f, notes, state, now, handlers.onCloseFix)), 'None yet. Use "Try a fix" on a repeat.');
}

function noteRow(note, handlers) {
  const row = el('li');
  const body = el('span', '', note.text);
  const words = { queued: ', waiting to sync', edited: ', edit waiting to sync', rejected: `, not accepted: ${note.error}`, saved: '' };
  const tag = note.tag ? `, ${note.tag}` : '';
  body.append(el('small', '', `${new Date(note.created_at).toLocaleString()}, ${note.minutes} min${tag}${words[note.status]}`));
  const actions = el('div', 'row nowrap');
  actions.append(chip('Edit', () => handlers.onEdit(note.id)), chip('Delete', () => handlers.onDelete(note.id)));
  row.append(body, actions);
  return row;
}

function renderFind(notes, state, handlers) {
  $('tagfilter').replaceChildren(...['', ...TAGS].map((tag) => {
    const button = chip(tag || 'all', () => handlers.onFilter(tag));
    button.setAttribute('aria-pressed', String(tag === state.filter));
    return button;
  }));
  const found = search(notes, $('q').value, state.filter).slice(0, SHOWN);
  fill('notes', found.map((n) => noteRow(n, handlers)), 'No notes match. Try fewer letters or choose all.');
}

export function render(notes, state, handlers) {
  const now = new Date();
  renderHeader(notes, state, now);
  renderLog(notes, state, now, handlers);
  renderCharts(notes, now);
  renderActions(notes, state, now, handlers);
  renderFind(notes, state, handlers);
  $('upgrade').hidden = !state.oldScript;
}
