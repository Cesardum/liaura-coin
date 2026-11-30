const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { pathToFileURL } = require('node:url');
const { DEFAULT_DAEMON_URL } = require('./daemon-config');
const HEX64 = /^[0-9a-f]{64}$/i;
const ATOMIC_LIMIT = BigInt(Number.MAX_SAFE_INTEGER);

class WasmWalletBackend {
  constructor(walletDir, daemonRpcFn, getDaemonBaseUrlFn) {
    this.walletDir = walletDir;
    this.daemonRpc = daemonRpcFn;
    this.getDaemonBaseUrl = getDaemonBaseUrlFn || (() => DEFAULT_DAEMON_URL);
    this.currentWallet = null;
    this.cryptoLib = null;
    this.signer = null;
    this.cachedHeight = 0;
    this.utxos = [];
  }

  resetDaemonCache() {
    if (this.currentWallet) {
      delete this.currentWallet.tip;
      delete this.currentWallet.scannedHeight;
      delete this.currentWallet.found;
    }
    this.cachedHeight = 0;
    this.utxos = [];
  }

  async init() {
    if (!this.cryptoLib) {
      const wasmDir = this._resolveWasmDir();
      const bundlePath = path.join(wasmDir, 'crypto-liaura.bundle.js');
      if (bundlePath.includes('.asar' + path.sep)) {
        const bytes = fs.readFileSync(bundlePath);
        this.cryptoLib = await import('data:text/javascript;base64,' + bytes.toString('base64'));
      } else this.cryptoLib = await import(pathToFileURL(bundlePath).href);
    }
    if (!this.signer) {
      const wasmDir = this._resolveWasmDir();
      const signerPath = path.join(wasmDir, 'liaura-signer.js');
      if (fs.existsSync(signerPath)) {
        const createSigner = require(signerPath);
        const wasmBinary = fs.readFileSync(path.join(wasmDir, 'liaura-signer.wasm'));
        const mod = await createSigner({ wasmBinary });
        if (typeof mod.build_signed_tx !== 'function' || typeof mod.scan_outputs_rct !== 'function') throw new Error('Interface do assinador WASM incompatível');
        this.signer = mod;
      }
    }
    if (typeof this.cryptoLib?.decodeAddress !== 'function' || typeof this.cryptoLib?.deriveWalletFromSeed !== 'function') throw new Error('Biblioteca de chaves WASM incompatível');
    if (!this.signer) throw new Error('Assinador WASM ausente');
  }

  _resolveWasmDir() {
    const candidates = [
      process.resourcesPath ? path.join(process.resourcesPath, 'wasm') : null,
      path.join(__dirname, 'wasm'),
      path.join(__dirname, '..', 'wasm'),
    ].filter(Boolean);
    for (const c of candidates) {
      if (['crypto-liaura.bundle.js','liaura-signer.js','liaura-signer.wasm'].every(f => fs.existsSync(path.join(c, f)))) return c;
    }
    return candidates[0];
  }

  _walletFile(name) {
    const safe = String(name || 'default').replace(/[^a-zA-Z0-9._-]/g, '_');
    return path.join(this.walletDir, `${safe}.liaura.json`);
  }

  _deriveKey(password, saltHex) {
    return crypto.scryptSync(String(password || ''), Buffer.from(saltHex, 'hex'), 32);
  }

