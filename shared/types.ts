export type DraftPhase = 'lobby' | 'drafting' | 'deckbuilding';

export type PassDirection = 'left' | 'right';

export type BasicLandName =
  | 'Plains'
  | 'Island'
  | 'Swamp'
  | 'Mountain'
  | 'Forest'
  | 'Wastes';

export const BASIC_LAND_NAMES: BasicLandName[] = [
  'Plains',
  'Island',
  'Swamp',
  'Mountain',
  'Forest',
  'Wastes',
];

export const DEFAULT_DRAFT_CONFIG: DraftConfig = {
  playerCount: 4,
  packCount: 3,
  packSize: 20,
  picksPerPass: 2,
  pickTimerSeconds: 0,
};

export interface DraftConfig {
  playerCount: number;
  packCount: number;
  packSize: number;
  picksPerPass: number;
  pickTimerSeconds: number;
}

export interface CardListEntry {
  name: string;
  count: number;
}

export interface CardMetadata {
  name: string;
  cockatriceName: string;
  manaCost: string;
  cmc: number;
  typeLine: string;
  oracleText: string;
  colors: string[];
  colorIdentity: string[];
  rarity: string;
  imageUrl: string | null;
  backImageUrl: string | null;
  backName: string | null;
  backOracleText: string | null;
  canBeCommander: boolean;
  layout: string;
}

export interface CardInstance {
  instanceId: string;
  name: string;
  metadata?: CardMetadata;
}

export interface Pack {
  packId: string;
  round: number;
  cards: CardInstance[];
}

export interface PublicPlayerInfo {
  id: string;
  name: string;
  seat: number;
  connected: boolean;
  isBot: boolean;
  isHost: boolean;
  ready: boolean;
  queueLength: number;
  totalPicked: number;
  isPicking: boolean;
}

export interface ScryfallStatus {
  loading: boolean;
  resolved: number;
  total: number;
  missing: number;
}

export interface ClientSelfState {
  playerId: string;
  sessionToken: string;
  seat: number;
  isHost: boolean;
  currentPack: Pack | null;
  requiredPicks: number;
  pickDeadlineMs: number | null;
  pool: CardInstance[];
}

export interface ClientStateSnapshot {
  phase: DraftPhase;
  config: DraftConfig;
  currentRound: number;
  passDirection: PassDirection;
  serverNowMs: number;
  players: PublicPlayerInfo[];
  importedCardCount: number;
  requiredCardCount: number;
  scryfallStatus: ScryfallStatus;
  self: ClientSelfState;
}

export type ClientToServerMessage =
  | { type: 'join'; name: string; sessionToken?: string }
  | { type: 'update_config'; config: Partial<DraftConfig> }
  | { type: 'import_list'; rawText: string; filename?: string }
  | { type: 'toggle_ready'; ready?: boolean }
  | { type: 'add_bot' }
  | { type: 'remove_bot'; botId: string }
  | { type: 'kick_player'; playerId: string }
  | { type: 'start_draft' }
  | { type: 'submit_pick'; instanceIds: string[] }
  | { type: 'return_to_lobby' };

export type ServerToClientMessage =
  | { type: 'state_update'; state: ClientStateSnapshot }
  | { type: 'error'; message: string }
  | { type: 'kicked'; reason: string };

export interface NetworkAddresses {
  tailscaleIp: string | null;
  lanIps: string[];
  hasTailscale: boolean;
}
