// api/_lib/auth.ts
import crypto from 'node:crypto';
import { ensureEnvLoaded } from './env.js';
import { getSupabaseClient, isServiceRoleConfigured } from './supabase.js';

ensureEnvLoaded();

const SESSION_COOKIE_NAME = 'vc_session';
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 30; // 30 days

const MAX_FAILED_ATTEMPTS = 5;
const LOCK_MS = 60 * 1000; // lock for 60s after 5 failed attempts
const ATTEMPT_WINDOW_MS = 15 * 60 * 1000; // failures older than this are forgotten

const DEV_SESSION_SECRET = 'default-dev-vinyl-coop-session-secret-key-32b';
const DEV_APP_PASSWORD = 'vinylcoop';

export class ServerMisconfiguredError extends Error {}

function isProduction(): boolean {
  return process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
}

/**
 * Secrets have dev-only fallbacks. In production a missing secret is a hard
 * error: a well-known default would let anyone forge sessions or log in.
 */
function getSecret(): string {
  const secret = process.env.SESSION_SECRET?.trim();
  if (secret) return secret;
  if (isProduction()) {
    throw new ServerMisconfiguredError('SESSION_SECRET no está configurado.');
  }
  return DEV_SESSION_SECRET;
}

export function getAppPassword(): string {
  const password = process.env.APP_PASSWORD?.trim();
  if (password) return password;
  if (isProduction()) {
    throw new ServerMisconfiguredError('APP_PASSWORD no está configurado.');
  }
  return DEV_APP_PASSWORD;
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// ---------------------------------------------------------------------------
// Login rate limiting
// Stored in Supabase (table login_attempts) so it holds across serverless
// instances. Falls back to process memory when the service role key is not
// available (local dev, demo mode) or the database call fails.
// ---------------------------------------------------------------------------

interface AttemptRecord {
  count: number;
  lockedUntil: number;
  updatedAt: number;
}

const memoryAttempts: Record<string, AttemptRecord> = {};

async function readAttempt(ip: string): Promise<AttemptRecord | null> {
  if (isServiceRoleConfigured()) {
    try {
      const { data, error } = await getSupabaseClient()
        .from('login_attempts')
        .select('failed_count, locked_until, updated_at')
        .eq('ip', ip)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      return {
        count: data.failed_count,
        lockedUntil: data.locked_until ? new Date(data.locked_until).getTime() : 0,
        updatedAt: new Date(data.updated_at).getTime(),
      };
    } catch (err) {
      console.error('Rate limit read failed, using memory fallback:', err);
    }
  }
  return memoryAttempts[ip] || null;
}

async function writeAttempt(ip: string, record: AttemptRecord | null): Promise<void> {
  if (record) memoryAttempts[ip] = record;
  else delete memoryAttempts[ip];

  if (!isServiceRoleConfigured()) return;
  try {
    const table = getSupabaseClient().from('login_attempts');
    const { error } = record
      ? await table.upsert({
          ip,
          failed_count: record.count,
          locked_until: record.lockedUntil ? new Date(record.lockedUntil).toISOString() : null,
          updated_at: new Date(record.updatedAt).toISOString(),
        })
      : await table.delete().eq('ip', ip);
    if (error) throw error;
  } catch (err) {
    console.error('Rate limit write failed, kept in memory only:', err);
  }
}

export async function checkRateLimit(ip: string): Promise<{ allowed: boolean; remainingSec?: number }> {
  const now = Date.now();
  const record = await readAttempt(ip);
  if (record && record.lockedUntil > now) {
    return { allowed: false, remainingSec: Math.ceil((record.lockedUntil - now) / 1000) };
  }
  return { allowed: true };
}

export async function recordLoginFailure(ip: string): Promise<void> {
  const now = Date.now();
  const previous = await readAttempt(ip);
  // Start over if the last lock already expired or the failures are stale
  const stale =
    !previous ||
    now - previous.updatedAt > ATTEMPT_WINDOW_MS ||
    (previous.lockedUntil > 0 && previous.lockedUntil <= now);

  const count = (stale ? 0 : previous!.count) + 1;
  await writeAttempt(ip, {
    count,
    lockedUntil: count >= MAX_FAILED_ATTEMPTS ? now + LOCK_MS : 0,
    updatedAt: now,
  });
}

export async function recordLoginSuccess(ip: string): Promise<void> {
  await writeAttempt(ip, null);
}

// ---------------------------------------------------------------------------
// Session tokens: "auth_<issuedAtMs>.<hmac>"
// ---------------------------------------------------------------------------

/**
 * Signs a session string with HMAC SHA-256.
 */
export function signSession(payload: string): string {
  const hmac = crypto.createHmac('sha256', getSecret()).update(payload).digest('hex');
  return `${payload}.${hmac}`;
}

export function createSessionToken(issuedAtMs: number = Date.now()): string {
  return signSession(`auth_${issuedAtMs}`);
}

/**
 * Verifies signature AND age. The cookie's Max-Age is only a hint to the
 * browser; the server must reject old tokens itself.
 */
export function verifySessionToken(token: string, nowMs: number = Date.now()): boolean {
  if (!token || !token.includes('.')) return false;
  const lastDot = token.lastIndexOf('.');
  const payload = token.substring(0, lastDot);
  const signature = token.substring(lastDot + 1);

  let expectedHmac: string;
  try {
    expectedHmac = crypto.createHmac('sha256', getSecret()).update(payload).digest('hex');
  } catch {
    return false; // misconfigured server: nobody is authenticated
  }

  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expectedHmac);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return false;
  }

  const match = /^auth_(\d+)$/.exec(payload);
  if (!match) return false;
  const issuedAt = Number(match[1]);
  const ageMs = nowMs - issuedAt;
  // Small allowance for clock skew on tokens "from the future"
  return ageMs >= -60 * 1000 && ageMs <= SESSION_MAX_AGE_SEC * 1000;
}

/**
 * Extracts and verifies session cookie from a Request or Node HTTP request.
 */
export function isRequestAuthenticated(cookieHeader: string | undefined): boolean {
  if (!cookieHeader) return false;

  const cookies = parseCookies(cookieHeader);
  const token = cookies[SESSION_COOKIE_NAME];
  if (!token) return false;

  return verifySessionToken(token);
}

export function createSessionCookie(): string {
  const signed = createSessionToken();
  const isProd = isProduction();

  const parts = [
    `${SESSION_COOKIE_NAME}=${signed}`,
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
    'HttpOnly',
    'SameSite=Lax',
  ];

  if (isProd) {
    parts.push('Secure');
  }

  return parts.join('; ');
}

export function createLogoutCookie(): string {
  const isProd = isProduction();
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    'SameSite=Lax',
  ];
  if (isProd) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function parseCookies(cookieHeader: string): Record<string, string> {
  const list: Record<string, string> = {};
  cookieHeader.split(';').forEach(cookie => {
    const parts = cookie.split('=');
    if (parts.length >= 2) {
      const name = parts[0].trim();
      const val = parts.slice(1).join('=').trim();
      list[name] = decodeURIComponent(val);
    }
  });
  return list;
}
