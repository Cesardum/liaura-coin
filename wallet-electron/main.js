const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');
const { WalletBackend, parseDaemonEndpoint } = require('./wallet-backend');
const { sortHistory } = require('./sync-core');
const { loadSettings, saveSettings } = require('./daemon-config');

if (!app.requestSingleInstanceLock()) {
  app.quit();
}

const { localeFor, t, errorKey } = require('./i18n');
let settings;
const backend = new WalletBackend();
let mainWindow = null;
let pollTimer;
async function pollWallet() {
  try {
    if (await backend.rpc('poll_new_blocks') && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('wallet:scan-complete');
    }
  } catch { /* Transient failures retry on the next tick. */ }
}

function liaToAtomicString(amountStr) {
  const clean = String(amountStr).trim().replace(',', '.');
  if (!/^\d+(\.\d{1,12})?$/.test(clean)) throw new Error('Valor inválido (máx. 12 casas decimais)');
  const [whole, frac = ''] = clean.split('.');
  const atomic = BigInt(whole) * 1000000000000n + BigInt(frac.padEnd(12, '0'));
  if (atomic <= 0n) throw new Error('O valor deve ser maior que zero');
  return atomic.toString();
}

function createWindow() {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1240,
    height: 820,
    minWidth: 980,
    minHeight: 660,
    backgroundColor: '#0b0814',
    title: 'LiAura Wallet',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) e.preventDefault();
  });
  mainWindow.loadFile('index.html');
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

app.whenReady().then(async () => {
  const directory = app.getPath('userData');
  settings = loadSettings(directory, (raw) => parseDaemonEndpoint(raw).url, localeFor(app.getLocale()));
  backend.configureDaemon(parseDaemonEndpoint(settings.daemonAddress));
  await backend.start();
  createWindow();
  pollTimer=setInterval(pollWallet,20000);
  pollTimer.unref();
}).catch((err) => {
  const locale = settings?.language ?? localeFor(app.getLocale());
  dialog.showErrorBox(t(locale, 'startupError'), t(locale, errorKey(err)));
  app.quit();
});

app.on('window-all-closed', async () => {
  clearInterval(pollTimer);
  await backend.stop();
  app.quit();
});

ipcMain.handle('wallet:list', () => {
  backend.ensureWalletDir();
  return fs.readdirSync(backend.walletDir)
    .filter((f) => backend.wasmBackend ? f.endsWith('.liaura.json') : f.endsWith('.keys'))
    .map((f) => f.replace(/(?:\.liaura\.json|\.keys)$/, ''));
});

ipcMain.handle('wallet:create', async (_e, { name, password }) => {
  if (!name || typeof name !== 'string') throw new Error('Nome inválido');
  await backend.rpc('create_wallet', { filename: name, password: String(password || ''), language: 'English' });
  const addr = await backend.rpc('get_address', { account_index: 0 });
  const seed = await backend.rpc('query_key', { key_type: 'mnemonic' });
  return { address: addr.address, seed: seed.key };
});

ipcMain.handle('wallet:open', async (_e, { name, password }) => {
  if (!name || typeof name !== 'string') throw new Error('Selecione uma carteira');
  await backend.rpc('open_wallet', { filename: name, password: String(password || '') });
  const active=backend.wasmBackend?.currentWallet;
  setImmediate(() => {
    if(active && active!==backend.wasmBackend?.currentWallet) return;
    backend.rpc('refresh').catch(()=>{});
  });
  return true;
});

ipcMain.handle('wallet:restore', async (_e, { name, seed, password, restoreHeight }) => {
  if (!name || !seed) throw new Error('Informe nome e frase de recuperação');
  await backend.rpc('restore_deterministic_wallet', {
    filename: String(name),
    seed: String(seed).trim(),
    password: String(password || ''),
    restore_height: Math.max(0, parseInt(restoreHeight || '0', 10) || 0),
    language: 'English'
  });
  return true;
});

ipcMain.handle('wallet:close', async () => {
  await backend.rpc('close_wallet');
  return true;
});

