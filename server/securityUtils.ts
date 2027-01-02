import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import path from 'path';

export const SESSION_COOKIE_NAME = 'daybook_session';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 14; // 14 days

export const ALLOWED_PROXY_IMAGE_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
]);

/**
 * Escapes HTML special characters before interpolating user input into HTML templates (e.g., emails).
 */
export function escapeHtml(input: string): string {
  if (!input || typeof input !== 'string') return '';
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Cryptographically strong 6-digit verification code generator.
 */
export function generateSixDigitCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

/**
 * Hashes a password with a per-user random salt using Node's crypto.scryptSync.
 */
export function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Legacy static-salt SHA-256 hash retained strictly for migrating existing accounts on sign-in.
 */
export function legacySha256PasswordHash(password: string): string {
  return crypto.createHash('sha256').update(`daybook_salt_${password}`).digest('hex');
}

/**
 * Verifies a password against either modern scrypt hashes or legacy SHA-256 hashes
 * using constant-time buffer comparisons.
 */
export function verifyPasswordHash(
  password: string,
  storedHash: string,
): { valid: boolean; needsRehash: boolean } {
  if (!password || !storedHash || typeof storedHash !== 'string') {
    return { valid: false, needsRehash: false };
  }

  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 3) return { valid: false, needsRehash: false };
    const [, salt, expectedHex] = parts;
    try {
      const derived = crypto.scryptSync(password, salt, 64);
      const expected = Buffer.from(expectedHex, 'hex');
      if (derived.length !== expected.length) {
        return { valid: false, needsRehash: false };
      }
      return {
        valid: crypto.timingSafeEqual(derived, expected),
        needsRehash: false,
      };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  // Legacy SHA-256 format (64 hex chars)
  if (/^[a-f0-9]{64}$/i.test(storedHash)) {
    const candidate = Buffer.from(legacySha256PasswordHash(password), 'hex');
    const expected = Buffer.from(storedHash, 'hex');
    if (candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected)) {
      return { valid: true, needsRehash: true };
    }
  }

  return { valid: false, needsRehash: false };
}

/**
 * Loads or generates a persistent high-entropy secret for HMAC-signed session cookies.
 */
export function getOrCreateSessionSecret(baseDir: string): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 24) {
    return envSecret;
  }
  const secretFile = path.join(baseDir, '.session_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    const fresh = crypto.randomBytes(48).toString('hex');
    fs.writeFileSync(secretFile, fresh, { encoding: 'utf-8', mode: 0o600 });
    return fresh;
  } catch {
    return crypto.randomBytes(48).toString('hex');
  }
}

export interface SessionTokenPayload {
  uid: string;
  email: string;
  provider: 'email' | 'google';
  iat: number;
  exp: number;
}

export function createSignedSessionToken(
  payload: { uid: string; email: string; provider: 'email' | 'google' },
  secret: string,
  ttlSec = SESSION_MAX_AGE_SEC,
): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const body: SessionTokenPayload = {
    uid: payload.uid,
    email: payload.email,
    provider: payload.provider,
    iat: nowSec,
    exp: nowSec + ttlSec,
  };
  const encodedBody = Buffer.from(JSON.stringify(body), 'utf-8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encodedBody).digest('base64url');
  return `${encodedBody}.${sig}`;
}

