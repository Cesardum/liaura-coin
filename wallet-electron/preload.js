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
  getStatus: () => ipcRenderer.invoke('wallet:status'),
  createSubaddress: (label) => ipcRenderer.invoke('wallet:subaddress', { label }),
  estimateFee: (address, amountLia) => ipcRenderer.invoke('wallet:estimateFee', { address, amountLia }),
  sendLia: (address, amountLia) => ipcRenderer.invoke('wallet:send', { address, amountLia }),
  getNode: () => ipcRenderer.invoke('node:get'),
  setNode: (daemonAddress) => ipcRenderer.invoke('node:set', { daemonAddress }),
  getNodeInfo: () => ipcRenderer.invoke('node:info'),
  makeQr: (text) => ipcRenderer.invoke('util:qr', { text })
});