  _encryptWallet(dataObj, password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const iv = crypto.randomBytes(12);
    const key = this._deriveKey(password, salt);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = JSON.stringify(dataObj);
    const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      version: 2,
      salt,
      iv: iv.toString('hex'),
      tag: tag.toString('hex'),
      ciphertext: enc.toString('hex'),
    };
  }

  _decryptWallet(envelope, password) {
    const key = this._deriveKey(password, envelope.salt);
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(envelope.iv, 'hex')
    );
    decipher.setAuthTag(Buffer.from(envelope.tag, 'hex'));
    const dec = Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, 'hex')),
      decipher.final(),
    ]);
    return JSON.parse(dec.toString('utf8'));
  }

  async _daemonPost(endpointPath, payload) {
    const base = this.getDaemonBaseUrl().replace(/\/+$/, '');
    const res = await fetch(`${base}${endpointPath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
    if (!res.ok) throw new Error(`Daemon ${endpointPath} HTTP ${res.status}`);
    return res.json();
  }

  _isUnlocked(u) {
    const now = Math.floor(Date.now() / 1000);
    const maturity = u.coinbase ? 60 : 10;
    return this.cachedHeight - u.height >= maturity &&
      (!u.unlockTime || (u.unlockTime < 500000000 ? this.cachedHeight >= u.unlockTime : now >= u.unlockTime));
  }

  async _syncOutputs() {
    const wallet = this.currentWallet;
    if (!wallet || !this.signer) throw new Error('Carteira não inicializada');
    if (wallet.sync) return wallet.sync;
    wallet.sync = this._scan(wallet);
    try { return await wallet.sync; } finally { wallet.sync = null; }
  }

  async _scan(wallet) {
    const info = await this.daemonRpc('get_info');
    const height = Number(info.height);
    if (!Number.isSafeInteger(height) || height < 1 || info.synchronized === false) throw new Error('Nó não sincronizado');
    const tip = typeof info.top_block_hash === 'string' ? info.top_block_hash : '';
    const cacheOk = tip && tip === wallet.tip && wallet.scannedHeight === height;
    const {data} = wallet;
    const start = Math.min(Math.max(0, Number(data.restoreHeight) || 0), height);
    const found = cacheOk ? wallet.found : [];
    if (!cacheOk) {
      for (let base = start; base < height; base += 8) {
        const blocks = await Promise.all(Array.from({length:Math.min(8, height-base)},(_,i)=>this.daemonRpc('get_block',{height:base+i})));
        const hashes = blocks.flatMap(b => {
          if (!HEX64.test(b.miner_tx_hash || '')) throw new Error('Cabeçalho sem transação de mineração');
          return [b.miner_tx_hash, ...(b.tx_hashes || [])];
        });
        for (let offset = 0; offset < hashes.length; offset += 50) {
          const batch = hashes.slice(offset, offset+50);
          const response = await this._daemonPost('/get_transactions',{txs_hashes:batch,decode_as_json:true});
          if (response.status !== 'OK' || !Array.isArray(response.txs) || response.txs.length !== batch.length) throw new Error('Resposta de transações incompleta');
          for (const row of response.txs) {
            const tx = JSON.parse(row.as_json);
            const extra = tx.extra || [];
            const idx = Array.isArray(extra) ? extra.indexOf(1) : -1;
            const txPubHex = idx >= 0 ? Buffer.from(extra.slice(idx+1,idx+33)).toString('hex') : '';
            if (!HEX64.test(txPubHex)) continue;
            const coinbase = tx.vin?.[0]?.gen != null;
            for (let j=0;j<(tx.vout || []).length;j++) {
              const out=tx.vout[j], key=out.target?.tagged_key?.key || out.target?.key || '';
              if (!HEX64.test(key)) continue;
              const ecdh=tx.rct_signatures?.ecdhInfo?.[j]?.amount || '';
              const sc=JSON.parse(this.signer.scan_outputs_rct(txPubHex,key,j,data.privateViewKey,data.publicSpendKey,data.privateSpendKey,ecdh));
              if (sc.ok !== true || !sc.mine) continue;
              if (!coinbase && !sc.amount_ok) throw new Error('Não foi possível decodificar valor RingCT recebido');
              const amount = BigInt(coinbase ? out.amount : sc.decrypted_amount);
              const globalIndex = row.output_indices?.[j];
              if (!HEX64.test(sc.key_image || '') || !Number.isSafeInteger(globalIndex) || globalIndex < 0 || !Number.isSafeInteger(row.block_height)) throw new Error('Metadados de saída recebida incompletos');
              if (amount > 0n) found.push({amount, keyImage:sc.key_image, globalIndex, outputIndex:j, txPubHex, coinbase, height:row.block_height, unlockTime:Number(tx.unlock_time || 0), txHash:row.tx_hash});
            }
          }
        }
      }
    }
    const unspent = [];
    for (let i=0;i<found.length;i+=100) {
      const batch=found.slice(i,i+100);
      const response=await this._daemonPost('/is_key_image_spent',{key_images:batch.map(o=>o.keyImage)});
      if (response.status !== 'OK' || !Array.isArray(response.spent_status) || response.spent_status.length !== batch.length ||
          response.spent_status.some(x=> ![0,1,2].includes(x))) throw new Error('Resposta de gasto inválida');
      unspent.push(...batch.filter((_,j)=>response.spent_status[j]===0));
    }
    if (this.currentWallet !== wallet) throw new Error('A carteira mudou durante a sincronização');
    wallet.tip=tip; wallet.scannedHeight=height; wallet.found=found;
    this.cachedHeight=height;
    this.utxos=unspent;
  }

  async _decoys(input) {
    // The candidate population depends on the chain, not on the real input's position.
    const histogram=await this.daemonRpc('get_output_histogram',{amounts:[0],unlocked:true});
    const size=histogram?.histogram?.find(x=>x.amount===0)?.total_instances;
    if (!Number.isSafeInteger(size) || size<16 || size>=2**48 || !Number.isSafeInteger(input.globalIndex) || input.globalIndex<0 || input.globalIndex>=size) {
      throw new Error('Distribuição de saídas indisponível ou inválida');
    }
    const seen = new Set([input.globalIndex]);
    const rows = [];
    for (let n=0;n<5 && rows.length<15;n++) {
      const batch=[];
      const wanted=Math.min(24,size-seen.size);
      for (let i=0;i<350 && batch.length<wanted;i++) {
        const index=crypto.randomInt(0,size);
        if (!seen.has(index)) { seen.add(index); batch.push({amount:0,index}); }
      }
      if (!batch.length) break;
      const res=await this._daemonPost('/get_outs',{outputs:batch,get_txid:false});
      if (res.status !== 'OK' || !Array.isArray(res.outs) || res.outs.length !== batch.length) throw new Error('Resposta de saídas incompleta');
      res.outs.forEach((o,i)=>{
        if (o?.unlocked === true && HEX64.test(o.key || '') && HEX64.test(o.mask || '')) rows.push(`${batch[i].index}:${o.key}:${o.mask}`);
      });
    }
    if (rows.length<15) throw new Error('O nó não retornou 15 saídas desbloqueadas para o anel');
    return rows.slice(0,15).join(';');
  }

  async rpc(method, params = {}) {
    await this.init();

    switch (method) {
      case 'get_version':
        return { version: 65539, release: true, wasm: true };

      case 'create_wallet': {
        const { filename, password = '' } = params;
        const file = this._walletFile(filename);
        if (fs.existsSync(file)) throw new Error('Carteira já existe');
        const generated = this.cryptoLib.generateNewWallet();
        const walletData = {
          name: filename,
          address: generated.address,
          seed: generated.seed,
          privateViewKey: generated.privateViewKey,
          privateSpendKey: generated.privateSpendKey,
          publicViewKey: generated.publicViewKey,
          publicSpendKey: generated.publicSpendKey,
          subaddresses: [{ address: generated.address, label: 'Principal', address_index: 0 }],
          transfers: [],
          restoreHeight: 0,
          lastScannedHeight: 0,
        };
        fs.mkdirSync(this.walletDir, { recursive: true });
        fs.writeFileSync(file, JSON.stringify(this._encryptWallet(walletData, password), null, 2), {mode:0o600,flag:'wx'});
        this.utxos = [];
        this.currentWallet = { file, password, data: walletData };
        return {};
      }

      case 'open_wallet': {
        const { filename, password = '' } = params;
        const file = this._walletFile(filename);
        if (!fs.existsSync(file)) throw new Error('Arquivo de carteira não encontrado');
        const env = JSON.parse(fs.readFileSync(file, 'utf8'));
        const data = this._decryptWallet(env, password);
        if (!/^Rk/.test(data.address || '') || !data.privateSpendKey) throw new Error('Carteira desktop legada incompatível. Não use o endereço gerado pela v1.2.3.');
        this.utxos = [];
        this.currentWallet = { file, password, data };
        return {};
      }

      case 'restore_deterministic_wallet': {
        const { filename, seed, password = '', restore_height = 0 } = params;
        const file = this._walletFile(filename);
        if (fs.existsSync(file)) throw new Error('Carteira já existe');
        const derived = this.cryptoLib.deriveWalletFromSeed(seed);
        const walletData = {
          name: filename,
          address: derived.address,
          seed: String(seed).replace(/\s+/g, ' ').trim(),
          privateViewKey: derived.privateViewKey,
          privateSpendKey: derived.privateSpendKey,
          publicViewKey: derived.publicViewKey,
          publicSpendKey: derived.publicSpendKey,
          subaddresses: [{ address: derived.address, label: 'Principal', address_index: 0 }],
          transfers: [],
          restoreHeight: Number(restore_height) || 0,
          lastScannedHeight: Number(restore_height) || 0,
        };
        fs.mkdirSync(this.walletDir, { recursive: true });
        fs.writeFileSync(file, JSON.stringify(this._encryptWallet(walletData, password), null, 2), {mode:0o600,flag:'wx'});
        this.utxos = [];
        this.currentWallet = { file, password, data: walletData };
        return { address: derived.address, info: 'Carteira restaurada via motor WASM' };
      }

      case 'close_wallet':
      case 'stop_wallet':
        this.currentWallet = null;
        this.utxos = [];
        return {};

      case 'get_address':
        if (!this.currentWallet) throw new Error('Nenhuma carteira aberta');
        return {
          address: this.currentWallet.data.address,
          addresses: this.currentWallet.data.subaddresses,
        };

      case 'get_height': {
        try {
          const info = await this.daemonRpc('get_info');
          this.cachedHeight = info.height || this.cachedHeight;
        } catch {}
        return { height: this.cachedHeight };
      }

      case 'refresh':
        await this._syncOutputs();
        return {};

      case 'get_balance': {
        if (!this.currentWallet) throw new Error('Nenhuma carteira aberta');
        await this._syncOutputs();
        const total = this.utxos.reduce((acc, u) => acc + u.amount, 0n);
        const unlocked = this.utxos.filter(u=>this._isUnlocked(u)).reduce((acc,u)=>acc+u.amount,0n);
        return {
          balance: total.toString(),
          unlocked_balance: unlocked.toString(),
          multisig_import_needed: false,
        };
      }

      case 'get_transfers':
        if (!this.currentWallet) throw new Error('Nenhuma carteira aberta');
        return {
          in: this.utxos.map((u) => ({
            txid: u.txHash,
            amount: u.amount.toString(),
            height: u.height,
            type: 'in',
          })),
          out: this.currentWallet.data.transfers || [],
          pending: [],
        };

      case 'query_key':
        if (!this.currentWallet) throw new Error('Nenhuma carteira aberta');
        if (params.key_type === 'mnemonic') return { key: this.currentWallet.data.seed };
        if (params.key_type === 'view_key') return { key: this.currentWallet.data.privateViewKey };
        return { key: this.currentWallet.data.privateSpendKey };

      case 'transfer': {
        const wallet = this.currentWallet;
        if (!wallet || !this.signer) throw new Error('Carteira não inicializada');
        if (params.destinations?.length !== 1) throw new Error('Informe um único destinatário');
        const dest=params.destinations[0];
        if (!/^\d+$/.test(String(dest.amount))) throw new Error('Valor inválido');
        const amount=BigInt(dest.amount), fee=10000000000n;
        if (amount<=0n || amount+fee>ATOMIC_LIMIT) throw new Error('Valor fora do limite seguro');
        const to=this.cryptoLib.decodeAddress(dest.address);
        await this._syncOutputs();
        // Coinbase sending is deliberately disabled pending separate validation.
        const input=this.utxos.find(u=>!u.coinbase && this._isUnlocked(u) && u.amount>=amount+fee && u.amount<=ATOMIC_LIMIT);
        if (!input) throw new Error('Nenhuma saída RingCT gastável comporta o valor e a taxa');
        const decoys=await this._decoys(input);
        if (this.currentWallet!==wallet) throw new Error('A carteira mudou antes da assinatura');
        const w=wallet.data;
        const signed=JSON.parse(this.signer.build_signed_tx(input.txPubHex,input.outputIndex,w.privateViewKey,w.privateSpendKey,input.globalIndex,Number(input.amount),w.publicViewKey,w.publicSpendKey,to.publicViewKey,to.publicSpendKey,Number(amount),Number(fee),decoys,0));
        if (signed.ok !== true || signed.ring_size !== 16 || signed.clsag_s !== 16 ||
           !HEX64.test(signed.tx_hash || '') || !/^(?:[0-9a-f]{2})+$/i.test(signed.tx_as_hex || '')) throw new Error('Falha ao assinar: ' + (signed.error || 'transação malformada'));
        if (params.do_not_relay) return {tx_hash:signed.tx_hash,tx_blob:signed.tx_as_hex,fee:Number(fee),dry_run:true};
        if (this.currentWallet!==wallet) throw new Error('A carteira mudou antes do envio');
        const response=await this._daemonPost('/sendrawtransaction',{tx_as_hex:signed.tx_as_hex});
        if (response.status !== 'OK' || response.not_relayed) throw new Error(response.reason || (response.invalid_input ? 'O nó rejeitou a entrada da transação' : 'O nó não confirmou o envio'));
        this.utxos=this.utxos.filter(u=>u.keyImage!==input.keyImage);
        return {tx_hash:signed.tx_hash,fee:Number(fee)};
      }

      default:
        return {};
    }
  }
}

module.exports = { WasmWalletBackend };
