// src/pages/HistoryPage.tsx
import React, { useEffect, useState } from 'react';
import { PracticeSession } from '../types/practice';
import { Track } from '../types/track';
import { api } from '../services/api';
import { SessionList } from '../components/history/SessionList';

interface HistoryPageProps {
  tracks: Track[];
  onResumeSession: (sessionId: string, lastTrack: Track | null) => void;
}

export const HistoryPage: React.FC<HistoryPageProps> = ({ tracks, onResumeSession }) => {
  const [sessions, setSessions] = useState<PracticeSession[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadSessions = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.fetchSessions();
      setSessions(res.sessions || []);
    } catch (err: any) {
      console.error('Error loading practice sessions:', err);
      setError(err?.message || 'No se pudo cargar el historial.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadSessions();
  }, []);

  const handleResumeSession = (session: PracticeSession) => {
    // Find the last track object from inventory if possible
    const lastTransition = session.transitions[session.transitions.length - 1];
    const targetTrackId = lastTransition?.target_track_id;
    const foundTrack = targetTrackId ? tracks.find(t => t.id === targetTrackId) : null;

    onResumeSession(session.sessionId, foundTrack || null);
  };

  return (
    <main className="main-content">
      {error && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            marginBottom: '8px',
            border: '1px solid var(--color-amber, #ffb300)',
            borderRadius: 'var(--radius-md)',
            color: 'var(--color-amber, #ffb300)',
            fontSize: '0.85rem',
          }}
        >
          <strong>No se pudo cargar el historial:</strong> {error} Usa el botón de actualizar para reintentar.
        </div>
      )}
      <SessionList
        sessions={sessions}
        onResumeSession={handleResumeSession}
        onRefreshHistory={loadSessions}
        isLoading={isLoading}
      />
    </main>
  );
};
