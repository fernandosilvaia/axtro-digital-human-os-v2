"use strict";

const $ = id => document.getElementById(id);
const face = $("face");
const draw = face.getContext("2d");
const note = text => { $("status").textContent = text; };
const hint = $("hint").textContent;
const kokoro = location.origin === "http://127.0.0.1:3189";
const voice = kokoro ? " · Kokoro" : "";
if (kokoro) {
  document.title = "Lia ao vivo · Kokoro";
  $("mode").textContent += voice;
  document.querySelector("#intro .label").textContent += " · Voz Kokoro";
}
let session;

function showTimings(run) {
  if (run.connectedAt == null) return;
  const elapsed = ((performance.now() - run.connectedAt) / 1000).toFixed(1).replace(".", ",");
  $("timings").textContent = "Conexão " + elapsed + " s" +
    (run.delays.length ? " · Respostas por voz ≈ " + run.delays.join(" ms, ") + " ms" : "");
}

// First audible 20 ms block at 24 kHz, using the same RMS floor as capture.js.
function leadingSilenceMs(samples) {
  for (let offset = 0; offset + 480 <= samples.length; offset += 480) {
    let power = 0;
    for (let i = offset; i < offset + 480; i++) power += samples[i] ** 2;
    if (power >= 480 * (.009 * 32768) ** 2) return offset / 24;
  }
  return null;
}

function send(run, data) {
  if (session !== run || run.ws.readyState !== WebSocket.OPEN || run.ws.bufferedAmount > 700000) {
    finish(run, "Conexão indisponível. Entre novamente.");
    return;
  }
  run.ws.send(JSON.stringify(data));
}

function clearFace(turn) {
  clearTimeout(turn.timer);
  turn.bitmap?.close();
  turn.bitmap = null;
  face.hidden = true;
  delete face.dataset.frame;
  draw?.clearRect(0, 0, face.width, face.height);
}

function stopTurn(run, notify) {
  const turn = run.turn;
  run.turn = null;
  if (!turn) return;
  clearTimeout(turn.measure);
  if (turn.audio) {
    turn.audio.onended = null;
    turn.audio.stop();
    turn.audio.disconnect();
    run.mic?.node?.port.postMessage("idle");
  }
  clearFace(turn);
  $("interrupt").disabled = true;
  if (notify && !turn.done) send(run, {type:"cancel", g:++run.g});
}

function micOff(run) {
  const mic = run.mic;
  run.mic = null;
  if (mic) {
    clearTimeout(mic.limit);
    mic.stream?.getTracks().forEach(track => track.stop());
    mic.input?.disconnect();
    mic.node?.disconnect();
    mic.node?.port.close();
  }
  $("mic").textContent = "Ligar microfone";
  $("mic").setAttribute("aria-pressed", "false");
}

function finish(run, message) {
  if (!run || session !== run) return;
  showTimings(run);
  $("rating").hidden = !run.delays.length;
  session = null;
  $("avatar").hidden = true;
  $("avatar").removeAttribute("src");
  $("mode").textContent = "Lia · Agente de IA" + voice;
  clearInterval(run.clock);
  clearTimeout(run.limit);
  clearTimeout(run.connect);
  stopTurn(run, false);
  micOff(run);
  if (run.ws.readyState === WebSocket.OPEN) run.ws.send('{"type":"end"}');
  run.ws.close();
  run.ctx?.close().catch(() => {});
  $("intro").hidden = false;
  $("stage").hidden = $("controls").hidden = $("actions").hidden = true;
  $("clock").textContent = "05:00";
  $("heard").textContent = $("reply").textContent = $("notice").textContent = $("question").value = "";
  $("consent").checked = false;
  $("start").disabled = true;
  note(message);
}

function resetStatus(run) {
  note(run.mic?.node ? "Microfone ligado. Pode falar." : "Sua vez. Ligue o microfone ou digite.");
}

function submit(run, body, speechEnd) {
  stopTurn(run, false);
  const g = ++run.g;
  run.turn = {g, latest:-1, decoding:0, speechEnd};
  $("heard").textContent = body.text || "";
  $("reply").textContent = $("notice").textContent = "";
  $("interrupt").disabled = false;
  note(body.pcm ? "Ouvindo sua pergunta…" : "Lia está pensando…");
  send(run, {g, ...body});
}

