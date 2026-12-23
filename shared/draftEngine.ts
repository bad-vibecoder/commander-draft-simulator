import {
  CardInstance,
  CardListEntry,
  CardMetadata,
  ClientStateSnapshot,
  DEFAULT_DRAFT_CONFIG,
  DraftConfig,
  DraftPhase,
  Pack,
  PassDirection,
  PublicPlayerInfo,
  ScryfallStatus,
} from './types';
import { randomUUID } from 'node:crypto';

interface InternalPlayer {
  id: string;
  name: string;
  seat: number;
  sessionToken: string;
  connected: boolean;
  isBot: boolean;
  isHost: boolean;
  ready: boolean;
  packQueue: Pack[];
  pool: CardInstance[];
  pickDeadlineMs: number | null;
}

export interface DraftEngineOptions {
  rng?: () => number;
  now?: () => number;
}

const BOT_NAMES = [
  'Bot Urza',
  'Bot Jace',
  'Bot Liliana',
  'Bot Chandra',
  'Bot Nissa',
  'Bot Ajani',
  'Bot Teferi',
];

function clampInt(val: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(val)));
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export class DraftEngine {
  private readonly rng: () => number;
  private readonly now: () => number;

  private phase: DraftPhase = 'lobby';
  private config: DraftConfig = { ...DEFAULT_DRAFT_CONFIG };
  private players: InternalPlayer[] = [];
  private importedEntries: CardListEntry[] = [];
  private metadataCatalog: Map<string, CardMetadata> = new Map();
  private scryfallStatus: ScryfallStatus = {
    loading: false,
    resolved: 0,
    total: 0,
    missing: 0,
  };

  private packsByRound: Pack[][][] = [];
  private currentRound = 0;

  constructor(options: DraftEngineOptions = {}) {
    this.rng = options.rng ?? Math.random;
    this.now = options.now ?? Date.now;
  }

  getPhase(): DraftPhase {
    return this.phase;
  }

  getConfig(): DraftConfig {
    return { ...this.config };
  }

  getRequiredCardCount(): number {
    return this.config.playerCount * this.config.packCount * this.config.packSize;
  }

  getImportedCardCount(): number {
    return this.importedEntries.reduce((sum, entry) => sum + entry.count, 0);
  }

  getImportedUniqueNames(): string[] {
    return this.importedEntries.map((e) => e.name);
  }

  getPlayerIds(): string[] {
    return this.players.map((p) => p.id);
  }

  getPlayerById(playerId: string): PublicPlayerInfo | null {
    const p = this.players.find((pl) => pl.id === playerId);
    return p ? this.toPublicPlayerInfo(p) : null;
  }

  isHost(playerId: string): boolean {
    return this.players.some((p) => p.id === playerId && p.isHost);
  }

  setScryfallStatus(status: ScryfallStatus): void {
    this.scryfallStatus = { ...status };
  }

  mergeCardMetadata(entries: Record<string, CardMetadata>): void {
    for (const [key, meta] of Object.entries(entries)) {
      this.metadataCatalog.set(key.toLowerCase(), meta);
      this.metadataCatalog.set(meta.name.toLowerCase(), meta);
    }
  }

  private lookupMetadata(name: string): CardMetadata | undefined {
    return this.metadataCatalog.get(name.toLowerCase());
  }

  private attachMetadata(card: CardInstance): CardInstance {
    const meta = this.lookupMetadata(card.name);
    return meta ? { ...card, metadata: meta } : { ...card };
  }

  private reindexSeats(): void {
    this.players.forEach((p, idx) => {
      p.seat = idx;
    });
  }

  private nextBotName(): string {
    const used = new Set(this.players.map((p) => p.name));
    for (const candidate of BOT_NAMES) {
      if (!used.has(candidate)) return candidate;
    }
    return `Bot ${this.players.length + 1}`;
  }

  private makeUniqueName(baseName: string, excludePlayerId?: string): string {
    const taken = new Set(
      this.players
        .filter((p) => p.id !== excludePlayerId)
        .map((p) => p.name.toLowerCase()),
    );
    if (!taken.has(baseName.toLowerCase())) {
      return baseName;
    }
    let n = 2;
    while (true) {
      const candidate = `${baseName.slice(0, 24).trimEnd()} ${n}`;
      if (!taken.has(candidate.toLowerCase())) {
        return candidate;
      }
      n++;
    }
  }

  addOrReconnectPlayer(
    name: string,
    sessionToken?: string,
  ): { playerId: string; sessionToken: string; reconnected: boolean } {
    const cleanName = name.trim().slice(0, 28) || 'Player';

    if (sessionToken) {
      const existing = this.players.find((p) => p.sessionToken === sessionToken && !p.isBot);
      if (existing) {
        existing.connected = true;
        existing.name = this.makeUniqueName(cleanName, existing.id);
        return { playerId: existing.id, sessionToken: existing.sessionToken, reconnected: true };
      }
    }

    if (this.phase !== 'lobby') {
      throw new Error('Draft is already in progress. Cannot join as a new player.');
    }

    if (this.players.length >= this.config.playerCount) {
      throw new Error(`Lobby is full (${this.config.playerCount}/${this.config.playerCount} players).`);
    }

    const isFirstHuman = !this.players.some((p) => p.isHost);
    const player: InternalPlayer = {
      id: randomUUID(),
      name: this.makeUniqueName(cleanName),
      seat: this.players.length,
      sessionToken: randomUUID(),
      connected: true,
      isBot: false,
      isHost: isFirstHuman,
      ready: isFirstHuman,
      packQueue: [],
      pool: [],
      pickDeadlineMs: null,
    };

    this.players.push(player);
    this.reindexSeats();
    return { playerId: player.id, sessionToken: player.sessionToken, reconnected: false };
  }

  markDisconnected(playerId: string): void {
    const player = this.players.find((p) => p.id === playerId);
    if (!player) return;
    player.connected = false;
  }

  removePlayerInLobby(playerId: string): void {
    if (this.phase !== 'lobby') return;
    const idx = this.players.findIndex((p) => p.id === playerId);
    if (idx === -1) return;
    const [removed] = this.players.splice(idx, 1);
    if (removed.isHost) {
      const nextHuman = this.players.find((p) => !p.isBot);
      if (nextHuman) {
        nextHuman.isHost = true;
        nextHuman.ready = true;
      }
    }
    this.reindexSeats();
  }

  addBot(): PublicPlayerInfo {
    if (this.phase !== 'lobby') {
      throw new Error('Cannot add bots after the draft has started.');
    }
    if (this.players.length >= this.config.playerCount) {
      throw new Error('Lobby is already full.');
    }
    const bot: InternalPlayer = {
      id: randomUUID(),
      name: this.nextBotName(),
      seat: this.players.length,
      sessionToken: randomUUID(),
      connected: true,
      isBot: true,
      isHost: false,
      ready: true,
      packQueue: [],
      pool: [],
      pickDeadlineMs: null,
    };
    this.players.push(bot);
    this.reindexSeats();
    return this.toPublicPlayerInfo(bot);
  }

  removeBot(botId: string): void {
    if (this.phase !== 'lobby') {
      throw new Error('Cannot remove bots after the draft has started.');
    }
    const idx = this.players.findIndex((p) => p.id === botId && p.isBot);
    if (idx === -1) {
      throw new Error('Bot not found.');
    }
    this.players.splice(idx, 1);
    this.reindexSeats();
  }

  kickPlayer(targetId: string): void {
    if (this.phase !== 'lobby') {
      throw new Error('Cannot kick players after the draft has started.');
    }
    const idx = this.players.findIndex((p) => p.id === targetId);
    if (idx === -1) throw new Error('Player not found.');
    if (this.players[idx].isHost) throw new Error('Cannot kick the host.');
    this.players.splice(idx, 1);
    this.reindexSeats();
  }

  toggleReady(playerId: string, ready?: boolean): void {
    if (this.phase !== 'lobby') return;
    const player = this.players.find((p) => p.id === playerId);
    if (!player || player.isBot) return;
    player.ready = typeof ready === 'boolean' ? ready : !player.ready;
  }

  updateConfig(partial: Partial<DraftConfig>): DraftConfig {
    if (this.phase !== 'lobby') {
      throw new Error('Cannot change settings after the draft has started.');
    }
    const playerCount = clampInt(partial.playerCount, this.config.playerCount, 2, 8);
    if (playerCount < this.players.length) {
      throw new Error(`Cannot reduce seats below current player count (${this.players.length}).`);
    }
    const packCount = clampInt(partial.packCount, this.config.packCount, 1, 8);
    const packSize = clampInt(partial.packSize, this.config.packSize, 5, 30);
    const picksPerPass = clampInt(partial.picksPerPass, this.config.picksPerPass, 1, Math.min(5, packSize));
    const pickTimerSeconds = clampInt(partial.pickTimerSeconds, this.config.pickTimerSeconds, 0, 300);

    this.config = {
      playerCount,
      packCount,
      packSize,
      picksPerPass,
      pickTimerSeconds,
    };
    return { ...this.config };
  }

  importCardList(entries: CardListEntry[]): void {
    if (this.phase !== 'lobby') {
      throw new Error('Cannot import a new card list after the draft has started.');
    }
    this.importedEntries = entries
      .filter((e) => e.name.trim().length > 0 && e.count > 0)
      .map((e) => ({ name: e.name.trim(), count: Math.floor(e.count) }));
  }

  startDraft(): void {
    if (this.phase !== 'lobby') {
      throw new Error('Draft has already started.');
    }
    if (this.players.length < 2) {
      throw new Error('At least 2 players (or bots) are required to start.');
    }
    if (this.players.length !== this.config.playerCount) {
      throw new Error(
        `Waiting for players: ${this.players.length}/${this.config.playerCount} seated. Add bots or adjust player count.`,
      );
    }
    const disconnected = this.players.filter((p) => !p.isBot && !p.connected);
    if (disconnected.length > 0) {
      throw new Error(
        `Cannot start draft while player(s) are disconnected: ${disconnected.map((p) => p.name).join(', ')}.`,
      );
    }

    const required = this.getRequiredCardCount();
    const available = this.getImportedCardCount();
    if (available < required) {
      throw new Error(
        `Not enough cards imported: need ${required} cards (${this.config.playerCount} players × ${this.config.packCount} packs × ${this.config.packSize}), have ${available}.`,
      );
    }

    // Expand entries into unique CardInstance objects
    const expanded: CardInstance[] = [];
    for (const entry of this.importedEntries) {
      for (let i = 0; i < entry.count; i++) {
        expanded.push({
          instanceId: randomUUID(),
          name: entry.name,
        });
      }
    }

    const shuffled = shuffle(expanded, this.rng);
    let cursor = 0;

    this.packsByRound = [];
    for (let round = 0; round < this.config.packCount; round++) {
      const roundPacks: Pack[][] = [];
      for (let seat = 0; seat < this.config.playerCount; seat++) {
        const cards = shuffled.slice(cursor, cursor + this.config.packSize);
        cursor += this.config.packSize;
        roundPacks.push([
          {
            packId: randomUUID(),
            round,
            cards,
          },
        ]);
      }
      this.packsByRound.push(roundPacks);
    }

    for (const player of this.players) {
      player.pool = [];
      player.packQueue = [];
      player.pickDeadlineMs = null;
    }

    this.currentRound = 0;
    this.phase = 'drafting';
    this.dealCurrentRound();
  }

  private dealCurrentRound(): void {
    const roundPacks = this.packsByRound[this.currentRound];
    for (const player of this.players) {
      const initial = roundPacks[player.seat] ?? [];
      player.packQueue.push(...initial);
      this.updatePickDeadline(player);
    }
  }

  private updatePickDeadline(player: InternalPlayer): void {
    if (this.config.pickTimerSeconds > 0 && player.packQueue.length > 0 && !player.isBot) {
      if (player.pickDeadlineMs === null) {
        player.pickDeadlineMs = this.now() + this.config.pickTimerSeconds * 1000;
      }
    } else {
      player.pickDeadlineMs = null;
    }
  }

  getPassDirection(): PassDirection {
    return this.currentRound % 2 === 0 ? 'left' : 'right';
  }

  private getNextSeat(seat: number): number {
    const n = this.config.playerCount;
    return this.getPassDirection() === 'left' ? (seat + 1) % n : (seat - 1 + n) % n;
  }

  getRequiredPicksForPack(pack: Pack): number {
    return Math.min(this.config.picksPerPass, pack.cards.length);
  }

  submitPick(playerId: string, instanceIds: string[]): void {
    if (this.phase !== 'drafting') {
      throw new Error('Draft is not currently active.');
    }

    const player = this.players.find((p) => p.id === playerId);
    if (!player) {
      throw new Error('Player not found.');
    }

    const currentPack = player.packQueue[0];
    if (!currentPack) {
      throw new Error('No pack available to pick from.');
    }

    const required = this.getRequiredPicksForPack(currentPack);
    if (!Array.isArray(instanceIds) || instanceIds.length !== required) {
      throw new Error(`You must pick exactly ${required} card(s) from this pack.`);
    }

    const uniqueIds = new Set(instanceIds);
    if (uniqueIds.size !== instanceIds.length) {
      throw new Error('Duplicate card selections are not allowed.');
    }

    const picked: CardInstance[] = [];
    const remaining: CardInstance[] = [];

    for (const card of currentPack.cards) {
      if (uniqueIds.has(card.instanceId)) {
        picked.push(card);
      } else {
        remaining.push(card);
      }
    }

    if (picked.length !== required) {
      throw new Error('One or more selected cards are not in your current pack.');
    }

    player.pool.push(...picked);
    player.packQueue.shift();
    player.pickDeadlineMs = null;
    this.updatePickDeadline(player);

    if (remaining.length > 0) {
      const nextSeat = this.getNextSeat(player.seat);
      const nextPlayer = this.players.find((p) => p.seat === nextSeat);
      if (nextPlayer) {
        const wasEmpty = nextPlayer.packQueue.length === 0;
        nextPlayer.packQueue.push({
          ...currentPack,
          cards: remaining,
        });
        if (wasEmpty) {
          this.updatePickDeadline(nextPlayer);
        }
      }
    }

    const allQueuesEmpty = this.players.every((p) => p.packQueue.length === 0);
    if (allQueuesEmpty) {
      if (this.currentRound + 1 < this.config.packCount) {
        this.currentRound++;
        this.dealCurrentRound();
      } else {
        this.phase = 'deckbuilding';
        for (const p of this.players) {
          p.pickDeadlineMs = null;
        }
      }
    }
  }

  getBotIdsWithPack(): string[] {
    if (this.phase !== 'drafting') return [];
    return this.players.filter((p) => p.isBot && p.packQueue.length > 0).map((p) => p.id);
  }

  pickForBot(botId: string): boolean {
    if (this.phase !== 'drafting') return false;
    const bot = this.players.find((p) => p.id === botId && p.isBot);
    if (!bot || bot.packQueue.length === 0) return false;

    const pack = bot.packQueue[0];
    const required = this.getRequiredPicksForPack(pack);

    // Count colors already in bot's pool
    const colorCounts = new Map<string, number>();
    let hasCommander = false;
    for (const card of bot.pool) {
      const meta = this.lookupMetadata(card.name);
      if (meta?.canBeCommander) hasCommander = true;
      for (const c of meta?.colorIdentity ?? []) {
        colorCounts.set(c, (colorCounts.get(c) ?? 0) + 1);
      }
    }

    const scored = pack.cards.map((card) => {
      const meta = this.lookupMetadata(card.name);
      let score = this.rng() * 1.5;
      if (meta) {
        if (meta.canBeCommander && !hasCommander) {
          score += 6;
        } else if (meta.canBeCommander) {
          score += 1.5;
        }
        if (meta.rarity === 'mythic') score += 2.5;
        else if (meta.rarity === 'rare') score += 1.5;
        else if (meta.rarity === 'uncommon') score += 0.6;

        for (const c of meta.colorIdentity) {
          score += (colorCounts.get(c) ?? 0) * 0.45;
        }
        if (meta.colorIdentity.length === 0) {
          score += 1.2; // colorless mana rocks/lands are flexible
        }
        if (meta.cmc <= 3) score += 0.7;
      }
      return { instanceId: card.instanceId, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const chosenIds = scored.slice(0, required).map((s) => s.instanceId);
    this.submitPick(bot.id, chosenIds);
    return true;
  }

  autoPickExpiredPlayers(): string[] {
    if (this.phase !== 'drafting' || this.config.pickTimerSeconds <= 0) return [];
    const now = this.now();
    const acted: string[] = [];

    for (const player of this.players) {
      if (
        !player.isBot &&
        player.packQueue.length > 0 &&
        player.pickDeadlineMs !== null &&
        now >= player.pickDeadlineMs
      ) {
        const pack = player.packQueue[0];
        const required = this.getRequiredPicksForPack(pack);
        const randomIds = shuffle(pack.cards, this.rng)
          .slice(0, required)
          .map((c) => c.instanceId);
        this.submitPick(player.id, randomIds);
        acted.push(player.id);
      }
    }

    return acted;
  }

  returnToLobby(): void {
    this.phase = 'lobby';
    this.currentRound = 0;
    this.packsByRound = [];
    this.players = this.players.filter((p) => p.isBot || p.connected);
    if (!this.players.some((p) => p.isHost)) {
      const nextHuman = this.players.find((p) => !p.isBot);
      if (nextHuman) {
        nextHuman.isHost = true;
        nextHuman.ready = true;
      }
    }
    this.reindexSeats();
    for (const p of this.players) {
      p.packQueue = [];
      p.pool = [];
      p.pickDeadlineMs = null;
      p.ready = p.isBot || p.isHost;
    }
  }

  private toPublicPlayerInfo(player: InternalPlayer): PublicPlayerInfo {
    return {
      id: player.id,
      name: player.name,
      seat: player.seat,
      connected: player.connected,
      isBot: player.isBot,
      isHost: player.isHost,
      ready: player.ready,
      queueLength: player.packQueue.length,
      totalPicked: player.pool.length,
      isPicking: this.phase === 'drafting' && player.packQueue.length > 0,
    };
  }

  getClientState(playerId: string): ClientStateSnapshot {
    const player = this.players.find((p) => p.id === playerId);
    if (!player) {
      throw new Error('Player not found.');
    }

    const frontPack = this.phase === 'drafting' ? player.packQueue[0] ?? null : null;
    const projectedPack: Pack | null = frontPack
      ? {
          packId: frontPack.packId,
          round: frontPack.round,
          cards: frontPack.cards.map((c) => this.attachMetadata(c)),
        }
      : null;

    return {
      phase: this.phase,
      config: { ...this.config },
      currentRound: this.currentRound,
      passDirection: this.getPassDirection(),
      serverNowMs: this.now(),
      players: this.players.map((p) => this.toPublicPlayerInfo(p)),
      importedCardCount: this.getImportedCardCount(),
      requiredCardCount: this.getRequiredCardCount(),
      scryfallStatus: { ...this.scryfallStatus },
      self: {
        playerId: player.id,
        sessionToken: player.sessionToken,
        seat: player.seat,
        isHost: player.isHost,
        currentPack: projectedPack,
        requiredPicks: projectedPack ? this.getRequiredPicksForPack(projectedPack) : 0,
        pickDeadlineMs: player.pickDeadlineMs,
        pool: player.pool.map((c) => this.attachMetadata(c)),
      },
    };
  }
}
