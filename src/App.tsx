import { useDraftClient } from './hooks/useDraftClient';
import { HomeScreen } from './components/HomeScreen';
import { LobbyScreen } from './components/LobbyScreen';
import { DraftScreen } from './components/DraftScreen';
import { DeckbuilderScreen } from './components/DeckbuilderScreen';

export function App() {
  const client = useDraftClient();

  if (!client.state) {
    return (
      <HomeScreen
        defaults={client.defaults}
        networkAddresses={client.networkAddresses}
        status={client.status}
        error={client.error}
        onHost={client.hostDraft}
        onJoin={client.joinDraft}
      />
    );
  }

  return (
    <>
      {client.status === 'reconnecting' && (
        <div className="reconnect-banner">
          Connection lost. Reconnecting to draft server…
        </div>
      )}

      {client.state.phase === 'lobby' && (
        <LobbyScreen
          state={client.state}
          isHostingLocal={client.isHostingLocal}
          hostInfo={client.hostInfo}
          error={client.error}
          onUpdateConfig={client.updateConfig}
          onImportList={client.importList}
          onToggleReady={() => client.toggleReady()}
          onAddBot={client.addBot}
          onRemoveBot={client.removeBot}
          onKickPlayer={client.kickPlayer}
          onStartDraft={client.startDraft}
          onLeave={client.disconnect}
        />
      )}

      {client.state.phase === 'drafting' && (
        <DraftScreen
          state={client.state}
          error={client.error}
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
  );
}
export default App;
