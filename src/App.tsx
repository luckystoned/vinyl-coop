// src/App.tsx
import { useState, useEffect } from 'react';
import { Track } from './types/track';
import { api } from './services/api';
import { Navbar } from './components/common/Navbar';
import { DemoBanner } from './components/common/DemoBanner';
import { MixerPage } from './pages/MixerPage';
import { HistoryPage } from './pages/HistoryPage';
import { CatalogPage } from './pages/CatalogPage';
import { LoginPage } from './pages/LoginPage';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';

/** Drops API responses cached by the service worker (they belong to a session). */
async function clearApiCache(): Promise<void> {
  if (typeof caches === 'undefined') return;
  await caches.delete('api-cache').catch(() => {});
}

export function App() {
  const [isAuthenticated, setIsAuthenticated] = useState<boolean | null>(null);
  const [demoMode, setDemoMode] = useState<boolean>(false);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [isLoadingTracks, setIsLoadingTracks] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [currentTab, setCurrentTab] = useState<'mixer' | 'catalog' | 'history'>('mixer');
  const [currentTrack, setCurrentTrack] = useState<Track | null>(null);

  // Active practice session
  const [sessionId, setSessionId] = useState<string>(() => {
    return sessionStorage.getItem('vc_session_id') || `sess_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
  });
  const [transitionsInSession, setTransitionsInSession] = useState<number>(0);

  // Persist session ID in tab storage
  useEffect(() => {
    sessionStorage.setItem('vc_session_id', sessionId);
  }, [sessionId]);

  // Initial Auth Check
  useEffect(() => {
    async function verifyAuth() {
      try {
        const status = await api.checkAuthStatus();
        setIsAuthenticated(status.authenticated);
        setDemoMode(status.demoMode);
        if (status.authenticated) {
          loadInventory();
        }
      } catch {
        setIsAuthenticated(false);
      }
    }
    verifyAuth();
  }, []);

  const loadInventory = async (forceRefresh: boolean = false) => {
    setIsLoadingTracks(true);
    setLoadError(null);
    try {
      const res = await api.fetchTracks(forceRefresh);
      setTracks(res.tracks || []);
      setDemoMode(res.demoMode);

      // If no track is currently playing, set the first track as initial point
      if (!currentTrack && res.tracks && res.tracks.length > 0) {
        setCurrentTrack(res.tracks[0]);
      }
    } catch (err: any) {
      console.error('Failed to load inventory:', err);
      if (err?.status === 401) {
        // Session expired or was revoked: back to login instead of an empty app
        await clearApiCache();
        setIsAuthenticated(false);
        return;
      }
      setLoadError(err?.message || 'No se pudo cargar la colección.');
    } finally {
      setIsLoadingTracks(false);
    }
  };

  const handleLoginSuccess = (status: { demoMode: boolean; sheetConfigured: boolean }) => {
    setIsAuthenticated(true);
    setDemoMode(status.demoMode);
    loadInventory();
  };

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    await clearApiCache();
    setTracks([]);
    setCurrentTrack(null);
    setIsAuthenticated(false);
  };

  const handleNewSession = () => {
    const newId = `sess_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`;
    setSessionId(newId);
    setTransitionsInSession(0);
    setCurrentTrack(null); // Reset deck A so user picks a fresh starting track
  };

  const handleResumeSession = (resumedSessionId: string, lastTrack: Track | null) => {
    setSessionId(resumedSessionId);
    if (lastTrack) {
      setCurrentTrack(lastTrack);
    }
    setCurrentTab('mixer');
  };

  // Loading initial auth state
  if (isAuthenticated === null) {
    return (
      <div
        style={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: 'var(--bg-app)',
          color: 'var(--color-cyan)',
        }}
      >
        <Loader2 size={36} className="spin" />
      </div>
    );
  }

  // Unauthenticated screen
  if (!isAuthenticated) {
    return <LoginPage onLoginSuccess={handleLoginSuccess} />;
  }

  const handleSelectTrackForMix = (track: Track) => {
    setCurrentTrack(track);
    setCurrentTab('mixer');
  };

  return (
    <div className="app-container">
      <DemoBanner demoMode={demoMode} />

      <Navbar
        currentTab={currentTab}
        onSelectTab={setCurrentTab}
        onLogout={handleLogout}
        transitionsInSession={transitionsInSession}
      />

      {loadError && (
        <div className="demo-banner" role="alert" style={{ justifyContent: 'space-between', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <AlertTriangle size={16} />
            <span>
              <strong>No se pudo cargar la colección:</strong> {loadError}
              {tracks.length > 0 ? ' Se muestran los últimos datos cargados.' : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => loadInventory(true)}
            disabled={isLoadingTracks}
            style={{
              background: 'none',
              border: '1px solid currentColor',
              borderRadius: 'var(--radius-md)',
              color: 'inherit',
              padding: '4px 10px',
              fontSize: '0.8rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              whiteSpace: 'nowrap',
            }}
          >
            <RefreshCw size={13} className={isLoadingTracks ? 'spin' : undefined} />
            Reintentar
          </button>
        </div>
      )}

      {currentTab === 'mixer' ? (
        <MixerPage
          tracks={tracks}
          currentTrack={currentTrack}
          onSelectTrack={setCurrentTrack}
          sessionId={sessionId}
          onNewSession={handleNewSession}
          transitionsInSession={transitionsInSession}
          onTransitionLogged={() => setTransitionsInSession(prev => prev + 1)}
          onRefreshCollection={() => loadInventory(true)}
          isRefreshing={isLoadingTracks}
        />
      ) : currentTab === 'catalog' ? (
        <CatalogPage
          tracks={tracks}
          onSelectTrackForMix={handleSelectTrackForMix}
          onRefreshCollection={() => loadInventory(true)}
          isRefreshing={isLoadingTracks}
        />
      ) : (
        <HistoryPage
          tracks={tracks}
          onResumeSession={handleResumeSession}
        />
      )}
    </div>
  );
}
export default App;
