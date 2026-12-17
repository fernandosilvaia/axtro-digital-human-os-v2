const byId = id => document.getElementById(id);
const mode = document.documentElement.dataset.mode;
const live = mode === "anam";
const start = byId("start"), end = byId("end"), interrupt = byId("interrupt");
const objection = byId("objection"), consent = byId("consent"), mic = byId("mic");
const cost = byId("cost"), pin = byId("pin"), status = byId("status"), line = byId("line");
const video = document.querySelector("video"), fields = document.querySelector("fieldset");
byId("paid").hidden = !live;
byId("mode").textContent = live ? "Anam · vídeo e voz · uso pago" : "Simulação local · só texto · sem custo";
let active;

function ready() {
  start.disabled = fields.disabled || !consent.checked ||
    (live && !(mic.checked && cost.checked && /^[A-Za-z0-9_-]{16,64}$/.test(pin.value)));
}
fields.oninput = ready;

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
async function stop(client) {
  try { await client?.stopStreaming(); } catch { /* Local tracks are already detached. */ }
}
function finish(run, text) {
  if (!run || active !== run) return;
  active = undefined;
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
}

start.onclick = async () => {
  ready();
  if (start.disabled) return;
  fields.disabled = start.disabled = true;
  end.disabled = false;
  const headers = { "Content-Type": "application/json", "X-Lab": "closer-pt" };
  if (live) headers["X-Lab-Pin"] = pin.value;
  pin.value = "";
  const run = active = { controller: new AbortController() };
  run.timeout = setTimeout(() => finish(run, "Tempo de conexão esgotado."), 25_000);
  status.textContent = live ? "Autorize o microfone no navegador." : "Preparando o roteiro…";
  try {
    if (live) {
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
      run.client.addListener(events.CONNECTION_CLOSED, () => finish(run, "Conexão encerrada."));
      run.client.addListener(events.CONNECTION_ESTABLISHED, () => {
        if (active !== run) void stop(run.client);
      });
    }
    const streams = await run.client.stream(run.input);
    if (active !== run) {
      streams.forEach(release);
      return stop(run.client);
    }
    if (live) {
      video.srcObject = new MediaStream(streams.flatMap(stream => stream.getTracks()));
      video.hidden = false;
      line.textContent = "";
      await video.play();
      if (active !== run) return;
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
window.addEventListener("pagehide", end.onclick);
video.onerror = () => finish(active, "Falha de reprodução.");
