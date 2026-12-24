# LiAura Coin — XMRig starter kit (Windows and Ubuntu)

**Starter kit, off by default.** Documentation and a JSON template only. Nothing is installed, downloaded, launched or started. Use only hardware you own or explicitly have permission to use.

## 1. Prepare
- Create a LIA wallet at the [official wallet](https://liauracoin.com.br/wallet/) and copy only your public LIA address. Never enter recovery words, passwords or private keys.
- Obtain XMRig yourself from its [official releases](https://github.com/xmrig/xmrig/releases), selecting your OS and architecture. Verify the download against the official same-release SHA-256 list, if provided. Windows PowerShell: `Get-FileHash -Algorithm SHA256 FILE_NAME`; Ubuntu: `sha256sum FILE_NAME`. Do not disable antivirus or ignore security warnings. Extract only after verification.
- Pool: RandomX (rx/0), TLS and SNI, `liaura.tail8d49bc.ts.net:8443`, 1% pool fee. The official README states a 1 LIA minimum payout; the status API verified fee, host, port, algorithm and TLS, not the minimum. XMRig's default 1% time donation is separate. Earnings and payment timing are not guaranteed.

## 2. Deliberate opt-in
1. Copy `config-liaura-OFF.json` into your extracted XMRig folder as `config-liaura.json`. Keep the original template untouched.
2. In a text editor, replace `YOUR_LIA_WALLET_ADDRESS` with your **public LIA address**, with no spaces or extra quotes.
3. Set **only** `cpu.enabled` and `pools[0].enabled` from false to true. Leave TLS, SNI, hostname and the other settings intact. The conservative initial profile uses one CPU thread, no GPU, no admin rights, no service or hidden execution. RandomX initialization can still use significant memory and energy.
4. Save. From a terminal in the extracted folder, use the official dry-run configuration test first (not executed while preparing this kit):

Windows PowerShell:
```powershell
.\xmrig.exe --config=config-liaura.json --dry-run
```

Ubuntu:
```sh
./xmrig --config=config-liaura.json --dry-run
```

5. **Only if you decide to start mining**, use the following foreground command. Do not run as administrator or use sudo. Do not execute the OFF template.

Windows PowerShell:
```powershell
.\xmrig.exe --config=config-liaura.json
```

Ubuntu:
```sh
./xmrig --config=config-liaura.json
```

Stop with Ctrl+C. Confirm the process has ended before closing the terminal. Monitor temperature, power and responsiveness; stop if the system overheats or becomes slow. Do not set up autostart. Battery pause is enabled where supported.

## 3. Check
Read the console for the expected pool/algo, TLS connection and accepted shares. For certificate, DNS or share-rejection errors, stop and check [current official instructions](https://liauracoin.com.br/mineracao/); do not switch to IP addresses or disable TLS. A TLS 1.3 connection with SNI and system certificate verification succeeded on 24 December 2026, without launching the miner. XMRig Stratum protocol negotiation and share submission were not tested; no fingerprint was pinned. The [status API](https://node.liauracoin.com.br/pool/api/stats) is read-only HTTPS, not a mining endpoint.

Power costs may exceed earnings; accepted shares are not confirmed payments. This kit distributes no miner binaries, and XMRig execution and share submission were not tested. Sources: SOURCES.md.
