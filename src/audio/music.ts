import { noteOf, type Pattern } from '../core';

/** Schedule this far ahead, in real seconds, so that notes are on time whatever the frame rate. */
const AHEAD = 0.12;
/** A jump in time bigger than this means someone has moved the scrubber. */
const JUMP = 0.3;

/** The frequency of a MIDI note. */
const pitch = (note: number): number => 440 * 2 ** ((note - 69) / 12);

/** A ball that hits a surface this fast, in metres per second, is as loud as they get. */
const LOUDEST = 7;

/**
 * Plays a pattern off its surfaces. Each surface has its own note, and the harder it is hit, the louder.
 */
export class Music {
  private readonly context = new AudioContext();
  private readonly output: AudioNode;
  private last = 0;
  /** Bounces before this time in the pattern have been dealt with. */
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
    if (!playing || time < this.last || time - this.last > JUMP * speed) this.done = time;
    this.last = time;
    if (!playing) return;

    const until = time + AHEAD * speed;
    if (until <= this.done) return;
    for (const bounce of pattern.bouncesBetween(this.done, until)) {
      // From the front, the juggler's right is on the left.
      const at = this.context.currentTime + (bounce.time - time) / speed;
      this.play(pitch(noteOf(pattern.surfaces, bounce.surface)), Math.min(1, bounce.speed / LOUDEST), Math.max(-0.8, Math.min(0.8, -bounce.position.x / 2)), at);
    }
    this.done = until;
  }

  dispose(): void {
    void this.context.close();
  }

  /** Something like a marimba: a soft fundamental with a short, bright overtone. */
  private play(frequency: number, strength: number, pan: number, at: number): void {
    const { context } = this;
    const start = Math.max(at, context.currentTime);
    const panner = new StereoPannerNode(context, { pan });
    panner.connect(this.output);
    const loudness = 0.03 + 0.5 * strength ** 2;
    const partials = [
      { ratio: 1, gain: loudness, length: 1.1 },
      { ratio: 3.93, gain: loudness * 0.28, length: 0.12 },
    ];
    partials.forEach(({ ratio, gain, length }, i) => {
      const envelope = new GainNode(context, { gain: 0 });
      envelope.gain.setValueAtTime(0, start);
      envelope.gain.linearRampToValueAtTime(gain, start + 0.004);
      envelope.gain.exponentialRampToValueAtTime(0.0001, start + length);
      const tone = new OscillatorNode(context, { frequency: frequency * ratio });
      tone.connect(envelope).connect(panner);
      tone.start(start);
      tone.stop(start + length);
      if (i === 0) tone.onended = () => panner.disconnect();
    });
  }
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
