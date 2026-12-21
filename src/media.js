// Conversão de mídia para figurinhas com som do WhatsApp.
// Figurinha: WebP animado 512x512, até ~500 KB, com EXIF do WhatsApp (inclui "sound-sha256").
// Som: Ogg/Opus mono 48 kHz, até 10 s (mesmo limite da animação).
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile, mkdtemp, rm, mkdir, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import { promisify } from 'node:util';
import ffmpegPath from 'ffmpeg-static';
import webpmux from 'node-webpmux';

const run = promisify(execFile);

export const LIMITES = Object.freeze({
  TAMANHO: 512,
  MAX_FIGURINHA_BYTES: 500 * 1024,
  MAX_SOM_BYTES: 950 * 1000,
  MAX_SOM_SEGUNDOS: 10,
  MAX_ANIMACAO_SEGUNDOS: 10,
});

const EXT_IMAGEM = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp']);

async function ffmpeg(args) {
  try {
    return await run(ffmpegPath, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { maxBuffer: 256 << 20, windowsHide: true });
  } catch (e) {
    const detalhe = (e.stderr || e.message || '').trim().split('\n').slice(-3).join(' ');
    const err = new Error(`ffmpeg falhou: ${detalhe}`);
    err.stderr = e.stderr;
    throw err;
  }
}

/** Lê duração, dimensões e se há faixas de vídeo/áudio. */
export async function analisar(arquivo) {
  const r = await run(ffmpegPath, ['-hide_banner', '-i', arquivo], { windowsHide: true }).catch((e) => e);
  const txt = r.stderr || '';
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(txt);
  const duracao = d ? +d[1] * 3600 + +d[2] * 60 + +d[3] : 0;
  const v = /Stream #[^\n]*Video:[^\n]*?(\d{2,5})x(\d{2,5})/.exec(txt);
  const ext = extname(arquivo).toLowerCase();
  const temVideo = Boolean(v);
  // GIF e WebP animado são tratados como vídeo; imagem parada fica como imagem.
  const ehImagem = EXT_IMAGEM.has(ext) && !(ext === '.webp' && /ANIM|anim/.test(txt)) && duracao <= 0.05;
  return {
    duracao: Number(duracao.toFixed(3)),
    largura: v ? +v[1] : 0,
    altura: v ? +v[2] : 0,
    temVideo,
    temAudio: /Stream #[^\n]*Audio:/.test(txt),
    ehImagem: ehImagem || (temVideo && ['.png', '.jpg', '.jpeg', '.bmp'].includes(ext)),
  };
}

/**
 * Recorte escolhido no editor: x, y, l (largura), a (altura) em frações (0–1) do quadro original.
 * Retorna o filtro ffmpeg (com vírgula no fim) ou '' se não houver recorte.
 */
export function filtroRecorte(recorte) {
  if (!recorte) return '';
  const lim = (v) => Math.min(1, Math.max(0, Number(v)));
  let x = lim(recorte.x), y = lim(recorte.y), l = lim(recorte.l), a = lim(recorte.a);
  if (![x, y, l, a].every(Number.isFinite) || l < 0.02 || a < 0.02) return '';
  if (x === 0 && y === 0 && l >= 0.999 && a >= 0.999) return '';
  l = Math.min(l, 1 - x);
  a = Math.min(a, 1 - y);
  const f = (v) => v.toFixed(5);
  // dimensões pares para não incomodar os codificadores
  return `crop=w='max(2,trunc(iw*${f(l)}/2)*2)':h='max(2,trunc(ih*${f(a)}/2)*2)':x='trunc(iw*${f(x)})':y='trunc(ih*${f(y)})',`;
}

