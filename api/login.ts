// api/login.ts
import {
  checkRateLimit,
  recordLoginFailure,
  recordLoginSuccess,
  createSessionCookie,
  getAppPassword,
  safeEqual,
} from './_lib/auth.js';
import { isSupabaseConfigured } from './_lib/supabase.js';
import { parseJsonBody, sendJson, getClientIp } from './_lib/http.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method Not Allowed' });
  }

  let configuredPassword: string;
  let cookie: string;
  try {
    configuredPassword = getAppPassword();
    cookie = createSessionCookie(); // also fails fast if SESSION_SECRET is missing
  } catch (err: any) {
    console.error('Login misconfiguration:', err);
    return sendJson(res, 500, { error: 'El servidor no está configurado para iniciar sesión.' });
  }

  const ip = getClientIp(req);
  const rateLimit = await checkRateLimit(ip);
  if (!rateLimit.allowed) {
    return sendJson(res, 429, {
      error: `Demasiados intentos fallidos. Por favor espera ${rateLimit.remainingSec} segundos.`,
    });
  }

  const body = await parseJsonBody(req);
  const password = typeof body.password === 'string' ? body.password.trim() : '';

  if (!password || !safeEqual(password, configuredPassword)) {
    await recordLoginFailure(ip);
    return sendJson(res, 401, { error: 'Contraseña incorrecta' });
  }

  await recordLoginSuccess(ip);
  const databaseConfigured = isSupabaseConfigured();

  return sendJson(
    res,
    200,
    {
      success: true,
      sheetConfigured: databaseConfigured,
      demoMode: !databaseConfigured,
    },
    { 'Set-Cookie': cookie }
  );
}
