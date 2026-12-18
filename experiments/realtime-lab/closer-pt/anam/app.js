let access = location.hash.slice(1);
if (location.hash) history.replaceState(null, "", location.pathname);
const byId = id => document.getElementById(id);
const mode = document.documentElement.dataset.mode;
const live = mode === "anam";
const start = byId("start"), end = byId("end"), interrupt = byId("interrupt");
const objection = byId("objection"), consent = byId("consent"), mic = byId("mic");
const cost = byId("cost"), pin = byId("pin"), status = byId("status"), line = byId("line");
const video = document.querySelector("video"), fields = document.querySelector("fieldset");
if (!live || !/^[a-f0-9]{64}$/.test(access)) access = "";
if (access) pin.parentElement.remove();
byId("paid").hidden = !live;
byId("mode").textContent = live ? "Anam · vídeo e voz · conforme seu plano" : "Simulação local · só texto · sem custo";
let active;
const deadline = Number(document.documentElement.dataset.entryDeadline);

function ready() {
  if (live && !active && !fields.disabled && Date.now() >= deadline) {
    fields.disabled = true;
    access = pin.value = "";
    status.textContent = "A entrada expirou. Abra Conversar.command novamente no Mac.";
  }
  start.disabled = fields.disabled || !consent.checked ||
    (live && !(mic.checked && cost.checked && /^[A-Za-z0-9_-]{16,64}$/.test(access || pin.value)));
}
fields.oninput = ready;
if (live) setTimeout(ready, Math.max(0, deadline - Date.now()) + 1);

function simulation() {
  return {
    addListener() {},
    async stream() {
      line.textContent = "Oi, sou a Lia, assistente de IA da Axtro. Onde vocês mais perdem oportunidades de venda?";
      return [];
    },
    sendUserMessage() {
      line.textContent = "Faz sentido aproveitar a experiência dele. Quantos contatos ficam esperando enquanto ele atende outra pessoa?";
    },
    interruptPersona() { line.textContent = "Fala interrompida."; },
    async stopStreaming() {},
  };
}

async function connect(token) {
  if (!live) return simulation();
  await new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/sdk.js";
    script.onload = resolve;
    script.onerror = reject;
    document.head.append(script);
  });
  return window.anam.createClient(token, {
    api: { retry: { maxAttempts: 1 }, requestTimeoutMs: 8000 },
    metrics: { disableClientMetrics: true },
  });
}

function release(stream) {
  stream?.getTracks().forEach(track => track.stop());
}
function watchVoice(run) {
  try {
    const ctx = run.audioContext;
    const measure = stream => {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const frames = new Float32Array(analyser.fftSize);
      return () => {
        analyser.getFloatTimeDomainData(frames);
        let energy = 0;
        for (const value of frames) energy += value * value;
        return Math.sqrt(energy / frames.length);
      };
    };
    const local = measure(run.input), remote = measure(video.srcObject);
    run.monitor = setInterval(() => {
      if (run !== active || ctx.state !== "running") return;
      run.meter.local(local());
      run.meter.remote(remote());
    }, 50);
  } catch { run.meter?.unavailable(); }
}
async function stop(client) {
  try { await client?.stopStreaming(); } catch { /* Local tracks are already detached. */ }
}
function confirmSession(run, id) {
  if (active !== run) return void stop(run.client);
  if (typeof id !== "string" || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id) ||
      id !== run.client.getActiveSessionId?.()) return;
  const reference = byId("session-ref");
  reference.textContent = "Sessão Anam · " + id.slice(0, 8).toLowerCase();
  reference.hidden = false;
}
function finish(run, text) {
  if (!run || active !== run) return;
  active = undefined;
  clearInterval(run.monitor);
  run.audioContext?.close().catch(() => {});
  if (run.connectedAt != null) run.meter?.stop();
  clearTimeout(run.timeout);
  clearTimeout(run.limit);
  run.controller.abort();
  video.pause();
  release(video.srcObject);
  video.srcObject = null;
  video.hidden = true;
  release(run.input);
  void stop(run.client);
  end.disabled = interrupt.disabled = objection.hidden = true;
  status.textContent = text + " Reinicie o servidor para outro teste.";
  line.textContent = "Teste encerrado";
  if (live && run.connectedAt != null) {
    const seconds = Math.round((performance.now() - run.connectedAt) / 1000);
    const amount = (seconds / 60 * 0.16).toFixed(2).replace(".", ",");
    byId("estimate").textContent = `O navegador estimou ${seconds} s de conexão. ` +
      `Se todo esse tempo fosse excedente do Starter, custaria cerca de US$ ${amount}. ` +
      "Confira o consumo real no painel da Anam.";
  }
}

