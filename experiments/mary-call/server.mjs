import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { answer, maxBytes, wave } from "./turn.mjs";

const host = "127.0.0.1:3126";
const model = new URL("../../artifacts/local/realtime-lab/models/ggml-base.bin",import.meta.url).pathname;
const digest = createHash("sha256").update(await readFile(model)).digest("hex");
if (digest !== "60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe") throw Error("Modelo inválido");
const files = new Map([["/",["index.html","text/html"]],["/room.css",["room.css","text/css"]],
  ["/b.svg",["b.svg","image/svg+xml"]],["/room.js",["room.js","text/javascript"]],["/mic.js",["mic.js","text/javascript"]]]);
const clips = new Map();
let busy = false;

function run(program, args, signal, bytes) {
  return new Promise((resolve,reject) => {
    const child = execFile(program, args, {signal,timeout:15000,maxBuffer:16384,env:{PATH:"/usr/bin:/bin",LANG:"en_US.UTF-8"}},
      (err,out) => err ? reject(err) : resolve(out.trim()));
    child.stdin.on("error",reject);
    child.stdin.end(bytes);
  });
}

// Only server-authored lines reach say. The visitor's sound stays in the recognition pipe.
async function speak(line, signal) {
  if (clips.has(line)) return clips.get(line);
  const dir = await mkdtemp(join(tmpdir(),"mary-voice-"));
  try {
    const out = join(dir,"voice.wav");
    await run("/usr/bin/say",["-v","Luciana","-r","183","--file-format=WAVE","--data-format=LEI16@22050","-o",out,
      line.replaceAll("IUL","I U Éle").replaceAll("Term Life","Têrm Láife").replaceAll(" IA"," inteligência artificial")],signal);
    const bytes = await readFile(out);
    if (bytes.length < 5000) return null;
    const clip = bytes.toString("base64");
    if (clips.size < 40) clips.set(line,clip);
    return clip;
  } finally { await rm(dir,{recursive:true,force:true}); }
}

createServer({requestTimeout:8000,headersTimeout:6000},async (req,res) => {
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Content-Security-Policy","default-src 'self'; media-src 'self' blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
  res.setHeader("Permissions-Policy","camera=(self), microphone=(self), geolocation=()");
  res.setHeader("X-Content-Type-Options","nosniff");
  const fail = code => res.writeHead(code).end();
  if (req.headers.host !== host) return fail(403);
  if (req.method === "GET" && files.has(req.url)) {
    const [file,type] = files.get(req.url);
    try {
      const body = await readFile(new URL(file,import.meta.url));
      return res.writeHead(200,{"Content-Type":type+"; charset=utf-8"}).end(body);
    } catch { return fail(404); }
  }
  if (req.url !== "/turn" || req.method !== "POST") return fail(404);
  if (req.headers.origin !== "http://"+host || req.headers["x-mary"] !== "local") return fail(403);
  const previous = req.headers["x-topic"] || "";
  const mic = req.headers["content-type"] === "application/octet-stream";
  const limit = mic ? maxBytes : 1024;
  if (!/^[a-z]{0,24}$/.test(previous) || (!mic && req.headers["content-type"] !== "text/plain")) return fail(400);
  if (!(Number(req.headers["content-length"]) <= limit)) return fail(413);
  if (busy) return fail(429);
  busy = true;
  const controller = new AbortController();
  res.once("close",() => controller.abort());
  try {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      if ((length += chunk.length) > limit) return fail(413);
      chunks.push(chunk);
    }
    const data = Buffer.concat(chunks);
    const text = mic ? await run("/opt/homebrew/bin/whisper-cli",
      ["-m",model,"-l","pt","-t","4","-ng","-np","-nt","-otxt","-of","-","-f","-"],controller.signal,wave(data)) : data.toString().trim();
    if (mic && (!text || /^\[.*\]$/.test(text))) return fail(422);
    const turn = answer(text, previous);
    const clip = turn.ended ? null : await speak(turn.speech, controller.signal).catch(() => null);
    res.writeHead(200,{"Content-Type":"application/json"}).end(JSON.stringify({...turn,text,clip}));
  } catch { if (!res.destroyed) fail(422); }
  finally { busy = false; }
}).listen(3126,"127.0.0.1",() => console.log("Ensaio em http://"+host));
