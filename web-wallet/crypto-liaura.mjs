import QRCode from "qrcode";
import { keccak_256 } from "@noble/hashes/sha3.js";
import { ed25519 } from "@noble/curves/ed25519.js";
import { WORDLIST_EN } from "./wordlist-en.mjs";

const L = 2n ** 252n + 27742317777372353535851937790883648493n;
const B58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const ENCODED_BLOCK_SIZES = [0, 2, 3, 5, 6, 7, 9, 10, 11];
const PREFIX_MAINNET = new Uint8Array([0x94, 0x02]); // 0x114 varint

function bytesToBigIntLE(bytes) {
  let res = 0n;
  for (let i = bytes.length - 1; i >= 0; i--) {
    res = (res << 8n) + BigInt(bytes[i]);
  }
  return res;
}

function bigIntToBytesLE(n, len = 32) {
  const out = new Uint8Array(len);
  let v = n;
  for (let i = 0; i < len; i++) {
    out[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return out;
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function scReduce32(bytes) {
  return bigIntToBytesLE(bytesToBigIntLE(bytes) % L, 32);
}

function crc32(str) {
  let crc = 0xffffffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i);
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function checksumIndex(words24) {
  const trimmed = words24.map((w) => w.slice(0, 3)).join("");
  return crc32(trimmed) % 24;
}

export function bytesToSeed25(bytes32) {
  const n = WORDLIST_EN.length; // 1626
  const words = [];
  for (let i = 0; i < 32; i += 4) {
    const val =
      (bytes32[i] |
        (bytes32[i + 1] << 8) |
        (bytes32[i + 2] << 16) |
        (bytes32[i + 3] << 24)) >>>
      0;
    const w1 = val % n;
    const w2 = (Math.floor(val / n) + w1) % n;
    const w3 = (Math.floor(Math.floor(val / n) / n) + w2) % n;
    words.push(WORDLIST_EN[w1], WORDLIST_EN[w2], WORDLIST_EN[w3]);
  }
  words.push(words[checksumIndex(words)]);
  return words.join(" ");
}

export function seed25ToBytes(seedStr) {
  const words = seedStr.trim().toLowerCase().split(/\s+/);
  if (words.length !== 25) throw new Error("A seed deve conter exatamente 25 palavras.");
  const n = WORDLIST_EN.length;
  const words24 = words.slice(0, 24);
  const expectedChecksum = words24[checksumIndex(words24)];
  if (words[24] !== expectedChecksum) throw new Error("Checksum CRC32 da seed inválido.");

  const out = new Uint8Array(32);
  for (let i = 0; i < 24; i += 3) {
    const w1 = WORDLIST_EN.indexOf(words24[i]);
    const w2 = WORDLIST_EN.indexOf(words24[i + 1]);
    const w3 = WORDLIST_EN.indexOf(words24[i + 2]);
    if (w1 < 0 || w2 < 0 || w3 < 0) throw new Error("Palavra desconhecida na seed.");
    const val =
      (w1 + n * ((w2 - w1 + n) % n) + n * n * ((w3 - w2 + n) % n)) >>> 0;
    const idx = (i / 3) * 4;
    out[idx] = val & 0xff;
    out[idx + 1] = (val >>> 8) & 0xff;
    out[idx + 2] = (val >>> 16) & 0xff;
    out[idx + 3] = (val >>> 24) & 0xff;
  }
  return out;
}

function encodeBase58Block(data) {
  let num = 0n;
  for (let i = 0; i < data.length; i++) {
    num = (num << 8n) + BigInt(data[i]);
  }
  const len = ENCODED_BLOCK_SIZES[data.length];
  const chars = new Array(len).fill(B58_ALPHABET[0]);
  for (let i = len - 1; i >= 0; i--) {
    chars[i] = B58_ALPHABET[Number(num % 58n)];
    num /= 58n;
  }
  return chars.join("");
}

export function encodeBase58Monero(data) {
  let res = "";
  for (let i = 0; i < data.length; i += 8) {
    res += encodeBase58Block(data.slice(i, Math.min(i + 8, data.length)));
  }
  return res;
}

export function deriveWalletFromSeed(seedStr) {
  const seedBytes = seed25ToBytes(seedStr);
  const privSpend = scReduce32(seedBytes);
  const privView = scReduce32(keccak_256(privSpend));

  const pubSpend = ed25519.Point.BASE.multiply(bytesToBigIntLE(privSpend)).toBytes();
  const pubView = ed25519.Point.BASE.multiply(bytesToBigIntLE(privView)).toBytes();

  const payload = new Uint8Array(PREFIX_MAINNET.length + 64);
  payload.set(PREFIX_MAINNET, 0);
  payload.set(pubSpend, PREFIX_MAINNET.length);
  payload.set(pubView, PREFIX_MAINNET.length + 32);

  const checksum = keccak_256(payload).slice(0, 4);
  const full = new Uint8Array(payload.length + 4);
  full.set(payload, 0);
  full.set(checksum, payload.length);

  return {
    address: encodeBase58Monero(full),
    privateSpendKey: bytesToHex(privSpend),
    privateViewKey: bytesToHex(privView),
    publicSpendKey: bytesToHex(pubSpend),
    publicViewKey: bytesToHex(pubView),
  };
}

export function generateNewWallet() {
  const entropy = new Uint8Array(32);
  crypto.getRandomValues(entropy);
  const reduced = scReduce32(entropy);
  const seed = bytesToSeed25(reduced);
  return { seed, ...deriveWalletFromSeed(seed) };
}


const PREFIX_SUBADDRESS = new Uint8Array([0x96, 0x02]);
const unhex = (hex) => {
  if (!/^[0-9a-f]{64}$/i.test(hex)) throw new Error("Chave pública LIA inválida.");
  return Uint8Array.from(hex.match(/../g), b => parseInt(b,16));
};
export function walletQr(address) {
  return QRCode.toDataURL(address,{margin:2,width:170,color:{dark:"#020617",light:"#ffffff"}});
}
export function encodeSubaddress(publicSpendKey, publicViewKey) {
  const full=new Uint8Array(70);
  full.set(PREFIX_SUBADDRESS);
  full.set(unhex(publicSpendKey),2);
  full.set(unhex(publicViewKey),34);
  full.set(keccak_256(full.subarray(0,66)).slice(0,4),66);
  return encodeBase58Monero(full);
}
export function decodeAddress(addr) {
  const fail=()=>{throw new Error("Endereço LIA inválido.");};
  if (typeof addr!=="string" || addr.length!==97) fail();
  const bytes=[];
  for (let i=0;i<addr.length;i+=11) {
    const chunkLen=Math.min(11,addr.length-i);
    const blockLen=ENCODED_BLOCK_SIZES.indexOf(chunkLen);
    if (blockLen<=0) fail();
    let num=0n;
    for(let j=0;j<chunkLen;j++) {
      const idx=B58_ALPHABET.indexOf(addr[i+j]);
      if(idx<0) fail();
      num=num*58n+BigInt(idx);
    }
    const block=new Uint8Array(blockLen);
    for(let k=blockLen-1;k>=0;k--) {block[k]=Number(num&255n);num>>=8n;}
    if(num!==0n) fail();
    bytes.push(...block);
  }
  const u8=Uint8Array.from(bytes);
  if(u8.length!==70 || u8[1]!==2 || ![0x94,0x96].includes(u8[0]) ||
      !keccak_256(u8.subarray(0,66)).slice(0,4).every((v,i)=>v===u8[66+i])) fail();
  const spend=u8.slice(2,34), view=u8.slice(34,66);
  for(const key of [spend,view]) {
    try {
      const point=ed25519.Point.fromBytes(key);
      if(point.isSmallOrder() || !point.isTorsionFree()) fail();
    } catch { fail(); }
  }
  return {publicSpendKey:bytesToHex(spend),publicViewKey:bytesToHex(view),isSubaddress:u8[0]===0x96};
}
