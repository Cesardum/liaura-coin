# Exchange & Listing Technical Information — LiAura Coin (LIA)

**Status (2026-12-14):** LiAura Coin operates on its own live mainnet. The team has contacted exchanges and submitted an initial listing application. No exchange listing or approval is confirmed. An application receipt is not an approval or a trading launch.

## Public resources

- [LiAura Hub](https://liaura.serviupedidos.com.br/)
- [Public mainnet block explorer](https://liaura.serviupedidos.com.br/explorer/)
- [Whitepaper](WHITEPAPER.md) · [Tokenomics](TOKENOMICS.md) · [Technical overview](TECHNICAL-OVERVIEW.md)

The explorer is read-only. The legacy `node.serviupedidos.com.br` hostname is not an active node endpoint.

## Integration overview

- **Asset and network:** LIA is the native currency of an independent CryptoNote/Monero-derived blockchain using RandomX proof of work and transaction privacy. It is not an ERC-20 token.
- **Daemon:** `liaurad` (mainnet P2P port `19080`; administrative RPC port `19081`, local only).
- **Wallet backend:** `liaura-wallet-rpc` (JSON-RPC methods include `get_address`, `create_address`, `get_balance`, `get_transfers`, `transfer`, and `get_transfer_by_txid`). The public explorer is not a deposit, withdrawal, or wallet API.
- **Address prefix:** `0x114` (mainnet addresses start with `Rk...`).
- **Mined rewards:** Coinbase outputs mature after 60 blocks. Exchanges should set their own deposit confirmation policy; this is not a deposit confirmation recommendation.

## Readiness and open items

- **Verified internally:** Mainnet transfers in a controlled test and deterministic release builds. The whitepaper and monetary policy are public.
- **Not confirmed:** An independent external security audit, a public C++ node-source release, or an exchange-specific production integration.
- **Market evidence:** On-chain activity can be checked via the public explorer. It does not establish exchange trading volume, active-user counts, or liquidity. No such figures are claimed here.
- **Review scope:** We are seeking preliminary consideration without assuming a listing fee, deposit, or paid liquidity commitment.
