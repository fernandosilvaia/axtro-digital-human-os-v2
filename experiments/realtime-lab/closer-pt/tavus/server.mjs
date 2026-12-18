import {createServer} from "node:http";
import {createHash,randomUUID,randomBytes,timingSafeEqual} from "node:crypto";
import {readFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {isDeepStrictEqual} from "node:util";
import {localKey,readId,tavus,verify} from "./provider.mjs";
import controls from "./control.schema.json" with {type:"json"};
import handoff from "../../../../contracts/schemas/private_video_access.schema.json" with {type:"json"};

const [start, end] = controls.oneOf.map(x=>x.const);
const read = name=>readFileSync(new URL(name,import.meta.url));
const format = handoff.properties;
// The pinned Daily SDK loads its call engine separately, before /control.
const dailyDomains=["daily.co","dailywebrtc.com","dailywebrtc.net"];
const dailyScripts=dailyDomains.map(host=>"https://c."+host+"/call-machine/versioned/0.91.0/static/").join(" ");
// Daily's region lookup uses a separate HTTPS host. Neither scripts nor frames use it.
const dailyConnections=dailyDomains.map(host=>"https://*."+host+" wss://*."+host).join(" ")+" https://prod-ks.pluot.blue";

function valid(value,rule) {
  return typeof value==="string" && value.length<=(rule.maxLength??128) &&
    value.length>=(rule.minLength??1) && new RegExp(rule.pattern).test(value);
}
function daily() {
  const js=read("../../../../apps/portal/node_modules/@daily-co/daily-js/dist/daily.js");
  if (createHash("sha256").update(js).digest("hex")!=="2063ed10eb4cac69d4856755f0203bb9db557a0915ac831c9bb0fc1c6d2287b5")
    throw new Error("SDK não verificado");
  return js;
}

export function simulate() {
  return {
    async start() {
      return {conversationId:"fake-room",conversationUrl:"https://tavus.daily.co/fake-room",meetingToken:"simulation-only-not-valid"};
    },
    async end() {},
  };
}

export function room({pin,port=simulate(),sdk=daily,log=console.info,admitMs=30*60000,limitMs=120000}) {
  if (!/^[a-f0-9]{64}$/.test(pin) || limitMs>120000) throw new Error("Configuração inválida");
  const assets=new Map([
    ["/",["text/html",read("index.html")]],["/style.css",["text/css",read("style.css")]],
    ["/app.js",["text/javascript",read("app.js")]],["/daily.js",["text/javascript",sdk()]],
    ["/timing.js",["text/javascript",read("../timing.js")]],
    ["/icon.svg",["image/svg+xml",read("../../../../apps/portal/src/app/icon.svg")]],
  ]);
  const expires=Date.now()+admitMs, trace=randomUUID();
  let pending, closing, stopped=false, timer;
  function finish() {
    stopped=true;
    clearTimeout(timer);
    return closing ??= (async()=>{
      if (!pending) return true;
      try {
        const session=await pending;
        if (session===null) return true;
        if (!valid(session.conversationId,format.conversationId)) throw new Error();
        await port.end(session.conversationId);
        log({event:"end_confirmed",trace});
        return true;
      } catch {
        log({event:"end_unconfirmed",trace});
        return false;
      }
    })();
  }

  const server=createServer({requestTimeout:10000,headersTimeout:5000},async(req,res)=>{
    const host="127.0.0.1:"+server.address().port;
    const h=req.headers, reply=code=>res.writeHead(code).end();
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Referrer-Policy","no-referrer");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Cross-Origin-Resource-Policy","same-origin");
    res.setHeader("Permissions-Policy",'camera=(), display-capture=(), microphone=(self)');
    res.setHeader("Content-Security-Policy",[
      "default-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
      "style-src 'self'", "img-src 'self'", "media-src 'self' blob:", "worker-src 'self' blob:",
      "script-src 'self' "+dailyScripts, "connect-src 'self' "+dailyConnections,
    ].join("; "));
    if (h.host!==host) return reply(403);
    if (req.method==="GET" && assets.has(req.url)) {
      const [mime,data]=assets.get(req.url);
      return res.writeHead(200,{"Content-Type":mime+"; charset=utf-8"}).end(data);
    }
    if (req.method!=="POST" || req.url!=="/control") return reply(404);
    const given=h["x-room"];
    if (h.origin!=="http://"+host || h["sec-fetch-site"]!=="same-origin" ||
        h["content-type"]!=="application/json" || !/^[a-f0-9]{64}$/.test(given) ||
        !timingSafeEqual(Buffer.from(pin),Buffer.from(given))) return reply(403);
    if (!(Number(h["content-length"])<=400)) return reply(413);
    let action;
    try {
      let bytes="";
      for await (const part of req) bytes+=part;
      action=JSON.parse(bytes);
    } catch {return reply(400);}
    if (isDeepStrictEqual(action,end)) return reply(await finish()?204:502);
    if (!isDeepStrictEqual(action,start)) return reply(400);
    if (stopped || pending || Date.now()>=expires) return reply(409);
    log({event:"disclosure_record",trace,at:new Date().toISOString(),...start});
    // Reserve before any provider await. Late creation belongs to the same close operation.
    pending=Promise.resolve().then(()=>port.start(()=>stopped));
    timer=setTimeout(finish,limitMs);
    timer.unref();
    res.on("close",()=>{if (!res.writableFinished) void finish();});
    try {
      const access=await pending;
      if (!access) return reply(409);
      const {conversationId,conversationUrl:url,meetingToken}=access;
      if (stopped || !valid(conversationId,format.conversationId) ||
          !valid(url,format.url) || !valid(meetingToken,format.meetingToken) ||
          url.includes(meetingToken) || meetingToken===pin) {
        await finish();
        return reply(502);
      }
      log({event:"access_issued",trace});
      res.writeHead(200,{"Content-Type":"application/json"}).end(
        JSON.stringify({schema_version:format.schema_version.const,conversationId,url,meetingToken}));
    } catch (e) {
      log({event:"start_failed",trace,reason:e.reason??"unknown"});
      await finish();
      return reply(e.reason==="billing"?402:502);
    }
  });
  server.on("close",finish);
  return {server,finish};
}

