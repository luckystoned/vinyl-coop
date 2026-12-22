// src/components/catalog/IncompleteTracksPanel.tsx
import React, { useState } from 'react';
import { Check, CheckCircle2, Loader2, Pencil } from 'lucide-react';
import { Track } from '../../types/track';
import { api } from '../../services/api';
import { MUSICAL_KEYS, keyToCamelot } from '../../lib/camelot/musicalKeys';
import { getMissingFields, parseBpmInput } from '../../lib/catalog/completeness';

interface IncompleteTracksPanelProps {
  tracks: Track[]; // already filtered to incomplete tracks
  totalIncomplete: number;
  onTrackSaved: (track: Track) => void;
  onEditTrack: (track: Track) => void;
}

interface RowProps {
  track: Track;
  onTrackSaved: (track: Track) => void;
  onEditTrack: (track: Track) => void;
}

const CAMELOT_OPTIONS = Array.from({ length: 12 }, (_, i) => [`${i + 1}A`, `${i + 1}B`]).flat();

const IncompleteTrackRow: React.FC<RowProps> = ({ track, onTrackSaved, onEditTrack }) => {
  const missing = getMissingFields(track);
  const needsBpm = missing.includes('bpm');
  const needsKey = missing.includes('camelotKey');

  const [bpmInput, setBpmInput] = useState('');
  // A stored key the wheel did not recognise is kept as the starting point
  const [musicalKey, setMusicalKey] = useState(
    MUSICAL_KEYS.some(k => k.key === track.key) ? track.key : ''
  );
  const [camelot, setCamelot] = useState(keyToCamelot(track.key) || '');
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parsedBpm = parseBpmInput(bpmInput);
  const bpmInvalid = bpmInput.trim() !== '' && parsedBpm === null;
  const hasChanges = (needsBpm && parsedBpm !== null) || (needsKey && camelot !== '');

  const handleMusicalKeyChange = (value: string) => {
    setMusicalKey(value);
    const mapped = keyToCamelot(value);
    if (mapped) setCamelot(mapped);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasChanges || bpmInvalid) return;

    setIsSaving(true);
    setError(null);
    try {
      const updated: Track = {
        ...track,
        bpm: needsBpm && parsedBpm !== null ? parsedBpm : track.bpm,
        key: needsKey && musicalKey ? musicalKey : track.key,
        camelotKey: needsKey && camelot ? camelot : track.camelotKey,
      };
      const res = await api.saveTrack(updated);
      if (res.success) onTrackSaved(res.track);
    } catch (err: any) {
      setError(err?.message || 'No se pudo guardar el track.');
    } finally {
      setIsSaving(false);
    }
  };

  const fieldStyle: React.CSSProperties = { padding: '6px 8px', fontSize: '0.82rem', minWidth: 0 };

  return (
    <form
      onSubmit={handleSave}
      style={{
        background: 'var(--bg-card)',
        border: '1px solid var(--border-subtle)',
        borderRadius: 'var(--radius-md)',
        padding: '10px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: '8px',
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', alignItems: 'flex-start' }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 600, fontSize: '0.9rem', overflowWrap: 'anywhere' }}>{track.track}</div>
          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', overflowWrap: 'anywhere' }}>
            {track.artist} · {track.album}
            {track.vinylSide ? ` · Lado ${track.vinylSide}` : ''}
          </div>
          <div style={{ fontSize: '0.72rem', color: 'var(--color-amber)', marginTop: '2px' }}>
            Falta: {[needsBpm && 'BPM', needsKey && 'clave Camelot'].filter(Boolean).join(' y ')}
            {!needsBpm && track.bpm ? ` · ${track.bpm} BPM` : ''}
            {!needsKey && track.camelotKey ? ` · ${track.camelotKey}` : ''}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onEditTrack(track)}
          title="Abrir la edición completa"
          aria-label={`Editar ${track.track}`}
          style={{
            background: 'none',
            border: 'none',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            padding: '4px',
            flexShrink: 0,
          }}
        >
          <Pencil size={15} />
        </button>
      </div>

      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        {needsBpm && (
          <input
            type="text"
            inputMode="decimal"
            className="form-input"
            placeholder="BPM"
            aria-label={`BPM de ${track.track}`}
            aria-invalid={bpmInvalid}
            value={bpmInput}
            onChange={e => setBpmInput(e.target.value)}
            style={{
              ...fieldStyle,
              width: '84px',
              borderColor: bpmInvalid ? 'var(--color-red)' : undefined,
            }}
          />
        )}
        {needsKey && (
          <>
            <select
              className="form-input"
              aria-label={`Tonalidad de ${track.track}`}
              value={musicalKey}
              onChange={e => handleMusicalKeyChange(e.target.value)}
              style={{ ...fieldStyle, flex: '1 1 110px' }}
            >
              <option value="">Tonalidad…</option>
              {MUSICAL_KEYS.map(k => (
                <option key={k.key} value={k.key}>
                  {k.key} ({k.camelot})
                </option>
              ))}
            </select>
            <select
              className="form-input"
              aria-label={`Clave Camelot de ${track.track}`}
              value={camelot}
              onChange={e => {
                setCamelot(e.target.value);
                // A Camelot picked by hand no longer matches the chosen musical key
                if (keyToCamelot(musicalKey) !== e.target.value) setMusicalKey('');
              }}
              style={{ ...fieldStyle, flex: '0 1 96px' }}
            >
              <option value="">Camelot…</option>
              {CAMELOT_OPTIONS.map(c => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </>
        )}
        <button
          type="submit"
          className="btn-primary"
          disabled={!hasChanges || bpmInvalid || isSaving}
          style={{ padding: '6px 12px', fontSize: '0.78rem', gap: '6px', marginLeft: 'auto' }}
        >
          {isSaving ? <Loader2 size={13} className="spin" /> : <Check size={13} />}
          Guardar
        </button>
      </div>

      {bpmInvalid && (
        <div style={{ fontSize: '0.75rem', color: 'var(--color-red)' }}>
          El BPM debe ser un número mayor a 0 y hasta 400.
        </div>
      )}
      {error && (
        <div role="alert" style={{ fontSize: '0.75rem', color: 'var(--color-red)' }}>
          {error}
        </div>
      )}
    </form>
  );
};

export const IncompleteTracksPanel: React.FC<IncompleteTracksPanelProps> = ({
  tracks,
  totalIncomplete,
  onTrackSaved,
  onEditTrack,
}) => {
  if (totalIncomplete === 0) {
    return (
      <div
        style={{
          padding: '36px 16px',
          textAlign: 'center',
          background: 'var(--bg-card)',
          borderRadius: 'var(--radius-md)',
          border: '1px dashed var(--border-subtle)',
          color: 'var(--text-secondary)',
        }}
      >
        <CheckCircle2 size={36} color="var(--color-green)" style={{ margin: '0 auto 8px' }} />
        <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>Colección completa</div>
        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '4px' }}>
          Todos los tracks tienen BPM y clave Camelot.
        </div>
      </div>
    );
  }

  if (tracks.length === 0) {
    return (
      <div
        style={{
          padding: '28px 16px',
          textAlign: 'center',
          background: 'var(--bg-card)',
          borderRadius: 'var(--radius-md)',
          border: '1px dashed var(--border-subtle)',
          color: 'var(--text-secondary)',
          fontSize: '0.85rem',
        }}
      >
        Ningún track incompleto coincide con la búsqueda o el género elegido.
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
        Sin BPM un track queda fuera del ranking; sin Camelot no suma compatibilidad armónica. Completá lo que
        sepas y guardá: el track sale de esta lista cuando tiene los dos datos.
      </div>
      {tracks.map(track => (
        // The key includes the stored values so a saved row remounts with fresh state
        <IncompleteTrackRow
          key={`${track.id}|${track.bpm ?? ''}|${track.camelotKey ?? ''}`}
          track={track}
          onTrackSaved={onTrackSaved}
          onEditTrack={onEditTrack}
        />
      ))}
    </div>
  );
};
