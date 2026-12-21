# 🔊 Figurinhas com Som

Cria figurinhas animadas **com áudio** para o WhatsApp — os "sound stickers" que o WhatsApp está testando no beta — a partir de um vídeo, GIF ou imagem, e envia direto para o seu WhatsApp, sem precisar estar no beta.

Tudo roda no seu computador: uma página no navegador (`http://localhost:3456`) para editar, e um "aparelho conectado" (igual ao WhatsApp Web) para enviar.

## Funções

- **Cortador de trecho:** escolha qualquer parte do vídeo (até 10 s) digitando início e fim (`10`, `1:05`, `12,5`), arrastando as alças na linha do tempo ou marcando "Início aqui" / "Fim aqui" com o vídeo pausado. O botão **Tocar trecho** repete só a parte escolhida.
- **Editor de recorte:** recorte a imagem como num editor — caixa **Livre**, **Quadrado** ou **Imagem inteira**, com prévia de "como vai ficar".
- **Enquadramento:** encaixar (fundo transparente), cortar no quadrado ou esticar.
- **Som:** o áudio do próprio vídeo, outro arquivo de áudio (MP3, OGG, M4A, WAV ou até outro vídeo) ou uma gravação no microfone, com ajuste de início, duração e volume.
- **Prévia no chat:** a aba **No chat do WhatsApp** simula a conversa com a figurinha enviada, no tamanho aproximado do celular, para conferir o enquadramento.
- **Envio:** manda para **Mensagem para você** (ou para um número) com um clique; também dá para baixar o `.webp` e o `.ogg`.
- **Minhas figurinhas:** tudo o que você gera fica salvo para abrir, reenviar ou apagar.

## Requisitos

- Windows (também funciona em macOS e Linux rodando `npm start`)
- [Node.js](https://nodejs.org) 20 ou mais novo (versão LTS)
- WhatsApp no celular

O ffmpeg vem junto pelas dependências; não precisa instalar.

## Instalação

```
git clone https://github.com/lucaslsf11/figurinhas-com-som.git
cd figurinhas-com-som
```

Depois dê dois cliques em **`iniciar.bat`**. Na primeira vez ele instala as dependências (cerca de 1 minuto) e abre o navegador.

Para instalar à mão:

```
npm install
npm install-scripts approve ffmpeg-static   # npm 11+: libera o download do ffmpeg
npm rebuild ffmpeg-static
npm start
```

## Como usar

1. Clique em **Conectar WhatsApp** e escaneie o QR code no celular: *Configurações › Dispositivos conectados › Conectar dispositivo*. Só precisa fazer isso uma vez; no primeiro acesso o WhatsApp leva uns 20 s sincronizando.
2. **Passo 1:** escolha o vídeo, GIF ou imagem e marque o trecho.
3. **Passo 2:** escolha o som.
4. **Passo 3:** ajuste o recorte, o emoji, o nome do pacote e o autor, e clique em **Gerar figurinha**.
5. Confira na aba **No chat do WhatsApp** e clique em **Enviar para o WhatsApp**.
6. No celular, abra **Mensagem para você**, toque e segure a figurinha e escolha **Favoritar**. Depois é só mandar pela aba de favoritos ⭐ em qualquer conversa.

> O WhatsApp não deixa apps colocarem figurinha com som direto no painel; por isso o caminho é mandar para você mesmo e favoritar.

## Limites

| | Máximo |
|---|---|
| Animação | 10 s, 512×512, 500 KB (a qualidade e os quadros por segundo baixam sozinhos até caber) |
| Som | 10 s, Ogg/Opus mono 48 kHz |

Trechos curtos ficam mais fluidos: um trecho de 4–5 s sai com 8 a 12 quadros por segundo; 10 s cheios caem para uns 6.

## Avisos

- Quem recebe precisa de uma versão do WhatsApp que já toca figurinhas com som. Nas outras, ela aparece como figurinha animada normal, sem áudio.
- O som não toca com o celular no silencioso.
- A conexão usa o [Baileys](https://github.com/WhiskeySockets/Baileys), um cliente **não oficial** do WhatsApp Web. Isso vai contra os Termos de Uso do WhatsApp e pode levar a restrições na conta. Use com moderação e por sua conta e risco.
- A sessão do WhatsApp e as figurinhas ficam na pasta `dados/` (fora do git). Para desvincular, clique duas vezes em **Desconectar**, ou apague `dados/sessao` e remova o aparelho em *Dispositivos conectados*.

## Como funciona

- **Figurinha:** WebP animado 512×512. O ffmpeg extrai cada quadro como WebP completo e o [node-webpmux](https://github.com/ApeironTsuka/node-webpmux) monta a animação **sem colagem entre quadros** — o `libwebp_anim` do ffmpeg gera quadros parciais com transparência com perda, que alguns leitores mostram como blocos quebrados.
- **Metadados:** EXIF do WhatsApp (tag `0x5741`) com pacote, autor, emojis e `sound-sha256`, o hash SHA-256 (base64) do áudio.
- **Som:** Ogg/Opus mono 48 kHz, com fade curto nas pontas.
- **Mensagem:** `audioStickerMessage { message { stickerMessage { …, audioMessage } } }` (campo 134 do protobuf), o mesmo formato do WhatsApp. O Baileys 7.2+ monta isso com `sendMessage(jid, { sticker, sound })`.

### Estrutura

```
iniciar.bat        atalho para Windows (instala e inicia)
src/server.js      servidor local: página + API (upload, gerar, enviar, biblioteca)
src/media.js       conversões com ffmpeg (som, figurinha, recorte, EXIF)
src/whatsapp.js    conexão com o WhatsApp (QR, sessão, envio)
src/selftest.js    autoteste offline
public/index.html  interface
dados/             sessão, envios e figurinhas geradas (criada ao rodar, ignorada no git)
```

## Para desenvolvedores

```
npm test    # gera um vídeo de teste, cria figurinha + som e confere o formato da mensagem
npm start   # inicia o servidor (NAO_ABRIR=1 para não abrir o navegador, PORT para mudar a porta)
```

Variáveis úteis: `PORT` (padrão 3456), `FIGSOM_DADOS` (outra pasta de dados), `WA_DEBUG=1` (registro detalhado da conexão).

## Créditos

Baseado nas ideias de [vinay0x/wa-sound-sticker-maker](https://github.com/vinay0x/wa-sound-sticker-maker) e [RaymonDev/soundstick](https://github.com/RaymonDev/soundstick). Este projeto não tem relação com o WhatsApp nem com a Meta.
