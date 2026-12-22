// api/_lib/sync.ts
import type { Track } from '../../src/types/track';

export interface SheetSyncPlan {
  toInsert: Track[];
  toUpdate: { id: string; patch: Partial<Track> }[];
  unchangedCount: number;
}

function isEmpty(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value === 'string') return value.trim() === '';
  if (Array.isArray(value)) return value.length === 0;
  return false;
}

// Fields the sheet may fill in. `id` is the match key and never changes.
const FILLABLE_FIELDS = [
  'bpm',
  'key',
  'camelotKey',
  'energy',
  'djUse',
  'vinylSide',
  'tags',
  'coverUrl',
] as const satisfies readonly (keyof Track)[];

/**
 * Plans a non-destructive import from Google Sheets.
 *
 * Supabase is the source of truth: the sheet can add tracks that do not exist
 * yet and fill fields that are still empty, but it never overwrites a value
 * already stored (so edits and covers made in the app survive a sync).
 */
export function planSheetSync(dbTracks: Track[], sheetTracks: Track[]): SheetSyncPlan {
  const existing = new Map(dbTracks.map(t => [t.id, t]));
  const seen = new Set<string>();
  const plan: SheetSyncPlan = { toInsert: [], toUpdate: [], unchangedCount: 0 };

  for (const sheetTrack of sheetTracks) {
    if (!sheetTrack.id || seen.has(sheetTrack.id)) continue;
    seen.add(sheetTrack.id);

    const current = existing.get(sheetTrack.id);
    if (!current) {
      plan.toInsert.push(sheetTrack);
      continue;
    }

    const patch: Partial<Track> = {};
    for (const field of FILLABLE_FIELDS) {
      if (isEmpty(current[field]) && !isEmpty(sheetTrack[field])) {
        (patch as Record<string, unknown>)[field] = sheetTrack[field];
      }
    }
    // "Other" is the placeholder genre, so a real genre from the sheet may replace it
    if ((isEmpty(current.genre) || current.genre === 'Other') && !isEmpty(sheetTrack.genre) && sheetTrack.genre !== 'Other') {
      patch.genre = sheetTrack.genre;
    }

    if (Object.keys(patch).length > 0) {
      plan.toUpdate.push({ id: sheetTrack.id, patch });
    } else {
      plan.unchangedCount += 1;
    }
  }

  return plan;
}
