import { randomUUID } from 'node:crypto';
import net from 'node:net';
import tls from 'node:tls';
import { parseFromAddress, type EmailSender, type OutgoingEmail } from '../email';

export interface SmtpConfig {
  host: string;
  port: number;
  from: string;
  /** Use implicit TLS on connect (typically port 465). */
  secure?: boolean;
  /** STARTTLS behavior for plain connections: 'auto' (default), 'required', or 'disabled'. */
  starttls?: 'auto' | 'required' | 'disabled';
  user?: string;
  pass?: string;
  /** Hostname sent in EHLO. Defaults to 'localhost'. */
  ehloHost?: string;
  /** Set false only for self-signed internal relays. Defaults to true. */
  rejectUnauthorized?: boolean;
  /** Per-operation timeout in ms. Defaults to 15000. */
  timeoutMs?: number;
}

interface SmtpResponse {
  code: number;
  lines: string[];
}

function stripHeaderControls(value: string): string {
  return value.replace(/[\r\n\0]+/g, ' ').trim();
}

function extractEnvelopeAddress(address: string): string {
  const parsed = parseFromAddress(address);
  const raw = typeof parsed === 'string' ? parsed : parsed.email;
  const cleaned = stripHeaderControls(raw);
  if (!cleaned || cleaned.includes('<') || cleaned.includes('>') || /\s/.test(cleaned)) {
    throw new Error('Invalid email address for SMTP envelope');
  }
  return cleaned;
}

function encodeHeaderValue(value: string): string {
  const cleaned = stripHeaderControls(value);
  if (/^[\x20-\x7E]*$/.test(cleaned)) return cleaned;
  return `=?UTF-8?B?${Buffer.from(cleaned, 'utf8').toString('base64')}?=`;
}

