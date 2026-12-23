import { describe, expect, it } from 'vitest';
import { DraftEngine } from '../shared/draftEngine';
import { SAMPLE_CUBE_CARDS } from '../shared/sampleCube';

function makeSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

describe('DraftEngine', () => {
  it('completes a full 4-player 3x20 pick-2 L-R-L draft with zero card loss or duplication and strict privacy', () => {
    const engine = new DraftEngine({ rng: makeSeededRng(42) });

    const players = ['Alice', 'Bob', 'Charlie', 'Dana'].map((name) =>
      engine.addOrReconnectPlayer(name),
    );
    expect(SAMPLE_CUBE_CARDS.length).toBe(240);
    engine.importCardList(SAMPLE_CUBE_CARDS.map((name) => ({ name, count: 1 })));
    engine.startDraft();

    expect(engine.getPhase()).toBe('drafting');
    expect(engine.getPassDirection()).toBe('left');

    const seenDirections = new Set<string>();
    let safety = 0;

    while (engine.getPhase() === 'drafting' && safety < 500) {
      safety++;
      seenDirections.add(engine.getPassDirection());

      // Check strict privacy across all players before picking
      const snapshots = players.map((p) => engine.getClientState(p.playerId));
      const allVisiblePackIds = new Map<string, string>();
      for (const snap of snapshots) {
        if (snap.self.currentPack) {
          for (const card of snap.self.currentPack.cards) {
            expect(allVisiblePackIds.has(card.instanceId)).toBe(false);
            allVisiblePackIds.set(card.instanceId, snap.self.playerId);
          }
        }
        // Snapshot should never contain any other player's pool or pack cards
        for (const other of snapshots) {
          if (other.self.playerId === snap.self.playerId) continue;
          const snapStr = JSON.stringify(snap);
          for (const poolCard of other.self.pool) {
            expect(snapStr.includes(poolCard.instanceId)).toBe(false);
          }
        }
      }

      // Every player with a pack submits required picks
      for (const snap of snapshots) {
        if (snap.self.currentPack && snap.self.requiredPicks > 0) {
          const ids = snap.self.currentPack.cards
            .slice(0, snap.self.requiredPicks)
            .map((c) => c.instanceId);
          engine.submitPick(snap.self.playerId, ids);
        }
      }
    }

    expect(engine.getPhase()).toBe('deckbuilding');
    expect(seenDirections.has('left')).toBe(true);
    expect(seenDirections.has('right')).toBe(true);

    const allDraftedIds = new Set<string>();
    for (const p of players) {
      const state = engine.getClientState(p.playerId);
      expect(state.self.pool.length).toBe(60);
      for (const card of state.self.pool) {
        expect(allDraftedIds.has(card.instanceId)).toBe(false);
        allDraftedIds.add(card.instanceId);
      }
    }
    expect(allDraftedIds.size).toBe(240);
  });

  it('handles uneven packSize/picksPerPass (e.g. 15 cards pick 2 ends with 1-card pick)', () => {
    const engine = new DraftEngine({ rng: makeSeededRng(7) });
    engine.updateConfig({ playerCount: 2, packCount: 1, packSize: 15, picksPerPass: 2 });
    const p1 = engine.addOrReconnectPlayer('P1');
    const p2 = engine.addOrReconnectPlayer('P2');

    engine.importCardList(SAMPLE_CUBE_CARDS.slice(0, 30).map((name) => ({ name, count: 1 })));
    engine.startDraft();

    let sawSingleFinalPick = false;
    while (engine.getPhase() === 'drafting') {
      for (const p of [p1, p2]) {
        const s = engine.getClientState(p.playerId);
        if (s.self.currentPack) {
          if (s.self.currentPack.cards.length === 1 && s.self.requiredPicks === 1) {
            sawSingleFinalPick = true;
          }
          const ids = s.self.currentPack.cards
            .slice(0, s.self.requiredPicks)
            .map((c) => c.instanceId);
          engine.submitPick(p.playerId, ids);
        }
      }
    }

    expect(sawSingleFinalPick).toBe(true);
    expect(engine.getClientState(p1.playerId).self.pool.length).toBe(15);
    expect(engine.getClientState(p2.playerId).self.pool.length).toBe(15);
  });

  it('supports bot picking and player reconnection preserving state', () => {
    const engine = new DraftEngine({ rng: makeSeededRng(99) });
    engine.updateConfig({ playerCount: 2, packCount: 1, packSize: 6, picksPerPass: 2 });
    const human = engine.addOrReconnectPlayer('Alice');
    const bot = engine.addBot();
    engine.importCardList(SAMPLE_CUBE_CARDS.slice(0, 12).map((name) => ({ name, count: 1 })));
    engine.startDraft();

    // Human picks 2 cards, disconnects, reconnects with sessionToken
    const before = engine.getClientState(human.playerId);
    const chosen = before.self.currentPack!.cards.slice(0, 2).map((c) => c.instanceId);
    engine.submitPick(human.playerId, chosen);
    engine.markDisconnected(human.playerId);

    const recon = engine.addOrReconnectPlayer('Alice', before.self.sessionToken);
    expect(recon.reconnected).toBe(true);
    expect(recon.playerId).toBe(human.playerId);
    expect(engine.getClientState(human.playerId).self.pool.length).toBe(2);

    // Bot picks
    expect(engine.pickForBot(bot.id)).toBe(true);
    expect(engine.getClientState(bot.id).self.pool.length).toBe(2);
  });

  it('prevents tokenless hijacking, deduplicates names, promotes ready host, and prunes disconnected seats on returnToLobby', () => {
    const fixedNow = 1_700_000_000_000;
    const engine = new DraftEngine({ rng: makeSeededRng(12), now: () => fixedNow });
    engine.updateConfig({ playerCount: 3, packCount: 1, packSize: 6, picksPerPass: 1 });

    const p1 = engine.addOrReconnectPlayer('Alice');
    const p2 = engine.addOrReconnectPlayer('Alice'); // duplicate name
    const p3 = engine.addOrReconnectPlayer('Bob');

    expect(engine.getPlayerById(p2.playerId)?.name).toBe('Alice 2');
    expect(engine.getClientState(p1.playerId).serverNowMs).toBe(fixedNow);

    // Host leaves lobby -> next human becomes host AND ready
    engine.removePlayerInLobby(p1.playerId);
    const promoted = engine.getPlayerById(p2.playerId);
    expect(promoted?.isHost).toBe(true);
    expect(promoted?.ready).toBe(true);

    // Re-add a third player and start draft
    engine.addOrReconnectPlayer('Charlie');
    engine.importCardList(SAMPLE_CUBE_CARDS.slice(0, 18).map((name) => ({ name, count: 1 })));
    engine.startDraft();

    // Disconnect Bob mid-draft
    engine.markDisconnected(p3.playerId);

    // Tokenless reconnect attempt with Bob's name must be rejected
    expect(() => engine.addOrReconnectPlayer('Bob')).toThrow(/already in progress/i);

    // Returning to lobby prunes disconnected Bob and reindexes seats
    engine.returnToLobby();
    expect(engine.getPlayerIds().includes(p3.playerId)).toBe(false);
    expect(engine.getPlayerIds().length).toBe(2);

    // If a player disconnects during lobby return edge case, startDraft rejects them
    engine.addBot();
    const charlieId = engine.getPlayerIds().find((id) => {
      const info = engine.getPlayerById(id);
      return info && info.name === 'Charlie';
    })!;
    engine.markDisconnected(charlieId);
    expect(() => engine.startDraft()).toThrow(/disconnected/i);
  });
});
