const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('liaura', {
  createWallet: (name, password) => ipcRenderer.invoke('wallet:create', { name, password }),
  openWallet: (name, password) => ipcRenderer.invoke('wallet:open', { name, password }),
  restoreWallet: (name, seed, password, restoreHeight) =>
    ipcRenderer.invoke('wallet:restore', { name, seed, password, restoreHeight }),
  closeWallet: () => ipcRenderer.invoke('wallet:close'),
  importWalletFiles: () => ipcRenderer.invoke('wallet:importFiles'),
  listWallets: () => ipcRenderer.invoke('wallet:list'),
  checkOfficialWallet: () => ipcRenderer.invoke('wallet:checkOfficial'),
  importOfficialWallet: () => ipcRenderer.invoke('wallet:importOfficial'),
  getStatus: (cached=false) => ipcRenderer.invoke('wallet:status',{cached}),
  onScanComplete: (listener) => { ipcRenderer.on('wallet:scan-complete', () => listener()); },
  createSubaddress: (label) => ipcRenderer.invoke('wallet:subaddress', { label }),
  estimateFee: (address, amountLia) => ipcRenderer.invoke('wallet:estimateFee', { address, amountLia }),
  sendLia: (address, amountLia) => ipcRenderer.invoke('wallet:send', { address, amountLia }),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setLanguage: (language) => ipcRenderer.invoke('settings:language', language),
  getNode: () => ipcRenderer.invoke('node:get'),
  setNode: (daemonAddress) => ipcRenderer.invoke('node:set', { daemonAddress }),
  getNodeInfo: () => ipcRenderer.invoke('node:info'),
  makeQr: (text) => ipcRenderer.invoke('util:qr', { text })
});
