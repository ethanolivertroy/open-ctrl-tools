import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import type { DocumentStore, StoredDocument } from '../services';

function assertSafeObjectKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed || trimmed.includes('\0') || trimmed.startsWith('/') || trimmed.startsWith('\\')) {
    throw new Error('Invalid storage object key');
  }
  const segments = trimmed.split('/');
  for (const segment of segments) {
    if (!segment || segment === '.' || segment === '..' || segment.includes('\\')) {
      throw new Error('Invalid storage object key');
    }
  }
  return segments.join('/');
}

/**
 * Local filesystem DocumentStore backed by a persistent directory or Docker volume.
 * Stores object bytes at `<baseDir>/<key>` and content type metadata in `<baseDir>/<key>.meta.json`.
 */
export class FilesystemDocumentStore implements DocumentStore {
  private readonly root: string;

  constructor(baseDir: string) {
    this.root = resolve(baseDir);
  }

  private resolveKeyPath(key: string): { dataPath: string; metaPath: string } {
    const safeKey = assertSafeObjectKey(key);
    const dataPath = resolve(this.root, safeKey);
    const rel = relative(this.root, dataPath);
    if (!rel || rel.startsWith('..') || isAbsolute(rel)) {
      throw new Error('Storage key escapes root directory');
    }
    return { dataPath, metaPath: `${dataPath}.meta.json` };
  }

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const { dataPath, metaPath } = this.resolveKeyPath(key);
    await mkdir(dirname(dataPath), { recursive: true });
    const suffix = `.tmp-${randomUUID()}`;
    await writeFile(`${dataPath}${suffix}`, bytes);
    await rename(`${dataPath}${suffix}`, dataPath);
    const meta = JSON.stringify({ contentType, uploadedBy: 'trust-me-bro-center' });
    await writeFile(`${metaPath}${suffix}`, meta, 'utf8');
    await rename(`${metaPath}${suffix}`, metaPath);
  }

  async get(key: string): Promise<StoredDocument | null> {
    const { dataPath, metaPath } = this.resolveKeyPath(key);
    try {
      const bytes = new Uint8Array(await readFile(dataPath));
      let contentType = 'application/octet-stream';
      try {
        const meta = JSON.parse(await readFile(metaPath, 'utf8')) as { contentType?: string };
        if (typeof meta.contentType === 'string' && meta.contentType) {
          contentType = meta.contentType;
        }
      } catch {
        // Metadata sidecar is optional; fall back to octet-stream.
      }
      return { bytes, contentType };
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') return null;
      throw error;
    }
  }

  async delete(key: string): Promise<void> {
    const { dataPath, metaPath } = this.resolveKeyPath(key);
    for (const target of [dataPath, metaPath]) {
      try {
        await unlink(target);
      } catch (error) {
        if ((error as NodeJS.ErrnoException)?.code !== 'ENOENT') throw error;
      }
    }
  }
}

export interface S3Config {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken?: string;
  /** Optional custom endpoint for MinIO, Ceph RGW, Cloudflare R2 S3 API, etc. */
  endpoint?: string;
  /** Use path-style URLs (`endpoint/bucket/key`). Defaults to true when `endpoint` is set. */
  forcePathStyle?: boolean;
  /** Optional key prefix inside the bucket (e.g. `trust-center/`). */
  prefix?: string;
}

