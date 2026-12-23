# Nó Público e Mineração — LiAura Coin (LIA)

**Status:** este guia distingue RPC da carteira, conexão P2P e mineração.

## 1. Usuários Finais (Consulta e Carteira)

- **Explorador público:** [consulte os blocos da rede LiAura](https://liauracoin.com.br/explorer/). Use o explorador no navegador; ele não sincroniza carteiras, não é um seed P2P e não apresenta as estatísticas da pool.

**Aviso sobre a carteira (04/12/2026):** o RPC público antigo, `https://node.serviupedidos.com.br`, está desativado. O domínio abre a vitrine no navegador, mas ela não é um nó. A carteira pode mostrar um saldo desatualizado e não conseguir enviar até sincronizar com um nó LiAura confiável. Isso não apaga nem move LIA. Se um envio falhou ou ficou pendente, verifique seu estado após sincronizar antes de tentar novamente. Guarde a seed offline e nunca a compartilhe.

- A [Carteira Web v47](https://liauracoin.com.br/wallet/) usa o gateway restrito `https://liaura.tail8d49bc.ts.net:10000` para sincronizar e transmitir transações assinadas localmente. Não é um RPC irrestrito, seed P2P nem endereço de mineração. Para enviar pela Desktop, use um nó completo LiAura de confiança.
- O RPC administrativo local (`19081`) não deve ser exposto à internet. O endereço Stratum da pool não substitui o RPC nem um seed P2P.

## 2. Mineração Experimental (CPU / RandomX)

Procedimento experimental para operadores técnicos com nó local sincronizado (`liaurad`):

```bash
./liaurad --start-mining SEU_ENDERECO_PUBLICO_LIA --mining-threads 4
```
- **Maturação:** recompensas de mineração exigem `60` blocos de maturação antes de ficarem disponíveis para envio.

### Pool pública

Use o [guia oficial de mineração](https://liauracoin.com.br/mineracao/). No XMRig, configure `liaura.tail8d49bc.ts.net:8443` com `"tls": true` e `"sni": true`.

- [Estatísticas públicas da pool](https://node.liauracoin.com.br/pool/api/stats): API HTTPS de consulta; não é endereço Stratum, seed P2P nem RPC de carteira.