function audio(run, turn, bytes) {
  const context = run.ctx;
  if (!context || context.state !== "running") {
    $("notice").textContent = "O áudio está indisponível. Leia a resposta da Lia.";
    return;
  }
  const samples = new Int16Array(bytes);
  const buffer = context.createBuffer(1, samples.length, 24000);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768;
  const source = turn.audio = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.onended = () => {
    if (run.turn !== turn || session !== run) return;
    source.disconnect();
    turn.audio = null;
    clearFace(turn);
    run.mic?.node?.port.postMessage("idle");
    $("interrupt").disabled = true;
    resetStatus(run);
  };
  run.mic?.node?.port.postMessage("playing");
  turn.start = context.currentTime + .065;
  source.start(turn.start);
  if (turn.speechEnd != null) {
    const now = performance.now();
    const untilPlay = (turn.start - context.currentTime) * 1000;
    const silence = leadingSilenceMs(samples);
    if (silence != null) {
      const delay = Math.round(now - turn.speechEnd + untilPlay + silence);
      turn.measure = setTimeout(() => {
        if (session !== run || run.turn !== turn || context.state !== "running") return;
        run.delays.push(delay);
        showTimings(run);
      }, Math.max(0, untilPlay + silence));
    }
  }
  note("Lia está falando.");
}

async function frame(run, turn, tick, encoded) {
  const delta = () => turn.start + tick * .04 - run.ctx.currentTime;
  if (!turn.audio || !draw || tick <= turn.latest || turn.decoding >= 2 || delta() < -.18 || delta() > .4) return;
  turn.decoding++;
  try {
    const image = await createImageBitmap(new Blob([encoded], {type:"image/jpeg"}));
    if (session !== run || run.turn !== turn || !turn.audio || tick <= turn.latest || delta() < -.18) {
      image.close();
      return;
    }
    if (turn.bitmap) {
      // A future frame must not perpetually displace one due to be shown first.
      if (delta() > .02) return image.close();
      clearTimeout(turn.timer);
      turn.bitmap.close();
    }
    turn.bitmap = image;
    turn.latest = tick;
    turn.timer = setTimeout(() => {
      if (run.turn !== turn || !turn.audio || turn.bitmap !== image) return;
      if (delta() < -.18) {
        image.close();
        turn.bitmap = null;
        return;
      }
      const side = Math.min(image.width, image.height);
      draw.drawImage(image, (image.width-side)/2, (image.height-side)/2, side, side, 0, 0, face.width, face.height);
      face.hidden = false;
      face.dataset.frame = String(tick);
      image.close();
      turn.bitmap = null;
    }, Math.max(0, delta() * 1000));
  } catch {
    if (run.turn === turn) $("notice").textContent = "Falha na imagem. A voz continua.";
  } finally {
    turn.decoding--;
  }
}

function receive(run, data) {
  const turn = run.turn;
  if (data instanceof ArrayBuffer) {
    if (!turn || data.byteLength < 10 || data.byteLength > 2160009) return;
    const header = new DataView(data);
    if (header.getUint32(1) !== turn.g || turn.done) return;
    const kind = header.getUint8(0), tick = header.getUint32(5);
    if (kind === 1 && !turn.started && !tick && (data.byteLength - 9) % 2 === 0) {
      turn.started = true;
      audio(run, turn, data.slice(9));
    } else if (kind === 2) void frame(run, turn, tick, data.slice(9));
    return;
  }
  const event = JSON.parse(data);
  if (event.type === "end") return finish(run, "Conversa encerrada.");
  if (event.type === "error" && event.g === 0) return finish(run, event.text || "Sala indisponível.");
  if (event.type === "ready" && !run.ready && event.seconds === 300) {
    run.ready = true;
    run.connectedAt = performance.now();
    showTimings(run);
    if (/^\/[a-f0-9]{40}\.png$/.test(event.image)) {
      $("avatar").src = event.image;
      $("avatar").hidden = false;
      $("mode").textContent = (event.privatePortrait ? "Lia · IA com avatar da Pri" : "Lia · Agente de IA") + voice;
    }
    clearTimeout(run.connect);
    $("controls").hidden = false;
    $("mic").disabled = !event.mic || !run.ctx;
    $("hint").textContent = $("mic").disabled ? "Voz de entrada indisponível. Escreva sua pergunta." : hint;
    if (!event.video) $("notice").textContent = "Vídeo indisponível. A imagem permanecerá fixa.";
    return resetStatus(run);
  }
  if (!turn || event.g !== turn.g || turn.done) return;
  if (event.type === "heard") {
    $("heard").textContent = event.text;
    note("Lia está pensando…");
  }
  if (event.type === "reply") $("reply").textContent = event.text;
  if (event.type === "status" && event.text) $("notice").textContent = event.text;
  if (event.type === "error") {
    stopTurn(run, false);
    note(event.text || "Não consegui responder. Tente novamente.");
  }
  if (event.type === "done") {
    turn.done = true;
    if (!turn.audio) {
      $("interrupt").disabled = true;
      resetStatus(run);
    }
  }
}

function base64(pcm) {
  const bytes = new Uint8Array(pcm.buffer);
  let raw = "";
  for (let i=0; i<bytes.length; i+=8192) raw += String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(raw);
}

