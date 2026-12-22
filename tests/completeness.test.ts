// tests/completeness.test.ts
import { describe, it, expect } from 'vitest';
import { getMissingFields, getIncompleteTracks, parseBpmInput } from '../src/lib/catalog/completeness';
import type { Track } from '../src/types/track';

function makeTrack(overrides: Partial<Track> = {}): Track {
  return {
    id: 'id',
    artist: 'Artist',
    album: 'Album',
    track: 'Track',
    bpm: 128,
    key: 'Am',
    camelotKey: '8A',
    energy: 3,
    djUse: '',
    vinylSide: 'A',
    tags: [],
    coverUrl: null,
    genre: 'Techno',
    ...overrides,
  };
}

describe('Track completeness', () => {
  it('reports which engine fields are missing', () => {
    expect(getMissingFields(makeTrack())).toEqual([]);
    expect(getMissingFields(makeTrack({ bpm: null }))).toEqual(['bpm']);
    expect(getMissingFields(makeTrack({ bpm: 0 }))).toEqual(['bpm']);
    expect(getMissingFields(makeTrack({ camelotKey: null }))).toEqual(['camelotKey']);
    expect(getMissingFields(makeTrack({ bpm: null, camelotKey: ' ' }))).toEqual(['bpm', 'camelotKey']);
  });

  it('lists only incomplete tracks, those without BPM first', () => {
    const tracks = [
      makeTrack({ id: 'complete' }),
      makeTrack({ id: 'no-key', artist: 'Aaa', camelotKey: null }),
      makeTrack({ id: 'no-bpm', artist: 'Zzz', bpm: null }),
    ];
    expect(getIncompleteTracks(tracks).map(t => t.id)).toEqual(['no-bpm', 'no-key']);
  });

  it('parses typed BPM values', () => {
    expect(parseBpmInput('128')).toBe(128);
    expect(parseBpmInput(' 127,5 ')).toBe(127.5);
    expect(parseBpmInput('126.456')).toBe(126.46);
    expect(parseBpmInput('')).toBeNull();
    expect(parseBpmInput('0')).toBeNull();
    expect(parseBpmInput('-120')).toBeNull();
    expect(parseBpmInput('999')).toBeNull();
    expect(parseBpmInput('12a')).toBeNull();
  });
});
