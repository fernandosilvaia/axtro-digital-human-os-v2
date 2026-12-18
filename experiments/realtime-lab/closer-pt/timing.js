"use strict";

// Browser-local only. Receive normalized levels, never audio buffers or transcripts.
window.liaTiming = {
  create(now = () => performance.now()) {
    const output = document.getElementById("timings");
    const rating = document.getElementById("rating");
    const natural = document.getElementById("naturalness");
    const gaps = [];
    let active = true, failed = false, greeted = false, lastLocal = -Infinity, lastRemote = -Infinity;
    let localStart, speechEnd, pending = false, onset, replyBlocked = false;
    if (rating) rating.hidden = true;
    if (natural) natural.value = "";
    function paint() {
      if (!output) return;
      output.textContent = gaps.length ? "Pausas aproximadas até a voz da Lia · " + gaps.join(" / ") + " ms"
        : failed ? "Medição de voz indisponível." : !active ? "Sem par de falas medido."
        : greeted ? "Aguardando uma pergunta e uma resposta." : "Aguardando a saudação da Lia.";
    }
    paint();
    return {
      local(level) {
        if (!active || !greeted || failed || !Number.isFinite(level) || level < 0.012) return;
        const t = now();
        if (t - lastLocal > 260) localStart = t;
        lastLocal = t;
        if (t - localStart >= 95) {
          speechEnd = t;
          pending = true;
          onset = undefined;
          replyBlocked = t - lastRemote < 230;
        }
      },
      remote(level) {
        if (!active || failed || !Number.isFinite(level) || level < 0.007) return;
        const t = now();
        const silence = t - lastRemote;
        lastRemote = t;
        // Both external rooms start with an automatic greeting. Never count it as a reply.
        if (!greeted) {
          if (silence >= 30 && silence <= 180) {
            greeted = true;
            paint();
          }
          return;
        }
        if (!pending) return;
        if (t - speechEnd < 100 || t - speechEnd > 15000) {
          pending = false;
          return;
        }
        if (replyBlocked) {
          if (silence < 250) { pending = false; return; }
          replyBlocked = false;
        }
        if (onset === undefined || silence > 180) onset = t;
        if (t - onset < 45) return;
        pending = false;
        if (gaps.length < 60) gaps.push(Math.round(onset - speechEnd));
        paint();
      },
      unavailable() {
        if (!active) return;
        failed = true;
        paint();
      },
      stop() {
        if (!active) return;
        active = false;
        paint();
        if (rating) rating.hidden = false;
      }
    };
  }
};
