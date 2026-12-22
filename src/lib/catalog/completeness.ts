// src/lib/catalog/completeness.ts
import { Track } from '../../types/track';

export type MissingField = 'bpm' | 'camelotKey';

/**
 * Fields the recommendation engine needs and this track lacks. Without BPM a
 * track is left out of the ranking; without Camelot it gets no harmonic score.
 */
export function getMissingFields(track: Track): MissingField[] {
  const missing: MissingField[] = [];
  if (track.bpm === null || track.bpm === undefined || track.bpm <= 0) missing.push('bpm');
  if (!track.camelotKey || !track.camelotKey.trim()) missing.push('camelotKey');
  return missing;
}

export function isIncomplete(track: Track): boolean {
  return getMissingFields(track).length > 0;
}

/** Incomplete tracks, those missing BPM first (they are excluded from the ranking). */
export function getIncompleteTracks(tracks: Track[]): Track[] {
  return tracks
    .filter(isIncomplete)
    .sort((a, b) => {
      const aNoBpm = getMissingFields(a).includes('bpm') ? 0 : 1;
      const bNoBpm = getMissingFields(b).includes('bpm') ? 0 : 1;
      return (
        aNoBpm - bNoBpm ||
        a.artist.localeCompare(b.artist) ||
        a.album.localeCompare(b.album) ||
        a.vinylSide.localeCompare(b.vinylSide) ||
        a.track.localeCompare(b.track)
      );
    });
}

/** Parses a BPM typed by the user ("128", "127,5"). Null when it is not a valid BPM. */
export function parseBpmInput(value: string): number | null {
  const normalized = value.trim().replace(',', '.');
  if (!normalized || !/^\d+(\.\d+)?$/.test(normalized)) return null;
  const bpm = Math.round(parseFloat(normalized) * 100) / 100;
  return bpm > 0 && bpm <= 400 ? bpm : null;
}
