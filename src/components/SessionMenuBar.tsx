import { useEffect, useRef, useState } from 'react';
import { ClientStateSnapshot } from '@shared/types';
import { ConnectionStatus } from '../hooks/useDraftClient';

interface SessionMenuBarProps {
  state: ClientStateSnapshot | null;
  status: ConnectionStatus;
  isHostingLocal: boolean;
  onReturnToLobby: () => void;
  onLeaveSession: () => void;
}

const PHASE_LABELS: Record<ClientStateSnapshot['phase'], string> = {
  lobby: 'Lobby',
  drafting: 'Drafting',
  deckbuilding: 'Deckbuilder',
};

export function SessionMenuBar({
  state,
  status,
  isHostingLocal,
  onReturnToLobby,
  onLeaveSession,
}: SessionMenuBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setMenuOpen(false);
  }, [state?.phase]);

  useEffect(() => {
    if (!menuOpen) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const canReturnToLobby = Boolean(state?.self.isHost && state.phase !== 'lobby');
  const phaseLabel = !state
    ? status === 'reconnecting'
      ? 'Reconnecting…'
      : 'Connecting…'
    : PHASE_LABELS[state.phase];
  const leaveMenuLabel = !state
    ? 'Cancel Connection'
    : isHostingLocal
      ? 'Stop Server & Leave Session'
      : 'Leave Session';
  const leaveBtnLabel = !state ? 'Cancel Connection' : 'Leave Session';

  return (
    <nav className="app-menubar" role="menubar" aria-label="Session menu">
      <div className="menubar-left">
        <span className="menubar-brand">Commander Draft</span>

        <div className="menubar-menu-wrap" ref={menuRef}>
          <button
            type="button"
            className={`menubar-trigger ${menuOpen ? 'active' : ''}`}
            role="menuitem"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((o) => !o)}
          >
            Session ▾
          </button>

          {menuOpen && (
            <div className="menubar-dropdown" role="menu">
              {canReturnToLobby && (
                <>
                  <button
                    type="button"
                    className="menubar-dropdown-item"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onReturnToLobby();
                    }}
                  >
                    Return to Lobby
                  </button>
                  <div className="menubar-divider" role="separator" />
                </>
              )}
              <button
                type="button"
                className="menubar-dropdown-item danger"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onLeaveSession();
                }}
              >
                {leaveMenuLabel}
              </button>
            </div>
          )}
        </div>

        <span className="menubar-status">
          <span className={`dot ${status === 'connected' ? 'dot-green' : 'dot-amber'}`} />
          {phaseLabel}
          {isHostingLocal && ' • Host'}
        </span>
      </div>

      <div className="menubar-right">
        <button
          type="button"
          className="menubar-leave-btn"
          onClick={onLeaveSession}
        >
          {leaveBtnLabel}
        </button>
      </div>
    </nav>
  );
}