function sha256Hex(data: Uint8Array | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function encodeRfc3986(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

function encodeS3Path(path: string): string {
  return path.split('/').map((segment) => encodeRfc3986(segment)).join('/');
}

function formatAmzDate(date: Date): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return { amzDate: iso, dateStamp: iso.slice(0, 8) };
}

/**
 * Zero-dependency S3-compatible DocumentStore using AWS Signature Version 4.
 * Works with AWS S3, MinIO, Ceph RGW, Cloudflare R2 (S3 API), and GCS S3 interop.
 */
export class S3DocumentStore implements DocumentStore {
  private readonly forcePathStyle: boolean;
  private readonly prefix: string;

  constructor(
    private readonly config: S3Config,
    private readonly fetcher: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date()
  ) {
    this.forcePathStyle = config.forcePathStyle ?? Boolean(config.endpoint);
    this.prefix = (config.prefix ?? '').replace(/^\/+|\/+$/g, '');
  }

  private buildUrl(key: string): URL {
    const safeKey = assertSafeObjectKey(key);
    const fullKey = this.prefix ? `${this.prefix}/${safeKey}` : safeKey;
    const encodedKey = encodeS3Path(fullKey);

    if (this.config.endpoint) {
      const base = new URL(this.config.endpoint);
      const basePath = base.pathname.replace(/\/+$/, '');
      if (this.forcePathStyle) {
        base.pathname = `${basePath}/${encodeRfc3986(this.config.bucket)}/${encodedKey}`;
      } else {
        base.hostname = `${this.config.bucket}.${base.hostname}`;
        base.pathname = `${basePath}/${encodedKey}`;
      }
      return base;
    }

    if (this.forcePathStyle) {
      return new URL(`https://s3.${this.config.region}.amazonaws.com/${encodeRfc3986(this.config.bucket)}/${encodedKey}`);
    }
    return new URL(`https://${this.config.bucket}.s3.${this.config.region}.amazonaws.com/${encodedKey}`);
  }

  private signRequest(method: 'GET' | 'PUT' | 'DELETE', url: URL, payload: Uint8Array, extraHeaders: Record<string, string> = {}): Record<string, string> {
    const { amzDate, dateStamp } = formatAmzDate(this.now());
    const payloadHash = sha256Hex(payload);

    const headers: Record<string, string> = {
      host: url.host,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate
    };
    if (this.config.sessionToken) {
      headers['x-amz-security-token'] = this.config.sessionToken;
    }
    for (const [k, v] of Object.entries(extraHeaders)) {
      headers[k.toLowerCase()] = v.trim();
    }

    const sortedKeys = Object.keys(headers).sort();
    const canonicalHeaders = sortedKeys.map((k) => `${k}:${headers[k]}\n`).join('');
    const signedHeaders = sortedKeys.join(';');

    const canonicalQuery = Array.from(url.searchParams.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
      .join('&');

    const canonicalRequest = [
      method,
      url.pathname || '/',
      canonicalQuery,
      canonicalHeaders,
      signedHeaders,
      payloadHash
    ].join('\n');

    const credentialScope = `${dateStamp}/${this.config.region}/s3/aws4_request`;
    const stringToSign = [
      'AWS4-HMAC-SHA256',
      amzDate,
      credentialScope,
      sha256Hex(canonicalRequest)
    ].join('\n');

    const kDate = hmacSha256(`AWS4${this.config.secretAccessKey}`, dateStamp);
    const kRegion = hmacSha256(kDate, this.config.region);
    const kService = hmacSha256(kRegion, 's3');
    const kSigning = hmacSha256(kService, 'aws4_request');
    const signature = createHmac('sha256', kSigning).update(stringToSign).digest('hex');

    const { host: _host, ...outboundHeaders } = headers;
    return {
      ...outboundHeaders,
      authorization: `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`
    };
  }

  async put(key: string, bytes: Uint8Array, contentType: string): Promise<void> {
    const url = this.buildUrl(key);
    const headers = this.signRequest('PUT', url, bytes, {
      'content-type': contentType,
      'x-amz-meta-uploaded-by': 'trust-me-bro-center'
    });
    const response = await this.fetcher(url, {
      method: 'PUT',
      headers,
      body: bytes as BodyInit
    });
    if (!response.ok) {
      throw new Error(`S3 PUT failed (${response.status})`);
    }
  }

  async get(key: string): Promise<StoredDocument | null> {
    const url = this.buildUrl(key);
    const headers = this.signRequest('GET', url, new Uint8Array(0));
    const response = await this.fetcher(url, { method: 'GET', headers });
    if (response.status === 404) return null;
    if (!response.ok) {
      throw new Error(`S3 GET failed (${response.status})`);
    }
    return {
      bytes: new Uint8Array(await response.arrayBuffer()),
      contentType: response.headers.get('content-type') ?? 'application/octet-stream'
    };
  }

  async delete(key: string): Promise<void> {
    const url = this.buildUrl(key);
    const headers = this.signRequest('DELETE', url, new Uint8Array(0));
    const response = await this.fetcher(url, { method: 'DELETE', headers });
    if (response.status === 404 || response.status === 204 || response.ok) return;
    throw new Error(`S3 DELETE failed (${response.status})`);
  }
}
