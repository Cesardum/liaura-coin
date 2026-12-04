const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

const canonical = 'https://liaura.tail8d49bc.ts.net:10000';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, desc) {
  const end = Date.now() + 27000;
  let failure;
  while (Date.now() < end) {
    try { const val = await fn(); if (val) return val; } catch (error) { failure = error; }
    await sleep(100);
  }
  throw new Error('Timeout: ' + desc, { cause: failure });
}

(async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'liaura-settings-e2e-'));
  let profile = path.join(home, 'profile');
  const artifact = process.argv[2] || path.resolve(__dirname, '..');
  const executable = process.env.ELECTRON_BINARY || require('electron');
  const calls = [];
  const hash='d'.repeat(64), newHash='e'.repeat(64);
  let chainHeight=1, stallHeight=false, oldClosed=false, stalled=false;
  let secondary;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch {}
    calls.push([req.url, body?.method ?? null, body?.params?.start_height, req.socket.localPort]);
    if (stallHeight && body?.method==='get_info' && req.socket.localPort===server.address().port) {
      stalled=true;
      res.once('close',()=>{oldClosed=true;});
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    const header=h=>({height:h,hash:h?newHash:hash,prev_hash:h?hash:'0'.repeat(64),miner_tx_hash:h?newHash:hash,num_txes:0});
    if (body?.method === 'get_info') res.end(JSON.stringify({result:{status:'OK',mainnet:true,height:chainHeight,synchronized:true,top_block_hash:chainHeight===1?hash:newHash}}));
    else if (req.url==='/get_height') res.end(JSON.stringify({status:'OK',height:chainHeight}));
    else if (body?.method==='get_block_header_by_height') res.end(JSON.stringify({result:{block_header:header(body.params.height)}}));
    else if (body?.method === 'get_block_headers_range') res.end(JSON.stringify({result:{headers:Array.from({length:body.params.end_height-body.params.start_height+1},(_,i)=>header(i+body.params.start_height))}}));
    else if (req.url === '/get_transactions') res.end(JSON.stringify({status:'OK',txs:body.txs_hashes.map(h=>({tx_hash:h,block_height:h===hash?0:1,as_json:'{"extra":[],"vout":[]}'}))}));
    else { res.statusCode = 404; res.end('{}'); }
  });
  let child;
  let socket;
  try {
    server.listen(0,'127.0.0.1');
    await once(server, 'listening');
    const address = 'http://127.0.0.1:' + server.address().port;
    const settingsFile = path.join(profile,'settings.json');
    async function start(systemLocale = 'en-US') {
      const devTools = path.join(profile, "DevToolsActivePort");
      await fs.rm(devTools,{force:true});
      child = spawn(executable, [
        '--no-sandbox','--disable-gpu',...(process.env.LIAURA_HEADLESS==='1'?['--headless','--ozone-platform=headless']:[]),'--remote-debugging-port=0','--lang='+systemLocale,
        '--user-data-dir=' + profile, artifact
      ],{ env:{...process.env,HOME:home,LANG:systemLocale.replace('-','_')+'.UTF-8',LANGUAGE:systemLocale.replace('-','_'),LC_ALL:systemLocale.replace('-','_')+'.UTF-8',XDG_CONFIG_HOME:path.join(home,'config')}, stdio:['ignore','ignore','pipe'] });
      let logs = '';
      child.stderr.on('data', d => { logs += String(d); });
      const target = await until(async () => {
        if (child.exitCode !== null) throw new Error(logs);
        const [port] = (await fs.readFile(devTools,'utf8')).split('\n');
        const pages = await (await fetch('http://127.0.0.1:'+port+'/json/list')).json();
        return pages.find(t=>t.url.endsWith('/index.html') && t.webSocketDebuggerUrl);
      }, 'Electron renderer available');
      socket = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((resolve,reject)=>{
        socket.addEventListener('open',resolve,{once:true});
        socket.addEventListener('error',reject,{once:true});
      });
      let id = 0;
      return (expression) => new Promise((resolve,reject)=>{
        const key = ++id;
        const timer = setTimeout(()=>reject(new Error('CDP timed out: '+expression)), 12000);
        const onMessage = (message)=>{
          const msg = JSON.parse(message.data);
          if (msg.id !== key) return;
          clearTimeout(timer);
          socket.removeEventListener('message',onMessage);
          if (msg.error || msg.result.exceptionDetails) reject(new Error(msg.result?.exceptionDetails?.exception?.description || JSON.stringify(msg.error)));
          else resolve(msg.result.result.value);
        };
        socket.addEventListener('message',onMessage);
        socket.send(JSON.stringify({id:key,method:'Runtime.evaluate',params:{expression,returnByValue:true,awaitPromise:true}}));
      });
    }
    async function shut(evalInWindow) {
      const gone = once(child,'exit');
      await evalInWindow('setTimeout(() => window.close(), 100); true');
      const timer = setTimeout(()=>child.kill(), 5000);
      const [code, signal] = await gone;
      clearTimeout(timer);
      assert.deepEqual([code,signal],[0,null]);
      child = null;
    }
    const input = 'document.querySelector("#settings-node").value';
    const save = async (evalInWindow,value) => {
      await evalInWindow(`document.querySelector("#settings-node").value = ${JSON.stringify(value)}; document.querySelector("#btn-save-node").click(); true`);
      return until(()=>evalInWindow("!document.querySelector('#btn-save-node').disabled && !/Reconectando|Reconnecting/.test(document.querySelector('#settings-node-feedback').textContent) && document.querySelector('#settings-node-feedback').textContent"),'UI save confirmation');
    };
    const selected = 'document.querySelector("#app-language").value';
    const textOf = selector => 'document.querySelector('+JSON.stringify(selector)+').textContent.trim()';
    async function select(evalInWindow, locale) {
      await evalInWindow(`{let el=document.querySelector("#app-language");el.value=${JSON.stringify(locale)};el.dispatchEvent(new Event('change'));true}`);
      await until(()=>evalInWindow(`!document.querySelector('#app-language').disabled && document.documentElement.lang === ${JSON.stringify(locale)}`),'language switch');
    }
    let run=await start();
    assert.equal(await until(()=>run(input),'default URL in packaged UI'),canonical);
    assert.equal(await run(textOf('#app-version')),'v1.2.8');
    await run('window.liaura.createWallet("temporary-e2e","throwaway-only").then(()=>true)');
    assert.equal(await save(run,address),'Node saved.');
    const oldPort=server.address().port;
    secondary=http.createServer(server.listeners('request')[0]);
    secondary.listen(0,'127.0.0.1'); await once(secondary,'listening');
    const newPort=secondary.address().port, next='http://127.0.0.1:'+newPort;
    stallHeight=true;
    await run("void window.liaura.getStatus().catch(()=>{});true");
    await until(()=>stalled,'old active scan socket stalled');
    const begin=Date.now();
    await run("document.querySelector('#settings-node').value="+JSON.stringify(next)+";document.querySelector('#btn-save-node').click();true");
    await until(async()=>JSON.parse(await fs.readFile(settingsFile)).daemonAddress===next,'persist new address');
    const ms=Date.now()-begin;
    assert.ok(ms<1800,'Connect blocked by sync');
    await until(()=>oldClosed,'old socket aborted');
    await until(()=>calls.some(c=>c[1]==='get_info'&&c[3]===newPort),'new endpoint reached');
    assert.equal(await run("window.liaura.getStatus().then(s=>s.daemonAddress)"),next);
    assert.ok(await run("!document.querySelector('#btn-save-node').disabled"));
    await shut(run);
    run=await start();
    assert.equal(await until(()=>run(input),'new URL after process restart'),next);
    await shut(run);
    console.log(JSON.stringify({pass:true,saveMilliseconds:ms,oldSocketAborted:oldClosed,newEndpointUsed:true,restartPersists:true}));
  } finally {
    socket?.close();
    if (child) { child.kill(); await once(child,'exit').catch(()=>{}); }
    secondary?.closeAllConnections();
    secondary?.close();
    server.closeAllConnections();
    server.close();
    await fs.rm(home,{recursive:true,force:true});
  }
})().catch(err=>{ console.error(err); process.exitCode=1; });
