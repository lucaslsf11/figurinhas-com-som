// Conexão com o WhatsApp como "aparelho conectado" (igual ao WhatsApp Web), via Baileys.
// O Baileys 7.2+ já monta a mensagem de figurinha com som no formato nativo
// (audioStickerMessage -> stickerMessage com audioMessage embutido).
import { rm } from 'node:fs/promises';
import pino from 'pino';
import QRCode from 'qrcode';
import makeWASocket, {
  useMultiFileAuthState,
  DisconnectReason,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  Browsers,
} from 'baileys';

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

export class WhatsApp {
  constructor(pastaAuth) {
    this.pastaAuth = pastaAuth;
    this.sock = null;
    this.estado = 'desconectado'; // desconectado | conectando | aguardando_qr | conectado
    this.qr = null;
    this.erro = null;
    this.conectadoEm = 0;
    this.enviadas = new Map(); // id -> mensagem (para reenvios de criptografia)
    this.logger = pino({ level: process.env.WA_DEBUG ? 'debug' : 'silent' });
  }

  status() {
    const eu = this.sock?.user;
    return {
      estado: this.estado,
      qr: this.estado === 'aguardando_qr' ? this.qr : null,
      erro: this.erro,
      conta: eu ? { nome: eu.name || eu.verifiedName || '', numero: jidNormalizedUser(eu.id).split('@')[0] } : null,
    };
  }

  async conectar() {
    if (this.sock && this.estado !== 'desconectado') return;
    this.estado = 'conectando';
    this.erro = null;
    const { state, saveCreds } = await useMultiFileAuthState(this.pastaAuth);
    let version;
    try {
      ({ version } = await fetchLatestBaileysVersion());
    } catch {
      version = undefined; // usa a versão embutida no Baileys
    }
    const sock = makeWASocket({
      version,
      auth: state,
      logger: this.logger,
      browser: Browsers.windows('Figurinhas com Som'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      getMessage: async (key) => this.enviadas.get(key.id),
    });
    this.sock = sock;
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
      if (sock !== this.sock) return;
      if (qr) {
        this.estado = 'aguardando_qr';
        this.qr = await QRCode.toDataURL(qr, { margin: 1, width: 280 });
      }
      if (connection === 'open') {
        this.estado = 'conectado';
        this.qr = null;
        this.conectadoEm = Date.now();
        console.log(`WhatsApp conectado: ${this.status().conta?.numero}`);
      }
      if (connection === 'close') {
        const codigo = lastDisconnect?.error?.output?.statusCode;
        this.sock = null;
        if (codigo === DisconnectReason.loggedOut) {
          this.estado = 'desconectado';
          this.erro = 'Sessão encerrada no celular. Conecte de novo.';
          await rm(this.pastaAuth, { recursive: true, force: true });
        } else {
          // queda normal (ou reinício pedido após ler o QR): reconecta sozinho
          this.estado = 'desconectado';
          await espera(1500);
          this.conectar().catch((e) => { this.erro = e.message; });
        }
      }
    });
  }

  async desconectar() {
    const sock = this.sock;
    this.sock = null;
    this.estado = 'desconectado';
    if (sock) {
      try { await sock.logout(); } catch { /* já desconectado */ }
    }
    await rm(this.pastaAuth, { recursive: true, force: true });
  }

  /** Envia a figurinha com som. Sem `numero`, envia para "Mensagem para você". */
  async enviarFigurinha({ webp, ogg, numero }) {
    if (this.estado !== 'conectado' || !this.sock) {
      throw new Error('O WhatsApp não está conectado. Escaneie o QR code primeiro.');
    }
    const sock = this.sock;
    // Logo após vincular, o WhatsApp ainda está sincronizando chaves: espera um pouco.
    const desde = Date.now() - this.conectadoEm;
    if (desde < 8000) await espera(8000 - desde);

    const digitos = String(numero || '').replace(/\D/g, '');
    const jid = digitos ? `${digitos}@s.whatsapp.net` : jidNormalizedUser(sock.user.id);
    const msg = await sock.sendMessage(jid, { sticker: webp, sound: ogg, isAnimated: true });
    this.enviadas.set(msg.key.id, msg.message);
    if (this.enviadas.size > 200) this.enviadas.delete(this.enviadas.keys().next().value);
    return { id: msg.key.id, para: jid.split('@')[0] };
  }
}
