// Draws the notes. Text from notes is only ever set with textContent.
import { totals } from './logic.js';
import { daily, groups, lastDays } from './insights.js';

const SHOWN = 30;
const SLIPS = 5;
const AGAIN = 4;
const STACK = 3;
const COLOURS = ['gold', 'teal', 'rose', 'lilac'];
const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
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

function noteRow(note, onDelete) {
  const row = el('li');
  const body = el('span', '', note.text);
  const state = { queued: ', waiting to sync', rejected: `, not accepted: ${note.error}`, saved: '' };
  body.append(el('small', '', `${new Date(note.created_at).toLocaleString()}, ${note.minutes} min${state[note.status]}`));
  row.append(body, chip('Delete', () => onDelete(note.id)));
  return row;
}

function renderHeader(notes, now) {
  const { today, week } = totals(notes, now);
  const waiting = notes.filter((n) => n.deleted || n.status === 'queued').length;
  $('total').textContent = `${week.minutes} min`;
  $('today').textContent = `today ${today.minutes} min${waiting ? `, ${waiting} to sync` : ''}`;
}

function renderLog(notes, now, { onAgain, onDelete }) {
  const week = groups(lastDays(notes, now, 0, 7)).slice(0, SLIPS);
  const empty = el('p', 'empty', 'Nothing yet. Log the next thing that annoys you.');
  $('slips').replaceChildren(...(week.length ? week.map(slip) : [empty]));
  const repeats = groups(notes).filter((g) => g.count > 1).sort((a, b) => b.count - a.count).slice(0, AGAIN);
  $('again').replaceChildren(...repeats.map((g) => chip(g.text, () => onAgain(g))));
  $('again-block').hidden = repeats.length === 0;
  $('notes').replaceChildren(...notes.filter((n) => !n.deleted).slice(0, SHOWN).map((n) => noteRow(n, onDelete)));
}

function renderInsights(notes, now) {
  const days = daily(notes, now);
  const top = Math.max(...days.map((d) => d.minutes), 1);
  $('bars').replaceChildren(...days.map((day) => {
    const column = el('div');
    const bar = el('span');
    bar.style.height = `${(day.minutes / top) * 70}%`;
    column.append(el('b', '', String(day.minutes)), bar, el('small', '', day.date.toLocaleDateString(undefined, { weekday: 'short' })));
    return column;
  }));
  const sum = (list) => list.reduce((total, n) => total + n.minutes, 0);
  const before = lastDays(notes, now, 7, 7);
  $('compare').textContent = `Last 7 days: ${sum(lastDays(notes, now, 0, 7))} min. `
    + (before.length ? `The 7 days before: ${sum(before)} min.` : 'No notes from the week before yet.');
  const worst = groups(lastDays(notes, now, 0, 7)).filter((g) => g.count > 1)[0];
  $('worst').replaceChildren(worst ? slip(worst) : el('p', 'empty', 'No repeats in the last 7 days.'));
}

export function render(notes, handlers) {
  const now = new Date();
  renderHeader(notes, now);
  renderLog(notes, now, handlers);
  renderInsights(notes, now);
}
