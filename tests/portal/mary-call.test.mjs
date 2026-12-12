import test from "node:test";
import assert from "node:assert/strict";
import {answer, wave, maxBytes} from "../../experiments/mary-call/turn.mjs";

test("Mary voice practice handles transcribed names, follow-ups and safe exits",()=>{
  assert.equal(answer("").topic,"open");
  assert.equal(answer("como funciona o termo life?").topic,"term");
  assert.equal(answer("e o I U L?").topic,"iul");
  assert.equal(answer("sim","iul").topic,"costs");
  assert.equal(answer("qual é a diferença entre os dois seguros?").topic,"compare");
  assert.match(answer("Quem recebe?").speech,/beneficiários/);
  assert.match(answer("qual é melhor para mim?","budget").speech,/adicionais/);
  assert.equal(answer("Quero contratar").review,true);
  assert.equal(answer("Não quero contratar").ended,true);
  assert.equal(answer("Quero contratar mas quero parar").ended,true);
  assert.equal(answer("Quero contratar","stop").ended,true);
  assert.doesNotMatch(JSON.stringify(answer("<script>injected</script>")),/injected/);
});
test("recognizer input is bounded 16 kHz mono PCM without caller-provided metadata",()=>{
  const pcm = Buffer.alloc(maxBytes,4);
  const wav = wave(pcm);
  assert.equal(wav.readUInt32LE(24),16000);
  assert.equal(wav.readUInt16LE(22),1);
  assert.equal(wav.readUInt32LE(40),maxBytes);
  assert.deepEqual(wav.subarray(44),pcm);
  for (const size of [0,3100,4101,maxBytes+2]) assert.throws(()=>wave(Buffer.alloc(size)));
});