$("mic").onclick = async () => {
  const run = session;
  if (!run?.ready) return;
  if (run.mic) {
    micOff(run);
    return note("Microfone desligado.");
  }
  const mic = run.mic = {};
  $("mic").textContent = "Cancelar ativação";
  note("Autorize o microfone no navegador.");
  const failed = () => {
    if (run.mic !== mic) return;
    micOff(run);
    note("Microfone indisponível. Tente ligar de novo ou digite.");
  };
  mic.limit = setTimeout(failed, 20000);
  try {
    await run.ctx.resume();
    if (run.mic !== mic) return;
    run.module ??= run.ctx.audioWorklet.addModule("/capture.js");
    await run.module;
    if (run.mic !== mic) return;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio:{channelCount:1, echoCancellation:true, noiseSuppression:true, autoGainControl:true}, video:false
    });
    if (run.mic !== mic) return stream.getTracks().forEach(t => t.stop());
    mic.stream = stream;
    stream.getTracks().forEach(track => { track.onended = failed; });
    mic.input = run.ctx.createMediaStreamSource(stream);
    mic.node = new AudioWorkletNode(run.ctx, "local-speech");
    mic.node.onprocessorerror = failed;
    if (run.turn?.audio) mic.node.port.postMessage("playing");
    mic.node.port.onmessage = ({data}) => {
      if (run.mic !== mic || session !== run) return;
      if (data === "onset") {
        stopTurn(run, true);
        note("Ouvindo…");
      } else if (data instanceof Int16Array && data.length >= 1600 && data.length <= 240000) {
        // capture.js flushes after exactly 34 quiet 20 ms blocks, or at the hard cap.
        // A capped turn has no reliable endpoint and does not count as a latency sample.
        const speechEnd = data.length < 240000 ? performance.now() - 34 * 20 : undefined;
        submit(run, {type:"audio", pcm:base64(data)}, speechEnd);
      }
    };
    mic.input.connect(mic.node).connect(run.ctx.destination);
    clearTimeout(mic.limit);
    $("mic").textContent = "Desligar microfone";
    $("mic").setAttribute("aria-pressed", "true");
    resetStatus(run);
  } catch { failed(); }
};

$("ask").onsubmit = event => {
  event.preventDefault();
  const text = $("question").value.trim();
  if (!session?.ready || !text) return;
  if (session.mic) micOff(session);
  $("question").value = "";
  submit(session, {type:"text", text});
};

$("interrupt").onclick = () => {
  if (!session) return;
  stopTurn(session, true);
  note("Fala interrompida. Sua vez.");
};
$("end").onclick = () => finish(session, "Conversa encerrada.");
const access = location.hash.slice(1);
history.replaceState(null, "", "/");
if (!/^[a-f0-9]{64}$/.test(access)) {
  $("consent").disabled = true;
  note("Abra a sala pelo arquivo " + (kokoro ? "Abrir-Kokoro.command" : "Abrir.command") + " do Mac para ter acesso ao teste privado.");
}
$("consent").onchange = () => { $("start").disabled = !$("consent").checked; };
$("start").onclick = () => {
  if (session || !$("consent").checked) return;
  $("timings").textContent = $("naturalness").value = "";
  $("rating").hidden = true;
  $("start").disabled = true;
  let ws;
  try { ws = new WebSocket(kokoro ? "ws://127.0.0.1:3189/live" : "ws://127.0.0.1:3188/live", access); }
  catch { note("Sala indisponível. Reinicie a Lia."); $("start").disabled = false; return; }
  const run = session = {ws, g:0, delays:[]};
  try {
    run.ctx = new AudioContext({sampleRate:48000});
    run.ctx.resume().catch(() => {});
  } catch { /* Text-only mode. */ }
  $("intro").hidden = true;
  $("stage").hidden = $("actions").hidden = false;
  note("Preparando a Lia neste Mac…");
  ws.binaryType = "arraybuffer";
  ws.onopen = () => {
    if (session === run) send(run, {type:"start", consent:true, version:1});
  };
  ws.onmessage = ({data}) => {
    if (session !== run) return;
    try { receive(run, data); }
    catch { finish(run, "Resposta inválida. Entre novamente."); }
  };
  ws.onclose = () => finish(run, "Conexão encerrada. Entre novamente para continuar.");
  run.connect = setTimeout(() => finish(run, "Não consegui abrir a sala. Tente de novo."), 45000);
  const until = performance.now() + 300000;
  run.limit = setTimeout(() => finish(run, "Fim dos cinco minutos."), 300000);
  run.clock = setInterval(() => {
    showTimings(run);
    const left = Math.max(0, Math.ceil((until-performance.now())/1000));
    $("clock").textContent = "0" + Math.floor(left/60) + ":" + String(left%60).padStart(2,"0");
  }, 1000);
};

window.addEventListener("pagehide", () => finish(session, "Conversa encerrada."));
document.addEventListener("visibilitychange", () => {
  if (document.hidden && session?.mic) {
    micOff(session);
    note("Microfone desligado ao sair desta aba.");
  }
});
