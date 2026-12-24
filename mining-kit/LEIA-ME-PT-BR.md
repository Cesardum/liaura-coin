# LiAura Coin — Kit inicial XMRig (Windows e Ubuntu)

**Kit inicial, desligado por padrão.** Este pacote contém apenas instruções e um arquivo JSON. Não instala, baixa, executa nem inicia mineração. Use apenas computador próprio ou com autorização explícita.

## 1. Prepare-se
- Crie sua carteira LIA pelo [carteira oficial](https://liauracoin.com.br/wallet/). Copie somente seu endereço público, nunca as palavras de recuperação, senha ou chaves privadas.
- Obtenha você mesmo o XMRig na [página oficial de versões](https://github.com/xmrig/xmrig/releases), escolhendo seu sistema e arquitetura. Compare o SHA-256 do arquivo baixado com a lista oficial da mesma versão, se disponível. No Windows, PowerShell: `Get-FileHash -Algorithm SHA256 NOME_DO_ARQUIVO`; no Ubuntu: `sha256sum NOME_DO_ARQUIVO`. Não desative o antivírus nem ignore alertas de segurança. Extraia apenas após verificar a origem.
- A pool LIA utiliza RandomX (rx/0), TLS e SNI, host `liaura.tail8d49bc.ts.net:8443`, taxa 1%. O README oficial informa pagamento mínimo de 1 LIA; a API de status consultada confirmou taxa, host, porta, algoritmo e TLS, não o mínimo. A doação padrão do XMRig de 1% do tempo é adicional, não a taxa da pool. Não há garantia de lucro, prazo ou pagamento.

## 2. Ative deliberadamente, só se quiser minerar
1. Copie `config-liaura-OFF.json` para a pasta do XMRig com o nome `config-liaura.json`, preservando o modelo original.
2. Abra a cópia num editor de texto. Substitua `YOUR_LIA_WALLET_ADDRESS` pelo seu endereço **público LIA**. Confira sem espaços e sem aspas extras.
3. Mude **somente** `cpu.enabled` e `pools[0].enabled` de false para true. Não altere TLS/SNI, host ou as outras opções. O início conservador usa um thread de CPU, sem GPU, sem privilégios de administrador, sem serviço ou execução oculta. A inicialização RandomX ainda pode usar memória e energia.
4. Salve. Abra o terminal na pasta extraída. Primeiro valide manualmente com o modo oficial de teste, que termina sem minerar (não executado durante a confecção deste kit):

Windows (PowerShell):
```powershell
.\xmrig.exe --config=config-liaura.json --dry-run
```

Ubuntu:
```sh
./xmrig --config=config-liaura.json --dry-run
```

5. **Somente após sua decisão de começar**, execute o comando abaixo no mesmo terminal, sem sudo e sem executar como administrador. NÃO execute o modelo OFF.

Windows (PowerShell):
```powershell
.\xmrig.exe --config=config-liaura.json
```

Ubuntu:
```sh
./xmrig --config=config-liaura.json
```

Pare a qualquer momento com Ctrl+C. Verifique que o processo terminou antes de fechar o terminal. Acompanhe temperatura, consumo e responsividade: se aquecer demais ou prejudicar o uso, pare. Não configure início automático. O modo bateria pausa a mineração quando suportado.

## 3. Confira
Veja o console: pool/algoritmo corretos, conexão TLS e shares aceitos, sem erros. Erro de certificado, rejeição de shares ou DNS: pare; confira as [instruções atuais](https://liauracoin.com.br/mineracao/) e não troque para IP/TLS desligado. Uma conexão TLS 1.3 com SNI e verificação do certificado pelo sistema foi confirmada em 24/12/2026, sem iniciar o minerador. A negociação do protocolo Stratum no XMRig e o envio de shares não foram testados; nenhum fingerprint foi fixado. Status público: https://node.liauracoin.com.br/pool/api/stats (HTTPS de consulta, não endereço de mineração).

O custo de energia pode superar o rendimento; um share aceito não é pagamento confirmado. Este kit não distribui binários e não foi testado executando XMRig nem enviando shares. Consulte SOURCES.md para as fontes.
