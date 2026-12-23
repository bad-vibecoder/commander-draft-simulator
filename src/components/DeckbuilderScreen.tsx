import { useEffect, useMemo, useState } from 'react';
import {
  computeColorIdentity,
  emptyBasicLands,
  exportCockatriceCod,
  exportCockatriceDec,
  isCardLegalInIdentity,
  suggestBasicLands,
} from '@shared/cockatrice';
import {
  BASIC_LAND_NAMES,
  BasicLandName,
  CardInstance,
  ClientStateSnapshot,
} from '@shared/types';
import { CardInspector } from './CardInspector';
import { CardTile } from './CardTile';

interface DeckbuilderScreenProps {
  state: ClientStateSnapshot;
  onReturnToLobby: () => void;
}

interface SavedDeckLayout {
  commanderIds: string[];
  sideboardIds: string[];
  basicLands: Record<BasicLandName, number>;
  deckName: string;
}

const PIP_COLORS: Record<string, string> = {
  W: 'pip-w',
  U: 'pip-u',
  B: 'pip-b',
  R: 'pip-r',
  G: 'pip-g',
};

function layoutKey(state: ClientStateSnapshot): string {
  const signature = state.self.pool
    .slice(0, 6)
    .map((c) => c.instanceId)
    .join(',');
  return `cmdDraft.deck.${state.self.playerId}.${signature}`;
}

