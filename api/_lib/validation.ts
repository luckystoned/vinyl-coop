// api/_lib/validation.ts
import type { Track } from '../../src/types/track';

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; error: string };

const CAMELOT_RE = /^(1[0-2]|[1-9])[AB]$/;
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS_RE = /[\u0000-\u001f\u007f]/;

function text(value: unknown, field: string, max: number, required = false): ValidationResult<string> {
  if (value === undefined || value === null) value = '';
  if (typeof value !== 'string') return { ok: false, error: `El campo "${field}" debe ser texto.` };
  const trimmed = value.trim();
  if (required && !trimmed) return { ok: false, error: `El campo "${field}" es obligatorio.` };
  if (trimmed.length > max) return { ok: false, error: `El campo "${field}" supera los ${max} caracteres.` };
  if (CONTROL_CHARS_RE.test(trimmed)) return { ok: false, error: `El campo "${field}" contiene caracteres no válidos.` };
  return { ok: true, value: trimmed };
}

/**
 * Validates and normalizes a track coming from the client. Only known fields
 * survive, so arbitrary extra properties never reach the database.
 */
export function validateTrackInput(input: unknown): ValidationResult<Track> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, error: 'El cuerpo de la solicitud no es un track válido.' };
  }
  const raw = input as Record<string, unknown>;

  const id = text(raw.id, 'id', 300, true);
  if (!id.ok) return id;
  const artist = text(raw.artist, 'artist', 200, true);
  if (!artist.ok) return artist;
  const track = text(raw.track, 'track', 300, true);
  if (!track.ok) return track;
  const album = text(raw.album, 'album', 300);
  if (!album.ok) return album;
  const key = text(raw.key, 'key', 20);
  if (!key.ok) return key;
  const djUse = text(raw.djUse, 'djUse', 200);
  if (!djUse.ok) return djUse;
  const vinylSide = text(raw.vinylSide, 'vinylSide', 10);
  if (!vinylSide.ok) return vinylSide;
  const genre = text(raw.genre, 'genre', 60);
  if (!genre.ok) return genre;

  let bpm: number | null = null;
  if (raw.bpm !== null && raw.bpm !== undefined) {
    if (typeof raw.bpm !== 'number' || !Number.isFinite(raw.bpm) || raw.bpm <= 0 || raw.bpm > 400) {
      return { ok: false, error: 'El BPM debe ser un número mayor a 0 y hasta 400.' };
    }
    bpm = Math.round(raw.bpm * 100) / 100;
  }

  let energy: number | null = null;
  if (raw.energy !== null && raw.energy !== undefined) {
    if (typeof raw.energy !== 'number' || !Number.isInteger(raw.energy) || raw.energy < 1 || raw.energy > 5) {
      return { ok: false, error: 'La energía debe ser un entero entre 1 y 5.' };
    }
    energy = raw.energy;
  }

  let camelotKey: string | null = null;
  if (raw.camelotKey !== null && raw.camelotKey !== undefined && raw.camelotKey !== '') {
    if (typeof raw.camelotKey !== 'string') {
      return { ok: false, error: 'La clave Camelot debe ser texto.' };
    }
    const normalized = raw.camelotKey.trim().toUpperCase();
    if (!CAMELOT_RE.test(normalized)) {
      return { ok: false, error: 'La clave Camelot debe tener el formato 1A–12B.' };
    }
    camelotKey = normalized;
  }

  let tags: string[] = [];
  if (raw.tags !== null && raw.tags !== undefined) {
    if (!Array.isArray(raw.tags) || raw.tags.length > 30) {
      return { ok: false, error: 'Los tags deben ser una lista de hasta 30 elementos.' };
    }
    for (const t of raw.tags) {
      const tag = text(t, 'tags', 40);
      if (!tag.ok) return tag;
      if (tag.value) tags.push(tag.value);
    }
    tags = Array.from(new Set(tags));
  }

  let coverUrl: string | null = null;
  if (raw.coverUrl !== null && raw.coverUrl !== undefined && raw.coverUrl !== '') {
    const cover = text(raw.coverUrl, 'coverUrl', 2000);
    if (!cover.ok) return cover;
    if (cover.value) {
      let parsed: URL;
      try {
        parsed = new URL(cover.value);
      } catch {
        return { ok: false, error: 'La URL de la carátula no es válida.' };
      }
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        return { ok: false, error: 'La URL de la carátula debe ser http(s).' };
      }
      coverUrl = cover.value;
    }
  }

  return {
    ok: true,
    value: {
      id: id.value,
      artist: artist.value,
      album: album.value,
      track: track.value,
      bpm,
      key: key.value,
      camelotKey,
      energy,
      djUse: djUse.value,
      vinylSide: vinylSide.value,
      tags,
      coverUrl,
      genre: genre.value || 'Other',
    },
  };
}

const ALLOWED_IMAGE_TYPES: Record<string, { ext: string; matches: (b: Buffer) => boolean }> = {
  'image/jpeg': { ext: 'jpg', matches: b => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/png': {
    ext: 'png',
    matches: b => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  },
  'image/webp': {
    ext: 'webp',
    matches: b => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP',
  },
};

// Vercel caps request bodies at 4.5 MB and base64 adds ~33%, so 3 MB of image
// is the largest that reliably arrives.
export const MAX_COVER_BYTES = 3 * 1024 * 1024;

/**
 * Decodes a base64 (or data URL) image and checks size and real content type
 * from its magic bytes. The declared mimeType is not trusted.
 */
export function validateCoverImage(
  imageBase64: unknown
): ValidationResult<{ buffer: Buffer; mimeType: string; ext: string }> {
  if (typeof imageBase64 !== 'string' || !imageBase64) {
    return { ok: false, error: 'Falta la imagen en base64.' };
  }
  const base64Data = imageBase64.replace(/^data:[\w/+.-]+;base64,/, '');
  // Cheap pre-check before allocating the buffer
  if (base64Data.length > Math.ceil((MAX_COVER_BYTES * 4) / 3) + 4) {
    return { ok: false, error: 'La imagen supera el máximo de 3 MB.' };
  }
  if (!/^[A-Za-z0-9+/=\s]+$/.test(base64Data)) {
    return { ok: false, error: 'La imagen no está en base64 válido.' };
  }

  const buffer = Buffer.from(base64Data, 'base64');
  if (buffer.length === 0) return { ok: false, error: 'La imagen está vacía.' };
  if (buffer.length > MAX_COVER_BYTES) return { ok: false, error: 'La imagen supera el máximo de 3 MB.' };

  for (const [mimeType, def] of Object.entries(ALLOWED_IMAGE_TYPES)) {
    if (def.matches(buffer)) return { ok: true, value: { buffer, mimeType, ext: def.ext } };
  }
  return { ok: false, error: 'Formato no soportado. Usa una imagen JPG, PNG o WebP.' };
}
