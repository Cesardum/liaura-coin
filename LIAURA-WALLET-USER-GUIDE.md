# Guia Rápido do Usuário — LiAura Wallet `v1.2.0-https`

> **Carteira Web v47:** [https://liauracoin.com.br/wallet/](https://liauracoin.com.br/wallet/) é o endereço oficial da carteira no navegador. O guia de instalação abaixo refere-se especificamente à versão Desktop Ubuntu/Debian v1.2.0.
>
> Na Web, quem já possui carteira pode abrir a [carteira anterior](https://liaura.serviupedidos.com.br/wallet) para conferir o endereço e o backup. No endereço novo, use a opção “Importar Carteira Existente” com as suas 25 palavras somente na carteira oficial, crie uma senha local e compare o endereço principal. Não apague a carteira anterior nem compartilhe a frase. Importar somente um endereço público permite receber, mas não sincronizar saldo nem enviar. Instalar a PWA é opcional e não transfere a frase entre navegadores/dispositivos.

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
- Para a **Desktop v1.2.0 deste guia**, use `https://liaura.tail8d49bc.ts.net:10000` para consulta, em Configurações → Endereço do nó. Não presuma que esta versão Desktop consiga enviar via esse RPC: para enviar pela Desktop, use um nó completo LiAura de confiança. A Web Wallet v47 em `https://liauracoin.com.br/wallet/` usa rotas restritas do nó público e assina localmente antes de enviar; isso não altera as capacidades da Desktop.

## 3. Segurança (Seed e Chaves Privadas)

- Ao criar uma carteira, anote as **25 palavras da seed** offline e nunca as compartilhe.
- Suas chaves privadas e *seed* permanecem exclusivamente no seu computador.
