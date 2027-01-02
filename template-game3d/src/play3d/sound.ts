/** Sounds made in code: a run of notes, each [from Hz, to Hz, seconds]. No files. */
export type Note = [from: number, to: number, seconds: number];
let audio: AudioContext | null = null;
let volume = 0.06;

export function tone(notes: Note[], wave: OscillatorType = 'square', gain = 1): void {
  try {
    audio ??= new AudioContext();
    let at = audio.currentTime;
    for (const [from, to, seconds] of notes) {
      const osc = audio.createOscillator(), amp = audio.createGain();
      osc.type = wave; osc.frequency.setValueAtTime(from, at); osc.frequency.exponentialRampToValueAtTime(Math.max(1, to), at + seconds);
      amp.gain.setValueAtTime(volume * gain, at); amp.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
      osc.connect(amp).connect(audio.destination); osc.start(at); osc.stop(at + seconds); at += seconds;
    }
  } catch { /* a browser that will not play is not an error of the game */ }
}

/** A burst of noise: a hit, a landing, an explosion. */
export function noise(seconds = 0.12, gain = 1, lowpass = 1800): void {
  try {
    audio ??= new AudioContext();
    const n = Math.floor(audio.sampleRate * seconds), buf = audio.createBuffer(1, n, audio.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n);
    const src = audio.createBufferSource(), amp = audio.createGain(), filter = audio.createBiquadFilter();
    src.buffer = buf; filter.type = 'lowpass'; filter.frequency.value = lowpass; amp.gain.value = volume * 2.2 * gain;
    src.connect(filter).connect(amp).connect(audio.destination); src.start();
  } catch { /* as above */ }
}

/** The sounds most games need, by name. Give a game its own with `tone` and `noise`. */
export const sfx = {
  jump: () => tone([[330, 560, 0.11]]),
  land: () => noise(0.06, 0.5, 700),
  coin: () => tone([[990, 990, 0.05], [1320, 1320, 0.09]]),
  gem: () => tone([[660, 660, 0.07], [880, 880, 0.07], [1320, 1320, 0.16]], 'triangle'),
  swing: () => noise(0.09, 0.7, 3200),
  hit: () => { noise(0.1, 1, 1400); tone([[220, 70, 0.12]], 'sawtooth'); },
  hurt: () => tone([[320, 90, 0.28]], 'sawtooth'),
  spring: () => tone([[260, 900, 0.18]], 'triangle'),
  shoot: () => tone([[880, 220, 0.1]]),
  boom: () => { noise(0.35, 1.4, 900); tone([[140, 40, 0.3]], 'sawtooth'); },
  win: () => tone([[523, 523, 0.11], [659, 659, 0.11], [784, 784, 0.11], [1047, 1047, 0.3]]),
  lose: () => tone([[392, 392, 0.16], [330, 330, 0.16], [262, 196, 0.4]], 'triangle'),
  select: () => tone([[660, 880, 0.07]]),
  /** 0 is silent, 1 is the loudest the kit plays. */
  volume: (v: number) => { volume = 0.06 * Math.max(0, Math.min(1, v)); },
};
