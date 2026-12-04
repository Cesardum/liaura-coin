const { spawn } = require('child_process');
const http = require('http');
const https = require('https');
const net = require('net');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const dns = require('dns').promises;
const { WasmWalletBackend } = require('./wasm-backend');
const { httpError, readRetry, TIMEOUT } = require('./sync-core');
const { DEFAULT_DAEMON_URL } = require('./daemon-config');

function resolveWalletRpcBin() {
  if (process.env.LIAURA_WALLET_RPC_BIN) return process.env.LIAURA_WALLET_RPC_BIN;
  const binName = process.platform === 'win32' ? 'liaura-wallet-rpc.exe' : 'liaura-wallet-rpc';
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'bin', binName) : null,
    path.join(__dirname, 'bin', binName),
    path.join(__dirname, '..', 'bin', binName),
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

const DEFAULT_WALLET_RPC = resolveWalletRpcBin();

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function md5(str) {
  return crypto.createHash('md5').update(str).digest('hex');
}

function parseDigestHeader(header) {
  const out = {};
  const re = /(\w+)="([^"]*)"/g;
  let m;
  while ((m = re.exec(header)) !== null) out[m[1]] = m[2];
  return out;
}

function isPrivateOrReservedIp(ip) {
  if (!ip) return true;
  const clean = ip.replace(/^::ffff:/i, '');
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    return low === '::' || low === '::1' || low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80:');
  }
  return true;
}

