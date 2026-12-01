const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const http=require('node:http');
const {once}=require('node:events');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const root=path.resolve(process.argv[2]||path.join(__dirname,'../../web-wallet'));
(async()=>{
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/fixture'){res.setHeader('Content-Type','text/html');return res.end('<title>Cache fixture</title>');}
  const local=path.join(root,url.pathname==='/wallet'?'wallet.html':url.pathname.slice(1));
  if(!local.startsWith(root+path.sep)||!fs.existsSync(local)||!fs.statSync(local).isFile()){res.writeHead(404);return res.end();}
  const types={'.js':'application/javascript','.wasm':'application/wasm','.html':'text/html','.png':'image/png','.json':'application/json'};
  res.setHeader('Content-Type',types[path.extname(local)]||'application/octet-stream');
  fs.createReadStream(local).pipe(res);
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');
 let browser;
 try {
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROMIUM_BINARY||undefined});
  const ctx=await browser.newContext();
  await ctx.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
  const page=await ctx.newPage();
  await page.goto(origin+'/fixture');
  await page.evaluate(async()=>{await caches.open('liaura-wallet-v43-resumable-sync');await caches.open('unrelated-user-cache')});
  await page.goto(origin+'/wallet');
  await page.waitForFunction(()=>navigator.serviceWorker.controller && globalThis.__LIAURA_WALLET_BUILD__==='v45-verified-subaddresses');
  let entries;
  for(let i=0;i<20&&!entries;i++){
   try {
    entries=await page.evaluate(async()=>{
     const keys=await caches.keys();
     const active=keys.find(k=>k.startsWith('liaura-wallet-v45'));
     if(!active) return null;
     const cached=await (await caches.open(active)).keys();
     return {keys,cached:cached.map(k=>new URL(k.url).pathname)};
    });
   } catch {}
   if(!entries) await new Promise(r=>setTimeout(r,100));
  }
  assert.ok(entries,'Service worker cache unavailable');
  assert.deepEqual(entries.keys.sort(),['liaura-wallet-v45-verified-subaddresses','unrelated-user-cache'].sort());
  for(const f of ['/wallet','/v45-crypto-liaura.bundle.js','/v45-liaura-signer.js','/v45-liaura-signer.wasm','/v45-sync-core-v43.js']) assert.ok(entries.cached.includes(f),f);
  await ctx.setOffline(true);
  await page.reload();
  await page.waitForFunction(()=>globalThis.__LIAURA_WALLET_BUILD__==='v45-verified-subaddresses');
  assert.equal(await page.evaluate(async()=>{
   const mod=await window.createLiauraSigner({locateFile: () => "/v45-liaura-signer.wasm"});
   return typeof mod.build_signed_tx_v127;
  }),'function');
  console.log('PASS: offline reload with rebuilt signer and no cross-origin isolation; service worker drops only previous LiAura cache');
 } finally {await browser?.close();server.closeAllConnections();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
