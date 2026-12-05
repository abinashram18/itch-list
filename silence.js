// Decides when to stop recording. Levels are loudness from 0 to 1.
const PAUSE_MS = 1800;
const GIVE_UP_MS = 6000;
const QUIETEST_SPEECH = 0.02;
const ABOVE_NOISE = 2.5;

export function createSilenceDetector() {
  let noise = Infinity;
  let start = null;
  let lastSpeech = null;
  let loudest = 0;

  // Returns true when the recording should stop.
  return function update(level, now) {
    start ??= now;
    noise = Math.min(noise, level);
    loudest = Math.max(loudest, level);
    // Speech stands out from the room noise, or stays close to the loudest heard if there was no quiet yet.
    const speaking = level >= QUIETEST_SPEECH && (level > noise * ABOVE_NOISE || level > loudest * 0.5);
    if (speaking) lastSpeech = now;
    if (lastSpeech === null) return now - start >= GIVE_UP_MS;
    return now - lastSpeech >= PAUSE_MS;
  };
}
