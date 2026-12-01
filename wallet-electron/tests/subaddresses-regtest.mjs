// Offline release E2E. Set LIAURA_REGTEST_BIN to the directory containing liaurad and
// liaura-wallet-rpc, PLAYWRIGHT_MODULE to a local Playwright module, and
// CHROME_EXECUTABLE to an installed Chrome/Chromium. Run with Node 22+; to test
// a packaged app.asar, set WALLET_DESKTOP to the archive and use Linux Electron
// with ELECTRON_RUN_AS_NODE=1. The browser uses the real Web files; all browser
// RPC traffic is redirected to the temporary loopback-only regtest daemon.
// Temporary fixture logs remain under the printed directory for diagnosis.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';
import os from 'node:os';
import {setTimeout as sleep} from 'node:timers/promises';

const here=path.dirname(fileURLToPath(import.meta.url));
const require=createRequire(import.meta.url);
const desktop=process.env.WALLET_DESKTOP || path.resolve(here,'..');
const web=process.env.WALLET_WEB || path.resolve(here,'../../web-wallet');
const bin=process.env.LIAURA_REGTEST_BIN;
const playwright=process.env.PLAYWRIGHT_MODULE;
assert.ok(bin && playwright && process.env.CHROME_EXECUTABLE, 'Set LIAURA_REGTEST_BIN, PLAYWRIGHT_MODULE and CHROME_EXECUTABLE');
const {chromium}=require(playwright);
const {WalletBackend}=require(path.join(desktop,'wallet-backend.js'));
const {txPublicKeys}=require(path.join(desktop,'sync-core.js'));

const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'liaura-v127-regtest-'));
const children=[];
let browser, server, wallet;

