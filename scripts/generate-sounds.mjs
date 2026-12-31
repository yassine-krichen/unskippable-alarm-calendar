// Synthesises the alarm sounds, so no audio has to be recorded or downloaded. Output is committed; re-run with
// `node scripts/generate-sounds.mjs`.
//   app/public/sounds/<id>.wav   one loop cycle each: the alarm window, the Android service (copied into the APK by
//                                `cap sync`) and the previews in Settings all play these same files.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const soundsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'app', 'public', 'sounds');
mkdirSync(soundsDir, { recursive: true });

// ---------------------------------------------------------------------------
// Mono 16-bit PCM. Each file is one loop cycle that ends in
// silence, so HTMLAudioElement `loop` has no click at the seam. Each sound is
// scaled towards the same RMS (so the three feel equally loud) but never past
// PEAK; the loudness the user hears is then the system volume.
// ---------------------------------------------------------------------------
const LOUD_RATE = 44100;
// The melodies have nothing above 4 kHz, so half the rate keeps them small without a difference to the ear.
const MELODY_RATE = 22050;
const PEAK = 0.85;
const LOUD_RMS = 0.2;
const TWO_PI = 2 * Math.PI;

/** A mono float buffer with a helper to mix a shaped tone in at a time offset. */
function createTrack(seconds, rate = LOUD_RATE) {
  const samples = new Float32Array(Math.round(seconds * rate));
  return {
    samples,
    /** `shape(t)` returns the sample t seconds after `startSeconds`, for `length` seconds. */
    add(startSeconds, length, shape) {
      const first = Math.round(startSeconds * rate);
      const count = Math.round(length * rate);
      for (let i = 0; i < count && first + i < samples.length; i++) {
        samples[first + i] += shape(i / rate);
      }
    },
  };
}

/** Classic bell: a rapid clapper on inharmonic partials, two rings per loop. */
function buildBell() {
  const track = createTrack(2.4);
  // Partial ratios and gains of a struck bell (hum, prime, tierce, quint, nominal, extra).
  const partials = [
    [0.5, 0.35],
    [1.0, 1.0],
    [1.19, 0.5],
    [1.5, 0.35],
    [2.0, 0.55],
    [2.74, 0.3],
  ];
  const fundamental = 1046; // C6: cuts through room noise
  const strikeGap = 0.085;
  for (let ring = 0; ring < 2; ring++) {
    for (let strike = 0; strike < 9; strike++) {
      track.add(ring * 1.2 + strike * strikeGap, 0.32, (t) => {
        const decay = Math.exp(-t * 14);
        const attack = Math.min(1, t / 0.002);
        let value = 0;
        for (const [ratio, gain] of partials) value += gain * Math.sin(TWO_PI * fundamental * ratio * t);
        return value * decay * attack;
      });
    }
  }
  return track.samples;
}

/** Rising chime: a bright four-note arpeggio that climbs and gets louder, then a held top note. */
function buildChime() {
  const track = createTrack(3.2);
  const notes = [659.25, 830.61, 987.77, 1318.51]; // E5 G#5 B5 E6
  const spacing = 0.2;
  for (let round = 0; round < 2; round++) {
    notes.forEach((frequency, index) => {
      const isTop = index === notes.length - 1;
      const gain = 0.6 + index * 0.13;
      track.add(round * 1.5 + index * spacing, isTop ? 0.7 : 0.35, (t) => {
        const decay = Math.exp(-t * (isTop ? 4.5 : 9));
        const attack = Math.min(1, t / 0.004);
        const tone =
          Math.sin(TWO_PI * frequency * t) +
          0.4 * Math.sin(TWO_PI * frequency * 2 * t) +
          0.15 * Math.sin(TWO_PI * frequency * 3 * t);
        return gain * tone * decay * attack;
      });
    });
  }
  return track.samples;
}

/** Digital pulse: a watch-style beep-beep-beep-beeeep in a band-limited square wave. */
function buildPulse() {
  const track = createTrack(2.2);
  const square = (frequency, t) => {
    // Odd harmonics up to the 7th: harsh enough to be an alarm, band-limited so it does not alias.
    let value = 0;
    for (let harmonic = 1; harmonic <= 7; harmonic += 2) value += Math.sin(TWO_PI * frequency * harmonic * t) / harmonic;
    return value;
  };
  const beeps = [
    [0.0, 0.11, 1500],
    [0.2, 0.11, 1500],
    [0.4, 0.11, 1500],
    [0.6, 0.32, 2000],
  ];
  for (let repeat = 0; repeat < 2; repeat++) {
    for (const [start, length, frequency] of beeps) {
      track.add(repeat * 1.1 + start, length, (t) => {
        const fade = 0.004;
        const envelope = Math.min(1, t / fade, (length - t) / fade);
        return square(frequency, t) * Math.max(0, envelope);
      });
    }
  }
  return track.samples;
}

/** Notes by name, octaves 3 to 5: all of them sit well below the shrill range of the loud tones. */
const NOTE = {
  F3: 174.61, G3: 196.0, A3: 220.0, C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392.0, A4: 440.0,
  C5: 523.25, D5: 587.33, E5: 659.25,
};

