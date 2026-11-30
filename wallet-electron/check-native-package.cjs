const fs = require('fs');
const path = require('path');

module.exports = async function checkNativePackage() {
  const wasmPath = path.join(__dirname, 'wasm', 'liaura-signer.wasm');
  if (!fs.existsSync(wasmPath)) {
    throw new Error('Empacotamento bloqueado: motor WASM ausente (wasm/liaura-signer.wasm).');
  }
};
