// api/sync-sheets.ts
import { isRequestAuthenticated } from './_lib/auth.js';
import { getInventory as getSheetsInventory, isGoogleSheetsConfigured } from './_lib/sheets.js';
import {
  getInventory as getDbInventory,
  getSupabaseClient,
  invalidateTrackCache,
  isSupabaseConfigured,
  trackToDbRow,
} from './_lib/supabase.js';
import { planSheetSync } from './_lib/sync.js';
import { sendJson } from './_lib/http.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method Not Allowed' });
  }

  // Session verification
  const isAuth = isRequestAuthenticated(req.headers.cookie);
  if (!isAuth) {
    return sendJson(res, 401, { error: 'No autenticado. Por favor inicia sesión.' });
  }

  if (!isGoogleSheetsConfigured()) {
    return sendJson(res, 400, { error: 'Google Sheets no está configurado.' });
  }

  if (!isSupabaseConfigured()) {
    return sendJson(res, 400, { error: 'Supabase no está configurado.' });
  }

  try {
    // 1. Fetch fresh inventory from Google Sheets
    const { tracks: sheetTracks } = await getSheetsInventory(true);

    if (!sheetTracks || sheetTracks.length === 0) {
      return sendJson(res, 200, {
        success: true,
        message: 'No se encontraron tracks en la planilla de Google Sheets.',
        importedCount: 0,
      });
    }

    // 2. Compare against what is already stored. Supabase is the source of
    //    truth: the sheet only adds new tracks and fills empty fields.
    const { tracks: dbTracks } = await getDbInventory(true);
    const plan = planSheetSync(dbTracks, sheetTracks);

    const supabase = getSupabaseClient();

    // 3. Insert new tracks in batches (ignoreDuplicates: never overwrite a row
    //    created concurrently)
    for (let i = 0; i < plan.toInsert.length; i += 100) {
      const batch = plan.toInsert.slice(i, i + 100).map(trackToDbRow);
      const { error } = await supabase.from('tracks').upsert(batch, { ignoreDuplicates: true });
      if (error) throw error;
    }

    // 4. Fill empty fields on existing tracks
    for (const { id, patch } of plan.toUpdate) {
      const row = trackToDbRow({ ...dbTracks.find(t => t.id === id)!, ...patch });
      const columns: Record<string, unknown> = {};
      if ('bpm' in patch) columns.bpm = row.bpm;
      if ('key' in patch) columns.key = row.key;
      if ('camelotKey' in patch) columns.camelot_key = row.camelot_key;
      if ('energy' in patch) columns.energy = row.energy;
      if ('djUse' in patch) columns.dj_use = row.dj_use;
      if ('vinylSide' in patch) columns.vinyl_side = row.vinyl_side;
      if ('tags' in patch) columns.tags = row.tags;
      if ('coverUrl' in patch) columns.cover_url = row.cover_url;
      if ('genre' in patch) columns.genre = row.genre;

      const { error } = await supabase.from('tracks').update(columns).eq('id', id);
      if (error) throw error;
    }

    invalidateTrackCache();

    const inserted = plan.toInsert.length;
    const completed = plan.toUpdate.length;
    return sendJson(res, 200, {
      success: true,
      message:
        inserted === 0 && completed === 0
          ? `La colección ya estaba al día (${plan.unchangedCount} tracks sin cambios).`
          : `Sincronizado: ${inserted} tracks nuevos, ${completed} completados con datos de la planilla, ${plan.unchangedCount} sin cambios. No se sobrescribió ningún dato existente.`,
      importedCount: inserted + completed,
      insertedCount: inserted,
      completedCount: completed,
      unchangedCount: plan.unchangedCount,
    });
  } catch (error: any) {
    console.error('Error sync-sheets:', error);
    return sendJson(res, 500, {
      error: error.message || 'Error al sincronizar con Google Sheets',
    });
  }
}
