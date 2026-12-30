import type { Pattern } from '../core';

/** Schedule this far ahead, in real seconds, so that notes are on time whatever the frame rate. */
const AHEAD = 0.12;
/** A jump in time bigger than this means someone has moved the scrubber. */
const JUMP = 0.3;

/** Major pentatonic, where nothing clashes. Each extra beat of height is the next note up. */
const SCALE = [0, 2, 4, 7, 9];
const LOWEST = 130.8; // C3
const pitch = (value: number): number =>
  LOWEST * 2 ** (Math.floor(value / SCALE.length) + SCALE[value % SCALE.length] / 12);

interface Note {
  value: number;
  held: boolean;
  pan: number;
}

/** Plays a pattern: every catch is a note, and the higher the throw to come, the higher the note. */
export class Music {
  private readonly context = new AudioContext();
  private readonly output: AudioNode;
  /** What sounds on each beat of the pattern. */
  private beats: Note[][] = [];
  private pattern?: Pattern;
  private last = 0;
  /** Notes before this time in the pattern have been dealt with. */
  private done = 0;

  constructor() {
    const { context } = this;
    void context.resume();
    const limiter = new DynamicsCompressorNode(context, { threshold: -14, ratio: 6 });
    const dry = new GainNode(context, { gain: 0.5 });
    const wet = new GainNode(context, { gain: 0.22 });
    dry.connect(limiter).connect(context.destination);
    dry.connect(new ConvolverNode(context, { buffer: room(context) })).connect(wet).connect(limiter);
    this.output = dry;
  }

  /** Call on every frame. */
  follow(pattern: Pattern, time: number, speed: number, playing: boolean): void {
    if (pattern !== this.pattern) {
      const gone = this.pattern && this.last - time;
      // The next act of a routine carries on from a whole period earlier. Anything else starts again.
      if (gone && Math.abs(gone - this.pattern!.period) < JUMP) {
        this.done -= this.pattern!.period;
        this.last = time;
      } else this.done = time;
      this.pattern = pattern;
      this.beats = notesOf(pattern);
    }
    if (!playing || time < this.last || time - this.last > JUMP * speed) this.done = time;
    this.last = time;
    if (!playing) return;

    const { beat } = pattern.spec;
    const until = time + AHEAD * speed;
    for (let n = Math.ceil(this.done / beat); n * beat < until; n++) {
      const at = this.context.currentTime + (n * beat - time) / speed;
      for (const note of this.beats[n % this.beats.length]) this.play(note, at);
    }
    this.done = Math.max(this.done, until);
  }

  dispose(): void {
    void this.context.close();
  }

  /** Something like a marimba: a soft fundamental with a short, bright overtone. */
  private play({ value, held, pan }: Note, at: number): void {
    const { context } = this;
    const start = Math.max(at, context.currentTime);
    const panner = new StereoPannerNode(context, { pan });
    panner.connect(this.output);
    const loudness = held ? 0.12 : 0.42;
    const partials = [
      { ratio: 1, gain: loudness, length: 0.5 + value * 0.09 },
      { ratio: 3.93, gain: loudness * 0.28, length: 0.12 },
    ];
    partials.forEach(({ ratio, gain, length }, i) => {
      const envelope = new GainNode(context, { gain: 0 });
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(gain, start + 0.004);
      envelope.gain.exponentialRampToValueAtTime(0.0001, start + length);
      const tone = new OscillatorNode(context, { frequency: pitch(value) * ratio });
      tone.connect(envelope).connect(panner);
      tone.start(start);
      tone.stop(start + length);
      if (i === 0) tone.onended = () => panner.disconnect();
    });
  }
}

function notesOf({ schedule, jugglerCount }: Pattern): Note[][] {
  const beats: Note[][] = Array.from({ length: schedule.period }, () => []);
  for (const { beat, side, juggler, tosses } of schedule.visits) {
    const hand = side === 'left' ? -0.35 : 0.35;
    const place = jugglerCount > 1 ? (juggler / (jugglerCount - 1)) * 2 - 1 : 0;
    for (const { spec } of tosses)
      beats[beat].push({ value: spec.value, held: spec.held, pan: place * 0.55 + hand * (jugglerCount > 1 ? 0.5 : 1) });
  }
  return beats;
}

/** A small room to play in: noise that dies away. */
function room(context: BaseAudioContext): AudioBuffer {
  const length = context.sampleRate * 1.4;
  const buffer = new AudioBuffer({ numberOfChannels: 2, length, sampleRate: context.sampleRate });
  for (let channel = 0; channel < 2; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 3;
  }
  return buffer;
}