export function DeckbuilderScreen({ state, onReturnToLobby }: DeckbuilderScreenProps) {
  const pool = state.self.pool;
  const poolMap = useMemo(() => new Map(pool.map((c) => [c.instanceId, c])), [pool]);
  const storageKey = useMemo(() => layoutKey(state), [state]);

  const [commanderIds, setCommanderIds] = useState<string[]>([]);
  const [sideboardIds, setSideboardIds] = useState<string[]>([]);
  const [basicLands, setBasicLands] = useState<Record<BasicLandName, number>>(emptyBasicLands);
  const [deckName, setDeckName] = useState('Commander Draft Deck');
  const [commanderInSideboard, setCommanderInSideboard] = useState(true);
  const [includeUnusedInSideboard, setIncludeUnusedInSideboard] = useState(false);
  const [viewMode, setViewMode] = useState<'curve' | 'grid'>('curve');
  const [inspectedCard, setInspectedCard] = useState<CardInstance | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Restore saved deck edits for this exact drafted pool
  useEffect(() => {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as SavedDeckLayout;
        setCommanderIds(parsed.commanderIds.filter((id) => poolMap.has(id)));
        setSideboardIds(parsed.sideboardIds.filter((id) => poolMap.has(id)));
        setBasicLands({ ...emptyBasicLands(), ...parsed.basicLands });
        setDeckName(parsed.deckName || 'Commander Draft Deck');
      }
    } catch {
      // Ignore corrupt localStorage
    }
  }, [storageKey, poolMap]);

  useEffect(() => {
    const payload: SavedDeckLayout = {
      commanderIds,
      sideboardIds,
      basicLands,
      deckName,
    };
    localStorage.setItem(storageKey, JSON.stringify(payload));
  }, [storageKey, commanderIds, sideboardIds, basicLands, deckName]);

  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 2600);
  };

  const commanders = useMemo(
    () => commanderIds.map((id) => poolMap.get(id)).filter((c): c is CardInstance => Boolean(c)),
    [commanderIds, poolMap],
  );

  const sideboardSet = useMemo(() => new Set(sideboardIds), [sideboardIds]);
  const commanderSet = useMemo(() => new Set(commanderIds), [commanderIds]);

  const mainboard = useMemo(
    () => pool.filter((c) => !commanderSet.has(c.instanceId) && !sideboardSet.has(c.instanceId)),
    [pool, commanderSet, sideboardSet],
  );

  const sideboard = useMemo(
    () => pool.filter((c) => sideboardSet.has(c.instanceId) && !commanderSet.has(c.instanceId)),
    [pool, sideboardSet, commanderSet],
  );

  const colorIdentity = useMemo(() => computeColorIdentity(commanders), [commanders]);

  const totalBasics = useMemo(
    () => BASIC_LAND_NAMES.reduce((sum, l) => sum + (basicLands[l] ?? 0), 0),
    [basicLands],
  );

  const totalDeckCards = commanders.length + mainboard.length + totalBasics;

  const offColorMainboard = useMemo(() => {
    if (commanders.length === 0) return [];
    return mainboard.filter((c) => !isCardLegalInIdentity(c, colorIdentity));
  }, [mainboard, commanders.length, colorIdentity]);

  const cmcBuckets = useMemo(() => {
    const buckets: Record<string, CardInstance[]> = {
      '0-1': [],
      '2': [],
      '3': [],
      '4': [],
      '5': [],
      '6+': [],
      Lands: [],
    };
    for (const card of mainboard) {
      const typeLine = card.metadata?.typeLine ?? '';
      if (typeLine.includes('Land')) {
        buckets.Lands.push(card);
        continue;
      }
      const cmc = Math.floor(card.metadata?.cmc ?? 0);
      if (cmc <= 1) buckets['0-1'].push(card);
      else if (cmc === 2) buckets['2'].push(card);
      else if (cmc === 3) buckets['3'].push(card);
      else if (cmc === 4) buckets['4'].push(card);
      else if (cmc === 5) buckets['5'].push(card);
      else buckets['6+'].push(card);
    }
    return buckets;
  }, [mainboard]);

  const typeCounts = useMemo(() => {
    let creatures = 0;
    let lands = totalBasics;
    let noncreature = 0;
    for (const c of mainboard) {
      const t = c.metadata?.typeLine ?? '';
      if (t.includes('Land')) lands++;
      else if (t.includes('Creature')) creatures++;
      else noncreature++;
    }
    return { creatures, noncreature, lands };
  }, [mainboard, totalBasics]);

  const toggleCommander = (card: CardInstance) => {
    setCommanderIds((prev) => {
      if (prev.includes(card.instanceId)) {
        return prev.filter((id) => id !== card.instanceId);
      }
      if (prev.length >= 2) {
        return [prev[1], card.instanceId];
      }
      return [...prev, card.instanceId];
    });
    setSideboardIds((prev) => prev.filter((id) => id !== card.instanceId));
  };

  const toggleSideboard = (card: CardInstance) => {
    if (commanderSet.has(card.instanceId)) {
      setCommanderIds((prev) => prev.filter((id) => id !== card.instanceId));
      setSideboardIds((prev) => [...prev, card.instanceId]);
      return;
    }
    setSideboardIds((prev) =>
      prev.includes(card.instanceId)
        ? prev.filter((id) => id !== card.instanceId)
        : [...prev, card.instanceId],
    );
  };

  const moveOffColorToSideboard = () => {
    const ids = offColorMainboard.map((c) => c.instanceId);
    setSideboardIds((prev) => Array.from(new Set([...prev, ...ids])));
    showToast(`Moved ${ids.length} off-color card(s) to sideboard.`);
  };

  const adjustBasic = (land: BasicLandName, delta: number) => {
    setBasicLands((prev) => ({
      ...prev,
      [land]: Math.max(0, (prev[land] ?? 0) + delta),
    }));
  };

  const handleAutoFill = (target: number) => {
    const suggested = suggestBasicLands(mainboard, commanders, target);
    setBasicLands(suggested);
    showToast(`Suggested basics to reach ${target} cards.`);
  };

  const buildExportOpts = () => ({
    deckName,
    commanders,
    mainboard,
    sideboard,
    basicLands,
    commanderInSideboard,
    includeUnusedInSideboard,
  });

  const safeFilename = deckName.trim().replace(/[^a-zA-Z0-9-_ ]+/g, '') || 'commander-draft-deck';

  const handleSaveCod = async () => {
    const xml = exportCockatriceCod(buildExportOpts());
    if (window.desktopAPI) {
      const savedPath = await window.desktopAPI.saveDeckFile({
        defaultName: safeFilename,
        content: xml,
        extension: 'cod',
      });
      if (savedPath) showToast(`Saved ${savedPath}`);
    } else {
      downloadFallback(`${safeFilename}.cod`, xml, 'application/xml');
    }
  };

  const handleSaveDec = async () => {
    const dec = exportCockatriceDec(buildExportOpts());
    if (window.desktopAPI) {
      const savedPath = await window.desktopAPI.saveDeckFile({
        defaultName: safeFilename,
        content: dec,
        extension: 'dec',
      });
      if (savedPath) showToast(`Saved ${savedPath}`);
    } else {
      downloadFallback(`${safeFilename}.dec`, dec, 'text/plain');
    }
  };

  const handleCopyDec = async () => {
    const dec = exportCockatriceDec(buildExportOpts());
    if (window.desktopAPI) {
      await window.desktopAPI.copyToClipboard(dec);
    } else {
      await navigator.clipboard?.writeText(dec);
    }
    showToast('Copied Cockatrice deck list to clipboard.');
  };

  const handleExportFullPool = async () => {
    const xml = exportCockatriceCod({
      deckName: `${deckName} (Full Pool)`,
      commanders: [],
      mainboard: pool,
      sideboard: [],
      basicLands: emptyBasicLands(),
      commanderInSideboard: false,
      includeUnusedInSideboard: false,
    });
    if (window.desktopAPI) {
      const savedPath = await window.desktopAPI.saveDeckFile({
        defaultName: `${safeFilename}-full-pool`,
        content: xml,
        extension: 'cod',
      });
      if (savedPath) showToast(`Saved full pool to ${savedPath}`);
    } else {
      downloadFallback(`${safeFilename}-full-pool.cod`, xml, 'application/xml');
    }
  };

  return (
    <div className="deckbuilder-screen">
      <header className="topbar">
        <div className="topbar-left">
          <h2 className="topbar-title">Deckbuilder & Cockatrice Export</h2>
          <span className={`tag ${totalDeckCards === 60 ? 'tag-green' : 'tag-gold'}`}>
            {totalDeckCards} Cards in Deck
          </span>
          <span className="tag">
            {typeCounts.creatures} Creatures • {typeCounts.noncreature} Spells • {typeCounts.lands} Lands
          </span>
        </div>

        <div className="topbar-right">
          {state.self.isHost && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={onReturnToLobby}>
              Return to Lobby
            </button>
          )}
        </div>
      </header>

      {toast && <div className="toast-banner">{toast}</div>}

      <div className="deckbuilder-body">
        <main className="deckbuilder-main">
          {/* Top row: Commander Slot + Basic Lands + Export Controls */}
          <div className="deckbuilder-top-panels">
            <section className="panel commander-panel">
              <div className="panel-header">
                <h3>Commander Slot</h3>
                <div className="pip-row">
                  {commanders.length === 0 ? (
                    <span className="muted-tiny">Click any card&apos;s inspector button</span>
                  ) : colorIdentity.size === 0 ? (
                    <span className="pip pip-c">C</span>
                  ) : (
                    Array.from(colorIdentity).map((c) => (
                      <span key={c} className={`pip ${PIP_COLORS[c] ?? 'pip-c'}`}>
                        {c}
                      </span>
                    ))
                  )}
                </div>
              </div>

              <div className="commander-slots">
                {commanders.length === 0 ? (
                  <div className="commander-empty">
                    Select a Legendary Creature from your pool and click <strong>&ldquo;Set as Commander&rdquo;</strong> in the right inspector (supports up to 2 for Partner).
                  </div>
                ) : (
                  commanders.map((cmd) => (
                    <div key={cmd.instanceId} className="commander-mini">
                      <CardTile
                        card={cmd}
                        isCommander
                        onHover={setInspectedCard}
                        onClick={() => setInspectedCard(cmd)}
                      />
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="panel basics-panel">
              <div className="panel-header">
                <h3>Basic Lands ({totalBasics})</h3>
                <div className="basics-autofill">
                  <button
                    type="button"
                    className="btn btn-xs btn-secondary"
                    onClick={() => handleAutoFill(60)}
                  >
                    Fill to 60
                  </button>
                  <button
                    type="button"
                    className="btn btn-xs btn-ghost"
                    onClick={() => handleAutoFill(100)}
                  >
                    Fill to 100
                  </button>
                </div>
              </div>

              <div className="basics-grid">
                {BASIC_LAND_NAMES.map((land) => (
                  <div key={land} className="basic-row">
                    <span>{land}</span>
                    <div className="stepper">
                      <button type="button" onClick={() => adjustBasic(land, -1)}>
                        −
                      </button>
                      <strong>{basicLands[land]}</strong>
                      <button type="button" onClick={() => adjustBasic(land, 1)}>
                        +
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>

            <section className="panel export-panel">
              <div className="panel-header">
                <h3>Cockatrice Export</h3>
              </div>

              <input
                type="text"
                className="deck-name-input"
                value={deckName}
                onChange={(e) => setDeckName(e.target.value)}
                placeholder="Deck name"
              />

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={commanderInSideboard}
                  onChange={(e) => setCommanderInSideboard(e.target.checked)}
                />
                Put Commander(s) in Sideboard (Cockatrice standard)
              </label>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={includeUnusedInSideboard}
                  onChange={(e) => setIncludeUnusedInSideboard(e.target.checked)}
                />
                Include cut cards in Sideboard
              </label>

              <div className="export-buttons">
                <button type="button" className="btn btn-primary" onClick={handleSaveCod}>
                  Export .cod
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleSaveDec}>
                  Export .dec
                </button>
                <button type="button" className="btn btn-secondary" onClick={handleCopyDec}>
                  Copy List
                </button>
                <button type="button" className="btn btn-ghost" onClick={handleExportFullPool}>
                  Full Pool .cod
                </button>
              </div>
            </section>
          </div>

          {/* Main Deck toolbar */}
          <div className="pack-toolbar">
            <div className="pack-toolbar-left">
              <strong>Main Deck ({mainboard.length} drafted + {totalBasics} basics)</strong>
              <span className="muted-tiny">Click a card to move to Sideboard / Cut</span>
              {offColorMainboard.length > 0 && (
                <button
                  type="button"
                  className="btn btn-xs btn-warning"
                  onClick={moveOffColorToSideboard}
                >
                  Move {offColorMainboard.length} Off-Color to Sideboard
                </button>
              )}
            </div>

            <div className="view-toggle">
              <button
                type="button"
                className={`btn btn-xs ${viewMode === 'curve' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setViewMode('curve')}
              >
                CMC Curve
              </button>
              <button
                type="button"
                className={`btn btn-xs ${viewMode === 'grid' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setViewMode('grid')}
              >
                Card Grid
              </button>
            </div>
          </div>

          {/* Main Deck area */}
          <div className="deck-area">
            {viewMode === 'curve' ? (
              <div className="curve-columns">
                {Object.entries(cmcBuckets).map(([label, cards]) => (
                  <div key={label} className="curve-col">
                    <div className="curve-col-header">
                      <span>{label}</span>
                      <span className="muted-tiny">{cards.length}</span>
                    </div>
                    <div className="curve-stack">
                      {cards.map((card) => {
                        const offColor =
                          commanders.length > 0 && !isCardLegalInIdentity(card, colorIdentity);
                        return (
                          <div key={card.instanceId} className="curve-card-wrap">
                            <CardTile
                              card={card}
                              offColor={offColor}
                              onHover={setInspectedCard}
                              onClick={() => {
                                setInspectedCard(card);
                                toggleSideboard(card);
                              }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="card-grid deck-grid">
                {mainboard.map((card) => {
                  const offColor =
                    commanders.length > 0 && !isCardLegalInIdentity(card, colorIdentity);
                  return (
                    <CardTile
                      key={card.instanceId}
                      card={card}
                      offColor={offColor}
                      onHover={setInspectedCard}
                      onClick={() => {
                        setInspectedCard(card);
                        toggleSideboard(card);
                      }}
                    />
                  );
                })}
              </div>
            )}
          </div>

          {/* Sideboard / Cut Cards */}
          <section className="pool-drawer open">
            <div className="pool-drawer-header">
              <strong>Sideboard / Cut Cards ({sideboard.length})</strong>
              <span className="muted-tiny">Click any card to move back into Main Deck</span>
            </div>
            <div className="pool-strip">
              {sideboard.length === 0 ? (
                <div className="muted-tiny">No cut cards yet.</div>
              ) : (
                sideboard.map((card) => (
                  <div key={card.instanceId} className="pool-card-item">
                    <CardTile
                      card={card}
                      dimmed
                      onHover={setInspectedCard}
                      onClick={() => {
                        setInspectedCard(card);
                        toggleSideboard(card);
                      }}
                    />
                  </div>
                ))
              )}
            </div>
          </section>
        </main>

        <CardInspector
          card={inspectedCard}
          actionLabel={
            inspectedCard
              ? commanderSet.has(inspectedCard.instanceId)
                ? 'Remove from Commander Slot'
                : 'Set as Commander'
              : undefined
          }
          onAction={inspectedCard ? () => toggleCommander(inspectedCard) : undefined}
        />
      </div>
    </div>
  );
}

function downloadFallback(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
