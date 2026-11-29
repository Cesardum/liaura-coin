import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { deriveWalletFromSeed } from "./crypto-liaura.bundle.js";

const CLI = "/mnt/RASEC-PROJETOS/LIAURA-COIN/liaura-build-release-a/bin/liaura-wallet-cli";
const TMP_DIR = "/tmp/liaura-cli-test";
fs.rmSync(TMP_DIR, { recursive: true, force: true });
fs.mkdirSync(TMP_DIR, { recursive: true });

const out = execFileSync(
  CLI,
  [
    "--generate-new-wallet",
    `${TMP_DIR}/test_wallet`,
    "--password",
    "",
    "--mnemonic-language",
    "English",
    "--command",
    "exit",
  ],
  { encoding: "utf-8", timeout: 15000 }
);

const addrMatch = out.match(/Generated new wallet:\s*(Rk[1-9A-HJ-NP-Za-km-z]{93,})/);
const viewMatch = out.match(/View key:\s*([0-9a-f]{64})/i);
const seedMatch = out.match(/immediate control\.\s*\n\s*([a-z\s]+)\n\*+/);

if (!addrMatch || !viewMatch || !seedMatch) {
  console.error("Falha ao extrair endereço/viewkey/seed do liaura-wallet-cli:\n", out);
  process.exit(1);
}

const cliAddress = addrMatch[1].trim();
const cliViewKey = viewMatch[1].trim().toLowerCase();
const cliSeed = seedMatch[1].replace(/\s+/g, " ").trim();
const derived = deriveWalletFromSeed(cliSeed);

console.log("CLI Seed    :", cliSeed);
console.log("CLI Address :", cliAddress);
console.log("Web Address :", derived.address);
console.log("CLI ViewKey :", cliViewKey);
console.log("Web ViewKey :", derived.privateViewKey);

if (cliAddress !== derived.address || cliViewKey !== derived.privateViewKey) {
  console.error("DIVERGÊNCIA DETECTADA! Endereço ou ViewKey não coincidem.");
  process.exit(1);
}
console.log("PASS: 100% IDÊNTICO CARACTERE POR CARACTERE (ENDEREÇO + VIEW KEY)!");
