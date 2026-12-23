import { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer } from 'ws';
import { parseCardList } from '../shared/cardParser';
import { DraftEngine } from '../shared/draftEngine';
import { ClientToServerMessage, ServerToClientMessage } from '../shared/types';
import { ScryfallService } from './scryfall';

export interface DraftServerOptions {
  port?: number;
  host?: string;
  scryfallService?: ScryfallService;
  botDelayMs?: number;
  enableScryfall?: boolean;
}

export class DraftServer {
  private readonly engine: DraftEngine;
  private readonly scryfall: ScryfallService;
  private readonly botDelayMs: number;
  private readonly enableScryfall: boolean;
  private readonly host: string;
  private readonly requestedPort: number;

  private wss: WebSocketServer | null = null;
  private wsToPlayer: Map<WebSocket, string> = new Map();
  private playerToWs: Map<string, WebSocket> = new Map();
  private botTimer: NodeJS.Timeout | null = null;
  private pickTimerInterval: NodeJS.Timeout | null = null;
  private activeImportId = 0;
  private activeImportAbort: AbortController | null = null;

  constructor(options: DraftServerOptions = {}) {
    this.engine = new DraftEngine();
    this.scryfall = options.scryfallService ?? new ScryfallService();
    this.botDelayMs = options.botDelayMs ?? 350;
    this.enableScryfall = options.enableScryfall ?? true;
    this.host = options.host ?? '0.0.0.0';
    this.requestedPort = options.port ?? 4242;
  }

  async start(): Promise<number> {
    if (this.wss) {
      return this.getPort();
    }

    return new Promise((resolve, reject) => {
      const wss = new WebSocketServer({
        host: this.host,
        port: this.requestedPort,
        maxPayload: 2 * 1024 * 1024,
      });

      const onError = (err: Error) => {
        wss.close();
        reject(err);
      };

      wss.once('error', onError);
      wss.once('listening', () => {
        wss.removeListener('error', onError);
        this.wss = wss;
        this.pickTimerInterval = setInterval(() => this.checkExpiredPicks(), 1000);
        resolve(this.getPort());
      });

      wss.on('connection', (ws) => {
        ws.on('message', (data) => {
          this.handleRawMessage(ws, data.toString());
        });

        ws.on('close', () => {
          this.handleDisconnect(ws);
        });

        ws.on('error', () => {
          this.handleDisconnect(ws);
        });
      });
    });
  }

  getPort(): number {
    if (!this.wss) return this.requestedPort;
    const addr = this.wss.address() as AddressInfo | null;
    return addr ? addr.port : this.requestedPort;
  }

  async stop(): Promise<void> {
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    if (this.pickTimerInterval) {
      clearInterval(this.pickTimerInterval);
      this.pickTimerInterval = null;
    }
    this.activeImportId++;
    if (this.activeImportAbort) {
      this.activeImportAbort.abort();
      this.activeImportAbort = null;
    }

    const wss = this.wss;
    this.wss = null;
    if (!wss) return;

    for (const ws of this.wsToPlayer.keys()) {
      ws.close();
    }
    this.wsToPlayer.clear();
    this.playerToWs.clear();

    await new Promise<void>((resolve) => {
      wss.close(() => resolve());
    });
  }

