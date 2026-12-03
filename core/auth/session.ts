export const SESSION_COOKIE = 'pm_session';
const MAX_AGE_SECONDS = 8 * 60 * 60;

export interface SessionPayload {
  /** user id */
  uid: string;
  /** tenant id — the ONLY source of tenant_id for writes */
  tid: string;
  role: string;
  email: string;
  /** unix seconds */
  exp: number;
}

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64url(s: string): Uint8Array {
  const pad = s.length % 4 ? '='.repeat(4 - (s.length % 4)) : '';
  const raw = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 16) throw new Error('SESSION_SECRET is missing or too short (need 16+ chars)');
  return s;
}

async function hmacKey(): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

export async function createSessionToken(payload: SessionPayload): Promise<string> {
  const body = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(), new TextEncoder().encode(body));
  return `${body}.${b64url(new Uint8Array(sig))}`;
}

export async function readSessionToken(token: string | undefined): Promise<SessionPayload | null> {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify(
      'HMAC',
      await hmacKey(),
      unb64url(sig) as unknown as BufferSource,
      new TextEncoder().encode(body),
    );
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(unb64url(body))) as SessionPayload;
    if (!payload?.uid || !payload?.tid) return null;
    if (typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function sessionCookie(token: string, secure = true): string {
  const s = secure ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; Path=/; HttpOnly${s}; SameSite=Lax; Max-Age=${MAX_AGE_SECONDS}`;
}

export function clearedCookie(secure = true): string {
  const s = secure ? '; Secure' : '';
  return `${SESSION_COOKIE}=; Path=/; HttpOnly${s}; SameSite=Lax; Max-Age=0`;
}

export function newSessionExpiry(): number {
  return Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS;
}
