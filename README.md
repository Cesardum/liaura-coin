<p align="center">
  <img src="assets/liaura-coin-oficial.png" alt="LiAura Coin (LIA) Banner" width="100%">
</p>

# LiAura Coin (LIA)

> [!IMPORTANT]
> **Carteira Web (23/12/2026):** o endereço oficial é **[https://liauracoin.com.br/wallet/](https://liauracoin.com.br/wallet/)**. A Web Wallet v47 sincroniza e assina transações no navegador; para transmitir, o gateway público recebe a transação já assinada, não as chaves privadas. A frase de recuperação e a senha da carteira não são enviadas ao nó. Instale a PWA apenas se o navegador oferecer essa opção; é possível usar sem instalar.
>
> **Já tem carteira?** A [carteira no endereço anterior](https://liaura.serviupedidos.com.br/wallet) permanece disponível. Os dados criptografados ficam no navegador da origem antiga e não são copiados automaticamente. Recupere com seu próprio backup de 25 palavras, apenas dentro da carteira oficial nova; defina a senha local e confira o mesmo endereço principal antes de usar. Não apague a antiga, não compartilhe as palavras e não prossiga sem backup.
>
> **Web Wallet (2026-12-23):** open the official **[https://liauracoin.com.br/wallet/](https://liauracoin.com.br/wallet/)**. Web Wallet v47 syncs and signs transactions in your browser; for broadcast, the public gateway receives the signed transaction, not private keys. Your recovery phrase and wallet password are not sent to the node. Installing the PWA is optional and depends on browser support.
>
> **Existing wallet?** The [previous wallet address](https://liaura.serviupedidos.com.br/wallet) remains available. Encrypted data is stored in the previous browser origin and does not transfer automatically. Restore with your own 25-word backup only in the new official wallet; set a local password and confirm the same main address before use. Do not delete the old wallet, share your words, or proceed without a backup.
>
> **RPC:** o antigo `https://node.serviupedidos.com.br` não é o nó de carteira. A Web Wallet usa `https://liaura.tail8d49bc.ts.net:10000` com rotas de sincronização e envio restritas à carteira Web; isto não é um RPC irrestrito para aplicações externas. Este anúncio da Web Wallet não altera a compatibilidade das versões Desktop. Para a Desktop, siga [o guia da versão instalada](./LIAURA-WALLET-USER-GUIDE.md) ou use um nó completo de confiança. Se um envio ficar pendente, verifique o estado após sincronizar antes de repetir.
>
> **RPC:** the old `https://node.serviupedidos.com.br` address is not the wallet node. Web Wallet uses restricted sync and send routes at `https://liaura.tail8d49bc.ts.net:10000`; this is not an unrestricted RPC for external applications. This Web Wallet announcement does not change Desktop version compatibility. For Desktop, follow [the installed-version guide](./LIAURA-WALLET-USER-GUIDE.md) or use a trusted full node. If a send is pending, check its status after syncing before trying again.
>
> **Código-fonte / Source:** [`web-wallet/`](./web-wallet).
>
> **LiAura Wallet Desktop (Windows x64):** [Baixar v1.2.8 e consultar o SHA-256](https://github.com/Cesardum/liaura-coin/releases/tag/v1.2.8). O endereço padrão já é `https://liaura.tail8d49bc.ts.net:10000`; a versão migra apenas o endereço padrão antigo, preservando nós personalizados e cofres. A versão empacotada foi testada em Electron/Linux; o executável Windows ainda não foi executado nativamente nesta versão.

**LiAura Coin (LIA)** is an independent Layer-1 privacy cryptocurrency based on CryptoNote / Monero (`v0.18.5.4`), using **Proof of Work (RandomX)**, **CLSAG**, **Bulletproofs+**, and **View Tags**, with a transparent fixed-cap monetary policy.

## Verified Network & Monetary Specifications

| Parameter | Value |
|---|---|
| **Name / Symbol** | LiAura Coin (`LIA`) |
| **Consensus** | Proof of Work — RandomX |
| **Maximum Supply** | `5,000,000 LIA` (12 decimal places) |
| **Mining Allocation (95%)** | `4,750,000 LIA` |
| **Founders Reserve (5%)** | `250,000 LIA` (24 tranches every `43,800` blocks) |
| **Tail Emission** | None (`0`) |
| **Genesis Premine** | None (`GENESIS_TX="013c01ff000000"`, `GENESIS_NONCE=10000`) |
| **Mainnet Ports** | P2P `19080` / RPC `19081` / Prefix `0x114` |
| **Public wallet gateway** | `https://liaura.tail8d49bc.ts.net:10000` — restricted wallet sync and signed-transaction relay for the official Web Wallet v47. Not a general-purpose RPC, P2P seed, or Stratum endpoint. |

## Public Infrastructure & Mining

- **Public block explorer / Explorador público:** [Browse LiAura mainnet blocks / Consulte os blocos da rede LiAura](https://liauracoin.com.br/explorer/). Read-only; not a wallet RPC, P2P seed, or mining statistics endpoint. See [exchange integration information](EXCHANGE-LISTING.md).

- **Official Discord:** [https://discord.gg/RPW86v5G7Z](https://discord.gg/RPW86v5G7Z)
- **LiAura Hub:** [Official website and network overview](https://liauracoin.com.br/)
- **Mining pool setup:** [Current instructions on LiAura Hub](https://liauracoin.com.br/mineracao/)
- **Public pool status:** [Current network/pool statistics](https://node.liauracoin.com.br/pool/api/stats) (HTTPS read-only status API, not a Stratum, P2P seed, or wallet RPC address).
- **Public P2P seed:** No public seed is currently verified. The Stratum endpoint is for mining only.
- **Stratum Mining Endpoint:** `liaura.tail8d49bc.ts.net:8443` (`RandomX rx/0`, `1.0%` fee; TLS and SNI required)

### Mine LIA with XMRig

Set `"tls": true` and `"sni": true` in this XMRig pool entry. Use the hostname, not an IP address, and replace the wallet placeholder with your **public** LIA address. [Pool instructions](https://liauracoin.com.br/mineracao/).

```json
{
  "url": "liaura.tail8d49bc.ts.net:8443",
  "algo": "rx/0",
  "user": "YOUR_LIA_WALLET_ADDRESS",
  "pass": "x",
  "tls": true,
  "sni": true
}
```

## Official Launch — Mainnet Live

**LiAura Coin (LIA) has officially launched.** Its independent Layer-1 mainnet is operational, with dedicated network infrastructure, wallet software, and confirmed on-chain transfers. LiAura is a live blockchain project, not a concept or an upcoming test network.

- **Mainnet:** Live, using RandomX Proof of Work and the published LiAura network parameters.
- **Implemented Technology:** Unified `v1..v16` hardfork schedule, deterministic A/B builds (`liaurad`, `liaura-wallet-cli`, `liaura-wallet-rpc`), and LiAura Wallet Desktop `v1.2.0-https` (`.deb`, SHA-256 `151a26a3b86e697818a698b07f4a1fa2ef94a183930aad74837aff1ed0314ff2`). Mainnet transfers have been verified.
- **Public Expansion:** Documentation and the public mining pool are available. Wider distribution, exchange integrations, and ecosystem adoption are separate milestones; no exchange listing is claimed.
- **Security Transparency:** An independent external security/cryptographic audit has not yet been completed. Existing technical verifications are internal.
- **Ecosystem Roadmap:** **LiAura Motion**, **LiAura Convites**, and **MMORPG Elaris** (no launch dates promised).

## LiAura Games

[LiAura Games](https://game.serviupedidos.com.br/) is the LiAura Hub’s free browser games portal.

- [Lumi & Auri: Pet & Sky Jump](https://game.serviupedidos.com.br/lumi): care for your pet and jump across platforms to climb the leaderboard.
- [Blocos de Cristal: LiAura Blocks](https://game.serviupedidos.com.br/blocos-de-cristal): stack falling crystal pieces, clear lines on a 10×20 board, and try to beat your high score. Play free in your browser.
- [Lumi & Luma: Ilha dos Cristais](https://game.serviupedidos.com.br/ilha-dos-cristais): in development. Explore the temple and solve puzzles with crates, magic switches, and the Golden Hook.

## Documentation

- [WHITEPAPER.md](WHITEPAPER.md) / [WHITEPAPER-PTBR.md](WHITEPAPER-PTBR.md)
- [TOKENOMICS.md](TOKENOMICS.md)
- [TECHNICAL-OVERVIEW.md](TECHNICAL-OVERVIEW.md)
- [ROADMAP.md](ROADMAP.md)
- [SECURITY.md](SECURITY.md)
- [EXCHANGE-LISTING.md](EXCHANGE-LISTING.md)
- [SOURCE-PUBLICATION-PROPOSAL.md](SOURCE-PUBLICATION-PROPOSAL.md)
- [LICENSE](LICENSE) (BSD-3-Clause, preserving The Monero Project attribution)

## Official Mining Pool

**Novo / New:** [Kit inicial XMRig para Windows e Ubuntu / XMRig starter kit for Windows and Ubuntu](mining-kit/) — guide in Portuguese and English, configuration disabled by default, no bundled executables.

- **Stratum Endpoint:** `liaura.tail8d49bc.ts.net:8443` (TLS and SNI required)
- **Algorithm:** RandomX (`rx/0`)
- **Pool Fee:** `1%`
- **Minimum Payout:** `1 LIA` (automatic payouts)
- **Maturity Depth:** `60 blocks`

### Quick Start (`xmrig`)

Set `"tls": true` and `"sni": true` in this XMRig pool entry. Use the hostname, not an IP address, and replace the wallet placeholder with your **public** LIA address. [Pool instructions](https://liauracoin.com.br/mineracao/).

```json
{
  "url": "liaura.tail8d49bc.ts.net:8443",
  "algo": "rx/0",
  "user": "YOUR_LIA_WALLET_ADDRESS",
  "pass": "x",
  "tls": true,
  "sni": true
}
```
