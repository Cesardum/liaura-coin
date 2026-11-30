const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');
const { once } = require('node:events');

const canonical = 'https://node.serviupedidos.com.br';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(fn, desc) {
  const end = Date.now() + 20000;
  let failure;
  while (Date.now() < end) {
    try { const val = await fn(); if (val) return val; } catch (error) { failure = error; }
    await sleep(100);
  }
  throw new Error('Timeout: ' + desc, { cause: failure });
}

(async () => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'liaura-settings-e2e-'));
  const profile = path.join(home, 'profile');
  const artifact = process.argv[2] || path.resolve(__dirname, '..');
  const executable = process.env.ELECTRON_BINARY || require('electron');
  const calls = [];
  const hash = 'd'.repeat(64);
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    let body;
    try { body = JSON.parse(Buffer.concat(chunks).toString()); } catch {}
    calls.push([req.url, body?.method ?? null]);
    res.setHeader('Content-Type', 'application/json');
    if (body?.method === 'get_info') res.end(JSON.stringify({result:{status:'OK',mainnet:true,height:1,synchronized:true,top_block_hash:hash}}));
    else if (body?.method === 'get_block') res.end(JSON.stringify({result:{miner_tx_hash:hash}}));
    else if (req.url === '/get_transactions') res.end(JSON.stringify({status:'OK', txs:[{as_json:'{"extra":[],"vout":[]}'}]}));
    else { res.statusCode = 404; res.end('{}'); }
  });
  let child;
  let socket;
  try {
    server.listen(0,'127.0.0.1');
    await once(server, 'listening');
    const address = 'http://127.0.0.1:' + server.address().port;
    const devTools = path.join(profile, 'DevToolsActivePort');
    const settingsFile = path.join(profile,'settings.json');
    async function start() {
      await fs.rm(devTools,{force:true});
      child = spawn(executable, [
        '--no-sandbox','--disable-gpu','--remote-debugging-port=0',
        '--user-data-dir=' + profile, artifact
      ],{ env:{...process.env,HOME:home,XDG_CONFIG_HOME:path.join(home,'config')}, stdio:['ignore','ignore','pipe'] });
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
      return until(()=>evalInWindow("!document.querySelector('#btn-save-node').disabled && document.querySelector('#settings-node-feedback').textContent"),'UI save confirmation');
    };
    let run = await start();
    assert.equal(await until(()=>run(input),'default in UI'),canonical);
    assert.equal(await run('window.liaura.getNode()'),canonical);
    assert.equal(await run('window.liaura.getNodeInfo().then(i=>i.mainnet && i.synchronized)'), true);
    await assert.rejects(fs.stat(settingsFile),{code:'ENOENT'});
    await run('window.liaura.createWallet("temporary-e2e", "throwaway-only").then(() => true)');
    assert.equal(await save(run,address+'///'),'Nó salvo.');
    assert.equal(await run(input),address);
    assert.deepEqual(JSON.parse(await fs.readFile(settingsFile,'utf8')),{daemonAddress:address});
    await until(()=>calls.some(([p])=>p==='/get_transactions'),'WASM currently open wallet syncs on new node');
    const result = await run('window.liaura.getStatus().then(({daemonAddress,balance})=>({daemonAddress,balance}))');
    assert.deepEqual(result,{daemonAddress:address,balance:'0'});
    assert.match(await save(run,'ftp://example.com/foo'),/^Não foi possível salvar:/);
    assert.equal(await run('window.liaura.getNode()'),address);
    assert.equal(JSON.parse(await fs.readFile(settingsFile,'utf8')).daemonAddress,address);
    await shut(run);
    calls.length = 0;
    run = await start();
    assert.equal(await until(()=>run(input),'saved value in UI'),address);
    assert.equal(await run('window.liaura.getNode()'),address);
    assert.equal(calls.length,0);
    await run('window.liaura.openWallet("temporary-e2e","throwaway-only")');
    await until(()=>calls.some(([p])=>p==='/get_transactions'),'first WASM sync uses persisted node');
    assert.ok(calls.every(([p])=>!p.includes('//')));
    assert.equal(await run('window.liaura.getStatus().then(s=>s.daemonAddress)'),address);
    await shut(run);
    console.log('PASS Electron fresh default/public RPC, save via UI, invalid rejection, active WASM sync, clean exit/relaunch and first sync on persisted node.');
  } finally {
    socket?.close();
    if (child) { child.kill(); await once(child,'exit').catch(()=>{}); }
    server.closeAllConnections();
    server.close();
    await fs.rm(home,{recursive:true,force:true});
  }
})().catch(err=>{ console.error(err); process.exitCode=1; });
