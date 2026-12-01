const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const {once}=require('node:events');
const {spawn}=require('node:child_process');
const {TIMEOUT,readRetry,httpError}=require('../sync-core');

const hex=(n)=>n.toString(16).padStart(64,'0');
const height=2048, tip=hex(height), info={status:'OK',height,synchronized:true,mainnet:true,top_block_hash:tip};
const block=(n)=>({height:n,hash:hex(n+1),prev_hash:hex(n),miner_tx_hash:hex(n+10000),num_txes:0});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
async function until(fn,message){
 const end=Date.now()+20000;
 while(Date.now()<end){if(fn())return;await sleep(20);}
 throw new Error('Timed out: '+message);
}
let dir;
async function childMode(){
 const backend=new (require(path.join(process.env.TEST_ASAR,'wallet-backend.js')).WalletBackend)({
  walletDir:process.env.TEST_DIR,daemonAddress:process.env.TEST_BASE,rpcBin:path.join(process.env.TEST_DIR,'missing'),enableWasm:true
 });
 await backend.start();
 if(process.env.TEST_STAGE==='initial') await backend.rpc('create_wallet',{filename:'temp-126',password:'dispose-only'});
 else await backend.rpc('open_wallet',{filename:'temp-126',password:'dispose-only'});
 const balance=await backend.rpc('get_balance');
 assert.equal(backend.wasmBackend.cachedHeight,height);
 assert.equal(balance.balance,'0');
 await backend.stop();
 console.log('DESKTOP SYNC COMPLETE');
}
async function parent(){
 const args=process.argv.slice(2), basePath=args[0], electron=process.env.ELECTRON_BINARY;
 const walletWeb=args[1];
 assert.equal(TIMEOUT,30000);
 const delays=[];
 let attempts=0;
 await assert.rejects(readRetry(()=>{attempts++;throw httpError(503);},async ms=>{delays.push(ms);}),{status:503});
 assert.deepEqual(delays,[500,1000,2000,4000,8000]);assert.equal(attempts,6);
 const codes=[Object.assign(new Error('reset'),{code:'ECONNRESET'}),Object.assign(new Error('timeout'),{code:'ETIMEDOUT'}),new DOMException('aborted','AbortError'),httpError(502),httpError(504)];
 assert.equal(await readRetry(()=>{if(codes.length)throw codes.shift();return 'recovered';},async()=>{}),'recovered');

 await assert.rejects(readRetry(()=>{throw httpError(400);},()=>{throw new Error('Unexpected retry');}),{status:400});
 dir=fs.mkdtempSync(path.join(os.tmpdir(),'liav126-sync-fixture-'));
 let stage='initial', stopped=false, requests=[], calls=0, failures=0, delayed=0, sockets=new Set();
 const endpoint=http.createServer(async(req,res)=>{
  const chunks=[];
  for await(const c of req) chunks.push(c);
  const payload=JSON.parse(Buffer.concat(chunks).toString()||'{}');
  const start=payload.params?.start_height;
  const method=payload.method||req.url;
  requests.push({method,start});
  sockets.add(req.socket);
  if(stage==='initial' && start===128){stopped=true;return;}
  if(stage!=='initial' && ++calls%45===0){failures++;if(failures%2===0){req.socket.destroy();return;}res.writeHead(503);res.end();return;}
  const json=(x)=>{if(!res.destroyed){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(x));}};
  switch(method){
   case 'get_info':return json({result:info});
   case 'get_block_header_by_height':return json({result:{block_header:block(payload.params.height)}});
   case 'get_block_headers_range':{
    if(stage!=='initial' && !delayed){await sleep(8300);delayed++;}
    const count=payload.params.end_height-start+1;
    return json({result:{headers:Array.from({length:count},(_,i)=>block(start+i))}});
   }
   case '/get_transactions':return json({status:'OK',txs:payload.txs_hashes.map(h=>({tx_hash:h,block_height:parseInt(h,16)-10000,as_json:'{"extra":[],"vout":[]}'}))});
   default:res.writeHead(400);res.end();
  }
 });
 endpoint.listen(0,'127.0.0.1');await once(endpoint,'listening');
 const base='http://127.0.0.1:'+endpoint.address().port;
 let child;let browser;let web;
 function start(){
  child=spawn(electron,[__filename],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1',TEST_STAGE:stage,TEST_ASAR:basePath,TEST_BASE:base,TEST_DIR:dir},stdio:['ignore','pipe','pipe']});
  let logs='';child.stdout.on('data',d=>{logs+=d;});child.stderr.on('data',d=>{logs+=d;});
  const done=once(child,'exit');return {done,logs:()=>logs};
 }
 const reset=()=>{stage='resume';calls=failures=delayed=0;requests=[];sockets=new Set();};
 function verify(platform){
  const scan=reqs=>reqs.filter(r=>r.method==='get_block_headers_range').map(r=>r.start);
  const trace=scan(requests);
  assert.equal(trace[0],128);
  assert.equal(trace.at(-1),1984);
  assert.equal(new Set(trace).size,30);
  assert.ok(failures>=1 && delayed===1);
  console.log(platform,'PASS resume=128, height=2048, 8300ms response, retries='+failures+', requests='+calls+', sockets='+sockets.size);
 }
 try {
  let a=start();
  await until(()=>stopped,'desktop held at third batch');
  const checkpoint=path.join(dir,'temp-126.liaura.json.sync.v127');
  assert.ok(fs.existsSync(checkpoint));
  const box=JSON.parse(fs.readFileSync(checkpoint,'utf8'));
  assert.ok(box.ciphertext && !box.syncedHeight);
  child.kill('SIGKILL');await a.done;
  reset();a=start();
  const [code]=await a.done;
  assert.equal(code,0,a.logs());assert.match(a.logs(),/DESKTOP SYNC COMPLETE/);
  assert.ok(sockets.size<calls,'desktop requests did not reuse TCP sockets');
  verify('DESKTOP');
  if(!walletWeb)return;
  const {chromium}=require('/tmp/pw_runner/node_modules/playwright');
  web=http.createServer((req,res)=>{
    if(req.url.startsWith('/api/') || req.url==='/sw.js'){res.setHeader('Content-Type','application/json');res.end('{}');return;}
    const file=path.join(walletWeb,req.url==='/'?'/wallet.html':req.url.split('?')[0]);
    if(!fs.existsSync(file)){res.writeHead(404);res.end();return;}
    res.setHeader('Content-Type',file.endsWith('.wasm')?'application/wasm':file.endsWith('.js')?'application/javascript':'text/html');
    fs.createReadStream(file).pipe(res);
  });
  web.listen(0,'127.0.0.1');await once(web,'listening');
  browser=await chromium.launch({headless:true,executablePath:'/usr/bin/google-chrome'});
  const ctx=await browser.newContext({serviceWorkers:'block'});
  await ctx.route('**/*',async route=>{
    const req=route.request();
    if(!req.url().startsWith('https://node.serviupedidos.com.br/')){
      if(req.url().startsWith('http://127.0.0.1:'))return route.continue();
      return route.abort();
    }
    try{
      const ac=AbortSignal.timeout(35000);
      const r=await fetch(req.url().replace('https://node.serviupedidos.com.br',base),{method:req.method(),headers:{'content-type':'application/json'},body:req.postData(),signal:ac});
      await route.fulfill({status:r.status,contentType:'application/json',body:await r.text()});
    }catch{await route.abort().catch(()=>{});}
  });
  const url='http://127.0.0.1:'+web.address().port;
  stage='initial';stopped=false;requests=[];
  let page=await ctx.newPage();
  page.on('dialog',d=>d.type()==='prompt'?d.accept('TestPass123!'):d.accept());
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.click('button[onclick="createWallet()"]');
  await page.waitForSelector('#seed-backup-box:not(.hidden)');
  await page.click('button[onclick="confirmSeedBackup()"]');
  await page.waitForSelector('#wallet-app:not(.hidden)');
  await page.evaluate(()=>{window.syncWallet();});
  await until(()=>stopped,'web held at third batch');
  const state=await page.evaluate(()=>Object.entries(localStorage).find(([key])=>key.startsWith('liaura_scan_state_v44_'))?.[1]);
  assert.ok(JSON.parse(state).enc && !JSON.parse(state).syncedHeight);
  endpoint.closeAllConnections();
  // Close the page, not the browser context: the real localStorage survives.
  await page.close();
  reset();
  page=await ctx.newPage();
  await page.goto(url,{waitUntil:'domcontentloaded'});
  await page.fill('#unlock-password','TestPass123!');
  await page.evaluate(()=>window.unlockWallet());
  await page.waitForFunction(()=>document.querySelector('#net-status').textContent==='Sincronizado • Bloco #2048',null,{timeout:55000});
  verify('WEB');
 } finally {
  if(child && child.exitCode===null && child.signalCode===null)child.kill();
  if(browser)await browser.close();
  endpoint.closeAllConnections();endpoint.close();
  if(web){web.closeAllConnections();web.close();}
  fs.rmSync(dir,{force:true,recursive:true});
 }
}
(process.env.TEST_STAGE?childMode():parent()).catch(e=>{console.error(e);process.exitCode=1;});