/** A struck wooden bar: a round tone whose upper partial dies first. The attack is soft, so it never clicks. */
const mallet = (frequency, length) => (t) => {
  const attack = Math.min(1, t / 0.03);
  const release = Math.min(1, (length - t) / 0.08);
  return (
    attack * attack * Math.max(0, release) *
    (Math.exp(-t * 2.6) * Math.sin(TWO_PI * frequency * t) + 0.22 * Math.exp(-t * 7) * Math.sin(TWO_PI * frequency * 4 * t))
  );
};

/** A breathed tone: swells in, holds, fades, with two slightly detuned voices so it feels wide. */
const breath = (frequency, length) => (t) => {
  const envelope = Math.sin(Math.PI * Math.min(1, t / length)) ** 1.4;
  const voice = (f) => Math.sin(TWO_PI * f * t) + 0.18 * Math.sin(TWO_PI * f * 2 * t) + 0.06 * Math.sin(TWO_PI * f * 3 * t);
  return envelope * 0.5 * (voice(frequency) + voice(frequency * 1.003));
};

/** A plucked string: brighter at the start, quickly round. */
const pluck = (frequency, length) => (t) => {
  const attack = Math.min(1, t / 0.018);
  const release = Math.max(0, Math.min(1, (length - t) / 0.1));
  let value = 0;
  for (let harmonic = 1; harmonic <= 5; harmonic++) {
    value += (Math.exp(-t * (1.8 + harmonic * 1.4)) * Math.sin(TWO_PI * frequency * harmonic * t)) / harmonic ** 1.6;
  }
  return attack * release * value;
};

/**
 * One melody: `notes` are [start, note, length, gain], followed by `rest` seconds of silence before the loop repeats.
 */
function buildMelody(instrument, notes, rest) {
  const end = Math.max(...notes.map(([start, , length]) => start + length));
  const track = createTrack(end + rest, MELODY_RATE);
  for (const [start, note, length, gain] of notes) {
    const shape = instrument(NOTE[note], length);
    track.add(start, length, (t) => gain * shape(t));
  }
  return track.samples;
}

/** Dawn: a rising wooden figure that opens up, clear enough to wake to. */
const buildDawn = () =>
  buildMelody(
    mallet,
    [
      [0.0, 'C4', 1.4, 0.8], [0.32, 'E4', 1.4, 0.85], [0.64, 'G4', 1.4, 0.9], [0.96, 'C5', 1.8, 1.0],
      [1.9, 'E4', 1.4, 0.8], [2.22, 'G4', 1.4, 0.85], [2.54, 'C5', 1.4, 0.95], [2.86, 'E5', 2.2, 1.0],
    ],
    2.6
  );

/** Harbor: two slow breaths, like a far-off horn. */
const buildHarbor = () =>
  buildMelody(
    breath,
    [
      [0.0, 'F3', 2.6, 0.8], [0.3, 'C4', 2.4, 0.9], [1.9, 'A3', 2.8, 0.8], [2.2, 'E4', 2.6, 0.9],
    ],
    3.4
  );

/** Lantern: a slow waltz of falling plucks. */
const buildLantern = () =>
  buildMelody(
    pluck,
    [
      [0.0, 'A4', 1.6, 0.9], [0.45, 'E4', 1.4, 0.7], [0.9, 'C4', 1.4, 0.7],
      [1.5, 'G4', 1.6, 0.9], [1.95, 'D4', 1.4, 0.7], [2.4, 'G3', 1.9, 0.8],
    ],
    3.0
  );

/** Meadow: a small wandering tune on five notes. */
const buildMeadow = () =>
  buildMelody(
    mallet,
    [
      [0.0, 'G4', 1.2, 0.9], [0.28, 'A4', 1.2, 0.8], [0.84, 'E4', 1.4, 0.85], [1.4, 'D4', 1.2, 0.8],
      [1.68, 'E4', 1.2, 0.8], [2.24, 'C4', 2.0, 0.95], [2.24, 'G3', 2.0, 0.5],
    ],
    3.2
  );

/** Scaled towards `targetRms` where given, else to a gentler peak: the ramp in the players does the rest. */
function encodeWav(floatSamples, { rate = LOUD_RATE, targetRms = null } = {}) {
  let peak = 0;
  let sumOfSquares = 0;
  for (const sample of floatSamples) {
    peak = Math.max(peak, Math.abs(sample));
    sumOfSquares += sample * sample;
  }
  const rms = Math.sqrt(sumOfSquares / floatSamples.length);
  const scale = peak === 0 ? 0 : Math.min(targetRms === null ? Infinity : targetRms / rms, PEAK / peak);
  const dataBytes = floatSamples.length * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataBytes, 40);
  floatSamples.forEach((sample, i) => buffer.writeInt16LE(Math.round(sample * scale * 32767), 44 + i * 2));
  return buffer;
}

const loud = { targetRms: LOUD_RMS };
const melody = { rate: MELODY_RATE };
const SOUNDS = {
  dawn: [buildDawn, melody],
  harbor: [buildHarbor, melody],
  lantern: [buildLantern, melody],
  meadow: [buildMeadow, melody],
  bell: [buildBell, loud],
  chime: [buildChime, loud],
  pulse: [buildPulse, loud],
};
for (const [id, [build, options]] of Object.entries(SOUNDS)) {
  writeFileSync(join(soundsDir, `${id}.wav`), encodeWav(build(), options));
}
console.log(`wrote app/public/sounds/{${Object.keys(SOUNDS).join(',')}}.wav`);