function filtroEnquadramento(modo) {
  const T = LIMITES.TAMANHO;
  if (modo === 'cortar') {
    return `scale=${T}:${T}:force_original_aspect_ratio=increase,crop=${T}:${T},format=rgba`;
  }
  if (modo === 'esticar') {
    return `scale=${T}:${T},format=rgba`;
  }
  // "encaixar": mantém proporção e completa com transparência
  return `scale=${T}:${T}:force_original_aspect_ratio=decrease,format=rgba,pad=${T}:${T}:(ow-iw)/2:(oh-ih)/2:color=0x00000000`;
}

/**
 * Gera o Ogg/Opus do som. `fonte` pode ser o próprio vídeo, um arquivo de áudio ou uma gravação.
 * Retorna { dados, segundos, sha256 (base64) }.
 */
export async function gerarSom({ fonte, inicio = 0, duracao = 5, volume = 1 }) {
  const dir = await mkdtemp(join(tmpdir(), 'figsom-'));
  const saida = join(dir, 'som.ogg');
  const dur = Math.min(Math.max(0.3, Number(duracao) || 5), LIMITES.MAX_SOM_SEGUNDOS);
  const vol = Math.min(4, Math.max(0.1, Number(volume) || 1));
  const filtros = ['aresample=48000:first_pts=0'];
  if (Math.abs(vol - 1) > 0.01) filtros.push(`volume=${vol.toFixed(2)}`);
  if (dur > 0.2) filtros.push(`afade=t=in:st=0:d=0.01`, `afade=t=out:st=${(dur - 0.03).toFixed(3)}:d=0.03`);
  try {
    for (const kbps of [48, 32, 24, 16]) {
      try {
        await ffmpeg([
          '-ss', String(Math.max(0, Number(inicio) || 0)), '-i', fonte, '-t', dur.toFixed(3),
          '-map', '0:a:0', '-vn', '-map_metadata', '-1', '-af', filtros.join(','),
          '-c:a', 'libopus', '-b:a', `${kbps}k`, '-ac', '1', '-ar', '48000', '-f', 'ogg', saida,
        ]);
      } catch (e) {
        if (/matches no streams|does not contain any stream|Output file .* does not contain/i.test(e.stderr || e.message)) {
          throw new Error('Esse arquivo não tem faixa de áudio. Escolha outro arquivo de som ou grave um.');
        }
        throw e;
      }
      const dados = await readFile(saida);
      if (dados.length <= LIMITES.MAX_SOM_BYTES) {
        const info = await analisar(saida);
        return {
          dados,
          segundos: Math.max(1, Math.round(info.duracao || dur)),
          sha256: createHash('sha256').update(dados).digest('base64'),
        };
      }
    }
    throw new Error('O som ficou maior que 1 MB. Diminua a duração.');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** EXIF no formato que o WhatsApp lê (tag 0x5741 com JSON). */
function montarExif({ pacote, autor, emojis, somSha256 }) {
  const meta = {
    'sticker-pack-id': `figurinhas-com-som-${Date.now()}`,
    'sticker-pack-name': pacote || 'Figurinhas com som',
    'sticker-pack-publisher': autor || 'Figurinhas com som',
    emojis: emojis?.length ? emojis : ['🔊'],
  };
  if (somSha256) meta['sound-sha256'] = somSha256;
  const json = Buffer.from(JSON.stringify(meta), 'utf8');
  const cabecalho = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x41, 0x57,
    0x07, 0x00, 0x00, 0x00, 0x00, 0x00, 0x16, 0x00, 0x00, 0x00]);
  cabecalho.writeUInt32LE(json.length, 14);
  return Buffer.concat([cabecalho, json]);
}

async function comExif(webp, exif) {
  const img = new webpmux.Image();
  await img.load(webp);
  img.exif = exif;
  return img.save(null);
}

/**
 * Gera o WebP animado 512x512. Imagem parada vira uma animação de 2 quadros iguais
 * (o WhatsApp só toca som em figurinha animada).
 * Retorna { dados, fps, qualidade }.
 */