ipcMain.handle('wallet:status', async (_e, {cached=false}={}) => {
  const active=backend.wasmBackend?.currentWallet;
  const context=backend.daemonContext;
  const bal=await backend.rpc('get_balance',{account_index:0,...(active ? {cached:cached===true} : {})});
  if(active && active!==backend.wasmBackend?.currentWallet) throw new Error('Carteira mudou');
  context.signal.throwIfAborted();
  const [addr, height, transfers, nodeInfo] = await Promise.all([
    backend.rpc('get_address', { account_index: 0 }),
    backend.rpc('get_height'),
    backend.rpc('get_transfers', { in: true, out: true, pending: true, pool: true }),
    backend.daemonRpc('get_info',{},context.endpoint,false,context.signal).catch(() => null)
  ]);
  if(active && active!==backend.wasmBackend?.currentWallet) throw new Error('Carteira mudou');
  context.signal.throwIfAborted();
  const allTx = sortHistory([
    ...(transfers.in || []),
    ...(transfers.out || []),
    ...(transfers.pending || []),
    ...(transfers.pool || [])
  ]);

  return {
    balance: String(bal.balance ?? 0),
    unlockedBalance: String(bal.unlocked_balance ?? 0),
    blocksToUnlock: Number(bal.blocks_to_unlock || 0),
    address: addr.address,
    addresses: addr.addresses || [],
    walletHeight: Number(height.height || 0),
    nodeHeight: nodeInfo ? Number(nodeInfo.height) : null,
    nodeSynced: nodeInfo ? Boolean(nodeInfo.synchronized) : false,
    daemonAddress: backend.daemonAddress,
    autoSyncActive:Boolean(active),
    transfers: allTx.map((t) => ({
      txid: t.txid,
      type: t.type,
      amount: String(t.amount ?? 0),
      fee: String(t.fee ?? 0),
      height: Number(t.block_height ?? t.height ?? 0),
      subaddressIndex:Number(t.subaddress_index ?? t.subaddr_index?.minor ?? 0),
      confirmations: Number(t.confirmations || 0),
      timestamp: Number(t.timestamp || 0),
      locked: Boolean(t.locked)
    }))
  };
});

ipcMain.handle('wallet:subaddress', async (_e, { label }) => {
  return backend.rpc('create_address', { account_index: 0, label: String(label || 'Subendereço') });
});

ipcMain.handle('wallet:estimateFee', async (_e, { address, amountLia }) => {
  const amount = Number(liaToAtomicString(amountLia));
  const res = await backend.rpc('transfer', {
    destinations: [{ amount, address: String(address).trim() }],
    do_not_relay: true,
    get_tx_metadata: false
  });
  return { fee: String(res.fee ?? 0) };
});

ipcMain.handle('wallet:send', async (_e, { address, amountLia }) => {
  const amount = Number(liaToAtomicString(amountLia));
  const res = await backend.rpc('transfer', {
    destinations: [{ amount, address: String(address).trim() }],
    do_not_relay: false
  });
  return {txHash:res.tx_hash,fee:String(res.fee ?? 0),historySaved:res.historySaved!==false};
});

ipcMain.handle('node:get', () => backend.daemonAddress);

ipcMain.handle('node:set', (_e, { daemonAddress }) =>
  backend.setDaemon(daemonAddress, (address) => updateSettings({ daemonAddress: address })));

function updateSettings(delta) {
  const next = { ...settings, ...delta };
  saveSettings(app.getPath('userData'), next);
  settings = next;
  return settings;
}

ipcMain.handle('settings:get', () => ({...settings, appVersion: app.getVersion()}));
ipcMain.handle('settings:language', (_e, language) => {
  if (!['en', 'pt-BR'].includes(language)) throw new Error('Invalid language');
  return updateSettings({language}).language;
});


ipcMain.handle('node:info', async () => {
  return backend.daemonRpc('get_info',{},backend.endpoint,false);
});

ipcMain.handle('util:qr', async (_e, { text }) => {
  return QRCode.toDataURL(String(text), { width: 220, margin: 1, color: { dark: '#140c24', light: '#ffffff' } });
});