start.onclick = async () => {
  ready();
  if (start.disabled) return;
  fields.disabled = start.disabled = true;
  end.disabled = false;
  const headers = { "Content-Type": "application/json", "X-Lab": "closer-pt" };
  if (live) headers["X-Lab-Pin"] = access || pin.value;
  access = pin.value = "";
  const run = active = { controller: new AbortController() };
  run.timeout = setTimeout(() => finish(run, "Tempo de conexão esgotado."), 25_000);
  status.textContent = live ? "Autorize o microfone no navegador." : "Preparando o roteiro…";
  try {
    if (live) {
      try {
        run.meter = window.liaTiming.create();
        run.audioContext = new AudioContext();
        run.audioContext.resume().catch(() => run.meter.unavailable());
      } catch { run.meter?.unavailable(); }
      run.input = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      if (active !== run) return release(run.input);
      run.input.getTracks().forEach(track => {
        track.onended = () => finish(run, "O microfone foi desconectado.");
      });
    }
    status.textContent = "Conectando…";
    const response = await fetch("/session", {
      method: "POST", headers, signal: run.controller.signal, redirect: "error",
      body: JSON.stringify({ version: 1, mode, disclosure: true, consent: true, microphone: live, cost: live }),
    });
    if (!response.ok) throw new Error();
    const session = await response.json();
    if (active !== run) return;
    if (session.mode !== mode || session.seconds !== 120) throw new Error();
    run.limit = setTimeout(() => finish(run, "Limite de dois minutos atingido."), session.seconds * 1000);
    run.client = await connect(session.sessionToken);
    if (active !== run) return stop(run.client);
    if (live) {
      const events = window.anam.AnamEvent;
      if (events.SESSION_READY) run.client.addListener(events.SESSION_READY, id => confirmSession(run, id));
      run.client.addListener(events.CONNECTION_CLOSED, () => finish(run, "Conexão encerrada."));
      run.client.addListener(events.CONNECTION_ESTABLISHED, () => {
        if (active !== run) return void stop(run.client);
        run.connectedAt ??= performance.now();
      });
    }
    const streams = await run.client.stream(run.input);
    if (active !== run) {
      streams.forEach(release);
      return stop(run.client);
    }
    if (live) {
      run.connectedAt ??= performance.now();
      video.srcObject = new MediaStream(streams.flatMap(stream => stream.getTracks()));
      video.hidden = false;
      line.textContent = "";
      await video.play();
      if (active !== run) return;
      confirmSession(run, run.client.getActiveSessionId?.());
      watchVoice(run);
    }
    clearTimeout(run.timeout);
    status.textContent = live ? "Microfone ligado. Converse com a Lia." : "Escolha uma objeção para simular a resposta.";
    interrupt.disabled = false;
    objection.hidden = live;
  } catch {
    finish(run, live && !run.input ? "Microfone indisponível. Nenhuma sessão solicitada." : "Não foi possível iniciar o teste.");
  }
};

objection.onclick = () => active?.client.sendUserMessage(objection.textContent);
interrupt.onclick = () => {
  try {
    active?.client.interruptPersona();
    status.textContent = live ? "Interrupção solicitada. Pode falar." : "Fala interrompida.";
  } catch {
    finish(active, "Falha ao interromper.");
  }
};
end.onclick = () => finish(active, "Teste encerrado.");
window.addEventListener("pagehide", () => {
  access = pin.value = "";
  end.onclick();
  ready();
});
video.onerror = () => finish(active, "Falha de reprodução.");
