# Exchange & Listing Technical Information — LiAura Coin (LIA)

**Status (2026-12-24):** LiAura Coin operates on its own live mainnet. The team has contacted exchanges and submitted an initial listing application. No exchange listing or approval is confirmed. An application receipt is not an approval or a trading launch.

## Public resources

- [LiAura Hub](https://liauracoin.com.br/)
- [Public mainnet block explorer](https://liauracoin.com.br/explorer/)
- [Official Web Wallet v47](https://liauracoin.com.br/wallet/)
- [Mining setup guide](https://liauracoin.com.br/mineracao/)
- [Public mining pool status API](https://node.liauracoin.com.br/pool/api/stats)
- [Desktop Wallet v1.2.8 release](https://github.com/Cesardum/liaura-coin/releases/tag/v1.2.8)
- [Whitepaper](WHITEPAPER.md) · [Tokenomics](TOKENOMICS.md) · [Technical overview](TECHNICAL-OVERVIEW.md)

The Hub, explorer, Web Wallet, mining guide, and pool status API returned HTTPS 200 on 2026-12-24. This is an availability check, not an exchange integration or live wallet transaction test. The explorer and pool status API are read-only. The legacy `node.serviupedidos.com.br` hostname is not an active node endpoint.

The official Web Wallet uses `https://liaura.tail8d49bc.ts.net:10000` for restricted wallet sync and signed-transaction relay. This gateway is not a general-purpose exchange RPC or P2P seed. Existing users' encrypted data remains at the previous wallet origin; see the [wallet guide](LIAURA-WALLET-USER-GUIDE.md) for recovery precautions. Public mining Stratum: `liaura.tail8d49bc.ts.net:8443`, RandomX `rx/0`, TLS and SNI required, pool fee 1%. Stratum and pool statistics do not provide exchange deposit or withdrawal APIs. No public P2P seed is currently verified.

## Integration overview

- **Asset and network:** LIA is the native currency of an independent CryptoNote/Monero-derived blockchain using RandomX proof of work and transaction privacy. It is not an ERC-20 token.
- **Daemon:** `liaurad` (mainnet P2P port `19080`; administrative RPC port `19081`, local only).
- **Wallet backend:** `liaura-wallet-rpc` (JSON-RPC methods include `get_address`, `create_address`, `get_balance`, `get_transfers`, `transfer`, and `get_transfer_by_txid`). The public explorer is not a deposit, withdrawal, or wallet API.
- **Address prefix:** `0x114` (mainnet addresses start with `Rk...`).
- **Monetary policy:** 5,000,000 LIA maximum; 12 decimal places; zero genesis premine and tail emission; 95% mining allocation and 5% scheduled founders reserve (see [tokenomics](TOKENOMICS.md)). Target block interval 120 seconds. These are protocol parameters, not a circulating supply or market-cap estimate.
- **Mined rewards:** Coinbase outputs mature after 60 blocks. Exchanges should set their own deposit confirmation policy; this is not a deposit confirmation recommendation.

## Readiness and open items

- **Verified internally:** Mainnet transfers in a controlled test and deterministic release builds. The whitepaper and monetary policy are public.
- **Not confirmed:** An independent external security audit, a public C++ node-source release, or an exchange-specific production integration.
- **Market evidence:** On-chain activity can be checked via the public explorer. It does not establish exchange trading volume, active-user counts, or liquidity. No such figures are claimed here.
- **Review scope:** We are seeking preliminary consideration without assuming a listing fee, deposit, or paid liquidity commitment.
