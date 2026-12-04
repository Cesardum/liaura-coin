# LiAura Web Wallet (PWA)

Carteira Web Progressiva (PWA) oficial da **LiAura Coin (LIA)**, pronta para uso imediato sem instalação nativa no **Windows, Android, iOS e Linux** direto pelo navegador.

- **Acesso Oficial:** https://liaura.serviupedidos.com.br/wallet
- **Arquitetura:** HTML5 + Tailwind + Service Worker (`sw.js`) + `manifest.json` instalável (`Adicionar à tela inicial`).
- **Compatibilidade:** Endereços públicos `Rk...` (`>= 95` caracteres) e unidade atômica `1 LIA = 10^12`.
- **Conexão (Web v46):** `https://liaura.tail8d49bc.ts.net:10000` é somente leitura para sincronizar saldo e histórico. O RPC antigo em `node.serviupedidos.com.br` está desativado. O envio de LIA pela Web está bloqueado; use a carteira Desktop com um nó completo LiAura local.
