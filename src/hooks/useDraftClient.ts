import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ClientStateSnapshot,
  ClientToServerMessage,
  DraftConfig,
  NetworkAddresses,
  ServerToClientMessage,
} from '@shared/types';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

interface HostInfo {
  port: number;
  tailscaleIp: string | null;
  lanIps: string[];
}

const STORAGE_KEYS = {
  playerName: 'cmdDraft.playerName',
  lastHost: 'cmdDraft.lastHost',
  lastPort: 'cmdDraft.lastPort',
};

function sessionTokenKey(host: string, port: number): string {
  return `cmdDraft.session.${host}:${port}`;
}

export function useDraftClient() {
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [state, setState] = useState<ClientStateSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isHostingLocal, setIsHostingLocal] = useState(false);
  const [hostInfo, setHostInfo] = useState<HostInfo | null>(null);
  const [networkAddresses, setNetworkAddresses] = useState<NetworkAddresses>({
    tailscaleIp: null,
    lanIps: [],
    hasTailscale: false,
  });

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const manualDisconnectRef = useRef(false);
  const connTargetRef = useRef<{ host: string; port: number; name: string } | null>(null);
  const sessionTokenRef = useRef<string | undefined>(undefined);
  const hasJoinedSessionRef = useRef(false);

  useEffect(() => {
    window.desktopAPI
      ?.getNetworkAddresses()
      .then((addrs) => setNetworkAddresses(addrs))
      .catch(() => {});
  }, []);

  const clearReconnect = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const send = useCallback((msg: ClientToServerMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    } else {
      setError('Not connected to the draft server.');
    }
  }, []);

  const connectInternal = useCallback(
    (host: string, port: number, name: string, isReconnect = false) => {
      clearReconnect();
      manualDisconnectRef.current = false;
      connTargetRef.current = { host, port, name };

      if (!isReconnect) {
        hasJoinedSessionRef.current = false;
        setError(null);
        setStatus('connecting');
      } else {
        setStatus('reconnecting');
      }

      const savedToken =
        sessionTokenRef.current ??
        localStorage.getItem(sessionTokenKey(host, port)) ??
        undefined;

      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }

      const url = `ws://${host.trim()}:${port}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        setStatus('connected');
        setError(null);
        ws.send(
          JSON.stringify({
            type: 'join',
            name,
            sessionToken: savedToken,
          } satisfies ClientToServerMessage),
        );
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data)) as ServerToClientMessage;
          if (msg.type === 'state_update') {
            hasJoinedSessionRef.current = true;
            setError(null);
            setState(msg.state);
            sessionTokenRef.current = msg.state.self.sessionToken;
            localStorage.setItem(
              sessionTokenKey(host, port),
              msg.state.self.sessionToken,
            );
          } else if (msg.type === 'error') {
            setError(msg.message);
          } else if (msg.type === 'kicked') {
            manualDisconnectRef.current = true;
            hasJoinedSessionRef.current = false;
            sessionTokenRef.current = undefined;
            connTargetRef.current = null;
            setError(msg.reason);
            setState(null);
            setStatus('disconnected');
            localStorage.removeItem(sessionTokenKey(host, port));
          }
        } catch {
          setError('Received invalid message from server.');
        }
      };

      ws.onerror = () => {
        // Error detail arrives on close
      };

      ws.onclose = (event) => {
        if (wsRef.current === ws) {
          wsRef.current = null;
        }
        if (manualDisconnectRef.current) {
          setStatus('disconnected');
          return;
        }
        if (event.code === 4000) {
          manualDisconnectRef.current = true;
          setStatus('disconnected');
          return;
        }
        if (!hasJoinedSessionRef.current) {
          manualDisconnectRef.current = true;
          setStatus('disconnected');
          setError(
            `Could not connect to ${host.trim()}:${port}. Check that the host is running and reachable.`,
          );
          return;
        }
        setStatus('reconnecting');
        reconnectTimerRef.current = window.setTimeout(() => {
          const target = connTargetRef.current;
          if (target && !manualDisconnectRef.current) {
            connectInternal(target.host, target.port, target.name, true);
          }
        }, 2000);
      };
    },
    [clearReconnect],
  );

  const hostDraft = useCallback(
    async (name: string, port: number) => {
      setError(null);
      localStorage.setItem(STORAGE_KEYS.playerName, name);
      localStorage.setItem(STORAGE_KEYS.lastPort, String(port));
      sessionTokenRef.current = undefined;
      localStorage.removeItem(sessionTokenKey('127.0.0.1', port));

      try {
        if (!window.desktopAPI) {
          throw new Error('Hosting requires the desktop app.');
        }
        const info = await window.desktopAPI.startHostServer(port);
        setHostInfo(info);
        setIsHostingLocal(true);
        setNetworkAddresses({
          tailscaleIp: info.tailscaleIp,
          lanIps: info.lanIps,
          hasTailscale: info.tailscaleIp !== null,
        });
        connectInternal('127.0.0.1', info.port, name);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to start host server.';
        setError(message);
        setStatus('disconnected');
      }
    },
    [connectInternal],
  );

  const joinDraft = useCallback(
    (name: string, host: string, port: number) => {
      setError(null);
      const cleanHost = host.trim();
      if (!cleanHost) {
        setError('Please enter the host Tailscale IP address.');
        return;
      }
      localStorage.setItem(STORAGE_KEYS.playerName, name);
      localStorage.setItem(STORAGE_KEYS.lastHost, cleanHost);
      localStorage.setItem(STORAGE_KEYS.lastPort, String(port));
      setIsHostingLocal(false);
      setHostInfo(null);
      connectInternal(cleanHost, port, name);
    },
    [connectInternal],
  );

  const disconnect = useCallback(async () => {
    manualDisconnectRef.current = true;
    hasJoinedSessionRef.current = false;
    clearReconnect();
    sessionTokenRef.current = undefined;
    connTargetRef.current = null;
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    if (isHostingLocal && window.desktopAPI) {
      await window.desktopAPI.stopHostServer().catch(() => {});
    }
    setIsHostingLocal(false);
    setHostInfo(null);
    setState(null);
    setStatus('disconnected');
    setError(null);
  }, [clearReconnect, isHostingLocal]);

  useEffect(() => {
    return () => {
      manualDisconnectRef.current = true;
      clearReconnect();
      wsRef.current?.close();
    };
  }, [clearReconnect]);

  return {
    status,
    state,
    error,
    clearError: () => setError(null),
    isHostingLocal,
    hostInfo,
    networkAddresses,
    hostDraft,
    joinDraft,
    disconnect,
    updateConfig: (config: Partial<DraftConfig>) => send({ type: 'update_config', config }),
    importList: (rawText: string, filename?: string) =>
      send({ type: 'import_list', rawText, filename }),
    toggleReady: (ready?: boolean) => send({ type: 'toggle_ready', ready }),
    addBot: () => send({ type: 'add_bot' }),
    removeBot: (botId: string) => send({ type: 'remove_bot', botId }),
    kickPlayer: (playerId: string) => send({ type: 'kick_player', playerId }),
    startDraft: () => send({ type: 'start_draft' }),
    submitPick: (instanceIds: string[]) => send({ type: 'submit_pick', instanceIds }),
    returnToLobby: () => send({ type: 'return_to_lobby' }),
    defaults: {
      playerName: localStorage.getItem(STORAGE_KEYS.playerName) ?? '',
      lastHost: localStorage.getItem(STORAGE_KEYS.lastHost) ?? '',
      lastPort: Number(localStorage.getItem(STORAGE_KEYS.lastPort) ?? '4242') || 4242,
    },
  };
}