export function verifySignedSessionToken(
  token: string,
  secret: string,
): SessionTokenPayload | null {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const dotIdx = token.indexOf('.');
  const encodedBody = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!encodedBody || !providedSig) return null;

  const expectedSig = crypto.createHmac('sha256', secret).update(encodedBody).digest('base64url');
  const a = Buffer.from(providedSig, 'utf-8');
  const b = Buffer.from(expectedSig, 'utf-8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedBody, 'base64url').toString('utf-8'),
    ) as SessionTokenPayload;
    if (
      !parsed ||
      typeof parsed.uid !== 'string' ||
      !parsed.uid ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  for (const pair of cookieHeader.split(';')) {
    const eqIdx = pair.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = pair.slice(0, eqIdx).trim();
    const val = pair.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function buildSessionCookieHeader(token: string, isSecure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
  ];
  if (isSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(isSecure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (isSecure) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

/**
 * Cryptographic Firebase ID token verification using Google's official public X.509 certificates.
 * Does not require Firebase Admin IAM credentials.
 */
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
let cachedCerts: { certs: Record<string, string>; expiresAtMs: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (cachedCerts && Date.now() < cachedCerts.expiresAtMs) {
    return cachedCerts.certs;
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(FIREBASE_CERTS_URL, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Unable to fetch Firebase public certs (${res.status})`);
    }
    const certs = (await res.json()) as Record<string, string>;
    const cacheControl = res.headers.get('cache-control') || '';
    const maxAgeMatch = /max-age=(\d+)/i.exec(cacheControl);
    const maxAgeSec = maxAgeMatch ? Math.max(60, Math.min(86400, Number(maxAgeMatch[1]))) : 3600;
    cachedCerts = { certs, expiresAtMs: Date.now() + maxAgeSec * 1000 };
    return certs;
  } finally {
    clearTimeout(timeout);
  }
}

export interface VerifiedSupabaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
  provider: 'google' | 'email';
}

/**
 * Verifies a Supabase Auth JWT access token directly against Supabase Auth (/auth/v1/user).
 * Works cleanly on Vercel serverless functions and local Node servers with zero static secrets.
 */
export async function verifySupabaseAccessToken(
  accessToken: string,
  supabaseUrl: string,
  supabaseAnonOrServiceKey: string,
): Promise<VerifiedSupabaseIdentity | null> {
  if (!accessToken || !supabaseUrl || !supabaseAnonOrServiceKey) return null;
  const cleanUrl = supabaseUrl.replace(/\/+$/, '');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${cleanUrl}/auth/v1/user`, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: supabaseAnonOrServiceKey,
      },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as {
      id?: string;
      email?: string;
      email_confirmed_at?: string | null;
      confirmed_at?: string | null;
      app_metadata?: { provider?: string; providers?: string[] };
      user_metadata?: { full_name?: string; name?: string; display_name?: string };
    };
    if (!user?.id || typeof user.id !== 'string' || user.id.length > 128) return null;
    const providers = Array.isArray(user.app_metadata?.providers)
      ? user.app_metadata.providers
      : [];
    const isGoogle =
      user.app_metadata?.provider === 'google' || providers.includes('google');
    const emailVerified = Boolean(user.email_confirmed_at || user.confirmed_at || isGoogle);
    if (!emailVerified) return null;

    return {
      uid: user.id,
      email: (user.email || '').toLowerCase(),
      emailVerified: true,
      displayName:
        user.user_metadata?.full_name ||
        user.user_metadata?.name ||
        user.user_metadata?.display_name,
      provider: isGoogle ? 'google' : 'email',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export interface VerifiedFirebaseIdentity {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName?: string;
}

export async function verifyFirebaseIdToken(
  idToken: string,
  expectedProjectId: string,
): Promise<VerifiedFirebaseIdentity | null> {
  if (!idToken || typeof idToken !== 'string' || !expectedProjectId) return null;
  const segments = idToken.split('.');
  if (segments.length !== 3) return null;

  try {
    const [headerB64, payloadB64, signatureB64] = segments;
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf-8')) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const certs = await getFirebasePublicCerts();
    const cert = certs[header.kid];
    if (!cert) return null;

    const verifier = crypto.createVerify('RSA-SHA256');
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signature = Buffer.from(signatureB64, 'base64url');
    if (!verifier.verify(cert, signature)) return null;

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf-8')) as {
      aud?: string;
      iss?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
      name?: string;
      firebase?: { sign_in_provider?: string };
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.aud !== expectedProjectId) return null;
    if (payload.iss !== `https://securetoken.google.com/${expectedProjectId}`) return null;
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) return null;

    const isGoogleProvider = payload.firebase?.sign_in_provider === 'google.com';
    const isVerified = Boolean(payload.email_verified) || isGoogleProvider;
    if (!isVerified) return null;

    return {
      uid: payload.sub,
      email: (payload.email || '').toLowerCase(),
      emailVerified: true,
      displayName: payload.name,
    };
  } catch {
    return null;
  }
}

/**
 * Comprehensive private/loopback/link-local/multicast/reserved IP blocker for SSRF defense.
 */
export function isPrivateOrBlockedIp(ip: string): boolean {
  if (!ip || typeof ip !== 'string') return true;
  const trimmed = ip.trim().toLowerCase();

  // Strip dotted IPv4-mapped IPv6 prefix ::ffff:a.b.c.d
  const dottedMapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(trimmed);
  if (dottedMapped) {
    return isPrivateOrBlockedIp(dottedMapped[1]);
  }

  // Convert hex IPv4-mapped IPv6 (e.g. ::ffff:7f00:1 or ::ffff:a9fe:a9fe)
  const hexMapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(trimmed);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    const ipv4 = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;
    return isPrivateOrBlockedIp(ipv4);
  }

  if (net.isIPv4(trimmed)) {
    const [a, b, c] = trimmed.split('.').map(Number);
    if (a === 0 || a === 10 || a === 127) return true; // Unspecified, RFC1918, Loopback
    if (a === 100 && b >= 64 && b <= 127) return true; // Carrier-grade NAT (RFC6598)
    if (a === 169 && b === 254) return true; // Link-local / Cloud Metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 0 && c === 0) return true; // IETF protocol assignments
    if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
    if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
    if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
    if (a >= 224) return true; // Multicast & Reserved / Broadcast
    return false;
  }

  if (net.isIPv6(trimmed)) {
    if (
      trimmed === '::' ||
      trimmed === '::1' ||
      trimmed.startsWith('::ffff:') ||
      trimmed.startsWith('fe80:') ||
      trimmed.startsWith('fe9') ||
      trimmed.startsWith('fea') ||
      trimmed.startsWith('feb') ||
      trimmed.startsWith('fec0:') ||
      trimmed.startsWith('fc') ||
      trimmed.startsWith('fd') ||
      trimmed.startsWith('ff') ||
      trimmed.startsWith('64:ff9b:')
    ) {
      return true;
    }
    return false;
  }

  return true;
}

/**
 * Atomic JSON file write (write temp file then rename) to avoid partial/corrupt writes.
 */
export function writeJsonAtomic(filePath: string, data: unknown): void {
  const tempPath = `${filePath}.${process.pid}.${Date.now()}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(tempPath, JSON.stringify(data), 'utf-8');
    fs.renameSync(tempPath, filePath);
  } catch {
    try {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    } catch {
      // ignore cleanup error
    }
  }
}

/**
 * Simple in-memory fixed-window rate limiter keyed by IP + bucket.
 */
export function createRateLimiter(options: { windowMs: number; maxRequests: number }) {
  const buckets = new Map<string, { count: number; resetAt: number }>();

  return (key: string): { allowed: boolean; retryAfterSec: number } => {
    const now = Date.now();
    // Opportunistic pruning when map grows
    if (buckets.size > 1000) {
      for (const [k, v] of buckets.entries()) {
        if (now >= v.resetAt) buckets.delete(k);
      }
    }

    const current = buckets.get(key);
    if (!current || now >= current.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      return { allowed: true, retryAfterSec: 0 };
    }
    if (current.count >= options.maxRequests) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
      };
    }
    current.count += 1;
    return { allowed: true, retryAfterSec: 0 };
  };
}

const VALID_LOAN_ID_PATTERN = /^[a-zA-Z0-9_-]{4,64}$/;

/**
 * Validates that a loan identifier uses a safe URL-friendly character set and length.
 */
export function isValidLoanId(loanId: unknown): loanId is string {
  return typeof loanId === 'string' && VALID_LOAN_ID_PATTERN.test(loanId);
}

/**
 * Strips internal lender account identifiers and private fields from a shared loan payload
 * before sending it to a borrower.
 */
export function sanitizeSharedLoanDeliveryPayload<
  L extends Record<string, unknown>,
  N extends Record<string, unknown>,
  P extends Record<string, unknown>,
>(record: {
  loan: L;
  notebook: N;
  pages: P[];
  updatedAt: number;
}): {
  loan: L;
  notebook: N;
  pages: P[];
  updatedAt: number;
} {
  const cleanNotebook = { ...record.notebook } as Record<string, unknown>;
  cleanNotebook.ownerId = 'shared-lender';
  delete cleanNotebook.likedBy;
  delete cleanNotebook.ownerUid;

  const cleanPages = (Array.isArray(record.pages) ? record.pages : []).map((page) => {
    const cleanPage = { ...page } as Record<string, unknown>;
    cleanPage.ownerId = 'shared-lender';
    delete cleanPage.ownerUid;
    return cleanPage as P;
  });

  return {
    loan: { ...record.loan },
    notebook: cleanNotebook as N,
    pages: cleanPages,
    updatedAt: record.updatedAt,
  };
}

const VALID_NOTEBOOK_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const SAFE_RASTER_DATA_URL_PATTERN =
  /^data:image\/(?:png|jpeg|jpg|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i;

/**
 * Validates that a notebook identifier uses a safe character set and bounded length.
 */
export function isValidNotebookId(notebookId: unknown): notebookId is string {
  return typeof notebookId === 'string' && VALID_NOTEBOOK_ID_PATTERN.test(notebookId);
}

/**
 * Validates that an image URL uses only http(s) or a raster base64 data URI (blocking javascript:, vbscript:, data:text/html, data:image/svg+xml).
 */
export function isSafeImageUrl(rawUrl: unknown): rawUrl is string {
  if (typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('data:')) {
    return SAFE_RASTER_DATA_URL_PATTERN.test(trimmed);
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Returns a trimmed, safe image URL bounded by maxLen, or an empty string if disallowed.
 */
export function sanitizeImageUrl(rawUrl: unknown, maxLen = 600_000): string {
  if (typeof rawUrl !== 'string') return '';
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > maxLen) return '';
  return isSafeImageUrl(trimmed) ? trimmed : '';
}

const ALLOWED_COVER_ELEMENT_KINDS = new Set(['text', 'photo', 'sticker', 'backdrop']);
const ALLOWED_COVER_STICKER_IDS = new Set([
  'wax-seal',
  'botanical-sprig',
  'celestial-moon',
  'vintage-postmark',
  'ex-libris',
  'brass-compass',
]);
const ALLOWED_COVER_BLEND_MODES = new Set(['normal', 'multiply', 'soft-light']);

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * Sanitizes notebook cover_elements JSONB array while preserving backward compatibility
 * for existing text/photo/sticker elements and supporting full-bleed backdrop covers.
 */
export function sanitizeCoverElements(rawElements: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(rawElements)) return [];
  const result: Array<Record<string, unknown>> = [];
  for (const item of rawElements.slice(0, 30)) {
    if (!item || typeof item !== 'object') continue;
    const el = item as Record<string, unknown>;
    const kind = typeof el.kind === 'string' && ALLOWED_COVER_ELEMENT_KINDS.has(el.kind) ? el.kind : '';
    if (!kind) continue;

    const clean: Record<string, unknown> = {
      id: String(el.id || `el-${result.length}`).slice(0, 96),
      kind,
      x: Number(clampNum(el.x, 0, 100, 50).toFixed(2)),
      y: Number(clampNum(el.y, 0, 100, 50).toFixed(2)),
      width: Number(clampNum(el.width, 10, 100, kind === 'backdrop' ? 100 : 48).toFixed(2)),
      rotation: Number(clampNum(el.rotation, -45, 45, 0).toFixed(1)),
    };

    if (typeof el.text === 'string') {
      clean.text = el.text.slice(0, 200);
    }
    if (typeof el.fontFamily === 'string') {
      clean.fontFamily = el.fontFamily.replace(/[<>\\{}();]/g, '').slice(0, 64);
    }
    if (el.fontSize !== undefined) {
      clean.fontSize = clampNum(el.fontSize, 8, 64, 16);
    }
    if (typeof el.color === 'string') {
      clean.color = el.color.replace(/[<>\\{}();]/g, '').slice(0, 32);
    }
    if (el.dataUrl !== undefined) {
      const safeUrl = sanitizeImageUrl(el.dataUrl, kind === 'backdrop' ? 800_000 : 600_000);
      if (safeUrl) {
        clean.dataUrl = safeUrl;
      } else if (kind === 'photo' || kind === 'backdrop') {
        continue;
      }
    }
    if (typeof el.stickerId === 'string' && ALLOWED_COVER_STICKER_IDS.has(el.stickerId)) {
      clean.stickerId = el.stickerId;
    }

    if (kind === 'backdrop') {
      clean.objectFit = el.objectFit === 'contain' ? 'contain' : 'cover';
      clean.positionX = Number(clampNum(el.positionX, 0, 100, 50).toFixed(1));
      clean.positionY = Number(clampNum(el.positionY, 0, 100, 50).toFixed(1));
      clean.scale = Number(clampNum(el.scale, 1, 2.5, 1).toFixed(2));
      clean.opacity = Number(clampNum(el.opacity, 0.2, 1, 1).toFixed(2));
      if (typeof el.blendMode === 'string' && ALLOWED_COVER_BLEND_MODES.has(el.blendMode)) {
        clean.blendMode = el.blendMode;
      } else {
        clean.blendMode = 'normal';
      }
      if (typeof el.prompt === 'string') {
        clean.prompt = el.prompt.slice(0, 280);
      }
    }

    result.push(clean);
  }
  return result;
}

/**
 * Checks whether an HTTP Origin header matches the expected Host header for CSRF protection.
 * Allows requests with no Origin header (e.g. server-to-server or same-origin non-fetch).
 */
export function isSameOriginRequest(originHeader: string | undefined, hostHeader: string | undefined): boolean {
  if (!originHeader || !originHeader.trim()) return true;
  if (!hostHeader || !hostHeader.trim()) return false;
  try {
    const originUrl = new URL(originHeader.trim());
    if (originUrl.protocol !== 'http:' && originUrl.protocol !== 'https:') {
      return false;
    }
    const cleanHost = hostHeader.split(',')[0].trim().toLowerCase();
    return originUrl.host.toLowerCase() === cleanHost;
  } catch {
    return false;
  }
}
