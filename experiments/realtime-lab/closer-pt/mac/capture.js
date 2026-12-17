class Capture extends AudioWorkletProcessor {
  process(inputs) {
    const samples = inputs[0][0];
    if (samples) this.port.postMessage(Int16Array.from(samples, x => Math.min(32767, Math.max(-32768, x * 32768))));
    return true;
  }
}
registerProcessor("capture", Capture);
