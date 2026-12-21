// Servidor local: interface web em http://localhost:3456 + API para gerar e enviar figurinhas.
import http from 'node:http';
import { createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile, readdir, rm, stat } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { join, extname, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { exec } from 'node:child_process';
import { analisar, gerarSom, gerarFigurinha, LIMITES } from './media.js';
import { WhatsApp } from './whatsapp.js';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PUBLICO = join(RAIZ, 'public');
const DADOS = process.env.FIGSOM_DADOS ? resolve(process.env.FIGSOM_DADOS) : join(RAIZ, 'dados');
const UPLOADS = join(DADOS, 'uploads');
const BIBLIOTECA = join(DADOS, 'figurinhas');
const PORTA = Number(process.env.PORT || 3456);
const MAX_UPLOAD = 300 * 1024 * 1024;

await mkdir(UPLOADS, { recursive: true });
await mkdir(BIBLIOTECA, { recursive: true });
// limpa envios antigos (mais de 1 dia)
for (const f of await readdir(UPLOADS)) {
  const p = join(UPLOADS, f);
  if (Date.now() - (await stat(p)).mtimeMs > 86400000) await rm(p, { force: true });
}

const wa = new WhatsApp(join(DADOS, 'sessao'));

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webp': 'image/webp', '.ogg': 'audio/ogg', '.svg': 'image/svg+xml', '.json': 'application/json',
};
const ID_OK = /^[a-f0-9-]{36}$/;

function json(res, codigo, corpo) {
  res.writeHead(codigo, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(corpo));
}

async function lerJson(req) {
  const partes = [];
  let total = 0;
  for await (const p of req) {
    total += p.length;
    if (total > 1e6) throw new Error('Requisição grande demais');
    partes.push(p);
  }
  return partes.length ? JSON.parse(Buffer.concat(partes).toString('utf8')) : {};
}

async function caminhoUpload(id) {
  if (!ID_OK.test(String(id).slice(0, 36))) throw new Error('Arquivo inválido. Envie o arquivo de novo.');
  const achado = (await readdir(UPLOADS)).find((f) => f.startsWith(id));
  if (!achado) throw new Error('Arquivo não encontrado (expirou?). Envie de novo.');
  return join(UPLOADS, achado);
}

async function listarBiblioteca() {
  const itens = [];
  for (const id of await readdir(BIBLIOTECA)) {
    try {
      itens.push(JSON.parse(await readFile(join(BIBLIOTECA, id, 'info.json'), 'utf8')));
    } catch { /* pasta incompleta */ }
  }
  return itens.sort((a, b) => b.criadaEm - a.criadaEm);
}

