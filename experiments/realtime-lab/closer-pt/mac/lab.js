"use strict";
const $ = id => document.getElementById(id);
const screenEl = $("screen");
let generation = 0, session = null, reading = null, pending = null, deadline;
const note = text => { $("status").textContent = text; };
function release() {
  if (reading) {
    clearTimeout(reading.timer);
    reading.stream.getTracks().forEach(track => track.stop());
    reading.context?.close().catch(() => {});
    reading = null;
  }
  $("mic").textContent = "Falar com a Lia";
}
function cancel() {
  generation++;
  release();
  pending?.abort();
  pending = null;
  screenEl.onended = screenEl.onerror = null;
  screenEl.pause();
  screenEl.removeAttribute("src");
  screenEl.load();
  note("Fala interrompida.");
}
function finish() {
  const active = !!session;
  session = null;
  clearTimeout(deadline);
  cancel();
  $("line").textContent = $("question").value = "";
  $("stage").hidden = true;
  $("entry").hidden = false;
  $("ok").checked = false;
  $("begin").disabled = true;
  note("Ensaio encerrado.");
  if (active) fetch("/close", {method:"POST", keepalive:true}).catch(() => {});
}
function play(topic) {
  if (!session || !Object.hasOwn(session.lines,topic)) return;
  cancel();
  const current = generation;
  $("line").textContent = session.lines[topic];
  function attempt(format) {
    if (generation !== current) return;
    const next = () => {
      if (generation !== current || screenEl.getAttribute("src") !== topic + format) return;
      if (format === ".mp4") attempt(".wav");
      else {
        screenEl.onerror = null;
        note("Áudio indisponível. Leia a resposta acima.");
      }
    };
    screenEl.onended = () => { if (current === generation) topic === "stop" ? finish() : note("Sua vez."); };
    screenEl.onerror = next;
    screenEl.src = topic + format;
    note(format === ".mp4" ? "Lia está falando." : "Vídeo indisponível. Apenas voz.");
    screenEl.play().catch(next);
  }
  attempt(".mp4");
}
async function processSpeech() {
  if (!reading || !session) return;
  const {chunks, seq} = reading;
  release();
  const audio = new Blob(chunks,{type:"application/octet-stream"});
  if (audio.size < 3200) return note("Fale um pouco mais e tente de novo.");
  note("Reconhecendo a pergunta neste computador…");
  await ask("hear", seq, audio);
}
$("ask").onsubmit = event => {
  event.preventDefault();
  const text = $("question").value.trim();
  if (!text || !session) return;
  cancel();
  $("question").value = "";
  note("Interpretando a pergunta localmente…");
  ask("ask", generation, text);
};
async function ask(route, seq, body) {
  pending = new AbortController();
  try {
    const result = await fetch("/" + route + "/" + seq, {method:"POST", signal:pending.signal, body});
    if (!result.ok) throw Error();
    const data = await result.json();
    if (data.generation === seq && generation === seq) play(data.topic);
  } catch {
    if (generation === seq) note("Não consegui responder. Tente outra vez ou escolha uma pergunta abaixo.");
  }
}
$("mic").onclick = async () => {
  if (reading) return processSpeech();
  if (!session?.mic) return;
  cancel();
  const seq = generation;
  note("Permita acesso ao microfone.");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({audio:true, video:false});
    if (seq !== generation) return stream.getTracks().forEach(t => t.stop());
    const capture = reading = {stream, seq, chunks:[], count:0};
    reading.timer = setTimeout(processSpeech, 10000);
    $("mic").textContent = "Terminei de falar";
    note("Microfone ligado por até dez segundos…");
    const context = reading.context = new AudioContext({sampleRate:16000});
    await context.audioWorklet.addModule("capture.js");
    if (seq !== generation || reading !== capture) return;
    const node = new AudioWorkletNode(context,"capture");
    node.port.onmessage = event => {
      if (seq !== generation || reading !== capture) return;
      const chunk = event.data.subarray(0, 160000 - reading.count);
      reading.chunks.push(chunk);
      reading.count += chunk.length;
      if (reading.count >= 160000) processSpeech();
    };
    context.createMediaStreamSource(stream).connect(node).connect(context.destination);
    note("Ouvindo…");
  } catch {
    if (seq === generation) { release(); note("Microfone indisponível. Escolha uma pergunta."); }
  }
};
$("ok").onchange = () => { $("begin").disabled = !$("ok").checked; };
$("begin").onclick = async () => {
  if (!$("ok").checked || session) return;
  $("begin").disabled = $("ok").disabled = true;
  const seq = generation;
  try {
    const res = await fetch("/start",{method:"POST",headers:{"X-Lab-Consent":"synthetic-pt-v1"}});
    if (!res.ok) throw Error();
    const data = await res.json();
    if (seq !== generation) return;
    session = data;
    $("stage").hidden = $("mic").hidden = false;
    $("mic").disabled = !session.mic;
    $("entry").hidden = true;
    deadline = setTimeout(finish,session.seconds*1000);
    play("hello");
  } catch {
    note("Sala ocupada ou indisponível. Tente novamente em dois minutos.");
    $("begin").disabled = false;
  } finally { $("ok").disabled = false; }
};
$("pause").onclick = cancel;
$("end").onclick = finish;
$("options").onclick = event => play(event.target.dataset.topic);
window.addEventListener("pagehide", finish);