  private send(ws: WebSocket, msg: ServerToClientMessage): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }

  private sendError(ws: WebSocket, message: string): void {
    this.send(ws, { type: 'error', message });
  }

  private broadcastState(): void {
    for (const [playerId, ws] of this.playerToWs.entries()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      try {
        const state = this.engine.getClientState(playerId);
        this.send(ws, { type: 'state_update', state });
      } catch {
        // Player may have been removed
      }
    }
  }

  private handleDisconnect(ws: WebSocket): void {
    const playerId = this.wsToPlayer.get(ws);
    if (!playerId) return;
    this.wsToPlayer.delete(ws);

    if (this.playerToWs.get(playerId) === ws) {
      this.playerToWs.delete(playerId);
      if (this.engine.getPhase() === 'lobby') {
        this.engine.removePlayerInLobby(playerId);
      } else {
        this.engine.markDisconnected(playerId);
      }
      this.broadcastState();
    }
  }

  private requireHost(ws: WebSocket, playerId: string): boolean {
    if (!this.engine.isHost(playerId)) {
      this.sendError(ws, 'Only the host can perform this action.');
      return false;
    }
    return true;
  }

  private handleRawMessage(ws: WebSocket, raw: string): void {
    let msg: ClientToServerMessage;
    try {
      msg = JSON.parse(raw) as ClientToServerMessage;
    } catch {
      this.sendError(ws, 'Invalid JSON message.');
      return;
    }

    try {
      if (msg.type === 'join') {
        const { playerId } = this.engine.addOrReconnectPlayer(msg.name, msg.sessionToken);
        // Close any stale socket belonging to the same reconnecting player
        const oldWs = this.playerToWs.get(playerId);
        if (oldWs && oldWs !== ws) {
          this.wsToPlayer.delete(oldWs);
          oldWs.close();
        }
        this.wsToPlayer.set(ws, playerId);
        this.playerToWs.set(playerId, ws);
        this.broadcastState();
        return;
      }

      const playerId = this.wsToPlayer.get(ws);
      if (!playerId) {
        this.sendError(ws, 'You must join the lobby first.');
        return;
      }

      switch (msg.type) {
        case 'update_config':
          if (!this.requireHost(ws, playerId)) return;
          this.engine.updateConfig(msg.config);
          this.broadcastState();
          break;

        case 'import_list': {
          if (!this.requireHost(ws, playerId)) return;
          const parsed = parseCardList(msg.rawText, msg.filename);
          if (parsed.totalCards === 0) {
            this.sendError(ws, 'No valid cards found in the imported list.');
            return;
          }
          this.engine.importCardList(parsed.entries);
          this.resolveImportedCardsAsync(this.engine.getImportedUniqueNames());
          this.broadcastState();
          break;
        }

        case 'toggle_ready':
          this.engine.toggleReady(playerId, msg.ready);
          this.broadcastState();
          break;

        case 'add_bot':
          if (!this.requireHost(ws, playerId)) return;
          this.engine.addBot();
          this.broadcastState();
          break;

        case 'remove_bot':
          if (!this.requireHost(ws, playerId)) return;
          this.engine.removeBot(msg.botId);
          this.broadcastState();
          break;

        case 'kick_player': {
          if (!this.requireHost(ws, playerId)) return;
          const targetWs = this.playerToWs.get(msg.playerId);
          this.engine.kickPlayer(msg.playerId);
          if (targetWs) {
            this.send(targetWs, { type: 'kicked', reason: 'Removed by the host.' });
            this.wsToPlayer.delete(targetWs);
            this.playerToWs.delete(msg.playerId);
            targetWs.close();
          }
          this.broadcastState();
          break;
        }

        case 'start_draft':
          if (!this.requireHost(ws, playerId)) return;
          this.engine.startDraft();
          this.broadcastState();
          this.scheduleBotTurns();
          break;

        case 'submit_pick':
          this.engine.submitPick(playerId, msg.instanceIds);
          this.broadcastState();
          this.scheduleBotTurns();
          break;

        case 'return_to_lobby':
          if (!this.requireHost(ws, playerId)) return;
          this.engine.returnToLobby();
          if (this.botTimer) {
            clearTimeout(this.botTimer);
            this.botTimer = null;
          }
          this.broadcastState();
          break;

        default:
          this.sendError(ws, 'Unknown message type.');
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unexpected server error.';
      this.sendError(ws, message);
      if (!this.wsToPlayer.has(ws)) {
        ws.close(4000, message.slice(0, 120));
      }
    }
  }

  private scheduleBotTurns(): void {
    if (this.botTimer) return;
    const bots = this.engine.getBotIdsWithPack();
    if (bots.length === 0) return;

    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      const readyBots = this.engine.getBotIdsWithPack();
      let changed = false;
      for (const botId of readyBots) {
        if (this.engine.pickForBot(botId)) {
          changed = true;
        }
      }
      if (changed) {
        this.broadcastState();
        this.scheduleBotTurns();
      }
    }, this.botDelayMs);
  }

  private checkExpiredPicks(): void {
    const acted = this.engine.autoPickExpiredPlayers();
    if (acted.length > 0) {
      this.broadcastState();
      this.scheduleBotTurns();
    }
  }

  private resolveImportedCardsAsync(names: string[]): void {
    const importId = ++this.activeImportId;
    if (this.activeImportAbort) {
      this.activeImportAbort.abort();
      this.activeImportAbort = null;
    }

    if (!this.enableScryfall) {
      this.engine.setScryfallStatus({
        loading: false,
        resolved: 0,
        total: names.length,
        missing: 0,
      });
      return;
    }

    const controller = new AbortController();
    this.activeImportAbort = controller;

    this.engine.setScryfallStatus({
      loading: true,
      resolved: 0,
      total: names.length,
      missing: 0,
    });

    void this.scryfall
      .resolveCardNames(
        names,
        (progress, newlyResolved) => {
          if (importId !== this.activeImportId || controller.signal.aborted) return;
          this.engine.mergeCardMetadata(newlyResolved);
          this.engine.setScryfallStatus({
            loading: true,
            resolved: progress.resolved,
            total: progress.total,
            missing: progress.missing,
          });
          this.broadcastState();
        },
        controller.signal,
      )
      .then((result) => {
        if (importId !== this.activeImportId || controller.signal.aborted) return;
        this.activeImportAbort = null;
        this.engine.mergeCardMetadata(result.catalog);
        this.engine.setScryfallStatus({
          loading: false,
          resolved: result.resolved,
          total: names.length,
          missing: result.missing,
        });
        this.broadcastState();
      })
      .catch(() => {
        if (importId !== this.activeImportId || controller.signal.aborted) return;
        this.activeImportAbort = null;
        this.engine.setScryfallStatus({
          loading: false,
          resolved: 0,
          total: names.length,
          missing: names.length,
        });
        this.broadcastState();
      });
  }
}