function formatFromHeader(from: string): string {
  const parsed = parseFromAddress(from);
  if (typeof parsed === 'string') return `<${extractEnvelopeAddress(parsed)}>`;
  const email = extractEnvelopeAddress(parsed.email);
  const name = encodeHeaderValue(parsed.name).replace(/"/g, '\\"');
  return `"${name}" <${email}>`;
}

function wrapBase64(text: string): string {
  const normalized = text.replace(/\r?\n/g, '\r\n');
  const encoded = Buffer.from(normalized, 'utf8').toString('base64');
  const lines: string[] = [];
  for (let i = 0; i < encoded.length; i += 76) {
    lines.push(encoded.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

function buildMimeMessage(from: string, email: OutgoingEmail, messageDomain: string): string {
  const toAddress = extractEnvelopeAddress(email.to);
  const headers: string[] = [
    `From: ${formatFromHeader(from)}`,
    `To: <${toAddress}>`,
    `Subject: ${encodeHeaderValue(email.subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomUUID()}@${stripHeaderControls(messageDomain) || 'localhost'}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64'
  ];

  const reserved = new Set(['from', 'to', 'subject', 'date', 'message-id', 'mime-version', 'content-type', 'content-transfer-encoding', 'bcc']);
  for (const [name, value] of Object.entries(email.headers ?? {})) {
    const cleanName = stripHeaderControls(name);
    if (!/^[A-Za-z0-9-]+$/.test(cleanName) || reserved.has(cleanName.toLowerCase())) continue;
    headers.push(`${cleanName}: ${stripHeaderControls(value)}`);
  }

  return `${headers.join('\r\n')}\r\n\r\n${wrapBase64(email.bodyText)}\r\n`;
}

class SmtpConnection {
  private buffer = '';
  private socket: net.Socket | tls.TLSSocket;
  private pending: {
    resolve: (response: SmtpResponse) => void;
    reject: (error: Error) => void;
    timer: NodeJS.Timeout;
  } | null = null;
  private closedError: Error | null = null;
  private readonly lines: string[] = [];

  constructor(socket: net.Socket | tls.TLSSocket, private readonly timeoutMs: number) {
    this.socket = socket;
    this.attachListeners(socket);
  }

  private attachListeners(socket: net.Socket | tls.TLSSocket): void {
    socket.on('data', this.onData);
    socket.on('error', this.onError);
    socket.on('close', this.onClose);
  }

  private detachListeners(socket: net.Socket | tls.TLSSocket): void {
    socket.off('data', this.onData);
    socket.off('error', this.onError);
    socket.off('close', this.onClose);
  }

  private onData = (chunk: Buffer): void => {
    this.buffer += chunk.toString('utf8');
    let newlineIndex = this.buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = this.buffer.slice(0, newlineIndex).replace(/\r$/, '');
      this.buffer = this.buffer.slice(newlineIndex + 1);
      newlineIndex = this.buffer.indexOf('\n');
      this.lines.push(line);
      if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
        const code = Number(line.slice(0, 3));
        const completed = this.lines.splice(0, this.lines.length);
        if (this.pending) {
          const { resolve, timer } = this.pending;
          this.pending = null;
          clearTimeout(timer);
          resolve({ code, lines: completed });
        }
      }
    }
  };

  private onError = (error: Error): void => {
    this.closedError = error;
    if (this.pending) {
      const { reject, timer } = this.pending;
      this.pending = null;
      clearTimeout(timer);
      reject(error);
    }
  };

  private onClose = (): void => {
    if (!this.closedError) {
      this.closedError = new Error('SMTP connection closed unexpectedly');
    }
    if (this.pending) {
      const { reject, timer } = this.pending;
      this.pending = null;
      clearTimeout(timer);
      reject(this.closedError);
    }
  };

  readResponse(): Promise<SmtpResponse> {
    if (this.closedError) return Promise.reject(this.closedError);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = null;
        reject(new Error(`SMTP command timed out after ${this.timeoutMs}ms`));
      }, this.timeoutMs);
      this.pending = { resolve, reject, timer };
    });
  }

  async command(line: string, expectedCodes: number[]): Promise<SmtpResponse> {
    const responsePromise = this.readResponse();
    this.socket.write(`${line}\r\n`);
    const response = await responsePromise;
    if (!expectedCodes.includes(response.code)) {
      throw new Error(`SMTP error (${response.code}): ${response.lines.join(' | ')}`);
    }
    return response;
  }

  async sendData(payload: string): Promise<SmtpResponse> {
    // Dot-stuff lines starting with '.' per RFC 5321 section 4.5.2.
    const stuffed = payload.replace(/(^|\r\n)\./g, '$1..');
    const responsePromise = this.readResponse();
    this.socket.write(`${stuffed}\r\n.\r\n`);
    const response = await responsePromise;
    if (response.code !== 250) {
      throw new Error(`SMTP DATA rejected (${response.code}): ${response.lines.join(' | ')}`);
    }
    return response;
  }

  async upgradeToTls(host: string, rejectUnauthorized: boolean): Promise<void> {
    const plain = this.socket;
    this.detachListeners(plain);
    const secureSocket = await new Promise<tls.TLSSocket>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('SMTP STARTTLS handshake timed out')), this.timeoutMs);
      const upgraded = tls.connect(
        {
          socket: plain,
          servername: host,
          rejectUnauthorized
        },
        () => {
          clearTimeout(timer);
          resolve(upgraded);
        }
      );
      upgraded.once('error', (error) => {
        clearTimeout(timer);
        reject(error);
      });
    });
    this.socket = secureSocket;
    this.buffer = '';
    this.lines.length = 0;
    this.attachListeners(secureSocket);
  }

  close(): void {
    this.detachListeners(this.socket);
    this.socket.destroy();
  }
}

function connectSocket(config: SmtpConfig, timeoutMs: number): Promise<net.Socket | tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.destroy();
      reject(new Error(`SMTP connection timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    const onConnect = () => {
      clearTimeout(timer);
      resolve(socket);
    };

    const socket = config.secure
      ? tls.connect({
          host: config.host,
          port: config.port,
          servername: config.host,
          rejectUnauthorized: config.rejectUnauthorized ?? true
        }, onConnect)
      : net.connect({ host: config.host, port: config.port }, onConnect);

    socket.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

/**
 * Zero-dependency RFC 5321/5322 SMTP sender for self-hosted deployments.
 * Supports plain SMTP (e.g. Mailpit), implicit TLS (port 465), STARTTLS (port 587),
 * and AUTH PLAIN / AUTH LOGIN.
 */
export class SmtpEmailSender implements EmailSender {
  private readonly timeoutMs: number;
  private readonly ehloHost: string;
  private readonly starttls: 'auto' | 'required' | 'disabled';
  private readonly rejectUnauthorized: boolean;

  constructor(private readonly config: SmtpConfig) {
    this.timeoutMs = config.timeoutMs ?? 15_000;
    this.ehloHost = stripHeaderControls(config.ehloHost ?? 'localhost') || 'localhost';
    this.starttls = config.starttls ?? 'auto';
    this.rejectUnauthorized = config.rejectUnauthorized ?? true;
  }

  async send(email: OutgoingEmail): Promise<void> {
    const mailFrom = extractEnvelopeAddress(this.config.from);
    const rcptTo = extractEnvelopeAddress(email.to);
    const messageDomain = mailFrom.split('@')[1] ?? this.ehloHost;
    const rawMessage = buildMimeMessage(this.config.from, email, messageDomain);

    const socket = await connectSocket(this.config, this.timeoutMs);
    const conn = new SmtpConnection(socket, this.timeoutMs);

    try {
      const greeting = await conn.readResponse();
      if (greeting.code !== 220) {
        throw new Error(`SMTP greeting rejected (${greeting.code}): ${greeting.lines.join(' | ')}`);
      }

      let ehlo = await conn.command(`EHLO ${this.ehloHost}`, [250]);
      const supportsStartTls = () => ehlo.lines.some((line) => /\bSTARTTLS\b/i.test(line));

      if (!this.config.secure && this.starttls !== 'disabled') {
        if (supportsStartTls()) {
          await conn.command('STARTTLS', [220]);
          await conn.upgradeToTls(this.config.host, this.rejectUnauthorized);
          ehlo = await conn.command(`EHLO ${this.ehloHost}`, [250]);
        } else if (this.starttls === 'required') {
          throw new Error('SMTP server does not advertise STARTTLS');
        }
      }

      if (this.config.user !== undefined && this.config.user !== '') {
        const pass = this.config.pass ?? '';
        const authLine = ehlo.lines.find((line) => /\bAUTH\b/i.test(line)) ?? '';
        if (/\bPLAIN\b/i.test(authLine) || !/\bLOGIN\b/i.test(authLine)) {
          const token = Buffer.from(`\u0000${this.config.user}\u0000${pass}`, 'utf8').toString('base64');
          await conn.command(`AUTH PLAIN ${token}`, [235]);
        } else {
          await conn.command('AUTH LOGIN', [334]);
          await conn.command(Buffer.from(this.config.user, 'utf8').toString('base64'), [334]);
          await conn.command(Buffer.from(pass, 'utf8').toString('base64'), [235]);
        }
      }

      await conn.command(`MAIL FROM:<${mailFrom}>`, [250]);
      await conn.command(`RCPT TO:<${rcptTo}>`, [250, 251]);
      await conn.command('DATA', [354]);
      await conn.sendData(rawMessage);
      try {
        await conn.command('QUIT', [221]);
      } catch {
        // Ignore QUIT errors once DATA has been accepted.
      }
    } finally {
      conn.close();
    }
  }
}
