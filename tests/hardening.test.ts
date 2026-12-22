// tests/hardening.test.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  createSessionToken,
  verifySessionToken,
  signSession,
  getAppPassword,
  checkRateLimit,
  recordLoginFailure,
  recordLoginSuccess,
} from '../api/_lib/auth';
import { validateTrackInput, validateCoverImage, MAX_COVER_BYTES } from '../api/_lib/validation';
import { planSheetSync } from '../api/_lib/sync';
import { coverPathFromUrl } from '../api/_lib/supabase';
import type { Track } from '../src/types/track';

const DAY_MS = 24 * 60 * 60 * 1000;

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'artist__album__track__a',
    artist: 'Artist',
    album: 'Album',
    track: 'Track',
    bpm: 128,
    key: 'Am',
    camelotKey: '8A',
    energy: 3,
    djUse: 'warm-up',
    vinylSide: 'A',
    tags: ['club'],
    coverUrl: null,
    genre: 'Techno',
    ...overrides,
  };
}

describe('Session tokens', () => {
  const savedEnv = { ...process.env };

  beforeEach(() => {
    process.env.SESSION_SECRET = 'test-session-secret-key-for-tests';
    process.env.APP_PASSWORD = 'test-secret-password';
    delete process.env.VERCEL;
    process.env.NODE_ENV = 'test';
    // Keep these tests off the real database
    delete process.env.SUPABASE_URL;
    delete process.env.VITE_SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  afterEach(() => {
    process.env = { ...savedEnv };
  });

  it('accepts a fresh token and rejects a tampered one', () => {
    const token = createSessionToken();
    expect(verifySessionToken(token)).toBe(true);
    expect(verifySessionToken(token.slice(0, -1) + (token.endsWith('0') ? '1' : '0'))).toBe(false);
    expect(verifySessionToken('auth_123')).toBe(false);
    expect(verifySessionToken('')).toBe(false);
  });

  it('rejects tokens older than 30 days even with a valid signature', () => {
    const now = Date.now();
    expect(verifySessionToken(createSessionToken(now - 29 * DAY_MS), now)).toBe(true);
    expect(verifySessionToken(createSessionToken(now - 31 * DAY_MS), now)).toBe(false);
  });

  it('rejects validly signed payloads that carry no issue date', () => {
    expect(verifySessionToken(signSession('user_1'))).toBe(false);
  });

  it('rejects tokens signed with a different secret', () => {
    const token = createSessionToken();
    process.env.SESSION_SECRET = 'another-secret-entirely';
    expect(verifySessionToken(token)).toBe(false);
  });

  it('refuses to fall back to default secrets in production', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.SESSION_SECRET;
    delete process.env.APP_PASSWORD;
    expect(() => createSessionToken()).toThrow();
    expect(() => getAppPassword()).toThrow();
    // A misconfigured server authenticates nobody
    expect(verifySessionToken('auth_1.deadbeef')).toBe(false);
  });

  it('locks an IP after 5 failed logins and unlocks on success', async () => {
    const ip = `10.0.0.${Math.floor(Math.random() * 250)}`;
    for (let i = 0; i < 4; i++) await recordLoginFailure(ip);
    expect((await checkRateLimit(ip)).allowed).toBe(true);

    await recordLoginFailure(ip);
    const locked = await checkRateLimit(ip);
    expect(locked.allowed).toBe(false);
    expect(locked.remainingSec).toBeGreaterThan(0);

    await recordLoginSuccess(ip);
    expect((await checkRateLimit(ip)).allowed).toBe(true);
  });
});

describe('Track validation', () => {
  it('accepts a valid track and strips unknown fields', () => {
    const result = validateTrackInput({ ...makeTrack(), isAdmin: true, created_at: 'x' });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value).toEqual(makeTrack());
      expect('isAdmin' in result.value).toBe(false);
    }
  });

  it('normalizes text, camelot case and duplicate tags', () => {
    const result = validateTrackInput(
      makeTrack({ artist: '  Artist  ', camelotKey: '8a', tags: ['club', ' club ', ''] })
    );
    expect(result.ok && result.value.artist).toBe('Artist');
    expect(result.ok && result.value.camelotKey).toBe('8A');
    expect(result.ok && result.value.tags).toEqual(['club']);
  });

  it.each([
    ['missing artist', { artist: '' }],
    ['negative bpm', { bpm: -5 }],
    ['absurd bpm', { bpm: 9000 }],
    ['bpm as string', { bpm: '128' }],
    ['energy out of range', { energy: 7 }],
    ['fractional energy', { energy: 2.5 }],
    ['bad camelot', { camelotKey: '13C' }],
    ['tags not an array', { tags: 'club' }],
    ['javascript cover url', { coverUrl: 'javascript:alert(1)' }],
    ['oversized title', { track: 'x'.repeat(301) }],
  ])('rejects %s', (_label, overrides) => {
    const result = validateTrackInput({ ...makeTrack(), ...(overrides as object) });
    expect(result.ok).toBe(false);
  });

  it('rejects non-object bodies', () => {
    expect(validateTrackInput(null).ok).toBe(false);
    expect(validateTrackInput([makeTrack()]).ok).toBe(false);
    expect(validateTrackInput('track').ok).toBe(false);
  });
});

