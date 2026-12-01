'use strict';
// Independent deterministic fixtures: Edwards25519 + Keccak-256, outside the WASM code;
// small scalar constants below are test-only and must never secure funds.
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const root = join(__dirname, '..');
const load = require(join(root, 'liaura-signer.js'));
const v = {
  "primary": "1337036ac32d8f30d4589c3c1c595812ce0fff40e37c6f5a97ab213f318290ad",
  "view": "b862409fb5c4c4123df2abf7462b88f041ad36dd6864ce872fd5472be363c5b1",
  "indexes": [
    {
      "index": 1,
      "publicSpendKey": "fdb7ad08a29e8ef4a2a3604e40fa7a12cb3d3be8e8449d300d4dcc7e33c9c128",
      "publicViewKey": "953053239d208c3144eedddc25f548e8263d754a20a1c44ea23964ec29fc0288"
    },
    {
      "index": 25,
      "publicSpendKey": "c54dc8f08e9888a6fc379bcf892e8f9c3c0e0c8f6d36cd86e4e2c13322d96e24",
      "publicViewKey": "b6420583f92b42c927008399e6bf36a69504b4e32404cab35e9c078ffdc283d0"
    },
    {
      "index": 50,
      "publicSpendKey": "227a9521726bf7187130bc758e2bdc66001e0f0fa8c2308f606c4c2c73035b39",
      "publicViewKey": "08d096546c78d3c7383ca227ff2e3143fb4c424fe9eb719a22203f11fd3292ad"
    }
  ],
  "payerPrimary": "d4b4f5784868c3020403246717ec169ff79e26608ea126a1ab69ee77d1b16712",
  "mainMixed": "04be97ec9bfe6ccd01f9343b7288b117b79f91cc45c24af2f93e0060ca2b6d6f",
  "additional": "5270ab3b318d85406f6a47b82c62e313a5b7921a5fe3579808a51406f67a412d",
  "singleSubaddressTx": "eee42918f062d1a159b6a404a8203a1d2baa551838234497f66b249c1ccc393b",
  "o1": {
    "outPub": "94e86435c7a7c0256d818cc2389ec2d69f5b979f102e2d29aaaa4da10839bdcf",
    "amountHex": "6a54418a4804811c"
  },
  "o50": {
    "outPub": "d17cdd418e98749394d0e5dcca688c03d6dd0f53b1e906d0fad9fb119cd377ce",
    "amountHex": "98e93ac207dd38e0"
  },
  "change": {
    "outPub": "ac68a624a0ca4eceab743f25ee4277f29f4140fe6fc20fdee4b1d82aad116b8d",
    "amountHex": "1fc1787e39d458e4"
  },
  "outsideTx": "c5085d4cc54da6f61c931c59b9c750ca7709c8f3d6b070117af1bcb7a47aa5b8",
  "outside": {
    "outPub": "43daf15f0c70c1ef1a5a737771564598601480b03f0045ca2bb697d5c622e4de",
    "amountHex": "5d0e474740d04a66"
  }
};
const sec = byte => byte.toString(16).padStart(2,'0') + '00'.repeat(31);
async function main() {
  const signer = await load({wasmBinary:readFileSync(join(root, 'liaura-signer.wasm'))});
  const recipient = [sec(7), v.primary, sec(11)];
  const payer = [sec(5), v.payerPrimary, sec(3)];
  const table = JSON.parse(signer.make_subaddresses(recipient[0], recipient[1]));
  assert.equal(table.ok, true);
  assert.equal(table.addresses.length, 51);
  assert.deepEqual(table.addresses[0], {index:0, publicSpendKey:v.primary, publicViewKey:v.view});
  assert.equal(new Set(table.addresses.map(a=>a.publicSpendKey)).size, 51);
  for (const a of v.indexes) assert.deepEqual(table.addresses[a.index], a);
  const scan = (keys, primary, output, index, additional = '') =>
    JSON.parse(signer.scan_output_v127(primary, output.outPub, index, ...keys, output.amountHex, additional));
  const check = (result,index,key,amount) => {
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.mine,true);
    assert.equal(result.subaddress_index,index);
    assert.equal(result.tx_pub_hex,key);
    assert.equal(result.amount_ok,true);
    assert.equal(result.decrypted_amount,String(amount));
    assert.match(result.key_image,/^[0-9a-f]{64}$/);
  };
  assert.equal(scan(recipient, v.mainMixed, v.o1, 5).mine, false);
  check(scan(recipient, v.mainMixed, v.o1, 5, v.additional),1,v.additional,123456);
  check(scan(recipient, v.singleSubaddressTx, v.o50, 0),50,v.singleSubaddressTx,2000000);
  assert.equal(scan(recipient, v.outsideTx, v.outside, 0).mine, false);
  assert.equal(scan(recipient, v.singleSubaddressTx, v.change, 1).mine, false);
  check(scan(payer, v.singleSubaddressTx, v.change, 1),0,v.singleSubaddressTx,40000000);
  assert.equal(scan(payer, v.singleSubaddressTx, v.o50, 0).mine,false);
  assert.equal(scan([recipient[0],recipient[1],''],v.singleSubaddressTx,v.o50,0).key_image,'');
  assert.equal(scan([recipient[0],recipient[1],sec(12)],v.singleSubaddressTx,v.o50,0).error,'inconsistent_spend_secret');
  assert.equal(scan(recipient, '00'.repeat(31)+'0g', v.o1, 5).error,'derivation_failed');
  // A synthetic structurally valid ring exercises the actual Number ABI and
  // signing function. Native regtest independently validates real ring members.
  const pk = v.payerPrimary, mask = v.view;
  const decoys = Array.from({length:15},(_,i)=>[100+i,pk,mask].join(':')).join(';');
  const args = [v.singleSubaddressTx,0,recipient[0],recipient[2],333,2_000_000,
    v.view,v.primary,v.indexes[0].publicViewKey,v.indexes[0].publicSpendKey,
    1_000_000,10_000,decoys,0,50,true];
  const signed=JSON.parse(signer.build_signed_tx_v127(...args));
  assert.equal(signed.ok,true,JSON.stringify(signed).slice(0,512));
  assert.equal(signed.ring_size,16);
  assert.equal(signed.clsag_s,16);
  assert.match(signed.tx_hash,/^[0-9a-f]{64}$/);
  assert.match(signed.tx_as_hex,/^[0-9a-f]+$/);
  const unsafe=[...args]; unsafe[4]=Number.MAX_SAFE_INTEGER+1;
  assert.equal(JSON.parse(signer.build_signed_tx_v127(...unsafe)).error,'integer_outside_js_safe_range');
  const fractional=[...args]; fractional[5]+=0.5;
  assert.equal(JSON.parse(signer.build_signed_tx_v127(...fractional)).error,'integer_outside_js_safe_range');
  const sourceOutOfRange=[...args]; sourceOutOfRange[14]=51;
  assert.equal(JSON.parse(signer.build_signed_tx_v127(...sourceOutOfRange)).error,'subaddress_index_out_of_range');
  const legacyArgs=[v.singleSubaddressTx,1,payer[0],payer[2],334,40_000_000,
    v.mainMixed,v.payerPrimary,v.view,v.primary,1_000_000,10_000,decoys,0];
  legacyArgs[6] = JSON.parse(signer.make_subaddresses(payer[0],payer[1])).addresses[0].publicViewKey;
  const legacy=JSON.parse(signer.build_signed_tx(...legacyArgs));
  assert.equal(legacy.ok,true,JSON.stringify(legacy).slice(0,512));
  assert.equal(legacy.clsag_s,16);
  console.log('PASS: independent 0..50 lookahead, mixed additional key, subaddress receiver and primary change, wrong wallet/key, disallowed index 51, both signing ABIs and range guards');
}
main().catch(e=>{ console.error(e); process.exitCode=1; });
