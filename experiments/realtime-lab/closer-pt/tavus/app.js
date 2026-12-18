(()=>{
"use strict";
const $=id=>document.getElementById(id);
const pin=location.hash.slice(1);
history.replaceState(null,"","/");
const allowed=/^[a-f0-9]{64}$/.test(pin);
let mic, detachMedia;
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

function observeLevels(presenter) {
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
      const level=participantsAudioLevel[presenter];
      if (Number.isFinite(level)) meter.remote(level);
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
  if (connected==null) {
    $("rating").hidden=true;
    $("timings").textContent="";
  }
  mic?.stop();
  detachMedia?.();
  $("resume-audio").hidden=true;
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

// One presenter, one audio output. A late track or play() from a previous
// source must never take over the current source, even if Daily reuses its id.
function remoteMedia() {
  let presenter, entered=false, disposed=false, observing=false, recovery;
  const slots={};
  const generations=new WeakMap();
  const latest={audio:0,video:0};
  const resume=$("resume-audio");
  function remove(kind) {
    const slot=slots[kind];
    if (!slot) return;
    delete slots[kind];
    slot.track.removeEventListener("ended",slot.ended);
    slot.element.pause();
    slot.element.srcObject=null;
    slot.element.remove();
  }
  function update() {
    if (disposed) return;
    resume.hidden=!Object.values(slots).some(slot=>slot.blocked);
    if (!resume.hidden) status("Clique para liberar a reprodução da Lia.");
    if (!entered) return;
    // The greeting can begin before the first video frame.
    if (!observing && slots.audio?.playing) {
      observing=true;
      observeLevels(presenter);
    }
    if (!slots.audio?.playing || !slots.video?.playing) {
      if (resume.hidden) status("Aguardando áudio e vídeo da Lia…");
      if (startedAt!=null) recovery??=setTimeout(()=>void stop("A transmissão da Lia foi interrompida."),8000);
      return;
    }
    clearTimeout(recovery);
    recovery=undefined;
    if (startedAt==null) {
      clearTimeout(deadline);
      state="joined";
      startedAt=performance.now();
    }
    status("Converse com a Lia. Você pode interromper e fazer outra pergunta.");
  }
  async function play(slot) {
    const {element,track}=slot;
    slot.blocked=false;
    try {
      await element.play();
      if (disposed || slots[track.kind]!==slot) return;
      slot.playing=true;
    } catch(error) {
      if (disposed || slots[track.kind]!==slot) return;
      if (error.name!=="NotAllowedError") return void stop("O navegador não conseguiu reproduzir a Lia.");
      slot.blocked=true;
    }
    update();
  }
  resume.onclick=()=>{
    for (const slot of Object.values(slots)) if (slot.blocked) void play(slot);
    update();
  };
  function stopped({track}) {
    if (disposed || !track || slots[track.kind]?.track!==track) return;
    remove(track.kind);
    update();
  }
  room.on("track-started",({participant,track,type})=>{
    if (disposed || participant?.local!==false || !track || track.readyState!=="live" ||
        (type!=="audio" && type!=="video") || type!==track.kind) return;
    const id=participant.session_id;
    if (typeof id!=="string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) return;
    presenter??=id;
    if (id!==presenter || slots[type]?.track===track) return;
    // Daily can restart the same unmuted track unless it has been replaced.
    if (!generations.has(track)) generations.set(track,++latest[type]);
    if (generations.get(track)!==latest[type]) return;
    remove(type);
    const element=document.createElement(type);
    element.muted=type==="video";
    element.playsInline=true;
    element.srcObject=new MediaStream([track]);
    $("frame").append(element);
    const slot=slots[type]={track,element,playing:false,blocked:false,ended:()=>stopped({track})};
    track.addEventListener("ended",slot.ended,{once:true});
    void play(slot);
    update();
  });
  room.on("track-stopped",stopped);
  room.on("participant-left",({participant})=>{
    if (!disposed && presenter && participant?.session_id===presenter) void stop("A Lia saiu da sala.");
  });
  detachMedia=()=>{
    disposed=true;
    clearTimeout(recovery);
    resume.onclick=null;
    remove("audio");
    remove("video");
  };
  return ()=>{ entered=true; update(); };
}

async function join() {
  enable();
  if ($("start").disabled) return;
  state="starting";
  $("intro").hidden=true;
  $("stage").hidden=false;
  status("Autorize o microfone. A câmera fica desligada.");
  deadline=setTimeout(()=>void stop("Tempo esgotado ao preparar o áudio e vídeo. Nenhuma chamada solicitada."),30000);
  try {
    const input=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
    if (!current()) return input.getTracks().forEach(track=>track.stop());
    [mic]=input.getAudioTracks();
    if (!mic || mic.readyState!=="live") throw new Error();
    mic.addEventListener("ended",()=>void stop("O microfone foi desconectado."),{once:true});
    let stage="carregamento";
    status("Verificando o cliente de vídeo antes de abrir a sala…");
    room=window.Daily.createCallObject({
      audioSource:mic,videoSource:false,startVideoOff:true,
      dailyConfig:{avoidEval:true},
    });
    room.on("left-meeting",()=>void stop("Você saiu da sala."));
    room.on("error",event=>void stop(connectionFailure(event?.error,stage)));
    const entered=remoteMedia();
    await room.load();
    if (!current()) return;
    if (mic.readyState!=="live") return void stop("Microfone desconectado. Nenhuma chamada solicitada.");
    clearTimeout(deadline);
    deadline=setTimeout(()=>void stop("Tempo de conexão esgotado."),45000);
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
    stage="entrada";
    status("Conectando seu áudio à sala da Tavus…");
    await room.join({url:access.url,token:access.meetingToken,userName:"Participante",startAudioOff:false});
    if (!current()) return;
    stage="transmissão";
    entered();
  } catch {
    if (!current()) return;
    if (requested) return void stop("Não foi possível entrar na sala.");
    if (mic) return void stop("Falha ao carregar o cliente de vídeo. Nenhuma chamada solicitada.");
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
    if (typeof window.Daily?.createCallObject!=="function") return status("SDK de vídeo indisponível.");
    state="ready";
    $("cost").disabled=$("consent").disabled=false;
    enable();
  };
  sdk.onerror=()=>status("Não foi possível carregar o SDK de vídeo.");
  document.head.append(sdk);
} else status("Abra a sala pelo atalho da Tavus no Mac. O acesso é privado.");

})();