function start(name,args) {
  const log=fs.openSync(path.join(tmp,name+'.log'),'wx',0o600);
  try {const child=spawn(path.join(bin,name),args,{stdio:['ignore',log,log]});children.push(child);return child;}
  finally {fs.closeSync(log);}
}
const args=(obj)=>Object.entries(obj).flatMap(([k,v])=>v===true?['--'+k]:['--'+k,String(v)]);
async function withServer(handler) {
  const s=http.createServer(handler);
  await new Promise((resolve,reject)=>s.listen(0,'127.0.0.1',resolve).on('error',reject));
  return s;
}
async function reservePorts(count) {
  const all=await Promise.all(Array.from({length:count},()=>withServer((_req,res)=>res.end())));
  const values=all.map(s=>s.address().port);
  await Promise.all(all.map(s=>new Promise(resolve=>s.close(resolve))));
  return values;
}
async function post(base,route,payload) {
  const r=await fetch(base+route,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal:AbortSignal.timeout(45000)});
  assert.ok(r.ok,route+' returned HTTP '+r.status);
  return r.json();
}
async function rpc(url,method,params={}) {
  const result=await post(url,'/json_rpc',{jsonrpc:'2.0',id:'test',method,params});
  if(result.error) throw new Error(method+': '+result.error.message);
  return result.result;
}
async function ready(check,label) {
  for(let n=0;n<60;n++) {
    try {if(await check()) return;} catch {}
    await sleep(250);
  }
  throw new Error(label+' not ready; logs at '+tmp);
}
async function runtime() {
  const [dp,wp,pp]=await reservePorts(3);
  const base='http://127.0.0.1:'+dp, wb='http://127.0.0.1:'+wp;
  const data=path.join(tmp,'data'), wallets=path.join(tmp,'wallets'), ring=path.join(tmp,'ring');
  for(const dir of [data,wallets,ring]) fs.mkdirSync(dir);
  start('liaurad',args({regtest:true,offline:true,'fixed-difficulty':1,'data-dir':data,'rpc-bind-ip':'127.0.0.1','rpc-bind-port':dp,'p2p-bind-ip':'127.0.0.1','p2p-bind-port':pp,'no-zmq':true,'non-interactive':true}));
  const daemon=(...p)=>rpc(base,...p);
  await ready(async()=> (await daemon('get_info')).height>0,'regtest daemon');
  // Establish the regtest v16 chain before the wallet samples its fork version.
  await daemon('generateblocks',{wallet_address:'RktPaNDcqWTbrM2ouPNPdfHCfj2csATbvZir7qgYRBoGRSxe48oLKt6UnL5FVK91xxKvatHy4RUgUUKpvTCqxdqE2QZHDLk2w',amount_of_blocks:75});
  start('liaura-wallet-rpc',args({'daemon-address':'127.0.0.1:'+dp,'rpc-bind-ip':'127.0.0.1','rpc-bind-port':wp,'wallet-dir':wallets,'disable-rpc-login':true,'trusted-daemon':true,'shared-ringdb-dir':ring}));
  const native=(...p)=>rpc(wb,...p);
  await ready(()=>native('get_version'),'wallet RPC');
  await native('create_wallet',{filename:'funding',password:'test-only',language:'English'});
  const primary=(await native('get_address')).address;
  const destination=(await native('create_address',{account_index:0,label:'Independent native receiver'})).address;
  const mine=n=>daemon('generateblocks',{wallet_address:primary,amount_of_blocks:n});
  const transfer=(address,amount)=>native('transfer',{destinations:[{address,amount}],ring_size:16});
  await mine(75);await native('refresh');
  for(let i=0;i<9;i++) {await transfer(primary,100000000000);await mine(2);await native('refresh');}
  await mine(12);await native('refresh');
  console.log('OFFLINE REGTEST BASELINE', (await daemon('get_info')).height);

  async function compareNative(seed,filename,index,expected) {
    await native('close_wallet');
    try {
      await native('restore_deterministic_wallet',{filename,seed,password:'test-only',restore_height:0,language:'English'});
      await native('create_address',{account_index:0,count:index});
      const result=await native('get_address',{account_index:0,address_index:[index]});
      assert.equal(result.addresses.find(a=>a.address_index===index)?.address,expected);
    } finally {
      await native('close_wallet').catch(()=>{});
      await native('open_wallet',{filename:'funding',password:'test-only'});
    }
  }
  async function mempool(hash) {
    const pool=await post(base,'/get_transaction_pool',{});
    assert.ok(pool.transactions?.some(x=>x.id_hash===hash),'signed transaction did not enter regtest mempool');
  }
  async function checkInputs(funding,spending,engine,idx) {
    const rows=await post(base,'/get_transactions',{txs_hashes:[funding,spending],decode_as_json:true});
    const per=Object.fromEntries(rows.txs.map(r=>[r.tx_hash,r]));
    const src=JSON.parse(per[funding].as_json), out=JSON.parse(per[spending].as_json);
    const {primary,additional}=txPublicKeys(src.extra,src.vout.length);
    const w=engine.currentWallet.data;
    const scan=src.vout.map((v,i)=>JSON.parse(engine.signer.scan_output_v127(primary,v.target?.tagged_key?.key||v.target?.key,i,w.privateViewKey,w.publicSpendKey,w.privateSpendKey,src.rct_signatures.ecdhInfo[i].amount,additional[i]||'')));
    const own=scan.findIndex(x=>x.mine);
    assert.ok(own>=0);assert.equal(scan[own].subaddress_index,idx);
    assert.equal(out.vin[0].key.k_image,scan[own].key_image);
    let offset=0;
    const ring=out.vin[0].key.key_offsets.map(x=>offset+=x);
    assert.equal(ring.length,16);assert.equal(new Set(ring).size,16);
    assert.ok(ring.every((x,i)=>i===0||x>ring[i-1]));
    assert.ok(ring.includes(per[funding].output_indices[own]));
    assert.equal(out.version,2);assert.equal(out.rct_signatures.type,6);assert.equal(out.vout.length,2);
  }
  async function receivedNative(hash,amount) {
    await native('refresh');
    const t=(await native('get_transfers',{in:true})).in.find(x=>x.txid===hash);
    assert.equal(t?.amount,amount);
    assert.equal(t?.subaddr_index?.minor,1);
  }

  wallet=new WalletBackend({walletDir:path.join(tmp,'desktop-wallet'),daemonAddress:base,rpcBin:path.join(tmp,'absent.exe'),enableWasm:true});
  await wallet.start();
  const engine=wallet.wasmBackend;
  assert.ok(engine,'actual desktop WASM backend required');
  const unrelatedStandard=engine.cryptoLib.generateNewWallet().address;
  const seed=engine.cryptoLib.generateNewWallet().seed;
  const restoredAt=(await daemon('get_info')).height;
  await wallet.rpc('restore_deterministic_wallet',{filename:'test',seed,password:'test-only',restore_height:restoredAt});
  const sub=(await wallet.rpc('create_address',{account_index:0,label:'Test'})).address;
  await compareNative(seed,'desktop-independent',1,sub);
  const legacyPath=engine.currentWallet.file+'.sync';
  const primaryAddress=engine.currentWallet.data.address;
  await wallet.rpc('close_wallet');
  const funded=await transfer(sub,1000000000000);
  await mine(15);await native('refresh');
  // A valid schema-1 v1.2.6 encrypted checkpoint already spans the legacy-missed output.
  const oldTip=await daemon('get_info');
  const legacy=JSON.stringify(engine._encryptWallet({schema:1,address:primaryAddress,state:{
    syncedHeight:oldTip.height,anchors:[{height:oldTip.height-1,hash:oldTip.top_block_hash}],outputs:[]
  }},'test-only'));
  fs.writeFileSync(legacyPath,legacy,{flag:'wx',mode:0o600});
  await wallet.rpc('open_wallet',{filename:'test',password:'test-only'});
  assert.equal((await wallet.rpc('get_address',{account_index:0})).addresses.find(a=>a.address_index===1)?.address,sub);
  const scanned=[];
  const orig=engine.daemonRpc;
  engine.daemonRpc=(m,p)=>{if(m==='get_block_headers_range') scanned.push(p.start_height);return orig(m,p);};
  assert.equal((await wallet.rpc('get_balance')).unlocked_balance,'1000000000000');
  assert.equal(scanned[0],restoredAt,'v1.2.7 failed to reindex the v1.2.6-missed subaddress');
  assert.equal(fs.readFileSync(legacyPath,'utf8'),legacy,'Upgrade modified the legacy checkpoint');
  assert.equal(await engine.pollNewBlocks(),false);
  scanned.length=0;
  await mine(1);
  assert.equal(await engine.pollNewBlocks(),true);
  assert.deepEqual(scanned,[oldTip.height],'Desktop performed non-incremental auto scan');
  assert.equal((await wallet.rpc('get_balance',{cached:true})).unlocked_balance,'1000000000000');
  const history=(await wallet.rpc('get_transfers'));
  assert.equal(history.in.find(x=>x.txid===funded.tx_hash)?.subaddress_index,1);
  console.log('DESKTOP RECEPTION PASS: native #1 equality; original legacy cache preserved; historical funds found; exactly one new block scanned; history index #1');
  const spending=await wallet.rpc('transfer',{destinations:[{address:destination,amount:'10000000000'}]});
  await mempool(spending.tx_hash);
  const pending=await wallet.rpc('get_transfers');
  assert.equal([...(pending.pending||[]),...(pending.out||[])].find(x=>x.txid===spending.tx_hash)?.type,'pending');
  await mine(15);
  await receivedNative(spending.tx_hash,10000000000);
  assert.equal(await engine.pollNewBlocks(),true);
  assert.equal((await wallet.rpc('get_balance',{cached:true})).unlocked_balance,'980000000000');
  await checkInputs(funded.tx_hash,spending.tx_hash,engine,1);
  await wallet.stop();wallet=null;
  console.log('DESKTOP PASS: native #1 derivation, legacy v1.2.6 cache untouched and old receipt recovered, history, incremental poll, mempool and CLSAG #1 spend to native #1, primary change');

  server=await withServer((req,res)=>{
    const url=new URL(req.url,'http://127.0.0.1');
    if(url.pathname.startsWith('/api/')) {res.setHeader('Content-Type','application/json');return res.end('{}');}
    const file=path.resolve(web,'.'+(url.pathname==='/wallet'?'/wallet.html':url.pathname));
    if(!file.startsWith(web+'/')||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);return res.end();}
    res.setHeader('Content-Type',({'.html':'text/html','.js':'application/javascript','.wasm':'application/wasm','.json':'application/json','.png':'image/png'})[path.extname(file)]||'application/octet-stream');
    fs.createReadStream(file).pipe(res);
  });
  browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_EXECUTABLE});
  const page=await browser.newPage({serviceWorkers:'block'});
  page.setDefaultTimeout(45000);
  const pageErrors=[],alerts=[], webScans=[];
  let sends=0,rawStatus,webHash,webPolls=0;
  const origin='http://127.0.0.1:'+server.address().port;
  page.on('pageerror',err=>pageErrors.push(err.message));
  page.on('dialog',d=>{
    if(d.type()==='prompt') return d.accept('test-only');
    alerts.push(d.message());return d.accept();
  });
  await page.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.origin===origin) return route.continue();
    if(u.origin!=='https://node.serviupedidos.com.br') return route.abort();
    const payload=req.postDataJSON()||{};
    const out=await post(base,u.pathname,payload);
    if(u.pathname==='/get_height') webPolls++;
    if(payload.method==='get_block_headers_range') webScans.push(payload.params.start_height);
    // Real local regtest RPC responses; adapt only the production-only network guard.
    if(payload.method==='get_info') out.result.mainnet=true;
    if(u.pathname==='/sendrawtransaction') {
      assert.deepEqual(Object.keys(payload),['tx_as_hex']);
      rawStatus=out;++sends;
      const pool=await post(base,'/get_transaction_pool',{});
      webHash=pool.transactions?.find(t=>t.tx_blob===payload.tx_as_hex)?.id_hash || pool.transactions?.[0]?.id_hash;
    }
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(out)});
  });
  await page.goto(origin+'/wallet');
  assert.equal(await page.evaluate(()=>crossOriginIsolated),false,'This fixture must validate the ordinary non-isolated browser setup');
  await page.click('button[onclick="createWallet()"]');
  const webSeed=await page.textContent('#new-seed-text');
  await page.click('button[onclick="confirmSeedBackup()"]');
  await page.waitForSelector('#receive-selector:not(.hidden)');
  assert.equal(await page.locator('#receive-selector option').count(),51);
  await page.selectOption('#receive-selector','50');
  const ws=(await page.textContent('#pub-address')).trim();
  await compareNative(webSeed,'web-independent',50,ws);
  await page.waitForFunction(()=>!window.__LIAURA_SYNCING__&&document.querySelector('#net-status').textContent.includes('Sincronizado'));
  assert.ok(await page.locator('#auto-sync-status').isVisible());
  const webPrev=(await daemon('get_info')).height;
  webScans.length=0;
  const webFund=await native('transfer',{ring_size:16,destinations:[{address:ws,amount:1000000000000},{address:unrelatedStandard,amount:10000000000}]});
  await mine(15);await native('refresh');
  const mixed=await post(base,'/get_transactions',{txs_hashes:[webFund.tx_hash],decode_as_json:true});
  const tx=JSON.parse(mixed.txs[0].as_json);
  assert.equal(txPublicKeys(tx.extra,tx.vout.length).additional?.length,tx.vout.length,'Missing per-output tx pubkeys in mixed native funding transaction');
  // Deliberately no syncWallet or UI refresh click: wait for the real 20 s timer.
  await page.waitForFunction(()=>document.querySelector('#bal-unlocked').textContent.includes('1.0000 LIA'));
  assert.ok(webPolls&&webScans.length&&webScans.every(x=>x>=webPrev),'Web did not perform an incremental automatic scan');
  await page.click('#tab-history');
  const before=await page.locator('#tx-list').innerText();
  assert.ok(before.includes('Subendereço #50')&&before.includes(webFund.tx_hash.slice(0,12)));
  console.log('WEB RECEPTION PASS: native #50 equality; mixed-output tx extra used; real 20s timer picked up only new blocks; history index #50');
  await page.click('#tab-send');
  await page.fill('#send-to',destination);
  await page.fill('#send-amount','0.5');
  await page.click('button[onclick="sendLia()"]');
  await ready(()=>alerts.length>0,'Web signed-send completion');
  assert.equal(rawStatus?.status,'OK',alerts.join(' | '));
  assert.equal(sends,1);assert.ok(webHash);
  await mempool(webHash);
  await page.click('#tab-history');
  await page.waitForFunction(()=>document.querySelector('#tx-list > div:first-child')?.textContent.includes('Envio pendente'));
  await mine(15);
  await receivedNative(webHash,500000000000);
  await page.waitForFunction(()=>document.querySelector('#bal-unlocked').textContent.includes('0.4900 LIA'));
  const text=await page.locator('#tx-list').innerText();
  assert.ok(text.includes('Enviada')&&!text.includes('Envio pendente'));
  const heights=[...text.matchAll(/Bloco #(\d+)/g)].map(m=>Number(m[1]));
  assert.ok(heights.length>=3&&heights.every((h,i)=>i===0||h<=heights[i-1]));
  assert.deepEqual(pageErrors,[]);
  console.log('WEB PASS: native #50 derivation, receive/history, real 20 s incremental auto-sync, pending first, mempool and spend from #50 to native #1, primary change, confirmed descending history');
}
try {
  await runtime();
} catch (error) {
  console.error('REGTEST FAILED:', String(error?.stack || error).split('\n').slice(0,12).map(line=>line.slice(0,600)).join('\n'));
  process.exitCode=1;
} finally {
  await wallet?.stop().catch(()=>{});
  await browser?.close().catch(()=>{});
  server?.closeAllConnections();
  await new Promise(resolve=>server?server.close(resolve):resolve());
  for(const child of children.reverse()) {
    if(child.exitCode!==null) continue;
    child.kill();
    await Promise.race([new Promise(resolve=>child.once('exit',resolve)),sleep(5000)]);
    if(child.exitCode===null&&child.signalCode===null) child.kill('SIGKILL');
  }
  console.log('Isolated fixture logs:',tmp);
}
