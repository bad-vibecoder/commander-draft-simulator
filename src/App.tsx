import { useEffect, useState } from 'react';
import { useDraftClient } from './hooks/useDraftClient';
import { HomeScreen } from './components/HomeScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { DraftScreen } from './components/DraftScreen';
import { DeckbuilderScreen } from './components/DeckbuilderScreen';
import { SessionMenuBar } from './components/SessionMenuBar';

export function App() {
  const client = useDraftClient();
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);

  const inSession =
    client.state !== null ||
    client.status === 'connecting' ||
    client.status === 'reconnecting';
  const needsLeaveConfirm =
    client.isHostingLocal || client.state?.phase === 'drafting';

  useEffect(() => {
    if (!inSession) {
      setConfirmLeaveOpen(false);
    }
  }, [inSession]);

  useEffect(() => {
    if (!confirmLeaveOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConfirmLeaveOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [confirmLeaveOpen]);

  const handleRequestLeave = () => {
    if (needsLeaveConfirm) {
      setConfirmLeaveOpen(true);
    } else {
      void client.disconnect();
    }
  };

  const handleConfirmLeave = () => {
    setConfirmLeaveOpen(false);
    void client.disconnect();
  };

  if (!inSession) {
    return (
      <HomeScreen
        defaults={client.defaults}
        networkAddresses={client.networkAddresses}
        status={client.status}
        error={client.error}
        onClearError={client.clearError}
        onHost={client.hostDraft}
        onJoin={client.joinDraft}
      />
    );
  }

  return (
    <div className="app-shell">
      <SessionMenuBar
        state={client.state}
        status={client.status}
        isHostingLocal={client.isHostingLocal}
        onReturnToLobby={client.returnToLobby}
        onLeaveSession={handleRequestLeave}
      />

      {client.status === 'reconnecting' && client.state && (
        <div className="reconnect-banner">
          Connection lost. Reconnecting to draft server…
        </div>
      )}

      <div className="app-content">
        {!client.state ? (
          <HomeScreen
            defaults={client.defaults}
            networkAddresses={client.networkAddresses}
            status={client.status}
            error={client.error}
            onClearError={client.clearError}
            onHost={client.hostDraft}
            onJoin={client.joinDraft}
          />
        ) : (
          <>
            {client.state.phase === 'lobby' && (
              <LobbyScreen
                state={client.state}
                isHostingLocal={client.isHostingLocal}
                hostInfo={client.hostInfo}
                error={client.error}
                onClearError={client.clearError}
                onUpdateConfig={client.updateConfig}
                onImportList={client.importList}
                onToggleReady={() => client.toggleReady()}
                onAddBot={client.addBot}
                onRemoveBot={client.removeBot}
                onKickPlayer={client.kickPlayer}
                onStartDraft={client.startDraft}
                onLeave={handleRequestLeave}
              />
            )}

            {client.state.phase === 'drafting' && (
              <DraftScreen
                state={client.state}
                error={client.error}
                onClearError={client.clearError}
                onSubmitPick={client.submitPick}
              />
            )}

            {client.state.phase === 'deckbuilding' && (
              <DeckbuilderScreen
                state={client.state}
                onReturnToLobby={client.returnToLobby}
              />
            )}
          </>
        )}
      </div>

      {confirmLeaveOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setConfirmLeaveOpen(false)}
        >
          <div
            className="modal-card panel"
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
          >
            <h3>
              {client.isHostingLocal
                ? 'Stop Hosting & Leave Session?'
                : 'Leave Active Draft?'}
            </h3>
            <p className="muted">
              {client.isHostingLocal
                ? 'You are hosting this draft server. Leaving will stop the server and disconnect all players.'
                : 'A draft is currently in progress. You can rejoin the same host later to resume your seat.'}
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setConfirmLeaveOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={handleConfirmLeave}
              >
                {client.isHostingLocal ? 'Stop Server & Leave' : 'Leave Session'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
export default App;
