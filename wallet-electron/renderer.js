const $ = (id) => document.getElementById(id);
let isSending = false;

function fmtLia(atomicStr) {
  const val = BigInt(atomicStr || '0');
  const whole = val / 1000000000000n;
  const frac = (val % 1000000000000n).toString().padStart(12, '0');
  return `${whole}.${frac} LIA`;
}

function showAuthError(msg) {
  const el = $('auth-error');
  el.textContent = msg;
  el.classList.remove('hidden');
}

function clearAuthError() {
  $('auth-error').classList.add('hidden');
}

async function loadWalletList() {
  const list = await window.liaura.listWallets();
  const sel = $('open-wallet-select');
  sel.innerHTML = list.length
    ? list.map((w) => `<option value="${w}">${w}</option>`).join('')
    : '<option value="">Nenhuma carteira encontrada</option>';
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
  const originalLabel = button.textContent;
  openingWallet = true;
  button.disabled = true;
  button.textContent = 'Abrindo carteira…';
  try {
    const name = $('open-wallet-select').value;
    if (!name) throw new Error('Selecione uma carteira');
    await window.liaura.openWallet(name, $('open-wallet-pass').value);
    $('open-wallet-pass').value = '';
    enterApp();
  } catch (e) { showAuthError(e.message); }
  finally {
    openingWallet = false;
    button.disabled = false;
    button.textContent = originalLabel;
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
    if (!name) throw new Error('Informe um nome para a carteira');
    const res = await window.liaura.createWallet(name, pass);
    $('created-seed-text').textContent = res.seed;
    $('seed-backup-box').classList.remove('hidden');
  } catch (e) { showAuthError(e.message); }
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
    enterApp();
  } catch (e) { showAuthError(e.message); }
});

$('btn-lock-wallet').addEventListener('click', async () => {
  await window.liaura.closeWallet();
  $('app-screen').classList.add('hidden');
  $('auth-screen').classList.remove('hidden');
  loadWalletList();
});

async function refreshDashboard() {
  try {
    const st = await window.liaura.getStatus();
    const total = BigInt(st.balance || '0');
    const unlocked = BigInt(st.unlockedBalance || '0');
    const locked = total - unlocked;

    $('bal-total').textContent = fmtLia(total.toString());
    $('bal-unlocked').textContent = fmtLia(unlocked.toString());
    $('bal-locked').textContent = fmtLia(locked.toString());

    const hint = $('unlock-hint');
    if (locked > 0n && st.blocksToUnlock > 0) {
      hint.textContent = `Maturação de protocolo: faltam ${st.blocksToUnlock} blocos para desbloqueio.`;
      hint.classList.remove('hidden');
    } else {
      hint.classList.add('hidden');
    }

    $('home-address').textContent = st.address;
    $('receive-address').textContent = st.address;
    $('receive-qr').src = await window.liaura.makeQr(st.address);
    $('node-dot').classList.toggle('ok', st.nodeHeight !== null);
    $('node-status-text').textContent = st.nodeHeight !== null ? 'Nó Conectado' : 'Nó Offline';
    $('node-height-text').textContent = `Carteira ${st.walletHeight} / Nó ${st.nodeHeight ?? '--'}`;
    $('diag-info').textContent = `${st.daemonAddress} (altura ${st.nodeHeight ?? 'indisponível'})`;

    $('tx-list').innerHTML = st.transfers.length
      ? st.transfers.map((t) => {
          const dt = t.timestamp ? new Date(t.timestamp * 1000).toLocaleString('pt-BR') : '--';
          return `<div class="tx-item">
            <div>
              <strong>${t.type.toUpperCase()}</strong> • Bloco ${t.height} (${t.confirmations} conf.)<br>
              <small class="mono muted">${t.txid} • ${dt}</small>
            </div>
            <strong>${fmtLia(t.amount)}</strong>
          </div>`;
        }).join('')
      : '<p class="muted">Nenhuma transação encontrada.</p>';
  } catch (e) {
    $('node-status-text').textContent = 'Erro de sincronização';
  }
}

function enterApp() {
  $('auth-screen').classList.add('hidden');
  $('app-screen').classList.remove('hidden');
  refreshDashboard();
}

$('btn-refresh-now').addEventListener('click', refreshDashboard);
$('btn-copy-home-addr').addEventListener('click', () => navigator.clipboard.writeText($('home-address').textContent));
$('btn-copy-receive').addEventListener('click', () => navigator.clipboard.writeText($('receive-address').textContent));

$('btn-new-subaddr').addEventListener('click', async () => {
  const res = await window.liaura.createSubaddress('Subendereço');
  $('receive-address').textContent = res.address;
  $('receive-qr').src = await window.liaura.makeQr(res.address);
});

$('btn-estimate-fee').addEventListener('click', async () => {
  try {
    const res = await window.liaura.estimateFee($('send-address').value, $('send-amount').value);
    $('send-feedback').textContent = `Taxa estimada: ${fmtLia(res.fee)}`;
  } catch (e) { $('send-feedback').textContent = `Erro: ${e.message}`; }
});

$('btn-send-lia').addEventListener('click', () => {
  const addr = $('send-address').value.trim();
  const amt = $('send-amount').value.trim();
  if (!addr || !amt) {
    $('send-feedback').textContent = 'Informe endereço de destino e valor.';
    return;
  }
  $('send-confirm-text').textContent = `Confirmar envio de ${amt} LIA para ${addr.slice(0, 14)}...?`;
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
    $('send-feedback').textContent = `Enviado! TXID: ${res.txHash} (Taxa: ${fmtLia(res.fee)})`;
    refreshDashboard();
  } catch (e) {
    $('send-feedback').textContent = `Erro: ${e.message}`;
  } finally {
    isSending = false;
  }
});

async function loadNodeSettings() {
  try {
    $('settings-node').value = await window.liaura.getNode();
    $('btn-save-node').disabled = false;
  } catch {
    $('settings-node-feedback').textContent = 'Não foi possível carregar o endereço do nó.';
  }
}

$('btn-save-node').addEventListener('click', async () => {
  const button = $('btn-save-node');
  const feedback = $('settings-node-feedback');
  button.disabled = true;
  feedback.textContent = 'Verificando endereço…';
  try {
    const result = await window.liaura.setNode($('settings-node').value);
    $('settings-node').value = result.daemonAddress;
    feedback.textContent = result.reachable ? 'Nó salvo.' : 'Endereço salvo, mas o nó não respondeu.';
    if (result.reopenedRequired) {
      $('app-screen').classList.add('hidden');
      $('auth-screen').classList.remove('hidden');
      await loadWalletList();
      showAuthError('Nó salvo. Abra a carteira novamente para sincronizar.');
    } else {
      await refreshDashboard();
    }
  } catch (error) {
    feedback.textContent = `Não foi possível salvar: ${error.message}`;
  } finally { button.disabled = false; }
});

loadNodeSettings();

loadWalletList();
