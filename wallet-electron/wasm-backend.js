const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class WasmWalletBackend {
  constructor(walletDir, daemonRpcFn, getDaemonBaseUrlFn) {
    this.walletDir = walletDir;
    this.daemonRpc = daemonRpcFn;
    this.getDaemonBaseUrl = getDaemonBaseUrlFn || (() => 'https://node.serviupedidos.com.br');
    this.currentWallet = null;
    this.cryptoLib = null;
    this.signer = null;
    this.cachedHeight = 0;
    this.utxos = [];
  }

  async init() {
    if (!this.cryptoLib) {
      const wasmDir = this._resolveWasmDir();
      const bundlePath = path.join(wasmDir, 'crypto-liaura.bundle.js');
      this.cryptoLib = await import(bundlePath);
    }
    if (!this.signer) {
      const wasmDir = this._resolveWasmDir();
      const signerPath = path.join(wasmDir, 'liaura-signer.js');
      if (fs.existsSync(signerPath)) {
        const createSigner = require(signerPath);
        const wasmBinary = fs.readFileSync(path.join(wasmDir, 'liaura-signer.wasm'));
        const mod = await createSigner({ wasmBinary });
        this.signer = mod;
      }
    }
  }

  _resolveWasmDir() {
    const candidates = [
      process.resourcesPath ? path.join(process.resourcesPath, 'wasm') : null,
      path.join(__dirname, 'wasm'),
      path.join(__dirname, '..', 'wasm'),
    ].filter(Boolean);
    for (const c of candidates) {
      if (fs.existsSync(c)) return c;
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
    const base = this.getDaemonBaseUrl().replace(/\/$/, '');
    const res = await fetch(`${base}${endpointPath}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Daemon ${endpointPath} HTTP ${res.status}`);
    return res.json();
  }

  async _syncOutputs() {
    if (!this.currentWallet || !this.signer) return;
    const info = await this.daemonRpc('get_info');
    const chainHeight = Number(info.height || 0);
    this.cachedHeight = chainHeight;

    const startHeight = Math.max(
      this.currentWallet.data.lastScannedHeight || this.currentWallet.data.restoreHeight || 0,
      Math.max(0, chainHeight - 50)
    );

    const found = [];
    for (let h = startHeight; h < chainHeight; h++) {
      try {
        const blk = await this.daemonRpc('get_block', { height: h });
        const txHashes = [blk.miner_tx_hash, ...(blk.tx_hashes || [])].filter(Boolean);
        if (txHashes.length === 0) continue;
        const txsRes = await this._daemonPost('/get_transactions', {
          txs_hashes: txHashes,
          decode_as_json: true,
        });
        for (const txEntry of txsRes.txs || []) {
          if (!txEntry.as_json) continue;
          const tx = JSON.parse(txEntry.as_json);
          const extra = tx.extra || [];
          let txPubHex = '';
          for (let i = 0; i < extra.length - 32; i++) {
            if (extra[i] === 1) {
              txPubHex = Buffer.from(extra.slice(i + 1, i + 33)).toString('hex');
              break;
            }
          }
          if (!txPubHex) continue;
          const vout = tx.vout || [];
          for (let j = 0; j < vout.length; j++) {
            const outPk = vout[j]?.target?.tagged_key?.key || vout[j]?.target?.key;
            if (!outPk) continue;
            const ecdhAmtHex = tx.rct_signatures?.ecdhInfo?.[j]?.amount || '';
            const sc = JSON.parse(
              this.signer.scan_outputs_rct(
                txPubHex,
                outPk,
                j,
                this.currentWallet.data.privateViewKey,
                this.currentWallet.data.publicSpendKey,
                this.currentWallet.data.privateSpendKey,
                ecdhAmtHex
              )
            );
            if (sc.mine && sc.amount > 0) {
              found.push({
                amount: Number(sc.amount),
                keyImage: sc.key_image,
                derivationScalar: sc.derivation_scalar,
                globalIndex: txEntry.output_indices?.[j] ?? 0,
                height: h,
                txHash: txEntry.tx_hash,
              });
            }
          }
        }
      } catch {}
    }

    if (found.length > 0) {
      const spRes = await this._daemonPost('/is_key_image_spent', {
        key_images: found.map((u) => u.keyImage),
      });
      const statuses = spRes.spent_status || [];
      this.utxos = found.filter((_, idx) => statuses[idx] === 0);
    }
    this.currentWallet.data.lastScannedHeight = chainHeight;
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
        fs.writeFileSync(file, JSON.stringify(this._encryptWallet(walletData, password), null, 2));
        this.currentWallet = { file, password, data: walletData };
        return {};
      }

      case 'open_wallet': {
        const { filename, password = '' } = params;
        const file = this._walletFile(filename);
        if (!fs.existsSync(file)) throw new Error('Arquivo de carteira não encontrado');
        const env = JSON.parse(fs.readFileSync(file, 'utf8'));
        const data = this._decryptWallet(env, password);
        this.currentWallet = { file, password, data };
        return {};
      }

      case 'restore_deterministic_wallet': {
        const { filename, seed, password = '', restore_height = 0 } = params;
        const file = this._walletFile(filename);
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
        fs.writeFileSync(file, JSON.stringify(this._encryptWallet(walletData, password), null, 2));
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

      case 'get_balance': {
        if (!this.currentWallet) throw new Error('Nenhuma carteira aberta');
        await this._syncOutputs().catch(() => {});
        const total = this.utxos.reduce((acc, u) => acc + u.amount, 0);
        return {
          balance: total,
          unlocked_balance: total,
          multisig_import_needed: false,
        };
      }

      case 'get_transfers':
        if (!this.currentWallet) throw new Error('Nenhuma carteira aberta');
        return {
          in: this.utxos.map((u) => ({
            txid: u.txHash,
            amount: u.amount,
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
        if (!this.currentWallet || !this.signer) throw new Error('Carteira não inicializada');
        const dest = params.destinations?.[0];
        if (!dest) throw new Error('Destino obrigatório');
        const amountAtomic = Number(dest.amount);
        const utxo = this.utxos.find((u) => u.amount >= amountAtomic + 10000000000);
        if (!utxo) throw new Error('Saldo insuficiente para enviar transação.');

        const outsRes = await this._daemonPost('/get_outs', {
          outputs: Array.from({ length: 16 }, (_, i) => ({
            amount: 0,
            index: Math.max(0, utxo.globalIndex - i),
          })),
          get_txid: true,
        });
        const signed = JSON.parse(
          this.signer.build_and_sign_tx(
            JSON.stringify({
              utxo,
              decoys: outsRes.outs || [],
              destination: dest.address,
              amount: amountAtomic,
              changeAddress: this.currentWallet.data.address,
              privateSpendKey: this.currentWallet.data.privateSpendKey,
              privateViewKey: this.currentWallet.data.privateViewKey,
            })
          )
        );
        if (params.do_not_relay) {
          return { tx_hash: signed.tx_hash, tx_blob: signed.tx_blob, dry_run: true };
        }
        const txRes = await this._daemonPost('/sendrawtransaction', {
          tx_as_hex: signed.tx_blob,
          do_not_relay: false,
        });
        if (txRes.status !== 'OK') throw new Error(txRes.reason || 'Falha no broadcast');
        return { tx_hash: signed.tx_hash, fee: signed.fee || 10000000000 };
      }

      default:
        return {};
    }
  }
}

module.exports = { WasmWalletBackend };
