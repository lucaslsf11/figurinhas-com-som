// Autoteste offline: gera um vídeo de teste, cria a figurinha + som e confere
// o formato da mensagem que o Baileys monta (sem conectar ao WhatsApp).
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import ffmpegPath from 'ffmpeg-static';
import webpmux from 'node-webpmux';
import { generateWAMessageContent, proto } from 'baileys';
import { analisar, gerarSom, gerarFigurinha } from './media.js';

const run = promisify(execFile);
const dir = await mkdtemp(join(tmpdir(), 'figsom-teste-'));
const ok = (c, m) => { if (!c) { console.error('FALHOU:', m); process.exitCode = 1; } else console.log('ok  -', m); };
try {
  const video = join(dir, 'teste.mp4');
  await run(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=8',
    '-f', 'lavfi', '-i', 'sine=frequency=440:duration=8', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', video]);
  const info = await analisar(video);
  ok(info.temVideo && info.temAudio && Math.abs(info.duracao - 8) < 0.2, `análise do vídeo (${JSON.stringify(info)})`);

  const som = await gerarSom({ fonte: video, inicio: 1, duracao: 5 });
  ok(som.dados.toString('latin1', 0, 4) === 'OggS' && som.dados.includes('OpusHead'), `som Ogg/Opus (${som.dados.length} bytes, ${som.segundos}s)`);

  const fig = await gerarFigurinha({ fonte: video, inicio: 1, duracao: 5, enquadramento: 'encaixar', exif: { pacote: 'Teste', autor: 'Eu', emojis: ['😂'], somSha256: som.sha256 } });
  ok(fig.dados.length <= 500 * 1024, `figurinha WebP com ${Math.round(fig.dados.length / 1024)} KB (${fig.fps} fps, q${fig.qualidade})`);
  const img = new webpmux.Image();
  await img.load(fig.dados);
  ok(img.width === 512 && img.height === 512 && img.hasAnim && img.frames.length > 1, `512x512 animada com ${img.frames.length} quadros`);
  ok(img.exif && img.exif.toString('utf8').includes(`"sound-sha256":"${som.sha256}"`), 'EXIF com sound-sha256');

  // imagem parada + som
  const png = join(dir, 'foto.png');
  await run(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=800x600', '-frames:v', '1', png]);
  const infoPng = await analisar(png);
  ok(infoPng.ehImagem, 'PNG detectado como imagem');
  const figPng = await gerarFigurinha({ fonte: png, ehImagem: true, exif: { somSha256: som.sha256 } });
  const imgPng = new webpmux.Image();
  await imgPng.load(figPng.dados);
  ok(imgPng.hasAnim && imgPng.frames.length === 2, 'imagem parada vira figurinha animada de 2 quadros');

  // monta a mensagem como o Baileys faz, com upload falso
  const upload = async () => ({ mediaUrl: 'https://mmg.whatsapp.net/teste', directPath: '/v/t62/teste' });
  const conteudo = await generateWAMessageContent({ sticker: fig.dados, sound: som.dados, isAnimated: true }, { upload, jid: '5511999999999@s.whatsapp.net' });
  const st = conteudo.audioStickerMessage?.message?.stickerMessage;
  ok(Boolean(st) && !conteudo.stickerMessage, 'mensagem embrulhada em audioStickerMessage');
  ok(st?.audioMessage?.mimetype === 'audio/ogg; codecs=opus' && st.audioMessage.seconds >= 1, `audioMessage embutido (${st?.audioMessage?.mimetype}, ${st?.audioMessage?.seconds}s)`);
  ok(st?.isAnimated === true, 'figurinha marcada como animada');
  const bytes = proto.Message.encode(conteudo).finish();
  const volta = proto.Message.decode(bytes);
  ok(Boolean(volta.audioStickerMessage?.message?.stickerMessage?.audioMessage), `codifica/decodifica protobuf (${bytes.length} bytes, campo 134)`);
} finally {
  await rm(dir, { recursive: true, force: true });
}
console.log(process.exitCode ? '\nAlgum teste falhou.' : '\nTudo certo!');
