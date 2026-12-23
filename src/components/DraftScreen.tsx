import { useEffect, useMemo, useRef, useState } from 'react';
import { CardInstance, ClientStateSnapshot } from '@shared/types';
import { CardTile } from './CardTile';
import { CardInspector } from './CardInspector';

interface DraftScreenProps {
  state: ClientStateSnapshot;
  error: string | null;
  onClearError?: () => void;
  onSubmitPick: (instanceIds: string[]) => void;
}

type SortKey = 'default' | 'color' | 'cmc' | 'type' | 'rarity';

const RARITY_ORDER: Record<string, number> = {
  mythic: 0,
  rare: 1,
  uncommon: 2,
  common: 3,
};

function colorRank(card: CardInstance): number {
  const id = card.metadata?.colorIdentity ?? [];
  if (id.length === 0) return 7;
  if (id.length > 1) return 6;
  const map: Record<string, number> = { W: 1, U: 2, B: 3, R: 4, G: 5 };
  return map[id[0]] ?? 8;
}

function sortCards(cards: CardInstance[], key: SortKey): CardInstance[] {
  if (key === 'default') return cards;
  return [...cards].sort((a, b) => {
    if (key === 'color') {
      return colorRank(a) - colorRank(b) || a.name.localeCompare(b.name);
    }
    if (key === 'cmc') {
      return (a.metadata?.cmc ?? 99) - (b.metadata?.cmc ?? 99) || a.name.localeCompare(b.name);
    }
    if (key === 'type') {
      return (a.metadata?.typeLine ?? '').localeCompare(b.metadata?.typeLine ?? '') || a.name.localeCompare(b.name);
    }
    if (key === 'rarity') {
      return (
        (RARITY_ORDER[a.metadata?.rarity ?? 'common'] ?? 9) -
          (RARITY_ORDER[b.metadata?.rarity ?? 'common'] ?? 9) ||
        a.name.localeCompare(b.name)
      );
    }
    return 0;
  });
}

