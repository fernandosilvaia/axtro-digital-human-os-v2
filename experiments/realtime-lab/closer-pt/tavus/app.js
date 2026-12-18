const $=id=>document.getElementById(id);
const pin=location.hash.slice(1);
history.replaceState(null,"","/");
const allowed=/^[a-f0-9]{64}$/.test(pin);
let state="initial", room, startedAt, clock, deadline, stopTiming, requested=false;
const status=text=>{ $("status").textContent=text; };
const current=()=>state==="starting";

// Never display Daily's raw message or URI. Both can include admission data.
function connectionFailure(error,stage) {
  const types=["ejected","nbf-room","nbf-token","exp-room","exp-token","no-room",
    "meeting-full","end-of-life","not-allowed","connection-error"];
  const phases=["load","join","reconnect","move","rtc-connection","room-lookup"];
  const code=types.includes(error?.type) ? error.type : "sem código";
  const phase=code==="connection-error" && phases.includes(error.details?.on) ? error.details.on : stage;
  return "Falha na sala da Tavus ("+phase+" · "+code+").";
}

function command(action) {
  return fetch("/control",{
    method:"POST",redirect:"error",keepalive:action==="end",
    headers:{"Content-Type":"application/json","X-Room":pin},
    body:JSON.stringify(action==="start"
      ? {version:1,action,disclosure:true,voice:true,cost:true,seconds:120}
      : {version:1,action}),
    signal:AbortSignal.timeout(25000),
  });
}

function enable() {
  $("start").disabled=!allowed || state!=="ready" || !$("consent").checked || !$("cost").checked;
}

function observeLevels() {
  if (!window.liaTiming) {
    $("timings").textContent="Medição de resposta indisponível.";
    return;
  }
  const meter=window.liaTiming.create();
  let active=true;
  function detach() {
    if (!active) return;
    active=false;
    try { room.stopLocalAudioLevelObserver(); } catch {}
    try { room.stopRemoteParticipantsAudioLevelObserver(); } catch {}
  }
  function unavailable() {
    if (!active) return;
    detach();
    meter.unavailable();
  }
  stopTiming=()=>{
    detach();
    meter.stop();
  };
  try {
    room.on("local-audio-level",({audioLevel})=>{
      if (active && Number.isFinite(audioLevel)) meter.local(audioLevel);
    });
    room.on("remote-participants-audio-level",({participantsAudioLevel})=>{
      if (!active || !participantsAudioLevel) return;
      const levels=Object.values(participantsAudioLevel);
      if (levels.every(Number.isFinite)) meter.remote(Math.max(0,...levels));
    });
    room.on("nonfatal-error",({type})=>{
      if (type==="local-audio-level-observer-error") unavailable();
    });
    Promise.resolve(room.startLocalAudioLevelObserver(100)).catch(unavailable);
    Promise.resolve(room.startRemoteParticipantsAudioLevelObserver(100)).catch(unavailable);
  } catch { unavailable(); }
}

async function stop(message) {
  if (state==="ended" || state==="initial" || state==="ready") return;
  state="ended";
  const connected=startedAt==null ? null : (performance.now()-startedAt)/1000;
  clearInterval(clock);
  clearTimeout(deadline);
  stopTiming?.();
  const done=requested ? command("end").then(r=>r.status===204,()=>false) : Promise.resolve(true);
  try { await Promise.race([room?.destroy(),new Promise(resolve=>setTimeout(resolve,1500))]); } catch {}
  $("frame").replaceChildren();
  $("stage").hidden=true;
  $("summary").hidden=!requested;
  $("elapsed").textContent=connected==null ? "O navegador não confirmou a entrada." :
    "Tempo conectado no navegador: "+connected.toFixed(1).replace(".",",")+" segundos.";
  status("Encerrando…");
  const confirmed=await done;
  status(message+(confirmed ? "" : " Sem confirmação de encerramento. Confira a sessão na Tavus antes de repetir."));
}

function countdown() {
  const expires=performance.now()+120000;
  clock=setInterval(()=>{
    const seconds=Math.max(0,Math.ceil((expires-performance.now())/1000));
    $("clock").textContent="0"+Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
    if (!seconds) void stop("Limite de dois minutos atingido.");
  },250);
}

