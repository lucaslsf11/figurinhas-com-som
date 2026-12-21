# 🔊 Figurinhas com Som

Cria figurinhas animadas **com áudio** (os "sound stickers" que o WhatsApp está testando no beta) a partir de um vídeo, GIF ou imagem, e as envia para o seu WhatsApp, sem precisar do beta.

## Como usar

1. Dê dois cliques em **`iniciar.bat`**. Na primeira vez ele instala as dependências (~1 minuto).
2. O navegador abre em `http://localhost:3456`.
3. Clique em **Conectar WhatsApp** e escaneie o QR code: no celular, vá em *Configurações › Dispositivos conectados › Conectar dispositivo*. Só precisa fazer isso uma vez.
4. Escolha o vídeo, o trecho (até 10 s) e o som (do próprio vídeo, de um arquivo de áudio ou gravado no microfone).
5. Clique em **Gerar figurinha** e depois em **Enviar para o WhatsApp**.
6. No celular, abra **Mensagem para você**, toque e segure a figurinha e escolha **Favoritar**. Daí em diante ela aparece na aba de favoritos ⭐ e você pode mandá-la em qualquer conversa.

Também dá para enviar direto para um número (com DDI, ex.: `5511999999999`) ou baixar o `.webp` e o `.ogg`.

## Limites

| | Máximo |
|---|---|
| Animação | 10 s, 512×512, 500 KB (a qualidade baixa sozinha até caber) |
| Som | 10 s (Ogg/Opus mono 48 kHz) |

## Avisos

- Quem recebe precisa de uma versão do WhatsApp que já toca figurinhas com som. Nas outras, ela aparece como figurinha animada normal, sem áudio.
- O som não toca com o celular no silencioso.
- A conexão usa o [Baileys](https://github.com/WhiskeySockets/Baileys), um cliente **não oficial** do WhatsApp Web. Isso vai contra os Termos de Uso do WhatsApp e pode levar a restrições na conta. Use com moderação.
- A sessão fica salva em `dados/sessao`. Para desvincular, clique em **Desconectar** (ou apague essa pasta e remova o aparelho em *Dispositivos conectados*).

## Como funciona

- **Figurinha:** WebP animado 512×512 gerado com ffmpeg, com o EXIF do WhatsApp (pacote, autor, emoji e `sound-sha256`, o hash SHA-256 do áudio).
- **Som:** Ogg/Opus mono 48 kHz.
- **Mensagem:** `audioStickerMessage { message { stickerMessage { …, audioMessage } } }` (campo 134 do protobuf), o mesmo formato que o WhatsApp usa. O Baileys 7.2+ monta isso sozinho com `sendMessage(jid, { sticker, sound })`.

Baseado nas ideias de [vinay0x/wa-sound-sticker-maker](https://github.com/vinay0x/wa-sound-sticker-maker) e [RaymonDev/soundstick](https://github.com/RaymonDev/soundstick).

## Para desenvolvedores

```
npm install
npm test        # autoteste offline (gera vídeo de teste e confere o formato da mensagem)
npm start
```