export function DraftScreen({ state, error, onClearError, onSubmitPick }: DraftScreenProps) {
  const pack = state.self.currentPack;
  const required = state.self.requiredPicks;

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [inspectedCard, setInspectedCard] = useState<CardInstance | null>(null);
  const [sortBy, setSortBy] = useState<SortKey>('default');
  const [search, setSearch] = useState('');
  const [cardSize, setCardSize] = useState(175);
  const [poolOpen, setPoolOpen] = useState(true);
  const [poolOnlyCommanders, setPoolOnlyCommanders] = useState(false);
  const [poolSort, setPoolSort] = useState<SortKey>('color');
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const clockOffsetRef = useRef(0);

  useEffect(() => {
    clockOffsetRef.current = state.serverNowMs - Date.now();
  }, [state.serverNowMs]);

  const resolvedInspectedCard = useMemo(() => {
    if (!inspectedCard) return null;
    return (
      pack?.cards.find((c) => c.instanceId === inspectedCard.instanceId) ??
      state.self.pool.find((c) => c.instanceId === inspectedCard.instanceId) ??
      inspectedCard
    );
  }, [inspectedCard, pack?.cards, state.self.pool]);

  // Reset selection when a new pack arrives
  useEffect(() => {
    setSelectedIds([]);
  }, [pack?.packId, pack?.cards.length]);

  useEffect(() => {
    if (!state.self.pickDeadlineMs) {
      setSecondsLeft(null);
      return;
    }
    const tick = () => {
      const serverNow = Date.now() + clockOffsetRef.current;
      const diff = Math.max(0, Math.ceil((state.self.pickDeadlineMs! - serverNow) / 1000));
      setSecondsLeft(diff);
    };
    tick();
    const id = window.setInterval(tick, 500);
    return () => window.clearInterval(id);
  }, [state.self.pickDeadlineMs]);

  const toggleCard = (card: CardInstance) => {
    setInspectedCard(card);
    setSelectedIds((prev) => {
      if (prev.includes(card.instanceId)) {
        return prev.filter((id) => id !== card.instanceId);
      }
      if (prev.length >= required) {
        if (required === 1) return [card.instanceId];
        return prev;
      }
      return [...prev, card.instanceId];
    });
  };

  const handleConfirm = () => {
    if (selectedIds.length !== required) return;
    onSubmitPick(selectedIds);
  };

  const filteredPack = useMemo(() => {
    const cards = pack?.cards ?? [];
    const q = search.trim().toLowerCase();
    const matched = q
      ? cards.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (c.metadata?.typeLine ?? '').toLowerCase().includes(q),
        )
      : cards;
    return sortCards(matched, sortBy);
  }, [pack, search, sortBy]);

  const displayedPool = useMemo(() => {
    let cards = state.self.pool;
    if (poolOnlyCommanders) {
      cards = cards.filter((c) => c.metadata?.canBeCommander);
    }
    return sortCards(cards, poolSort);
  }, [state.self.pool, poolOnlyCommanders, poolSort]);

  const canConfirm = pack !== null && selectedIds.length === required && required > 0;

  return (
    <div className="draft-screen">
      {/* Table Status Bar */}
      <header className="topbar draft-topbar">
        <div className="topbar-left">
          <div className="round-pill">
            Pack {state.currentRound + 1} / {state.config.packCount}
          </div>
          <div className="pass-pill">
            Passing {state.passDirection === 'left' ? '← Left' : '→ Right'}
          </div>
          {secondsLeft !== null && (
            <div className={`timer-pill ${secondsLeft <= 15 ? 'urgent' : ''}`}>
              {secondsLeft}s
            </div>
          )}
        </div>

        <div className="player-strip">
          {state.players.map((p) => (
            <div
              key={p.id}
              className={[
                'player-chip',
                p.id === state.self.playerId ? 'is-self' : '',
                p.isPicking ? 'is-picking' : 'is-waiting',
              ]
                .filter(Boolean)
                .join(' ')}
              title={`Picked: ${p.totalPicked} • Queued packs: ${p.queueLength}`}
            >
              <span className={`dot ${p.connected ? (p.isPicking ? 'dot-amber' : 'dot-green') : 'dot-red'}`} />
              <span className="chip-name">{p.name}</span>
              <span className="chip-meta">
                {p.queueLength > 0 ? `${p.queueLength} pack${p.queueLength > 1 ? 's' : ''}` : 'Wait'}
              </span>
            </div>
          ))}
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

      <div className="draft-body">
        <main className="draft-main">
          {/* Controls bar */}
          <div className="pack-toolbar">
            <div className="pack-toolbar-left">
              <strong>
                {pack ? `Pick ${required} Card${required > 1 ? 's' : ''} (${pack.cards.length} left)` : 'Waiting for Pack…'}
              </strong>
              <input
                type="text"
                className="search-input"
                placeholder="Filter pack…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              <select value={sortBy} onChange={(e) => setSortBy(e.target.value as SortKey)}>
                <option value="default">Pack Order</option>
                <option value="color">Sort: Color</option>
                <option value="cmc">Sort: CMC</option>
                <option value="type">Sort: Type</option>
                <option value="rarity">Sort: Rarity</option>
              </select>
              <label className="size-slider">
                <span>Size</span>
                <input
                  type="range"
                  min={130}
                  max={240}
                  value={cardSize}
                  onChange={(e) => setCardSize(Number(e.target.value))}
                />
              </label>
            </div>

            <button
              type="button"
              className="btn btn-primary"
              disabled={!canConfirm}
              onClick={handleConfirm}
            >
              Confirm Pick{required > 1 ? 's' : ''} ({selectedIds.length}/{required})
            </button>
          </div>

          {/* Active Pack Grid */}
          <div className="pack-area">
            {pack ? (
              <div
                className="card-grid"
                style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${cardSize}px, 1fr))` }}
              >
                {filteredPack.map((card) => {
                  const selIdx = selectedIds.indexOf(card.instanceId);
                  const isSelected = selIdx !== -1;
                  return (
                    <CardTile
                      key={card.instanceId}
                      card={card}
                      selectedOrder={isSelected ? selIdx + 1 : undefined}
                      dimmed={!isSelected && selectedIds.length >= required && required > 1}
                      onClick={() => toggleCard(card)}
                      onHover={setInspectedCard}
                    />
                  );
                })}
              </div>
            ) : (
              <div className="waiting-panel">
                <div className="spinner" />
                <h3>Waiting for next pack…</h3>
                <p className="muted">
                  Other players are making their private picks. Your next pack will appear automatically.
                </p>
              </div>
            )}
          </div>

          {/* Collapsible Drafted Pool Drawer */}
          <section className={`pool-drawer ${poolOpen ? 'open' : 'closed'}`}>
            <div className="pool-drawer-header">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setPoolOpen((o) => !o)}
              >
                {poolOpen ? '▾' : '▸'} My Drafted Pool ({state.self.pool.length} cards)
              </button>
              {poolOpen && (
                <div className="pool-controls">
                  <label className="checkbox-inline">
                    <input
                      type="checkbox"
                      checked={poolOnlyCommanders}
                      onChange={(e) => setPoolOnlyCommanders(e.target.checked)}
                    />
                    Commanders only
                  </label>
                  <select
                    value={poolSort}
                    onChange={(e) => setPoolSort(e.target.value as SortKey)}
                  >
                    <option value="color">Color</option>
                    <option value="cmc">CMC</option>
                    <option value="type">Type</option>
                    <option value="rarity">Rarity</option>
                    <option value="default">Pick Order</option>
                  </select>
                </div>
              )}
            </div>

            {poolOpen && (
              <div className="pool-strip">
                {displayedPool.length === 0 ? (
                  <div className="muted-tiny">No cards drafted yet.</div>
                ) : (
                  displayedPool.map((card) => (
                    <div key={card.instanceId} className="pool-card-item">
                      <CardTile
                        card={card}
                        onHover={setInspectedCard}
                        onClick={() => setInspectedCard(card)}
                      />
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        </main>

        <CardInspector
          card={resolvedInspectedCard}
          actionLabel={
            resolvedInspectedCard && pack?.cards.some((c) => c.instanceId === resolvedInspectedCard.instanceId)
              ? selectedIds.includes(resolvedInspectedCard.instanceId)
                ? 'Deselect Card'
                : selectedIds.length < required || required === 1
                  ? 'Select Card'
                  : undefined
              : undefined
          }
          onAction={
            resolvedInspectedCard && pack?.cards.some((c) => c.instanceId === resolvedInspectedCard.instanceId)
              ? () => toggleCard(resolvedInspectedCard)
              : undefined
          }
        />
      </div>
    </div>
  );
}
