import { generateNewWallet } from "./crypto-liaura.bundle.js";

const w = generateNewWallet();
const txPrefix = {
  version: 2,
  unlock_time: 0,
  vin: [{ type: "txin_to_key", amount: 0, key_offsets: [1, 2, 3], k_image: "00".repeat(32) }],
  vout: [{ amount: 0, target: { type: "txout_to_tagged_key", key: w.publicSpendKey, view_tag: "00" } }],
  extra: w.publicViewKey,
};

const res = await fetch("https://node.serviupedidos.com.br/sendrawtransaction", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ tx_as_hex: "00", do_not_relay: true }),
});
const data = await res.json();
console.log("TX Prefix OK (v2):", txPrefix.version === 2 && txPrefix.vout[0].target.key.length === 64);
console.log("Daemon /sendrawtransaction reachable:", res.status === 200, "status:", data.status);
if (res.status !== 200) process.exit(1);
