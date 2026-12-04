const $ = (id) => document.getElementById(id);
let isSending = false;
let language = LiauraI18n.localeFor(navigator.language);
let lastStatus = null;
const statusText = new Map();
const tr = (key, args) => LiauraI18n.t(language, key, args);
const failure = (error, fallback) => LiauraI18n.errorKey(error, fallback);
const message = (id, key, args) => {
  statusText.set(id, [key, args]);
  $(id).textContent = key ? tr(key, typeof args === 'function' ? args() : args) : '';
};

function applyLanguage(next) {
  language = next;
  document.documentElement.lang = next;
  $('app-language').value = next;
  for (const [attr, target] of [['data-i18n','textContent'], ['data-i18n-placeholder','placeholder'], ['data-i18n-alt','alt']]) {
    document.querySelectorAll('[' + attr + ']').forEach(el => {
      if (target === 'textContent' && statusText.has(el.id)) return;
      el[target] = tr(el.getAttribute(attr));
    });
  }
  $('open-wallet-select').querySelector('option[value=""]')?.replaceChildren(tr('noWallet'));
  if (lastStatus) { renderStatus(lastStatus); renderReceiveOptions(lastStatus); }
  for (const [id, [key, args]] of statusText) message(id, key, args);
}


function fmtLia(atomicStr) {
  const val = BigInt(atomicStr || '0');
  const whole = val / 1000000000000n;
  const frac = (val % 1000000000000n).toString().padStart(12, '0');
  return `${whole}${language === 'pt-BR' ? ',' : '.'}${frac} LIA`;
}

function showAuthError(key) {
  message('auth-error', key);
  const el = $('auth-error');
  el.classList.remove('hidden');
}

function clearAuthError() {
  $('auth-error').classList.add('hidden');
}

async function loadWalletList() {
  try {
    const list = await window.liaura.listWallets();
    $('open-wallet-select').replaceChildren(...(list.length
      ? list.map(name => new Option(name, name)) : [new Option(tr('noWallet'), '')]));
  } catch (error) { showAuthError(failure(error)); }
}

document.querySelectorAll('.tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    clearAuthError();
    document.querySelectorAll('.tab').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.auth-pane').forEach((p) => p.classList.remove('active'));
    btn.classList.add('active');
    $('auth-' + btn.dataset.auth).classList.add('active');
  });
});

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.nav-btn').forEach((b) => b.classList.remove('active'));
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    btn.classList.add('active');
    $('view-' + btn.dataset.view).classList.add('active');
  });
});

let openingWallet = false;
async function unlockSelectedWallet() {
  if (openingWallet) return;
  clearAuthError();
  const button = $('btn-open-wallet');
  openingWallet = true;
  button.disabled = true;
  message('btn-open-wallet', 'opening');
  try {
    const name = $('open-wallet-select').value;
    if (!name) return showAuthError('selectWallet');
    await window.liaura.openWallet(name, $('open-wallet-pass').value);
    $('open-wallet-pass').value = '';
    enterApp();
  } catch (e) { showAuthError(failure(e,'passwordError')); }
  finally {
    openingWallet = false;
    button.disabled = false;
    message('btn-open-wallet', 'unlock');
  }
}
$('btn-open-wallet').addEventListener('click', unlockSelectedWallet);
$('open-wallet-pass').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.isComposing) {
    event.preventDefault();
    unlockSelectedWallet();
  }
});

$('btn-create-wallet').addEventListener('click', async () => {
  clearAuthError();
  try {
    const name = $('create-wallet-name').value.trim();
    const pass = $('create-wallet-pass').value;
    if (!name) return showAuthError('missingName');
    const res = await window.liaura.createWallet(name, pass);
    $('created-seed-text').textContent = res.seed;
    $('seed-backup-box').classList.remove('hidden');
  } catch (e) { showAuthError(failure(e)); }
});

$('confirm-seed-backup').addEventListener('change', (e) => {
  $('btn-finish-create').disabled = !e.target.checked;
});

$('btn-finish-create').addEventListener('click', () => {
  $('create-wallet-pass').value = '';
  $('seed-backup-box').classList.add('hidden');
  enterApp();
});

$('btn-import-wallet').addEventListener('click', async () => {
  clearAuthError();
  try {
    await window.liaura.restoreWallet(
      $('import-wallet-name').value.trim(),
      $('import-wallet-seed').value.trim(),
      $('import-wallet-pass').value,
      $('import-wallet-height').value
    );
    $('import-wallet-pass').value = '';
    $('import-wallet-seed').value = '';
    enterApp();
  } catch (e) { showAuthError(failure(e,'seedError')); }
});

