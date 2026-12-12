const $ = s => document.querySelector(s);
const start = $("#start"), mic = $("#mic"), camera = $("#camera"), sound = $("#sound"), leave = $("#leave");
const video = $("video"), form = $("form"), note = $("#note"), status = $("#status");
const choices = $("#choices"), speech = $("#speech"), heard = $("#heard");
let ctx, player, capture, active = false, lastClip, topic = "", sequence = 0, pending, camSequence = 0;
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());
const show = msg => { status.textContent = msg; };
function silence() {
  if (player) { player.onended = null; player.stop(); player.disconnect(); player = null; }
  $("#lips").style.removeProperty("--open");
  sound.textContent = "Ouvir novamente";
}
function cancel() {
  ++sequence;
  pending?.abort();
  pending = null;
  capture?.(true);
  silence();
}
function play() {
  if (!lastClip || !active) return;
  silence();
  const source = ctx.createBufferSource();
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  source.buffer = lastClip;
  source.connect(analyser).connect(ctx.destination);
  player = source;
  show("Mary está falando");
  sound.textContent = "Interromper";
  const samples = new Float32Array(512);
  function animate() {
    if (source !== player) return;
    analyser.getFloatTimeDomainData(samples);
    const energy = Math.sqrt(samples.reduce((sum,v) => sum+v*v,0)/samples.length);
    $("#lips").style.setProperty("--open",Math.min(1.2,.18+energy*7));
    requestAnimationFrame(animate);
  }
  source.onended = () => {
    if (player !== source) return;
    silence();
    show("Sua vez");
  };
  source.start();
  animate();
}
sound.onclick = () => {
  if (player) { silence(); show("Sua vez"); }
  else { void ctx.resume(); play(); }
};
function button(label,handler) {
  const el = document.createElement("button");
  el.textContent = label;
  el.onclick = handler;
  choices.append(el);
}
function cameraOff() {
  ++camSequence;
  stopTracks(video.srcObject);
  video.srcObject = null;
  video.hidden = true;
  camera.textContent = "Ligar câmera";
}
camera.onclick = async () => {
  if (video.srcObject) return cameraOff();
  if (!active) return;
  const attempt = ++camSequence;
  camera.disabled = true;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({video:true,audio:false});
    if (!active || attempt !== camSequence) return stopTracks(stream);
    video.srcObject = stream;
    video.hidden = false;
    camera.textContent = "Desligar câmera";
    stream.getVideoTracks()[0].onended = () => { if (stream === video.srcObject) cameraOff(); };
  } catch { if (attempt === camSequence) note.textContent = "Câmera indisponível. A conversa pode continuar."; }
  finally { if (attempt === camSequence) camera.disabled = false; }
};
function end() {
  active = false;
  cancel();
  cameraOff();
  void ctx?.close();
  ctx = lastClip = null;
  topic = "";
  for (const el of [mic,camera,sound,leave,form,heard,$("ul")]) el.hidden = true;
  $("input").value = heard.textContent = "";
  $("ul").replaceChildren();
  choices.replaceChildren();
  start.hidden = false;
  start.textContent = "Novo ensaio";
  $("#chapter").textContent = "BILLION INSURANCE GROUP";
  $("h1").textContent = "Até a próxima";
  speech.textContent = "Obrigada pelo seu tempo. Nenhum pedido foi enviado.";
  show("Ensaio encerrado");
  note.textContent = "Microfone e câmera desligados.";
}
function render(turn) {
  topic = turn.topic;
  heard.hidden = !turn.text;
  heard.textContent = turn.text ? "Você · "+turn.text : "";
  $("h1").textContent = turn.card?.title || "Vamos reformular?";
  $("#chapter").textContent = "SEGURO DE VIDA";
  const list = $("ul");
  list.replaceChildren();
  for (const s of turn.card?.bullets ?? []) {
    const li = document.createElement("li");
    li.textContent = s;
    list.append(li);
  }
  list.hidden = !list.children.length;
  speech.textContent = turn.speech;
  choices.replaceChildren();
  if (turn.review) button("Simular pedido de revisão",() => {
    silence(); show("Ensaio");
    speech.textContent = "Simulação de revisão com agente licenciado. Você quer ensaiar a confirmação? Nada será registrado.";
    choices.replaceChildren();
    button("Confirmar simulação",() => {
      speech.textContent = "Ensaio concluído. Nenhum pedido foi enviado e nenhuma cobertura foi contratada.";
      choices.replaceChildren();
    });
    button("Agora não",() => render(turn));
  });
  for (const option of turn.choices) button(option,() => option === "Encerrar" ? end() : ask(option));
}
async function ask(body) {
  if (!active) return;
  cancel();
  const attempt = sequence;
  const audio = typeof body !== "string";
  pending = new AbortController();
  sound.hidden = true;
  lastClip = null;
  choices.replaceChildren();
  show(audio ? "Ouvindo sua pergunta…" : "Preparando a resposta…");
  note.textContent = "Toque em Falar para interromper ou fazer outra pergunta.";
  try {
    const response = await fetch("/turn",{method:"POST",headers:{"X-Mary":"local","X-Topic":topic,
      "Content-Type":audio?"application/octet-stream":"text/plain"},body,signal:AbortSignal.any([pending.signal,AbortSignal.timeout(22000)])});
    if (!response.ok) throw Error();
    const turn = await response.json();
    if (attempt !== sequence) return;
    if (turn.ended) return end();
    render(turn);
    show("Sua vez");
    if (!turn.clip || !ctx) { note.textContent = "Voz indisponível. Continue pelo texto."; return; }
    const buffer = await ctx.decodeAudioData(Uint8Array.from(atob(turn.clip),c => c.charCodeAt(0)).buffer);
    if (attempt !== sequence) return;
    lastClip = buffer;
    sound.hidden = false;
    if (ctx.state === "running") play();
    else note.textContent = "Toque em Ouvir novamente para liberar o som.";
  } catch {
    if (attempt === sequence) {
      show("Tente novamente");
      note.textContent = "Não consegui concluir. Repita a pergunta ou use o texto.";
    }
  }
}
mic.onclick = async () => {
  if (!active) return;
  if (capture) return capture(false);
  cancel();
  const attempt = sequence;
  sound.hidden = true;
  mic.disabled = true;
  choices.replaceChildren();
  show("Preparando microfone…");
  let stream;
  try {
    if (ctx.sampleRate !== 16000) throw Error();
    await ctx.resume();
    await ctx.audioWorklet.addModule("/mic.js");
    if (sequence !== attempt) return;
    stream = await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:false});
    if (sequence !== attempt) return stopTracks(stream);
    const node = new AudioWorkletNode(ctx,"capture");
    const source = ctx.createMediaStreamSource(stream);
    const samples = new Int16Array(16000*15);
    let offset = 0, voiced = 0, quiet = 0;
    const timeout = setTimeout(() => finish(false),15000);
    function finish(discard) {
      if (capture !== finish) return;
      clearTimeout(timeout);
      capture = null;
      node.port.onmessage = null;
      source.disconnect(); node.disconnect();
      stopTracks(stream);
      mic.textContent = "Falar";
      if (discard || attempt !== sequence) return;
      if (voiced < 1600) {
        show("Sua vez");
        note.textContent = "Não detectei fala. Tente novamente ou digite sua pergunta.";
        sound.hidden = !lastClip;
        return;
      }
      void ask(samples.slice(0,offset).buffer);
    }
    capture = finish;
    node.port.onmessage = ({data}) => {
      if (attempt !== sequence) return;
      let energy = 0;
      for (const v of data) {
        if (offset === samples.length) break;
        samples[offset++] = Math.round(Math.min(1,Math.max(-1,v))*32767);
        energy += v*v;
      }
      if (energy > .00012*data.length) { voiced += data.length; quiet = 0; }
      else quiet += data.length;
      if (offset === samples.length || (voiced >= 1600 && quiet > 15200)) finish(false);
    };
    source.connect(node).connect(ctx.destination);
    show("Microfone ligado");
    mic.textContent = "Enviar fala";
    note.textContent = "Fale por até 15 segundos. Faça uma pausa para enviar ou toque em Enviar fala.";
  } catch {
    stopTracks(stream);
    if (sequence === attempt) { capture?.(true); show("Sem microfone"); note.textContent = "Verifique a permissão de microfone ou digite sua pergunta."; }
  } finally { if (active) mic.disabled = false; }
};
form.onsubmit = e => {
  e.preventDefault();
  const text = $("input").value.trim();
  if (!text) return;
  $("input").value = "";
  void ask(text);
};
start.onclick = () => {
  if (active) return;
  active = true;
  try { ctx = new AudioContext({sampleRate:16000}); void ctx.resume(); } catch { ctx = null; }
  start.hidden = true;
  for (const el of [mic,camera,leave,form]) { el.hidden = false; el.disabled = false; }
  void ask("");
};
leave.onclick = end;
window.addEventListener("pagehide",end);
document.addEventListener("visibilitychange",() => { if (document.hidden && active) end(); });
