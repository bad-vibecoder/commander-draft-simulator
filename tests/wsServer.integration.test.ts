import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { DraftServer } from '../electron/server';
import { SAMPLE_CUBE_TEXT } from '../shared/sampleCube';
import { ClientStateSnapshot, ServerToClientMessage } from '../shared/types';

interface TestClient {
  ws: WebSocket;
  lastState: ClientStateSnapshot | null;
  rawMessages: string[];
  waitFor: (predicate: (state: ClientStateSnapshot) => boolean, timeoutMs?: number) => Promise<ClientStateSnapshot>;
}

function connectClient(port: number): Promise<TestClient> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}`);
    const waiters: Array<{
      predicate: (state: ClientStateSnapshot) => boolean;
      resolve: (s: ClientStateSnapshot) => void;
    }> = [];

    const client: TestClient = {
      ws,
      lastState: null,
      rawMessages: [],
      waitFor(predicate, timeoutMs = 4000) {
        if (client.lastState && predicate(client.lastState)) {
          return Promise.resolve(client.lastState);
        }
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error('Timed out waiting for WS state')), timeoutMs);
          waiters.push({
            predicate,
            resolve: (s) => {
              clearTimeout(timer);
              res(s);
            },
          });
        });
      },
    };

    ws.on('message', (data) => {
      const raw = data.toString();
      client.rawMessages.push(raw);
      const msg = JSON.parse(raw) as ServerToClientMessage;
      if (msg.type === 'state_update') {
        client.lastState = msg.state;
        for (let i = waiters.length - 1; i >= 0; i--) {
          if (waiters[i].predicate(msg.state)) {
            const w = waiters[i];
            waiters.splice(i, 1);
            w.resolve(msg.state);
          }
        }
      }
    });

    ws.once('open', () => resolve(client));
    ws.once('error', reject);
  });
}

describe('DraftServer WebSocket Integration', () => {
  let server: DraftServer | null = null;
  const openClients: TestClient[] = [];

  afterEach(async () => {
    for (const c of openClients) {
      c.ws.close();
    }
    openClients.length = 0;
    if (server) {
      await server.stop();
      server = null;
    }
  });

  it('runs a full private 4-player Commander draft over WebSockets without leaking cards', async () => {
    server = new DraftServer({
      host: '127.0.0.1',
      port: 0,
      enableScryfall: false,
      botDelayMs: 10,
    });
    const port = await server.start();

    const names = ['Alice', 'Bob', 'Charlie', 'Dana'];
    for (const name of names) {
      const c = await connectClient(port);
      openClients.push(c);
      c.ws.send(JSON.stringify({ type: 'join', name }));
      await c.waitFor((s) => s.players.some((p) => p.name === name));
    }

    const host = openClients[0];
    host.ws.send(JSON.stringify({ type: 'import_list', rawText: SAMPLE_CUBE_TEXT }));
    await host.waitFor((s) => s.importedCardCount === 240);

    host.ws.send(JSON.stringify({ type: 'start_draft' }));
    await Promise.all(openClients.map((c) => c.waitFor((s) => s.phase === 'drafting')));

    // Track last pick submission key per player so we only submit once per new pack state
    const lastSubmittedKey = new Map<TestClient, string>();
    let steps = 0;

    while (openClients.some((c) => c.lastState?.phase !== 'deckbuilding') && steps < 400) {
      steps++;
      let sentAny = false;
      for (const c of openClients) {
        const s = c.lastState;
        if (!s || s.phase !== 'drafting' || !s.self.currentPack || s.self.requiredPicks === 0) {
          continue;
        }
        const key = `${s.self.currentPack.packId}:${s.self.currentPack.cards.length}`;
        if (lastSubmittedKey.get(c) === key) continue;
        lastSubmittedKey.set(c, key);

        const ids = s.self.currentPack.cards.slice(0, s.self.requiredPicks).map((card) => card.instanceId);
        c.ws.send(JSON.stringify({ type: 'submit_pick', instanceIds: ids }));
        sentAny = true;
      }
      if (sentAny) {
        await new Promise((r) => setTimeout(r, 15));
      } else {
        await new Promise((r) => setTimeout(r, 10));
      }
    }

    await Promise.all(openClients.map((c) => c.waitFor((s) => s.phase === 'deckbuilding')));

    const allCardIds = new Set<string>();
    for (const c of openClients) {
      expect(c.lastState!.self.pool.length).toBe(60);
      for (const card of c.lastState!.self.pool) {
        expect(allCardIds.has(card.instanceId)).toBe(false);
        allCardIds.add(card.instanceId);
      }
    }
    expect(allCardIds.size).toBe(240);

    // Privacy assertion: final deckbuilding snapshot for each client contains zero pool IDs from other players
    for (const c of openClients) {
      const serialized = JSON.stringify(c.lastState);
      for (const other of openClients) {
        if (other === c) continue;
        for (const card of other.lastState!.self.pool) {
          expect(serialized.includes(card.instanceId)).toBe(false);
        }
      }
    }
  }, 15000);

  it('closes unauthenticated WebSocket with code 4000 when join is rejected', async () => {
    server = new DraftServer({
      host: '127.0.0.1',
      port: 0,
      enableScryfall: false,
    });
    const port = await server.start();

    const host = await connectClient(port);
    openClients.push(host);
    host.ws.send(JSON.stringify({ type: 'join', name: 'Host' }));
    await host.waitFor((s) => s.players.length === 1);
    host.ws.send(JSON.stringify({ type: 'update_config', config: { playerCount: 2 } }));
    await host.waitFor((s) => s.config.playerCount === 2);

    const guest = await connectClient(port);
    openClients.push(guest);
    guest.ws.send(JSON.stringify({ type: 'join', name: 'Guest' }));
    await guest.waitFor((s) => s.players.length === 2);

    // Third player should receive error and be closed with code 4000
    const extraWs = new WebSocket(`ws://127.0.0.1:${port}`);
    const result = await new Promise<{ errorMsg: string | null; closeCode: number }>((resolve, reject) => {
      let errorMsg: string | null = null;
      const timer = setTimeout(() => reject(new Error('Timed out waiting for close')), 4000);
      extraWs.on('message', (data) => {
        const msg = JSON.parse(data.toString()) as ServerToClientMessage;
        if (msg.type === 'error') {
          errorMsg = msg.message;
        }
      });
      extraWs.once('close', (code) => {
        clearTimeout(timer);
        resolve({ errorMsg, closeCode: code });
      });
      extraWs.once('open', () => {
        extraWs.send(JSON.stringify({ type: 'join', name: 'Extra' }));
      });
    });

    expect(result.errorMsg).toMatch(/full/i);
    expect(result.closeCode).toBe(4000);
  });
});
