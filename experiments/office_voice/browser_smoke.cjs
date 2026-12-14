// Run only against the ephemeral loopback SFU started by smoke.py.
const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')
const root = process.env.CRM_DIR
const local = createRequire(path.join(root, 'package.json'))
const { chromium } = local('playwright')
const ts = local('typescript')

async function main() {
  let raw = ''
  for await (const data of process.stdin) raw += data
  const { url, token, speech } = JSON.parse(raw)
  if (url !== 'ws://127.0.0.1:17880') throw Error('local test only')
  const src = fs.readFileSync(path.join(root,'src/components/office/OfficeMediaRoom.tsx'), 'utf8')
  const client = ts.transpileModule(src.slice(0, src.indexOf('const button ='))
    .replace("'wss://rtc.billioncrm.com'", JSON.stringify(url)), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }
  }).outputText
  const browser = await chromium.launch({args:[
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-audio-capture=' + speech, '--autoplay-policy=no-user-gesture-required'
  ]})
  const server = require('node:http').createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, {'Content-Type':'text/html'})
      res.end('<audio autoplay></audio><video muted autoplay></video><video id="self" muted autoplay></video>')
    } else {
      res.writeHead(404)
      res.end()
    }
  })
  await new Promise(resolve=>server.listen(0, '127.0.0.1', resolve))
  try {
    const page = await browser.newPage()
    await page.route('**/api/office-room', route=>route.fulfill({json:{url,token,expiresIn:120}}))
    await page.goto('http://127.0.0.1:' + server.address().port + '/')
    await page.addScriptTag({path:path.join(root,'node_modules/livekit-client/dist/livekit-client.umd.js')})
    await page.evaluate(() => {
      window.exports = {}
      window.require = name => {
        if (name === 'livekit-client') return window.LivekitClient
        if (name.includes('supportMode')) return {isSupportMode:()=>false}
        if (name.includes('supabase')) return {supabase:{auth:{
          getSession:async()=>({data:{session:{user:{id:'fixture'},access_token:'fixture'}}}),
          onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})
        }}}
        return {}
      }
    })
    await page.addScriptTag({ content: client })
    const result = await page.evaluate(async () => {
      const state = {}
      const audio = document.querySelector('audio')
      const board = document.querySelector('video')
      const self = document.getElementById('self')
      const session = new window.exports.OfficeMediaSession({audio,board,self},
        patch=>Object.assign(state,patch), notice=>{state.ended=notice})
      await session.join()
      if (!state.active) return {active:false, notice:state.ended}
      await session.toggleCamera()
      const context = new AudioContext()
      const meter = context.createAnalyser()
      context.createMediaStreamSource(audio.srcObject).connect(meter)
      const sample = new Float32Array(meter.fftSize)
      const end = performance.now() + 21000
      let heard = false
      while (performance.now() < end && !state.ended) {
        meter.getFloatTimeDomainData(sample)
        heard ||= sample.some(s=>s>0.02)
        if (heard && state.board && state.camera && board.videoWidth && state.state === "listening") break
        await new Promise(resolve=>setTimeout(resolve,40))
      }
      const data = {heard, video:board.videoWidth, camera:state.camera, state:state.state, presenter:state.presenter}
      session.stop()
      await context.close()
      return data
    })
    console.log(result)
    if (!result.heard || !result.video || !result.camera) process.exitCode = 1
  } finally { server.close(); await browser.close() }
}
main().catch(e=>{ console.error(e.name, e.message.split('\n')[0].slice(0,90)); process.exitCode=1 })
