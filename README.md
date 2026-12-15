<p align="center">
  <img src="assets/liaura-coin-oficial.png" alt="LiAura Coin (LIA) Banner" width="100%">
</p>

# LiAura Coin (LIA)

> [!IMPORTANT]
> **Aviso sobre a carteira (04/12/2026):** o RPC público antigo, `https://node.serviupedidos.com.br`, está desativado. O domínio abre a vitrine no navegador, mas ela não é um nó. A carteira pode mostrar um saldo desatualizado e não conseguir enviar até sincronizar com um nó LiAura confiável. Isso não apaga nem move LIA. Se um envio falhou ou ficou pendente, verifique seu estado após sincronizar antes de tentar novamente. Guarde a seed offline e nunca a compartilhe. A Web Wallet v46 já usa o novo RPC público de **somente leitura**: `https://liaura.tail8d49bc.ts.net:10000`. Na Desktop, use Configurações → Endereço do nó para sincronizar por esse endereço. A rota não envia transações; para enviar, use a carteira Desktop conectada a um nó completo LiAura local.
>
> **Wallet service notice (2026-12-04):** the old public wallet RPC at `https://node.serviupedidos.com.br` is offline. The hostname redirects browser visitors to the LiAura website, which is not a node. Balances may be stale and sending may fail until your wallet syncs with a trusted LiAura node. This does not erase or move LIA. If a send failed or is pending, verify its status after syncing before retrying. Keep your recovery phrase offline and never share it. Web Wallet v46 uses the replacement **read-only** public RPC at `https://liaura.tail8d49bc.ts.net:10000`. Desktop users can set it under Settings → Node address to sync. This endpoint does not broadcast transactions; sending requires the Desktop wallet connected to a local full LiAura node.

> **LiAura Web Wallet (PWA):** Acesse agora em **[https://liaura.serviupedidos.com.br/wallet](https://liaura.serviupedidos.com.br/wallet)** — uso imediato sem instalação nativa no **Windows, Android, iOS e Linux** direto pelo navegador (instalável como PWA). Código-fonte em [`web-wallet/`](./web-wallet).
>
> **LiAura Wallet Desktop (Windows x64):** [Baixar v1.2.7 e consultar o SHA-256](https://github.com/Cesardum/liaura-coin/releases/tag/v1.2.7). A abertura do ZIP publicado foi verificada no Windows Server 2025; os testes de transações foram em regtest, sem LIA real.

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
| **Public wallet RPC** | Read-only: `https://liaura.tail8d49bc.ts.net:10000` (sync only). The old host redirects browser visitors to the Hub. |

## Public Infrastructure & Mining

- **Public block explorer / Explorador público:** [Browse LiAura mainnet blocks / Consulte os blocos da rede LiAura](https://liaura.serviupedidos.com.br/explorer/). Read-only; not a wallet RPC, P2P seed, or mining statistics endpoint. See [exchange integration information](EXCHANGE-LISTING.md).

- **Official Discord:** [https://discord.gg/RPW86v5G7Z](https://discord.gg/RPW86v5G7Z)
- **LiAura Hub:** [Official website and network overview](https://liaura.serviupedidos.com.br/)
- **Mining pool setup:** [Current instructions on LiAura Hub](https://liaura.serviupedidos.com.br/#liaura-mining-pool)
- **Public P2P seed:** No public seed is currently verified. The Stratum endpoint is for mining only.
- **Stratum Mining Endpoint:** `liaura.tail8d49bc.ts.net:8443` (`RandomX rx/0`, `1.0%` fee; TLS and SNI required)

### Mine LIA with XMRig

Set `"tls": true` and `"sni": true` in this XMRig pool entry. Use the hostname, not an IP address, and replace the wallet placeholder with your **public** LIA address. [Pool instructions](https://liaura.serviupedidos.com.br/#liaura-mining-pool).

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

- **Stratum Endpoint:** `liaura.tail8d49bc.ts.net:8443` (TLS and SNI required)
- **Algorithm:** RandomX (`rx/0`)
- **Pool Fee:** `1%`
- **Minimum Payout:** `1 LIA` (automatic payouts)
- **Maturity Depth:** `60 blocks`

### Quick Start (`xmrig`)

Set `"tls": true` and `"sni": true` in this XMRig pool entry. Use the hostname, not an IP address, and replace the wallet placeholder with your **public** LIA address. [Pool instructions](https://liaura.serviupedidos.com.br/#liaura-mining-pool).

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