const rotas = {
  'GET /api/status': async () => ({ ...wa.status(), limites: LIMITES }),

  'POST /api/conectar': async () => { await wa.conectar(); return wa.status(); },

  'POST /api/desconectar': async () => { await wa.desconectar(); return wa.status(); },

  // corpo = bytes do arquivo; nome no cabeçalho x-nome
  'POST /api/upload': async (req) => {
    const nome = decodeURIComponent(req.headers['x-nome'] || 'arquivo');
    let ext = extname(nome).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 6);
    if (!ext) ext = '.bin';
    if (Number(req.headers['content-length'] || 0) > MAX_UPLOAD) throw new Error('Arquivo grande demais (máx. 300 MB).');
    const id = randomUUID();
    const destino = join(UPLOADS, id + ext);
    await pipeline(req, createWriteStream(destino));
    const info = await analisar(destino);
    if (!info.temVideo && !info.temAudio) {
      await rm(destino, { force: true });
      throw new Error('Não reconheci esse arquivo como vídeo, imagem ou áudio.');
    }
    return { id, nome, ...info };
  },

  'POST /api/gerar': async (req) => {
    const p = await lerJson(req);
    const fonteVisual = await caminhoUpload(p.midiaId);
    const infoVisual = await analisar(fonteVisual);
    const duracao = Math.min(Math.max(0.5, Number(p.duracao) || 5), LIMITES.MAX_ANIMACAO_SEGUNDOS);

    // Som: do próprio vídeo, de outro arquivo ou de uma gravação
    let fonteSom = fonteVisual;
    let inicioSom = Number(p.inicio) || 0;
    if (p.somId) {
      fonteSom = await caminhoUpload(p.somId);
      inicioSom = Number(p.inicioSom) || 0;
    } else if (!infoVisual.temAudio) {
      throw new Error('Esse vídeo/imagem não tem som. Escolha um arquivo de áudio ou grave um.');
    }
    const duracaoSom = Math.min(Math.max(0.5, Number(p.duracaoSom) || duracao), LIMITES.MAX_SOM_SEGUNDOS);

    const som = await gerarSom({ fonte: fonteSom, inicio: inicioSom, duracao: duracaoSom, volume: p.volume });
    const emojis = Array.from(String(p.emoji || '🔊')).filter((c) => c.trim()).slice(0, 3);
    const fig = await gerarFigurinha({
      fonte: fonteVisual,
      inicio: Number(p.inicio) || 0,
      duracao,
      enquadramento: p.enquadramento,
      recorte: p.recorte && typeof p.recorte === 'object' ? p.recorte : null,
      ehImagem: infoVisual.ehImagem,
      exif: { pacote: p.pacote, autor: p.autor, emojis, somSha256: som.sha256 },
    });

    const id = randomUUID();
    const pasta = join(BIBLIOTECA, id);
    await mkdir(pasta, { recursive: true });
    await writeFile(join(pasta, 'figurinha.webp'), fig.dados);
    await writeFile(join(pasta, 'som.ogg'), som.dados);
    const info = {
      id,
      nome: String(p.nome || 'figurinha').slice(0, 60),
      criadaEm: Date.now(),
      kbFigurinha: Math.round(fig.dados.length / 1024),
      kbSom: Math.round(som.dados.length / 1024),
      segundosSom: som.segundos,
      fps: fig.fps,
    };
    await writeFile(join(pasta, 'info.json'), JSON.stringify(info, null, 2));
    return info;
  },

  'GET /api/biblioteca': async () => listarBiblioteca(),

  'POST /api/enviar': async (req) => {
    const p = await lerJson(req);
    if (!ID_OK.test(p.id || '')) throw new Error('Figurinha inválida.');
    const pasta = join(BIBLIOTECA, p.id);
    const [webp, ogg] = await Promise.all([readFile(join(pasta, 'figurinha.webp')), readFile(join(pasta, 'som.ogg'))])
      .catch(() => { throw new Error('Figurinha não encontrada. Gere de novo.'); });
    return wa.enviarFigurinha({ webp, ogg, numero: p.numero });
  },

  'POST /api/apagar': async (req) => {
    const p = await lerJson(req);
    if (!ID_OK.test(p.id || '')) throw new Error('Figurinha inválida.');
    await rm(join(BIBLIOTECA, p.id), { recursive: true, force: true });
    return { ok: true };
  },
};

async function servirArquivo(res, caminho, baixarComo) {
  try {
    const dados = await readFile(caminho);
    const cab = { 'content-type': TIPOS[extname(caminho)] || 'application/octet-stream', 'cache-control': 'no-store' };
    if (baixarComo) cab['content-disposition'] = `attachment; filename="${baixarComo}"`;
    res.writeHead(200, cab);
    res.end(dados);
  } catch {
    res.writeHead(404).end('Não encontrado');
  }
}

const servidor = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  // só aceita pedidos vindos da própria página (evita que outros sites usem a API)
  const origem = req.headers.origin;
  if (req.method !== 'GET' && origem && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origem)) {
    return json(res, 403, { erro: 'Origem não permitida' });
  }
  const rota = rotas[`${req.method} ${url.pathname}`];
  if (rota) {
    try {
      return json(res, 200, await rota(req));
    } catch (e) {
      console.error('Erro:', e.message);
      return json(res, 400, { erro: e.message });
    }
  }
  const m = /^\/biblioteca\/([a-f0-9-]{36})\/(figurinha\.webp|som\.ogg)$/.exec(url.pathname);
  if (req.method === 'GET' && m) {
    const baixar = url.searchParams.has('baixar') ? `${m[1].slice(0, 8)}-${m[2]}` : null;
    return servirArquivo(res, join(BIBLIOTECA, m[1], m[2]), baixar);
  }
  if (req.method === 'GET') {
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const caminho = resolve(PUBLICO, rel);
    if (!caminho.startsWith(PUBLICO)) return res.writeHead(403).end();
    return servirArquivo(res, caminho);
  }
  res.writeHead(404).end();
});

servidor.listen(PORTA, '127.0.0.1', async () => {
  const endereco = `http://localhost:${PORTA}`;
  console.log(`\nFigurinhas com Som rodando em ${endereco}`);
  console.log('Deixe esta janela aberta enquanto usa o programa. Ctrl+C para sair.\n');
  // se já existe sessão salva, reconecta sozinho
  try {
    await stat(join(DADOS, 'sessao', 'creds.json'));
    wa.conectar().catch((e) => console.error('Falha ao conectar:', e.message));
  } catch { /* ainda não vinculado */ }
  if (!process.env.NAO_ABRIR) {
    const cmd = process.platform === 'win32' ? `start "" "${endereco}"` : process.platform === 'darwin' ? `open ${endereco}` : `xdg-open ${endereco}`;
    exec(cmd);
  }
});
