(() => {
  'use strict';
  const hex64 = /^[0-9a-f]{64}$/i;
  const TIMEOUT = 30000;
  // One initial call and at most five retries, using all five requested delays.
  const delays = [500, 1000, 2000, 4000, 8000];
  const transient = (e) => [502, 503, 504].includes(e?.status) ||
    ['AbortError','TimeoutError'].includes(e?.name) || e instanceof TypeError ||
    ['ECONNRESET','ETIMEDOUT','ECONNREFUSED','EAI_AGAIN','EPIPE','UND_ERR_SOCKET','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(e?.code ?? e?.cause?.code);
  async function readRetry(run, sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms))) {
    for (let i=0;;i++) {
      try { return await run(); }
      catch (e) { if (i === delays.length || !transient(e)) throw e; await sleep(delays[i]); }
    }
  }
  function httpError(status) { return Object.assign(new Error('HTTP '+status), {status}); }
  function tipHeader(result, h) {
    const v=result?.block_header;
    if (v?.height!==h || !hex64.test(v.hash ?? '')) throw new Error('Invalid checkpoint header');
    return v;
  }
  async function scan({rpc, post, info, minHeight=0, initial, save, inspect, verifyActive=()=>{}, progress=()=>{}}) {
    const height=Number(info.height);
    if (!Number.isSafeInteger(height) || height < 1 || info.synchronized === false) throw new Error('Node not synchronized');
    if (!hex64.test(info.top_block_hash ?? '')) throw new Error('Invalid node tip');
    const start=Math.min(minHeight,height);
    const anchorHash=async h=> h===height-1 ? info.top_block_hash : tipHeader(await rpc('get_block_header_by_height',{height:h}),h).hash;
    let state={syncedHeight:start, anchors:[], outputs:[]};
    if (initial) {
      if (!Number.isSafeInteger(initial.syncedHeight) || initial.syncedHeight < 0 ||
          !Array.isArray(initial.outputs) || !Array.isArray(initial.anchors) ||
          initial.anchors.some((a,i)=>!Number.isSafeInteger(a.height) || a.height<0 ||
            !hex64.test(a.hash ?? '') || (i && a.height<=initial.anchors[i-1].height)) ||
          (initial.anchors.length && initial.anchors.at(-1).height+1!==initial.syncedHeight) ||
          (!initial.anchors.length && initial.syncedHeight>minHeight)) throw new Error('Invalid saved checkpoint');
      if (height < initial.syncedHeight) throw new Error('Node is behind the saved checkpoint');
      // Keep the last verified common batch on a reorg.
      for (let i=initial.anchors.length-1;i>=0;i--) {
        const a=initial.anchors[i];
        if (a.height<height && a.height>=start && await anchorHash(a.height)===a.hash) {
          state={syncedHeight:a.height+1,anchors:initial.anchors.slice(0,i+1),outputs:initial.outputs.filter(u=>u.height<=a.height)};
          break;
        }
      }
    }
    for (let s=state.syncedHeight;s<height;) {
      verifyActive();
      const e=Math.min(s+63,height-1);
      progress(s,height);
      const headers=(await rpc('get_block_headers_range',{start_height:s,end_height:e})).headers;
      if (!Array.isArray(headers) || headers.length!==e-s+1) throw new Error('Incomplete block batch');
      let prev=state.anchors.at(-1)?.hash;
      const hashes=new Map();
      const blocks=[];
      headers.forEach((h,i)=>{
        if (h.height!==s+i || !hex64.test(h.hash ?? '') || !hex64.test(h.miner_tx_hash ?? '') ||
            (prev && h.prev_hash!==prev) || !Number.isSafeInteger(h.num_txes) || h.num_txes<0) throw new Error('Invalid block batch');
        prev=h.hash;
        hashes.set(h.miner_tx_hash,h.height);
        if (h.num_txes) blocks.push(h);
      });
      for (let i=0;i<blocks.length;i+=8) {
        const slice=blocks.slice(i,i+8);
        const detailed=await Promise.all(slice.map(h=>rpc('get_block',{height:h.height})));
        detailed.forEach((b,j)=>{
          const h=slice[j];
          const txs=b.tx_hashes ?? JSON.parse(b.json || '{}').tx_hashes;
          if (b.block_header?.hash!==h.hash || b.miner_tx_hash!==h.miner_tx_hash ||
              !Array.isArray(txs) || txs.length!==h.num_txes) throw new Error('Incomplete block transactions');
          for (const hash of txs) {
            if (!hex64.test(hash ?? '') || hashes.has(hash)) throw new Error('Invalid transaction hash');
            hashes.set(hash,h.height);
          }
        });
      }
      const seen=new Set(state.outputs.map(u=>u.keyImage));
      const added=[];
      const all=[...hashes.keys()];
      for (let i=0;i<all.length;i+=50) {
        verifyActive();
        const batch=all.slice(i,i+50);
        const res=await post('/get_transactions',{txs_hashes:batch,decode_as_json:true});
        if (res.status!=='OK' || !Array.isArray(res.txs) || res.txs.length!==batch.length) throw new Error('Incomplete transaction batch');
        const pending=new Set(batch);
        for (const row of res.txs) {
          if (!pending.delete(row.tx_hash) || row.block_height!==hashes.get(row.tx_hash)) throw new Error('Unexpected transaction in batch');
          for (const u of inspect(row)) {
            if (!seen.has(u.keyImage)) { seen.add(u.keyImage); added.push(u); }
          }
        }
      }
      if (e===height-1 && prev!==info.top_block_hash) throw new Error('Chain changed during sync; retry to resume');
      const next={syncedHeight:e+1,anchors:[...state.anchors,{height:e,hash:prev}],outputs:[...state.outputs,...added]};
      verifyActive();
      await save(next);
      state=next;
      s=e+1;
      progress(s,height);
    }
    verifyActive();
    const unspent=[];
    const statuses=[];
    for (let i=0;i<state.outputs.length;i+=100) {
      verifyActive();
      const batch=state.outputs.slice(i,i+100);
      const res=await post('/is_key_image_spent',{key_images:batch.map(u=>u.keyImage)});
      if (res.status!=='OK' || !Array.isArray(res.spent_status) || res.spent_status.length!==batch.length ||
          res.spent_status.some(v=>![0,1,2].includes(v))) throw new Error('Invalid spent status');
      statuses.push(...res.spent_status);
      unspent.push(...batch.filter((u,j)=>res.spent_status[j]===0));
    }
    verifyActive();
    return {height,state,unspent,statuses};
  }
  const api={TIMEOUT, readRetry, httpError, scan};
  if (typeof module==='object' && module.exports) module.exports=api;
  else globalThis.LiauraSync=api;
})();