async function join() {
  enable();
  if ($("start").disabled) return;
  state="starting";
  $("intro").hidden=true;
  $("stage").hidden=false;
  status("Autorize o microfone. A câmera fica desligada.");
  deadline=setTimeout(()=>void stop("Tempo de conexão esgotado."),45000);
  try {
    // Test permission before consuming minutes. Daily acquires its own track on join.
    const input=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
    input.getTracks().forEach(t=>t.stop());
    if (!current()) return;
    status("Preparando a sala privada na Tavus…");
    requested=true;
    countdown();
    const reply=await command("start");
    if (!current()) return;
    if (!reply.ok) {
      if (reply.status===409) requested=false;
      const error=reply.status===402 ? "Verifique o saldo da Tavus." :
        reply.status===409 ? "Esta entrada já foi usada ou expirou." : "A Tavus não liberou a chamada.";
      return void stop(error);
    }
    const access=await reply.json();
    if (!current()) return;
    if (access.schema_version!=="2.0.0" || typeof access.url!=="string" || access.url.length>512 ||
        !/^https:\/\/tavus[.]daily[.]co\/[A-Za-z0-9_-]+$/.test(access.url) ||
        typeof access.meetingToken!=="string" || !/^[A-Za-z0-9_.-]{16,8192}$/.test(access.meetingToken) ||
        access.url.includes(access.meetingToken)) throw new Error();
    let stage="carregamento";
    status("Abrindo a sala da Tavus…");
    room=window.Daily.createFrame($("frame"),{
      showLeaveButton:true,showLocalVideo:false,iframeStyle:{width:"100%",height:"100%",border:"0"},
    });
    room.on("loaded",()=>{
      if (!current() || stage!=="carregamento") return;
      stage="sala carregada";
      status("Sala carregada. Se aparecer a opção de entrar, confirme na janela de vídeo.");
    });
    room.on("joining-meeting",()=>{
      if (!current()) return;
      stage="entrada";
      status("Conectando seu áudio à sala da Tavus…");
    });
    room.on("left-meeting",()=>void stop("Você saiu da sala."));
    room.on("error",event=>void stop(connectionFailure(event?.error,stage)));
    await room.join({url:access.url, token:access.meetingToken,userName:"Participante",startVideoOff:true,videoSource:false,startAudioOff:false});
    if (!current()) return;
    clearTimeout(deadline);
    state="joined";
    stage="conversa";
    startedAt=performance.now();
    status("Converse com a Lia. Você pode interromper e fazer outra pergunta.");
    observeLevels();
  } catch {
    if (requested) return void stop("Não foi possível entrar na sala.");
    if (!current()) return;
    clearTimeout(deadline);
    state="ready";
    $("stage").hidden=true;
    $("intro").hidden=false;
    status("Microfone indisponível. Nenhuma chamada solicitada. Permita o microfone e tente novamente.");
    enable();
  }
}
$("consent").onchange=$("cost").onchange=enable;
$("end").onclick=()=>void stop("Chamada encerrada no navegador.");
$("start").onclick=()=>void join();
window.addEventListener("pagehide",()=>void stop("Aba fechada."));
$("seconds").oninput=$("usd").oninput=()=>{
  const seconds=$("seconds").valueAsNumber, usd=$("usd").valueAsNumber;
  $("rate").textContent=seconds>0 && usd>=0 && Number.isFinite(usd*60/seconds) ?
    "US$ "+(usd*60/seconds).toFixed(4).replace(".",",")+" por minuto" : "";
};
if (allowed) {
  const sdk=document.createElement("script");
  sdk.src="/daily.js";
  sdk.onload=()=>{
    if (typeof window.Daily?.createFrame!=="function") return status("SDK de vídeo indisponível.");
    state="ready";
    $("cost").disabled=$("consent").disabled=false;
    enable();
  };
  sdk.onerror=()=>status("Não foi possível carregar o SDK de vídeo.");
  document.head.append(sdk);
} else status("Abra a sala pelo atalho da Tavus no Mac. O acesso é privado.");