describe('Cover upload validation', () => {
  const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);

  it('detects the real type from the bytes, ignoring the data URL label', () => {
    const png = validateCoverImage(`data:image/jpeg;base64,${PNG_HEADER.toString('base64')}`);
    expect(png.ok && png.value.mimeType).toBe('image/png');
    expect(png.ok && png.value.ext).toBe('png');

    const jpg = validateCoverImage(JPEG_HEADER.toString('base64'));
    expect(jpg.ok && jpg.value.mimeType).toBe('image/jpeg');
  });

  it('rejects files that are not images', () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
    expect(validateCoverImage(`data:image/png;base64,${html}`).ok).toBe(false);
    expect(validateCoverImage('').ok).toBe(false);
    expect(validateCoverImage(undefined).ok).toBe(false);
    expect(validateCoverImage('not base64 !!!').ok).toBe(false);
  });

  it('rejects images over the size limit', () => {
    const big = Buffer.concat([JPEG_HEADER, Buffer.alloc(MAX_COVER_BYTES)]);
    expect(validateCoverImage(big.toString('base64')).ok).toBe(false);
  });
});

describe('Non-destructive sheet sync', () => {
  it('inserts tracks that are not in the database yet', () => {
    const plan = planSheetSync([], [makeTrack({ id: 'new' })]);
    expect(plan.toInsert.map(t => t.id)).toEqual(['new']);
    expect(plan.toUpdate).toEqual([]);
  });

  it('never overwrites values edited in the app', () => {
    const db = [makeTrack({ bpm: 130, coverUrl: 'https://example.com/mine.jpg', genre: 'House' })];
    const sheet = [makeTrack({ bpm: 128, coverUrl: null, genre: 'Techno' })];
    const plan = planSheetSync(db, sheet);
    expect(plan.toInsert).toEqual([]);
    expect(plan.toUpdate).toEqual([]);
    expect(plan.unchangedCount).toBe(1);
  });

  it('fills only the fields that are still empty', () => {
    const db = [makeTrack({ bpm: null, camelotKey: null, tags: [], genre: 'Other', energy: 4 })];
    const sheet = [makeTrack({ bpm: 126, camelotKey: '7A', tags: ['deep'], genre: 'House', energy: 2 })];
    const plan = planSheetSync(db, sheet);
    expect(plan.toUpdate).toEqual([
      { id: db[0].id, patch: { bpm: 126, camelotKey: '7A', tags: ['deep'], genre: 'House' } },
    ]);
  });

  it('ignores duplicated ids in the sheet', () => {
    const plan = planSheetSync([], [makeTrack({ id: 'dup' }), makeTrack({ id: 'dup', bpm: 99 })]);
    expect(plan.toInsert).toHaveLength(1);
  });
});

describe('Cover path resolution', () => {
  const savedUrl = process.env.SUPABASE_URL;
  beforeEach(() => {
    process.env.SUPABASE_URL = 'https://project.supabase.co';
  });
  afterEach(() => {
    process.env.SUPABASE_URL = savedUrl;
  });

  it('resolves only covers stored in our own bucket', () => {
    expect(
      coverPathFromUrl('https://project.supabase.co/storage/v1/object/public/covers/cover_1.jpg')
    ).toBe('cover_1.jpg');
    expect(coverPathFromUrl('https://other.supabase.co/storage/v1/object/public/covers/c.jpg')).toBeNull();
    expect(coverPathFromUrl('https://project.supabase.co/storage/v1/object/public/other/c.jpg')).toBeNull();
    expect(coverPathFromUrl('https://i.discogs.com/cover.jpg')).toBeNull();
    expect(coverPathFromUrl(null)).toBeNull();
  });
});