export async function gerarFigurinha({ fonte, inicio = 0, duracao = 5, enquadramento = 'encaixar', recorte = null, ehImagem = false, exif }) {
  const dir = await mkdtemp(join(tmpdir(), 'figwebp-'));
  const saida = join(dir, 'figurinha.webp');
  const vf = filtroRecorte(recorte) + filtroEnquadramento(enquadramento);
  const exifBuf = montarExif(exif || {});
  const limite = LIMITES.MAX_FIGURINHA_BYTES - exifBuf.length - 256;
  try {
    if (ehImagem) {
      for (const q of [90, 75, 60, 45]) {
        await ffmpeg(['-i', fonte, '-vf', vf, '-frames:v', '1', '-c:v', 'libwebp', '-q:v', String(q), saida]);
        const still = new webpmux.Image();
        await still.load(saida);
        const quadros = [
          await webpmux.Image.generateFrame({ img: still, delay: 1000 }),
          await webpmux.Image.generateFrame({ img: still, delay: 1000 }),
        ];
        const buf = await webpmux.Image.save(null, {
          width: LIMITES.TAMANHO, height: LIMITES.TAMANHO, frames: quadros, loops: 0, bgColor: [0, 0, 0, 0], blend: false, dispose: true,
        });
        if (buf.length <= limite) return { dados: await comExif(buf, exifBuf), fps: 1, qualidade: q };
      }
      throw new Error('Não consegui deixar a figurinha abaixo de 500 KB.');
    }

    const dur = Math.min(Math.max(0.3, Number(duracao) || 5), LIMITES.MAX_ANIMACAO_SEGUNDOS);
    // Cada quadro é um WebP completo de 512x512, montado sem "colagem" (blend) sobre o anterior.
    // O libwebp_anim do ffmpeg gera quadros parciais com transparência com perda, que alguns
    // leitores (navegador, WhatsApp) mostram como blocos quebrados.
    // Escada de qualidade: tenta o melhor e vai reduzindo até caber em 500 KB.
    const escada = [[15, 75], [15, 60], [12, 55], [12, 45], [10, 45], [10, 35], [8, 35], [8, 25], [6, 25], [5, 20], [4, 15]];
    let ultimoTamanho = 0;
    const pastaQuadros = join(dir, 'quadros');
    for (let passo = 0; passo < escada.length; passo++) {
      const [fps, q] = escada[passo];
      await rm(pastaQuadros, { recursive: true, force: true });
      await mkdir(pastaQuadros);
      await ffmpeg([
        '-ss', String(Math.max(0, Number(inicio) || 0)), '-i', fonte, '-t', dur.toFixed(3),
        '-vf', `fps=${fps},${vf}`, '-an', '-c:v', 'libwebp', '-lossless', '0',
        '-q:v', String(q), '-compression_level', '5', '-f', 'image2', join(pastaQuadros, 'q%04d.webp'),
      ]);
      const arquivos = (await readdir(pastaQuadros)).filter((f) => f.endsWith('.webp')).sort();
      if (!arquivos.length) throw new Error('Não consegui extrair quadros desse trecho do vídeo.');
      const atraso = Math.round(1000 / fps);
      const quadros = [];
      for (const a of arquivos) {
        quadros.push(await webpmux.Image.generateFrame({ path: join(pastaQuadros, a), delay: atraso, blend: false, dispose: false }));
      }
      const buf = await webpmux.Image.save(null, {
        width: LIMITES.TAMANHO, height: LIMITES.TAMANHO, frames: quadros, loops: 0, bgColor: [0, 0, 0, 0],
      });
      ultimoTamanho = buf.length;
      if (buf.length <= limite) return { dados: await comExif(buf, exifBuf), fps, qualidade: q };
      // muito acima do limite: pula degraus para não perder tempo
      if (buf.length > limite * 2.2) passo += 3;
      else if (buf.length > limite * 1.5) passo += 1;
    }
    throw new Error(`A figurinha ficou com ${Math.round(ultimoTamanho / 1024)} KB mesmo na menor qualidade. Diminua a duração do trecho.`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
