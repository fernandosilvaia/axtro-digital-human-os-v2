// RMS gate on 20 ms blocks. Keep a short lead-in so onset detection doesn't clip syllables.
class LocalSpeech extends AudioWorkletProcessor {
  constructor() {
    super();
    this.frame = new Int16Array(320);
    this.total = this.count = this.offset = 0;
    this.noise = .002;
    this.playing = false;
    this.reset();
    this.port.onmessage = ({data}) => {
      if (data === "reset") this.reset();
      else this.playing = data === "playing";
    };
  }

  reset() {
    this.frames = [];
    this.onset = this.quiet = 0;
    this.active = false;
  }

  block() {
    let power = 0;
    for (const value of this.frame) power += value * value;
    const rms = Math.sqrt(power / this.frame.length) / 32768;
    const threshold = Math.max(this.playing ? .032 : .009, this.noise * 3);
    const voiced = rms >= threshold;
    this.frames.push(this.frame);
    this.frame = new Int16Array(320);
    if (!this.active) {
      if (this.frames.length > 14) this.frames.shift();
      this.onset = voiced ? this.onset + 1 : 0;
      if (!voiced && !this.playing) this.noise = .97 * this.noise + .03 * rms;
      if (this.onset < (this.playing ? 6 : 4)) return;
      this.active = true;
      this.port.postMessage("onset");
    }
    this.quiet = voiced ? 0 : this.quiet + 1;
    if (this.quiet >= 34 || this.frames.length === 750) {
      const result = new Int16Array(this.frames.length * 320);
      this.frames.forEach((part, i) => result.set(part, i * 320));
      this.reset();
      this.port.postMessage(result, [result.buffer]);
    }
  }

  process(inputs) {
    const input = inputs[0][0];
    if (!input) return true;
    for (const value of input) {
      this.total += value;
      this.count++;
      if (this.count < sampleRate / 16000) continue;
      this.frame[this.offset++] = Math.max(-32768, Math.min(32767, 32768 * this.total / this.count));
      this.total = this.count = 0;
      if (this.offset === 320) {
        this.offset = 0;
        this.block();
      }
    }
    return true;
  }
}
registerProcessor("local-speech", LocalSpeech);