async function main() {
  if (process.argv[2]!=="--live") {
    console.info("Ensaio desconectado. Use node --test lab.test.mjs ou Abrir.command para conversar.");
    return;
  }
  const key=localKey(),id=readId();
  await verify(key,id);
  const pin=randomBytes(32).toString("hex");
  const {server,finish}=room({pin,port:tavus(key,id)});
  const stop=async()=>{
    clearTimeout(expiry);
    server.close();
    if (!(await finish())) process.exitCode=1;
  };
  const expiry=setTimeout(stop,33*60000);
  process.once("SIGINT",stop);
  process.once("SIGTERM",stop);
  server.once("error",()=>{
    console.error("Não foi possível abrir a porta 3190. Confira se a sala já está aberta.");
    void stop();
  });
  server.listen(3190,"127.0.0.1",()=>{
    const opened=spawnSync("/usr/bin/osascript",[],{
      input:'open location "http://127.0.0.1:3190/#'+pin+'"\n',timeout:12000,
      stdio:["pipe","ignore","ignore"],
    });
    if (opened.status!==0) {
      console.error("Não foi possível abrir o navegador. Nenhuma chamada iniciada.");
      void stop();
    } else console.log("Sala aberta no navegador por 30 minutos. Inicie uma vez na tela. Control+C encerra.");
  });
}

if (import.meta.main) main().catch(()=>{
  console.error("Não foi possível validar o perfil da Lia, a credencial ou o SDK. Nenhuma chamada iniciada.");
  process.exitCode=1;
});
