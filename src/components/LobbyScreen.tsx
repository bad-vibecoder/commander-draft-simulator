import { useEffect, useState } from 'react';
import { ClientStateSnapshot, DraftConfig } from '@shared/types';
import { SAMPLE_CUBE_TEXT } from '@shared/sampleCube';

interface LobbyScreenProps {
  state: ClientStateSnapshot;
  isHostingLocal: boolean;
  hostInfo: { port: number; tailscaleIp: string | null; lanIps: string[] } | null;
  error: string | null;
  onClearError?: () => void;
  onUpdateConfig: (cfg: Partial<DraftConfig>) => void;
  onImportList: (rawText: string, filename?: string) => void;
  onToggleReady: () => void;
  onAddBot: () => void;
  onRemoveBot: (botId: string) => void;
  onKickPlayer: (playerId: string) => void;
  onStartDraft: () => void;
  onLeave: () => void;
}

interface ConfigNumberInputProps {
  id: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onCommit: (next: number) => void;
}

function ConfigNumberInput({
  id,
  value,
  min,
  max,
  disabled,
  onCommit,
}: ConfigNumberInputProps) {
  const [draft, setDraft] = useState(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (Number.isNaN(parsed)) {
      setDraft(String(value));
      return;
    }
    const clamped = Math.max(min, Math.min(max, parsed));
    setDraft(String(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  return (
    <input
      id={id}
      type="number"
      min={min}
      max={max}
      disabled={disabled}
      value={draft}
      onChange={(e) => {
        const nextText = e.target.value;
        setDraft(nextText);
        const parsed = Number.parseInt(nextText, 10);
        if (!Number.isNaN(parsed) && parsed >= min && parsed <= max && parsed !== value) {
          onCommit(parsed);
        }
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.currentTarget.blur();
        }
      }}
    />
  );
}

export function LobbyScreen({
  state,
  isHostingLocal,
  hostInfo,
  error,
  onClearError,
  onUpdateConfig,
  onImportList,
  onToggleReady,
  onAddBot,
  onRemoveBot,
  onKickPlayer,
  onStartDraft,
  onLeave,
}: LobbyScreenProps) {
  const [pasteText, setPasteText] = useState('');
  const [copied, setCopied] = useState(false);

  const isHost = state.self.isHost;
  const selfPlayer = state.players.find((p) => p.id === state.self.playerId);
  const inviteAddress = hostInfo
    ? `${hostInfo.tailscaleIp ?? hostInfo.lanIps[0] ?? '127.0.0.1'}:${hostInfo.port}`
    : null;

  const hasDisconnectedPlayer = state.players.some((p) => !p.isBot && !p.connected);
  const canStart =
    isHost &&
    state.players.length === state.config.playerCount &&
    !hasDisconnectedPlayer &&
    state.importedCardCount >= state.requiredCardCount;

  const handleCopyInvite = async () => {
    if (!inviteAddress) return;
    if (window.desktopAPI) {
      await window.desktopAPI.copyToClipboard(inviteAddress);
    } else {
      await navigator.clipboard?.writeText(inviteAddress);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleOpenFile = async () => {
    if (!window.desktopAPI) return;
    const file = await window.desktopAPI.openCardListFile();
    if (file) {
      onImportList(file.content, file.filename);
    }
  };

  const handleLoadSample = () => {
    onImportList(SAMPLE_CUBE_TEXT, 'sample-commander-cube.txt');
  };

  const handleImportPaste = () => {
    if (!pasteText.trim()) return;
    onImportList(pasteText, 'pasted-list.txt');
  };

  const emptySeats = Math.max(0, state.config.playerCount - state.players.length);
  const scryfallPct =
    state.scryfallStatus.total > 0
      ? Math.round(
          ((state.scryfallStatus.resolved + state.scryfallStatus.missing) /
            state.scryfallStatus.total) *
            100,
        )
      : 0;

  return (
    <div className="lobby-screen">
      <header className="topbar">
        <div className="topbar-left">
          <h2 className="topbar-title">Draft Lobby</h2>
          <span className="tag">
            {state.config.playerCount}-Player FFA • {state.config.packCount}×{state.config.packSize} • Pick {state.config.picksPerPass}
          </span>
        </div>

        <div className="topbar-right">
          {isHostingLocal && inviteAddress && (
            <div className="invite-box">
              <span className="muted-tiny">Share Tailscale Address:</span>
              <code>{inviteAddress}</code>
              <button type="button" className="btn btn-sm btn-secondary" onClick={handleCopyInvite}>
                {copied ? 'Copied!' : 'Copy'}
              </button>
            </div>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={onLeave}>
            Leave Lobby
          </button>
        </div>
      </header>

      {error && (
        <div className="error-banner" role="alert">
          <span>{error}</span>
          {onClearError && (
            <button
              type="button"
              className="error-dismiss"
              aria-label="Dismiss error"
              onClick={onClearError}
            >
              ×
            </button>
          )}
        </div>
      )}

      <div className="lobby-grid">
        {/* Left: Players & Seats */}
        <section className="panel">
          <div className="panel-header">
            <h3>
              Seated Players ({state.players.length}/{state.config.playerCount})
            </h3>
            {isHost && state.players.length < state.config.playerCount && (
              <button type="button" className="btn btn-sm btn-secondary" onClick={onAddBot}>
                + Add Bot
              </button>
            )}
          </div>

          <div className="seat-list">
            {state.players.map((p) => (
              <div key={p.id} className={`seat-row ${p.id === state.self.playerId ? 'is-self' : ''}`}>
                <div className="seat-number">Seat {p.seat + 1}</div>
                <div className="seat-info">
                  <span className="seat-name">
                    {p.name}
                    {p.isHost && <span className="tag tag-gold">Host</span>}
                    {p.isBot && <span className="tag">Bot</span>}
                    {p.id === state.self.playerId && <span className="tag">You</span>}
                  </span>
                  <span className={`dot ${p.connected ? 'dot-green' : 'dot-red'}`} />
                </div>
                <div className="seat-actions">
                  <span className={`ready-pill ${p.ready ? 'ready' : ''}`}>
                    {p.ready ? 'Ready' : 'Not Ready'}
                  </span>
                  {isHost && p.isBot && (
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      onClick={() => onRemoveBot(p.id)}
                    >
                      Remove
                    </button>
                  )}
                  {isHost && !p.isBot && !p.isHost && (
                    <button
                      type="button"
                      className="btn btn-xs btn-ghost"
                      onClick={() => onKickPlayer(p.id)}
                    >
                      Kick
                    </button>
                  )}
                </div>
              </div>
            ))}

            {Array.from({ length: emptySeats }).map((_, idx) => (
              <div key={`empty-${idx}`} className="seat-row empty">
                <div className="seat-number">Seat {state.players.length + idx + 1}</div>
                <div className="muted">Waiting for player…</div>
              </div>
            ))}
          </div>

          {!isHost && selfPlayer && (
            <div className="lobby-footer-actions">
              <button
                type="button"
                className={`btn btn-block ${selfPlayer.ready ? 'btn-secondary' : 'btn-primary'}`}
                onClick={onToggleReady}
              >
                {selfPlayer.ready ? 'Cancel Ready' : 'I am Ready'}
              </button>
            </div>
          )}
        </section>

        {/* Right: Config & Card List Import */}
        <div className="lobby-right-col">
          <section className="panel">
            <div className="panel-header">
              <h3>Draft Rules</h3>
              {!isHost && <span className="muted-tiny">Host controlled</span>}
            </div>

            <div className="config-grid">
              <div className="field-row">
                <label htmlFor="cfg-players">Players</label>
                <ConfigNumberInput
                  id="cfg-players"
                  min={2}
                  max={8}
                  disabled={!isHost}
                  value={state.config.playerCount}
                  onCommit={(playerCount) => onUpdateConfig({ playerCount })}
                />
              </div>
              <div className="field-row">
                <label htmlFor="cfg-packs">Packs per Player</label>
                <ConfigNumberInput
                  id="cfg-packs"
                  min={1}
                  max={8}
                  disabled={!isHost}
                  value={state.config.packCount}
                  onCommit={(packCount) => onUpdateConfig({ packCount })}
                />
              </div>
              <div className="field-row">
                <label htmlFor="cfg-size">Cards per Pack</label>
                <ConfigNumberInput
                  id="cfg-size"
                  min={5}
                  max={30}
                  disabled={!isHost}
                  value={state.config.packSize}
                  onCommit={(packSize) => onUpdateConfig({ packSize })}
                />
              </div>
              <div className="field-row">
                <label htmlFor="cfg-picks">Picks per Pass</label>
                <ConfigNumberInput
                  id="cfg-picks"
                  min={1}
                  max={5}
                  disabled={!isHost}
                  value={state.config.picksPerPass}
                  onCommit={(picksPerPass) => onUpdateConfig({ picksPerPass })}
                />
              </div>
              <div className="field-row">
                <label htmlFor="cfg-timer">Pick Timer</label>
                <select
                  id="cfg-timer"
                  disabled={!isHost}
                  value={state.config.pickTimerSeconds}
                  onChange={(e) => onUpdateConfig({ pickTimerSeconds: Number(e.target.value) })}
                >
                  <option value={0}>No Limit</option>
                  <option value={60}>60 seconds</option>
                  <option value={90}>90 seconds</option>
                  <option value={120}>120 seconds</option>
                  <option value={180}>180 seconds</option>
                </select>
              </div>
            </div>
          </section>

          <section className="panel">
            <div className="panel-header">
              <h3>Card Pool</h3>
              <span
                className={`tag ${
                  state.importedCardCount >= state.requiredCardCount ? 'tag-green' : 'tag-amber'
                }`}
              >
                {state.importedCardCount} / {state.requiredCardCount} cards
              </span>
            </div>

            {state.scryfallStatus.total > 0 && (
              <div className="scryfall-bar-wrap">
                <div className="scryfall-bar-label">
                  <span>
                    {state.scryfallStatus.loading
                      ? 'Fetching card art from Scryfall…'
                      : 'Scryfall art ready'}
                  </span>
                  <span>
                    {state.scryfallStatus.resolved}/{state.scryfallStatus.total} found
                    {state.scryfallStatus.missing > 0 &&
                      ` (${state.scryfallStatus.missing} offline/missing)`}
                  </span>
                </div>
                <div className="progress-track">
                  <div className="progress-fill" style={{ width: `${scryfallPct}%` }} />
                </div>
              </div>
            )}

            {isHost ? (
              <>
                <div className="import-actions">
                  <button type="button" className="btn btn-secondary" onClick={handleOpenFile}>
                    Import File (.txt / .dec / .cod / .csv)
                  </button>
                  <button type="button" className="btn btn-ghost" onClick={handleLoadSample}>
                    Load Sample 240-Card Cube
                  </button>
                </div>

                <textarea
                  className="import-textarea"
                  placeholder={'Paste card list here (one per line, Moxfield, .dec, .cod XML, or CubeCobra CSV):\n1 Sol Ring\n1 Arcane Signet\n1 Command Tower'}
                  rows={6}
                  value={pasteText}
                  onChange={(e) => setPasteText(e.target.value)}
                />

                <div className="import-footer">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={!pasteText.trim()}
                    onClick={handleImportPaste}
                  >
                    Use Pasted List
                  </button>
                </div>
              </>
            ) : (
              <p className="muted">
                The host imports the card list. Random {state.config.packSize}-card packs will be generated privately once the draft starts.
              </p>
            )}
          </section>

          {isHost && (
            <button
              type="button"
              className="btn btn-primary btn-lg btn-block"
              disabled={!canStart}
              onClick={onStartDraft}
            >
              {state.players.length < state.config.playerCount
                ? `Waiting for ${state.config.playerCount - state.players.length} more player(s)`
                : hasDisconnectedPlayer
                  ? 'Waiting for disconnected player(s)…'
                  : state.importedCardCount < state.requiredCardCount
                    ? `Need ${state.requiredCardCount - state.importedCardCount} more card(s)`
                    : 'Start Commander Draft'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
