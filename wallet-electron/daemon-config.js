const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const DEFAULT_DAEMON_URL = 'https://liaura.tail8d49bc.ts.net:10000';
const RETIRED_DAEMON_URL = 'https://node.serviupedidos.com.br';

function loadSettings(directory, normalize, defaultLanguage) {
  const result = { daemonAddress: DEFAULT_DAEMON_URL, language: defaultLanguage };
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(directory, 'settings.json'), 'utf8'));
    if (settings?.language === 'pt-BR' || settings?.language === 'en') result.language = settings.language;
    if (settings?.daemonAddress) {
      const address=normalize(settings.daemonAddress);
      result.daemonAddress=address===RETIRED_DAEMON_URL ? DEFAULT_DAEMON_URL : address;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('Invalid wallet settings; defaults used for invalid values.');
  }
  return result;
}

function saveSettings(directory, settings) {
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const target = path.join(directory, 'settings.json');
  const temp = `${target}.${randomUUID()}.tmp`;
  try {
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      fs.writeFileSync(fd, JSON.stringify(settings, null, 2) + '\n');
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    fs.renameSync(temp, target);
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}

module.exports = { DEFAULT_DAEMON_URL, loadSettings, saveSettings };
