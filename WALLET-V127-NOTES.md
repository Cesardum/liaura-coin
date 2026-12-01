# LiAura Wallet 1.2.7 / Web v45

- While a wallet with local keys is open, poll the configured RPC for block height every 20 seconds. Start an incremental scan only when the height advances and no scan is running. The Web Wallet needs its page open; background tabs can be throttled by the browser.
- Sort history with pending entries first and confirmed entries from highest to lowest block height. Received outputs from account 0 show their subaddress index. The Web Wallet computes receive QR codes locally.
- Account 0 looks ahead from index 0 (primary) through 50. Desktop can create and reopen named-index receive addresses; Web offers the derived receive addresses in its selector. A standard or subaddress recipient is accepted after network, checksum, and point validation. The existing single-input RingCT/CLSAG send model is unchanged; spendable amounts may still be split across several outputs.
- The scanner uses a new encrypted checkpoint generation on upgrade because the previous scanner omitted historical subaddress receipts. The previous wallet file, recovery seed, and checkpoint are not cleared by the migration. The first scan starts at the wallet's configured restore height (Web starts at genesis). New batches are checkpointed and resume incrementally after interruption.
- The Windows ZIP is for x64 and is not Authenticode-signed. Verify its SHA-256 against the accompanying checksum before distribution.

## Verification gates

- Core regression: wallet-electron/tests/v127-sync.cjs.
- Independent signer vectors: web-wallet/wasm/test-subaddress-vectors.cjs.
- Offline daemon-backed receipt, spending, change, and desktop/web incremental scan: wallet-electron/tests/subaddresses-regtest.mjs.
- Linux Electron (packaged ASAR) settings, localization, and actual timer: wallet-electron/tests/daemon-settings-e2e.cjs.
- Fault/restart resume for both wallets: wallet-electron/tests/sync-resume-e2e.cjs.
- Web Service Worker refresh and offline signer load: wallet-electron/tests/web-sw-v127.cjs.

Build scaffold uses the pinned Electron dependencies and Windows x64 target. Use `web-wallet/stage-web-v45.sh` to stage the versioned browser assets. Serve the four versioned paths from the same origin as the wallet (see `web-wallet/nginx-web-v45.conf`); pass the stage path to the browser test or via `WALLET_WEB` to the regtest. This does not replace the released Windows ZIP. The published EXE reached setup on Windows Server 2025 (GitHub Actions run 46633061454); Windows transactions were not tested.
