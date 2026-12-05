// Voice and the Gemini features. Everything here goes through your own Sheet script.
import { keyOf } from './insights.js';
import { chip, el } from './views.js';
import { createSilenceDetector } from './silence.js';

const MAX_RECORD_MS = 30000;
const GROUP_TEXTS = 60;
const LISTEN_EVERY_MS = 100;
const HINTS = 20;
const $ = (id) => document.getElementById(id);

const PROBLEMS = {
  'unknown action': 'Update your Sheet script and add ai.gs to use this.',
  'no AI key set': 'Add GEMINI_KEY in your script properties to use this.',
};

async function askScript(send, request) {
  const answer = await send(request);
  if (!answer.ok) throw new Error(PROBLEMS[answer.error] ?? answer.error);
  return answer;
}

const toBase64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(',')[1]);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

// Stops the recorder once the speaker pauses. Returns a function that releases the audio tools.
function stopOnPause(stream, recorder) {
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  context.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  const update = createSilenceDetector();
  const timer = setInterval(() => {
    analyser.getFloatTimeDomainData(samples);
    const level = Math.sqrt(samples.reduce((total, s) => total + s * s, 0) / samples.length);
    if (update(level, Date.now()) && recorder.state === 'recording') recorder.stop();
  }, LISTEN_EVERY_MS);
  return () => {
    clearInterval(timer);
    context.close();
  };
}

async function record(onStop) {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
  const recorder = new MediaRecorder(stream);
  const parts = [];
  recorder.ondataavailable = (event) => parts.push(event.data);
  let release = () => {};
  recorder.onstop = () => {
    release();
    stream.getTracks().forEach((track) => track.stop());
    onStop(new Blob(parts, { type: recorder.mimeType }));
  };
  recorder.start();
  release = stopOnPause(stream, recorder);
  setTimeout(() => { if (recorder.state === 'recording') recorder.stop(); }, MAX_RECORD_MS);
  return recorder;
}

export function setupVoice({ send, say, fillNote, getNotes }) {
  let recorder = null;
  const button = $('mic');
  const label = (text, on) => {
    button.textContent = text;
    button.setAttribute('aria-pressed', String(on));
  };
  const heard = async (blob) => {
    recorder = null;
    label('Speak', false);
    say('Writing down what you said...');
    try {
      const audio = await toBase64(blob);
      const hints = [...new Set(getNotes().filter((n) => !n.deleted).map((n) => n.text))].slice(0, HINTS);
      const request = { action: 'voice', audio, mime: blob.type.split(';')[0], lang: $('lang').value, hints };
      fillNote(await askScript(send, request));
      say('Check it, then press Log it.');
    } catch (err) {
      say(`Voice did not work: ${err.message}`);
    }
  };
  button.addEventListener('click', async () => {
    if (recorder) {
      recorder.stop();
      return;
    }
    try {
      recorder = await record(heard);
      label('Stop', true);
      say('Listening. It stops when you pause.');
    } catch (err) {
      label('Speak', false);
      say(`Cannot use the microphone: ${err.message}`);
    }
  });
}

export async function suggestFix(send, group) {
  $('fix-status').textContent = 'Asking...';
  try {
    const answer = await askScript(send, { action: 'suggest_fix', itch: group.text, count: group.count, minutes: group.minutes });
    $('fix-rung').value = answer.rung;
    $('fix-text').value = answer.fix;
    $('fix-status').textContent = 'A suggestion. Change it as you like.';
  } catch (err) {
    $('fix-status').textContent = err.message;
  }
}

function groupCard(group, onMerge) {
  const card = el('div', 'panel');
  card.append(el('b', '', group.name), el('div', '', group.members.join(' / ')), chip('Count these as one', () => {
    onMerge(Object.fromEntries(group.members.map((member) => [keyOf(member), group.name])));
    card.remove();
  }));
  return card;
}

async function findGroups(send, notes, onMerge) {
  const texts = [...new Set(notes.filter((n) => !n.deleted).map((n) => n.text))].slice(0, GROUP_TEXTS);
  const show = (nodes) => $('groups').replaceChildren(...nodes);
  show([el('p', 'empty', 'Looking...')]);
  try {
    const { groups } = await askScript(send, { action: 'group', texts });
    show(groups.length ? groups.map((g) => groupCard(g, onMerge)) : [el('p', 'empty', 'Nothing to merge.')]);
  } catch (err) {
    show([el('p', 'empty', err.message)]);
  }
}

export function setupAi({ send, getNotes, onMerge, onUnmerge }) {
  $('ask-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    $('answer').hidden = false;
    $('answer').textContent = 'Asking...';
    try {
      $('answer').textContent = (await askScript(send, { action: 'ask', question: $('question').value })).answer;
    } catch (err) {
      $('answer').textContent = err.message;
    }
  });
  $('group').addEventListener('click', () => findGroups(send, getNotes(), onMerge));
  $('ungroup').addEventListener('click', onUnmerge);
}
