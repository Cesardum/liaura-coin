# Guia Rápido do Usuário — LiAura Wallet `v1.2.0-https`

## 1. Instalação (Ubuntu/Debian `amd64`)

1. Baixe o pacote `liaura-wallet_1.2.0-https_amd64.deb` na página de releases oficiais.
2. Verifique o SHA-256:
   `151a26a3b86e697818a698b07f4a1fa2ef94a183930aad74837aff1ed0314ff2`
3. Instale e abra:
   ```bash
   sudo dpkg -i liaura-wallet_1.2.0-https_amd64.deb
   liaura-wallet
   ```

## 2. Conexão ao Nó

Para consultar blocos no navegador, use o [explorador público da LiAura](https://liaura.serviupedidos.com.br/explorer/). Não use o endereço do explorador como RPC nas configurações da carteira.

**Aviso sobre a carteira (04/12/2026):** o RPC público antigo, `https://node.serviupedidos.com.br`, está desativado. O domínio abre a vitrine no navegador, mas ela não é um nó. A carteira pode mostrar um saldo desatualizado e não conseguir enviar até sincronizar com um nó LiAura confiável. Isso não apaga nem move LIA. Se um envio falhou ou ficou pendente, verifique seu estado após sincronizar antes de tentar novamente. Guarde a seed offline e nunca a compartilhe.

- **Nó local:** use `http://127.0.0.1:19081` apenas se houver um nó LiAura sincronizado no mesmo computador e se a sua carteira aceitar essa configuração. Não use o endereço Stratum da pool na carteira.
- O novo RPC público, `https://liaura.tail8d49bc.ts.net:10000`, é **somente leitura** para sincronizar saldo e histórico. A Web Wallet v46 já o usa. Na Desktop, vá em Configurações → Endereço do nó e informe a URL completa. Para enviar LIA, use a Desktop conectada a um nó completo LiAura local de confiança.

## 3. Segurança (Seed e Chaves Privadas)

- Ao criar uma carteira, anote as **25 palavras da seed** offline e nunca as compartilhe.
- Suas chaves privadas e *seed* permanecem exclusivamente no seu computador.
