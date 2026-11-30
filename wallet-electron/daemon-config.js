const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const DEFAULT_DAEMON_URL = 'https://node.serviupedidos.com.br';

function loadDaemonAddress(directory, normalize) {
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(directory, 'settings.json'), 'utf8'));
    return normalize(settings.daemonAddress);
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Configuração do nó não pôde ser carregada; usando o padrão.');
    return DEFAULT_DAEMON_URL;
  }
}

function saveDaemonAddress(directory, daemonAddress) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const target = path.join(directory, 'settings.json');
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify({ daemonAddress }, null, 2) + '\n');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(temp, target);
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}

module.exports = { DEFAULT_DAEMON_URL, loadDaemonAddress, saveDaemonAddress };