function parseDaemonEndpoint(raw) {
  const input = String(raw || '').trim();
  if (!input) throw new Error('Endereço do nó vazio');
  const explicitScheme = /^https?:\/\//i.test(input);
  const withProto = explicitScheme ? input : `http://${input}`;
  if (/[\s\\?#]/.test(withProto) || (!explicitScheme && input.includes('://'))) throw new Error('URL do nó inválida');
  let u;
  try { u = new URL(withProto); } catch { throw new Error('URL do nó inválida'); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new Error('Protocolo não suportado');
  if (!u.hostname || u.username || u.password || !/^\/*$/.test(u.pathname) || u.search || u.hash) {
    throw new Error('Formato de endereço do nó inválido');
  }
  const ssl = u.protocol === 'https:';
  const hostBare = u.hostname.replace(/^\[|\]$/g, '');
  if (ssl && (hostBare.toLowerCase() === 'localhost' || (net.isIP(hostBare) && isPrivateOrReservedIp(hostBare)))) {
    throw new Error('Destino HTTPS interno não permitido');
  }
  const port = u.port ? parseInt(u.port, 10) : (ssl ? 443 : explicitScheme || /:80\/*$/.test(input) ? 80 : 19081);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta do nó inválida');
  const authority = `${u.hostname}:${port}`;
  const url = port === (ssl ? 443 : 80) ? `${u.protocol}//${u.hostname}` : `${u.protocol}//${authority}`;
  return { protocol: u.protocol, host: hostBare, port, ssl, cliAddress: authority, url };
}

class WalletBackend {
  constructor(options = {}) {
    this.walletDir = options.walletDir || path.join(os.homedir(), '.local', 'share', 'liaura-wallet', 'wallets');
    this.enableWasm = options.enableWasm ?? true;
    this.wasmBackend = null;
    this.configureDaemon(parseDaemonEndpoint(options.daemonAddress ?? DEFAULT_DAEMON_URL));
    this.walletOperations = 0;
    this.changingDaemon = false;
    this.rpcBin = options.rpcBin || DEFAULT_WALLET_RPC;
    this.extraArgs = options.extraArgs || [];
    this.port = null;
    this.proc = null;
    this.rpcUser = 'liaura';
    this.rpcPass = null;
    this.confPath = null;
    this.digest = null;
    this.nc = 0;
    this.agent = new http.Agent({ keepAlive: true });
    this.proxyServer = null;
    this.proxyPort = null;
    this.proxyAgent = new https.Agent({keepAlive:true});
  }

  configureDaemon(endpoint) {
    this.endpoint = endpoint;
    this.daemonAddress = endpoint.url;
    this.daemonController?.abort();
    this.daemonController=new AbortController();
    this.daemonContext={endpoint,base:endpoint.url,signal:this.daemonController.signal};
  }

  ensureWalletDir() {
    fs.mkdirSync(this.walletDir, { recursive: true, mode: 0o700 });
    fs.chmodSync(this.walletDir, 0o700);
  }

  async _startHttpsProxy() {
    const addrs = await dns.lookup(this.endpoint.host.replace(/^\[|\]$/g, ''), { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateOrReservedIp(a.address))) {
      throw new Error('Destino HTTPS resolveu para IP interno ou reservado');
    }
    const pinnedIp = addrs[0].address;
    const pinnedFamily = addrs[0].family || (net.isIPv6(pinnedIp) ? 6 : 4);
    const allowedPaths = new Set([
      '/json_rpc', '/get_info', '/get_height', '/getblocks.bin',
      '/gethashes.bin', '/get_o_indexes.bin', '/gettransactions',
      '/get_outs.bin', '/sendrawtransaction', '/get_fee_estimate', '/get_version'
    ]);
    const MAX_BODY = 10 * 1024 * 1024;
    const MAX_RESP = 50 * 1024 * 1024;
    this.proxyServer = http.createServer((req, res) => {
      const reqPath = (req.url || '').split('?')[0];
      if (!allowedPaths.has(reqPath)) {
        res.writeHead(403);
        return res.end('Forbidden');
      }
      const chunks = [];
      let total = 0;
      req.on('data', (c) => {
        total += c.length;
        if (total > MAX_BODY) { req.destroy(); return; }
        chunks.push(c);
      });
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        const up = https.request({
          hostname: this.endpoint.host,
          port: this.endpoint.port,
          path: reqPath,
          method: req.method,
          lookup: (_h, opts, cb) => (opts && opts.all ? cb(null, [{ address: pinnedIp, family: pinnedFamily }]) : cb(null, pinnedIp, pinnedFamily)),
          rejectUnauthorized: true,
          headers: { 'Content-Type': req.headers['content-type'] || 'application/json', 'Content-Length': body.length },
          agent: this.proxyAgent,
          timeout: TIMEOUT
        }, (upRes) => {
          let respBytes = 0;
          res.writeHead(upRes.statusCode || 502, upRes.headers);
          upRes.on('data', (chunk) => {
            respBytes += chunk.length;
            if (respBytes > MAX_RESP) { up.destroy(); res.destroy(); }
          });
          upRes.pipe(res);
        });
        req.on('aborted', () => up.destroy());
        up.on('error', () => { if (!res.headersSent) { res.writeHead(502); res.end('Bad Gateway'); } else res.destroy(); });
        up.on('timeout', () => { up.destroy(); if (!res.headersSent) { res.writeHead(504); res.end('Gateway Timeout'); } else res.destroy(); });
        up.write(body);
        up.end();
      });
    });
    await new Promise((resolve, reject) => {
      this.proxyServer.listen(0, '127.0.0.1', () => {
        this.proxyPort = this.proxyServer.address().port;
        resolve();
      });
      this.proxyServer.on('error', reject);
    });
  }

  async start() {
    if (this.proc || this.wasmBackend) return;
    if (!this.rpcBin || !fs.existsSync(this.rpcBin)) {
      if (this.enableWasm) {
        this.ensureWalletDir();
        const engine = new WasmWalletBackend(this.walletDir, (m,p,c=this.daemonContext) => this.daemonRpc(m,p,c.endpoint,true,c.signal), () => this.daemonAddress, () => this.daemonContext);
        await engine.init();
        this.wasmBackend = engine;
        return;
      }
      throw new Error('Motor nativo da LiAura não encontrado. Esta instalação não pode criar, restaurar nem operar carteiras. Use um pacote oficial com o motor compatível.');
    }
    this.ensureWalletDir();
    this.port = await getFreePort();
    this.rpcPass = crypto.randomBytes(24).toString('hex');
    this.confPath = path.join(os.tmpdir(), `liaura-rpc-${process.pid}-${Date.now()}.conf`);
    fs.writeFileSync(this.confPath, `rpc-login=${this.rpcUser}:${this.rpcPass}\n`, { mode: 0o600 });

    try {
      let daemonTarget = this.endpoint.cliAddress;
      if (this.endpoint.ssl) {
        await this._startHttpsProxy();
        daemonTarget = `127.0.0.1:${this.proxyPort}`;
      }

      const args = [
        '--rpc-bind-ip', '127.0.0.1',
        '--rpc-bind-port', String(this.port),
        '--config-file', this.confPath,
        '--daemon-address', daemonTarget,
        '--wallet-dir', this.walletDir,
        '--log-level', '0',
        ...this.extraArgs
      ];
      this.proc = spawn(this.rpcBin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      const proc = this.proc;
      const startup = new Promise((resolve, reject) => {
        proc.on('error', (err) => {
          if (this.proc === proc) this.proc = null;
          reject(err);
        });
        proc.on('exit', (code, signal) => {
          if (this.proc === proc) this.proc = null;
          reject(new Error('Motor nativo encerrou: ' + (signal || code)));
        });
        this.waitReady().then(resolve, reject);
      });
      await startup;
    } catch (err) {
      await this.stop();
      throw err;
    }
  }

  async waitReady(timeoutMs = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      if (!this.proc) throw new Error('Motor nativo não está em execução');
      try {
        await this._rpc('get_version');
        return;
      } catch {
        await new Promise((r) => setTimeout(r, 250));
      }
    }
    throw new Error('liaura-wallet-rpc não respondeu a tempo');
  }

  async setDaemon(daemonAddress, persist) {
    const next = parseDaemonEndpoint(daemonAddress);
    if (this.wasmBackend) {
      // Persist first. A disk failure leaves the current node and requests untouched.
      persist(next.url);
      this.configureDaemon(next);
      this.wasmBackend.resetDaemonCache();
      return {daemonAddress:next.url,pending:true,reopenedRequired:false};
    }
    if (this.changingDaemon) throw new Error('Já existe uma alteração do nó em andamento.');
    this.changingDaemon = true;
    const previous = this.endpoint;
    let restarted = false;
    try {
      // Permit saving an offline node, but reject a verified non-mainnet node.
      const info = await this.daemonRpc('get_info', {}, next, false).catch(error => {
        if (error.code==='LIAURA_WRONG_NETWORK') throw error;
        return null;
      });
      if (info?.mainnet === false) throw new Error('Nó incompatível: a carteira aceita apenas nós da mainnet.');
      if (this.walletOperations) throw new Error('A carteira está ocupada. Aguarde a operação terminar e salve novamente.');
      if (next.url === previous.url) {
        // Write first; a failed save leaves the running WASM wallet unchanged.
        persist(next.url);
      } else {
        await this.stop();
        this.configureDaemon(next);
        try {
          await this.start();
          persist(next.url);
          restarted = true;
        } catch (error) {
          await this.stop();
          this.configureDaemon(previous);
          try { await this.start(); } catch (rollbackError) {
            throw new Error(`Não foi possível restaurar o nó anterior: ${rollbackError.message}`, { cause: error });
          }
          throw error;
        }
      }
      return { daemonAddress: this.daemonAddress, reachable: info?.status === 'OK', reopenedRequired: restarted };
    } finally { this.changingDaemon = false; }
  }

  async stop() {
    this.daemonController?.abort();
    if (this.wasmBackend) {
      await this.wasmBackend.rpc('stop_wallet');
      this.wasmBackend = null;
    }
    if (this.proc) {
      try { await this._rpc('stop_wallet'); } catch {}
      if (this.proc) {
        this.proc.kill('SIGTERM');
        this.proc = null;
      }
    }
    if (this.proxyServer) {
      try {
        this.proxyServer.closeAllConnections?.();
        this.proxyServer.close();
      } catch {}
      this.proxyServer = null;
      this.proxyPort = null;
    }
    try { this.agent.destroy(); this.proxyAgent.destroy(); } catch {}
    if (this.confPath && fs.existsSync(this.confPath)) {
      try { fs.unlinkSync(this.confPath); } catch {}
      this.confPath = null;
    }
  }

  _buildDigestAuth() {
    if (!this.digest) return null;
    this.nc += 1;
    const ncHex = this.nc.toString(16).padStart(8, '0');
    const cnonce = crypto.randomBytes(8).toString('hex');
    const ha1 = md5(`${this.rpcUser}:${this.digest.realm}:${this.rpcPass}`);
    const ha2 = md5('POST:/json_rpc');
    const response = md5(`${ha1}:${this.digest.nonce}:${ncHex}:${cnonce}:${this.digest.qop}:${ha2}`);
    return `Digest username="${this.rpcUser}", realm="${this.digest.realm}", nonce="${this.digest.nonce}", uri="/json_rpc", qop=${this.digest.qop}, nc=${ncHex}, cnonce="${cnonce}", response="${response}"`;
  }

  _httpPost(port, body, authHeader = null) {
    return new Promise((resolve, reject) => {
      const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) };
      if (authHeader) headers['Authorization'] = authHeader;
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/json_rpc',
        method: 'POST',
        agent: this.agent,
        headers,
        timeout: 15000
      }, (res) => {
        let data = '';
        res.on('data', (chunk) => { data += chunk; });
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, data }));
      });
      req.on('error', reject);
      req.on('timeout', () => req.destroy(new Error('Timeout RPC')));
      req.write(body);
      req.end();
    });
  }

  async rpc(method, params = {}) {
    if (this.changingDaemon) throw new Error('Aguarde a alteração do nó terminar.');
    this.walletOperations++;
    try { return await this._rpc(method, params); } finally { this.walletOperations--; }
  }

  async _rpc(method, params = {}) {
    if(method==='poll_new_blocks') return this.wasmBackend?.pollNewBlocks() ?? false;
    if (this.wasmBackend) return this.wasmBackend.rpc(method, params);
    if (!this.port) throw new Error('Backend RPC não iniciado');
    const body = JSON.stringify({ jsonrpc: '2.0', id: '0', method, params });
    let res = await this._httpPost(this.port, body, this._buildDigestAuth());
    if (res.status === 401 && res.headers['www-authenticate']) {
      this.digest = parseDigestHeader(res.headers['www-authenticate']);
      this.nc = 0;
      res = await this._httpPost(this.port, body, this._buildDigestAuth());
    }
    const parsed = JSON.parse(res.data);
    if (parsed.error) throw new Error(parsed.error.message || 'Erro RPC');
    return parsed.result || {};
  }

  async daemonRpc(method, params = {}, endpoint = this.endpoint, retry = true, signal = endpoint===this.endpoint ? this.daemonContext?.signal : undefined) {
    const read = async () => {
      signal?.throwIfAborted();
      const timeout=AbortSignal.timeout(retry ? TIMEOUT : 5000);
      const res = await fetch(endpoint.url + '/json_rpc', {
        method:'POST',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({jsonrpc:'2.0',id:'0',method,params}),
        signal:signal ? AbortSignal.any([signal,timeout]) : timeout,
        redirect:'error'
      });
      if (!res.ok) { await res.body?.cancel(); throw httpError(res.status); }
      const json=await res.json();
      signal?.throwIfAborted();
      if (json.error || !json.result) throw new Error('Erro Daemon RPC');
      if(method==='get_info' && json.result.mainnet===false) throw Object.assign(new Error('Nó incompatível: a carteira aceita apenas nós da mainnet.'),{code:'LIAURA_WRONG_NETWORK'});
      return json.result;
    };
    return retry && ['get_info','get_block','get_block_header_by_height','get_block_headers_range','get_output_histogram'].includes(method)
      ? readRetry(read,undefined,signal) : read();
  }
}

module.exports = { WalletBackend, parseDaemonEndpoint, isPrivateOrReservedIp };
