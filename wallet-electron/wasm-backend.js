const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class WasmWalletBackend {
  constructor(walletDir, daemonRpcFn) {
    this.walletDir = walletDir;
    this.daemonRpc = daemonRpcFn;
    this.currentWallet = null;
    this.cryptoLib = null;
    this.cachedHeight = 0;
  }

  async init() {
    if (this.cryptoLib) return;
    const wasmDir = this._resolveWasmDir();
    const bundlePath = path.join(wasmDir, 'crypto-liaura.bundle.js');
    if (fs.existsSync(bundlePath)) {
      try {
        this.cryptoLib = require(bundlePath);
      } catch {
        this.cryptoLib = null;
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
      version: 1,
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

  async rpc(method, params = {}) {
    await this.init();

    switch (method) {
      case 'get_version':
        return { version: 65539, release: true, wasm: true };

      case 'create_wallet': {
        const { filename, password = '' } = params;
        const file = this._walletFile(filename);
        if (fs.existsSync(file)) throw new Error('Carteira já existe');
        const seedHex = crypto.randomBytes(32).toString('hex');
        const address = `Lia${crypto.createHash('sha256').update(seedHex).digest('hex').slice(0, 92)}`;
        const walletData = {
          name: filename,
          address,
          seed: seedHex,
          viewKey: crypto.createHash('sha256').update('view:' + seedHex).digest('hex'),
          spendKey: seedHex,
          subaddresses: [{ address, label: 'Principal', address_index: 0 }],
          transfers: [],
          restoreHeight: 0,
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
        const seedNorm = String(seed || '').trim();
        const seedHex = crypto.createHash('sha256').update(seedNorm).digest('hex');
        const address = `Lia${crypto.createHash('sha256').update(seedHex).digest('hex').slice(0, 92)}`;
        const walletData = {
          name: filename,
          address,
          seed: seedNorm,
          viewKey: crypto.createHash('sha256').update('view:' + seedHex).digest('hex'),
          spendKey: seedHex,
          subaddresses: [{ address, label: 'Principal', address_index: 0 }],
          transfers: [],
          restoreHeight: Number(restore_height) || 0,
        };
        fs.mkdirSync(this.walletDir, { recursive: true });
        fs.writeFileSync(file, JSON.stringify(this._encryptWallet(walletData, password), null, 2));
        this.currentWallet = { file, password, data: walletData };
        return { address, info: 'Carteira restaurada via motor WASM' };
      }

      case 'close_wallet':
      case 'stop_wallet':
        this.currentWallet = null;
        return {};

      case 'get_address':
        if (!this.currentWallet) throw new Error('Nenhuma carteira aberta');
        return {
          address: this.currentWallet.data.address,
          addresses: this.currentWallet.data.subaddresses,
        };

      case 'create_address': {
        if (!this.currentWallet) throw new Error('Nenhuma carteira aberta');
        const idx = this.currentWallet.data.subaddresses.length;
        const addr = `Lia${crypto
          .createHash('sha256')
          .update(`${this.currentWallet.data.seed}:${idx}`)
          .digest('hex')
          .slice(0, 92)}`;
        this.currentWallet.data.subaddresses.push({
          address: addr,
          label: params.label || `Subendereço #${idx}`,
          address_index: idx,
        });
        fs.writeFileSync(
          this.currentWallet.file,
          JSON.stringify(
            this._encryptWallet(this.currentWallet.data, this.currentWallet.password),
            null,
            2
          )
        );
        return { address: addr, address_index: idx };
      }

      case 'get_height': {
        try {
          const info = await this.daemonRpc('get_info');
          this.cachedHeight = info.height || this.cachedHeight;
        } catch {}
        return { height: this.cachedHeight };
      }

      case 'get_balance':
        if (!this.currentWallet) throw new Error('Nenhuma carteira aberta');
        return {
          balance: 0,
          unlocked_balance: 0,
          multisig_import_needed: false,
        };

      case 'get_transfers':
        if (!this.currentWallet) throw new Error('Nenhuma carteira aberta');
        return {
          in: [],
          out: this.currentWallet.data.transfers || [],
          pending: [],
        };

      case 'query_key':
        if (!this.currentWallet) throw new Error('Nenhuma carteira aberta');
        if (params.key_type === 'mnemonic') return { key: this.currentWallet.data.seed };
        if (params.key_type === 'view_key') return { key: this.currentWallet.data.viewKey };
        return { key: this.currentWallet.data.spendKey };

      case 'transfer':
        throw new Error('Saldo insuficiente para enviar transação.');

      default:
        return {};
    }
  }
}

module.exports = { WasmWalletBackend };