$('btn-lock-wallet').addEventListener('click', async () => {
  await window.liaura.closeWallet();
  $('app-screen').classList.add('hidden');
  $('auth-screen').classList.remove('hidden');
  lastStatus = null;
  dashboardEpoch++;
  $('receive-selector').replaceChildren();
  $('auto-sync-status').classList.add('hidden');
  loadWalletList();
});

function renderStatus(st) {
  const total = BigInt(st.balance || '0');
  const unlocked = BigInt(st.unlockedBalance || '0');
  const locked = total - unlocked;
  $('bal-total').textContent = fmtLia(total.toString());
  $('bal-unlocked').textContent = fmtLia(unlocked.toString());
  $('bal-locked').textContent = fmtLia(locked.toString());
  const hint = $('unlock-hint');
  hint.classList.toggle('hidden', locked <= 0n || st.blocksToUnlock <= 0);
  hint.textContent = tr('maturity', { blocks: st.blocksToUnlock });
  $('home-address').textContent = st.address;
  $('auto-sync-status').classList.toggle('hidden', !st.autoSyncActive);
  $('node-dot').classList.toggle('ok', st.nodeHeight !== null && st.nodeSynced);
  $('node-status-text').textContent = tr(st.nodeHeight === null ? 'nodeOffline' : st.nodeSynced ? 'nodeConnected' : 'nodeSyncing');
  $('node-height-text').textContent = tr('heightValue', {wallet: st.walletHeight, node: st.nodeHeight ?? '--'});
  $('diag-info').textContent = tr('diagValue', {address:st.daemonAddress, height:st.nodeHeight ?? tr('unavailable')});
  const types = new Map([['in','txIn'],['out','txOut'],['pending','txPending'],['pool','txPool'],['failed','txFailed']]);
  if (!st.transfers.length) {
    $('tx-list').textContent = tr('noHistory');
    return;
  }
  $('tx-list').replaceChildren(...st.transfers.map(t => {
    const item = document.createElement('div');
    item.className = 'tx-item';
    const summary = document.createElement('div');
    const type = document.createElement('strong');
    type.textContent = tr(types.get(t.type) ?? 'txOther');
    const info = document.createElement('small');
    info.className = 'mono muted';
    const date = t.timestamp ? new Date(t.timestamp * 1000).toLocaleString(language) : '--';
    info.textContent = t.txid + ' • ' + date;
    if (t.subaddressIndex>0) type.append(' • '+tr('subaddressNumber',{index:t.subaddressIndex}));
    summary.append(type, ' • ' + tr('txBlock', { height:t.height, count:t.confirmations }), document.createElement('br'), info);
    const amount = document.createElement('strong');
    amount.textContent = fmtLia(t.amount);
    item.append(summary, amount);
    return item;
  }));
}

let dashboardEpoch=0, receiveEpoch=0;
function renderReceiveOptions(st) {
  const el=$('receive-selector');
  const selected=el.value || '0';
  const addresses=st.addresses.length?st.addresses:[{address:st.address,address_index:0}];
  el.replaceChildren(...addresses.map(a=>new Option(a.address_index ? tr('subaddressNumber',{index:a.address_index}):tr('receiveAddress'), a.address_index)));
  el.value=addresses.some(a=>String(a.address_index)===selected)?selected:'0';
  const address=addresses.find(a=>String(a.address_index)===el.value)?.address;
  if(address && $('receive-address').textContent!==address) showReceive(address);
}
async function showReceive(address) {
  const epoch=++receiveEpoch, walletEpoch=dashboardEpoch;
  $('receive-address').textContent=address;
  $('receive-qr').removeAttribute('src');
  try {
    const qr=await window.liaura.makeQr(address);
    if(epoch===receiveEpoch && walletEpoch===dashboardEpoch) $('receive-qr').src=qr;
  } catch {}
}
$('receive-selector').addEventListener('change',()=>{
  const address=lastStatus?.addresses.find(a=>String(a.address_index)===$('receive-selector').value)?.address;
  if(address) showReceive(address);
});
async function refreshDashboard(cached=false) {
  const epoch=dashboardEpoch;
  const valid=()=>epoch===dashboardEpoch&&!$('app-screen').classList.contains('hidden');
  try {
    const st=await window.liaura.getStatus(cached===true);
    if(!valid()) return;
    lastStatus=st;
    statusText.delete('node-status-text');
    renderStatus(st);
    renderReceiveOptions(st);
  } catch {
    if(valid()) message('node-status-text','syncError');
  }
}
window.liaura.onScanComplete?.(()=>refreshDashboard(true));

