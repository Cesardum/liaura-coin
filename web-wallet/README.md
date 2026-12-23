# LiAura Web Wallet (PWA)

Carteira Web Progressiva (PWA) oficial da **LiAura Coin (LIA)**, pronta para uso imediato sem instalação nativa no **Windows, Android, iOS e Linux** direto pelo navegador.

- **Acesso Oficial:** https://liauracoin.com.br/wallet/
- **Carteira anterior:** https://liaura.serviupedidos.com.br/wallet permanece disponível para recuperação. O cofre criptografado não migra automaticamente entre domínios; importe seu próprio backup de 25 palavras somente na carteira oficial nova, confira o mesmo endereço principal e não apague a antiga.
- **Arquitetura:** HTML5 + Tailwind + Service Worker (`sw.js`) + `manifest.json` instalável (`Adicionar à tela inicial`).
- **Compatibilidade:** Endereços públicos `Rk...` (`>= 95` caracteres) e unidade atômica `1 LIA = 10^12`.
- **Conexão da versão Web v47 publicada:** `https://liaura.tail8d49bc.ts.net:10000` fornece rotas restritas de sincronização e transmissão de transações assinadas no navegador. A senha e a frase de recuperação não são enviadas ao nó. Não é RPC irrestrito para aplicações externas. O RPC antigo em `node.serviupedidos.com.br` está desativado; para enviar pela Desktop use um nó completo LiAura de confiança.
