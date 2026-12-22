// api/upload-cover.ts
import { isRequestAuthenticated } from './_lib/auth.js';
import { getSupabaseClient, isSupabaseConfigured } from './_lib/supabase.js';
import { parseJsonBody, sendJson } from './_lib/http.js';
import { validateCoverImage } from './_lib/validation.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method Not Allowed' });
  }

  // Session verification
  const isAuth = isRequestAuthenticated(req.headers.cookie);
  if (!isAuth) {
    return sendJson(res, 401, { error: 'No autenticado. Por favor inicia sesión.' });
  }

  if (!isSupabaseConfigured()) {
    return sendJson(res, 500, { error: 'Supabase no está configurado.' });
  }

  try {
    const body = await parseJsonBody(req);
    const validation = validateCoverImage(body?.imageBase64);
    if (!validation.ok) {
      return sendJson(res, 400, { error: validation.error });
    }
    // Content type and extension come from the file's own bytes, not the client
    const { buffer, mimeType, ext } = validation.value;

    const filePath = `cover_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${ext}`;

    const supabase = getSupabaseClient();
    const { error: uploadError } = await supabase.storage
      .from('covers')
      .upload(filePath, buffer, {
        contentType: mimeType,
        upsert: false,
      });

    if (uploadError) {
      console.error('Storage upload error:', uploadError);
      throw uploadError;
    }

    const { data: publicUrlData } = supabase.storage.from('covers').getPublicUrl(filePath);

    return sendJson(res, 200, {
      success: true,
      url: publicUrlData.publicUrl,
    });
  } catch (error: any) {
    console.error('Upload cover error:', error);
    return sendJson(res, 500, {
      error: error.message || 'Error al subir la carátula',
    });
  }
}