function enterApp() {
  $('auth-screen').classList.add('hidden');
  $('app-screen').classList.remove('hidden');
  $('auto-sync-status').classList.remove('hidden');
  dashboardEpoch++;
  $('receive-address').textContent='';
  $('receive-qr').removeAttribute('src');
  refreshDashboard();
}

$('btn-refresh-now').addEventListener('click', refreshDashboard);
$('btn-copy-home-addr').addEventListener('click', () => navigator.clipboard.writeText($('home-address').textContent));
$('btn-copy-receive').addEventListener('click', () => navigator.clipboard.writeText($('receive-address').textContent));

$('btn-new-subaddr').addEventListener('click', async () => {
  try {
    const res = await window.liaura.createSubaddress(tr('subaddress'));
    await refreshDashboard(true);
    $('receive-selector').value=String(res.address_index);
    await showReceive(res.address);
    message('receive-feedback',null);
  } catch (e) { message('receive-feedback',failure(e)); }
});

$('btn-estimate-fee').addEventListener('click', async () => {
  try {
    const res = await window.liaura.estimateFee($('send-address').value, $('send-amount').value);
    message('send-feedback','fee',()=>({fee:fmtLia(res.fee)}));
  } catch (e) {
    message('send-feedback','error',()=>({detail:tr(failure(e))}));
  }
});

$('btn-send-lia').addEventListener('click', () => {
  const addr = $('send-address').value.trim();
  const amt = $('send-amount').value.trim();
  if (!addr || !amt) {
    message('send-feedback','sendRequired');
    return;
  }
  message('send-confirm-text','sendPrompt',{amount:amt,address:addr.slice(0,14)});
  $('send-confirm-box').classList.remove('hidden');
});

$('btn-cancel-send').addEventListener('click', () => {
  $('send-confirm-box').classList.add('hidden');
});

$('btn-confirm-send').addEventListener('click', async () => {
  if (isSending) return;
  isSending = true;
  $('send-confirm-box').classList.add('hidden');
  try {
    const res = await window.liaura.sendLia($('send-address').value, $('send-amount').value);
    message('send-feedback','sent',()=>({hash:res.txHash,fee:fmtLia(res.fee)}));
    if(res.historySaved===false) $('send-feedback').append(' '+tr('historySaveFailed'));
    refreshDashboard();
  } catch (e) {
    message('send-feedback','error',()=>({detail:tr(failure(e))}));
  } finally {
    isSending = false;
  }
});

async function initializeSettings() {
  applyLanguage(language);
  try {
    const options = await window.liaura.getSettings();
    applyLanguage(options.language);
    $('settings-node').value = options.daemonAddress;
    $('app-version').textContent = 'v' + options.appVersion;
    $('btn-save-node').disabled = false;
    $('app-language').disabled = false;
  } catch {
    message('settings-node-feedback', 'loadNodeFailed');
  }
}

$('app-language').addEventListener('change', async ({target}) => {
  target.disabled = true;
  message('language-feedback',null);
  try {
    applyLanguage(await window.liaura.setLanguage(target.value));
  } catch {
    target.value = language;
    message('language-feedback','langSaveFailed');
  } finally { target.disabled = false; }
});

$('btn-save-node').addEventListener('click', async () => {
  const button = $('btn-save-node');
  button.disabled = true;
  message('settings-node-feedback', 'checkingNode');
  try {
    const result = await window.liaura.setNode($('settings-node').value);
    $('settings-node').value = result.daemonAddress;
    const nodeEpoch=++dashboardEpoch;
    message('settings-node-feedback', result.pending ? 'nodeSavedConnecting' : result.reachable ? 'nodeSaved' : 'nodeSavedOffline');
    if(result.pending){
      const address=result.daemonAddress;
      const current=()=>nodeEpoch===dashboardEpoch && $('settings-node').value===address;
      window.liaura.getNodeInfo().then(info=>{
        if(current()) message('settings-node-feedback',info?.status==='OK'?'nodeSaved':'nodeSavedOffline');
      }).catch(error=>{
        if(current()) message('settings-node-feedback',failure(error)==='nonMainnet'?'nodeNetworkMismatch':'nodeSavedOffline');
      });
    }
    if (result.reopenedRequired) {
      $('app-screen').classList.add('hidden');
      $('auth-screen').classList.remove('hidden');
      lastStatus = null;
      await loadWalletList();
      showAuthError('reopen');
    } else {
      void refreshDashboard();
    }
  } catch (error) {
    message('settings-node-feedback','nodeSaveFailed',()=>({detail:tr(failure(error))}));
  } finally { button.disabled = false; }
});

initializeSettings();
loadWalletList();
