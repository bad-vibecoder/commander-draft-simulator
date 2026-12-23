import { useEffect, useMemo, useRef, useState } from 'react';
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

function isTextInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') {
    return true;
  }
  if (target instanceof HTMLInputElement) {
    return !['checkbox', 'radio', 'button', 'submit', 'reset', 'range'].includes(target.type);
  }
  return false;
}

function layoutKey(state: ClientStateSnapshot): string {
  const signature = state.self.pool
    .slice(0, 6)
    .map((c) => c.instanceId)
    .join(',');
  return `cmdDraft.deck.${state.self.playerId}.${signature}`;
}

function frontTypeLine(card: CardInstance): string {
  return (card.metadata?.typeLine ?? '').split('//')[0];
}

function loadSavedLayout(
  storageKey: string,
  poolMap: Map<string, CardInstance>,
): SavedDeckLayout {
  const defaults: SavedDeckLayout = {
    commanderIds: [],
    sideboardIds: [],
    basicLands: emptyBasicLands(),
    deckName: 'Commander Draft Deck',
  };
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<SavedDeckLayout>;
    return {
      commanderIds: Array.isArray(parsed.commanderIds)
        ? parsed.commanderIds.filter((id) => poolMap.has(id))
        : [],
      sideboardIds: Array.isArray(parsed.sideboardIds)
        ? parsed.sideboardIds.filter((id) => poolMap.has(id))
        : [],
      basicLands: { ...emptyBasicLands(), ...(parsed.basicLands ?? {}) },
      deckName: parsed.deckName || 'Commander Draft Deck',
    };
  } catch {
    return defaults;
  }
}

export function DeckbuilderScreen({ state, onReturnToLobby }: DeckbuilderScreenProps) {
  const pool = state.self.pool;
  const poolMap = useMemo(() => new Map(pool.map((c) => [c.instanceId, c])), [pool]);
  const storageKey = useMemo(() => layoutKey(state), [state]);

  const initialLayout = useMemo(() => loadSavedLayout(storageKey, poolMap), []);
  const [commanderIds, setCommanderIds] = useState<string[]>(initialLayout.commanderIds);
  const [sideboardIds, setSideboardIds] = useState<string[]>(initialLayout.sideboardIds);
  const [basicLands, setBasicLands] = useState<Record<BasicLandName, number>>(
    initialLayout.basicLands,
  );
  const [deckName, setDeckName] = useState(initialLayout.deckName);
  const hydratedKeyRef = useRef(storageKey);
  const [commanderInSideboard, setCommanderInSideboard] = useState(true);
  const [includeUnusedInSideboard, setIncludeUnusedInSideboard] = useState(false);
  const [viewMode, setViewMode] = useState<'curve' | 'grid'>('curve');
  const [inspectedCard, setInspectedCard] = useState<CardInstance | null>(null);
  const [hoveredCard, setHoveredCard] = useState<CardInstance | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Restore saved deck edits if the active pool storageKey changes after mount
  useEffect(() => {
    if (hydratedKeyRef.current === storageKey) return;
    const saved = loadSavedLayout(storageKey, poolMap);
    hydratedKeyRef.current = storageKey;
    setCommanderIds(saved.commanderIds);
    setSideboardIds(saved.sideboardIds);
    setBasicLands(saved.basicLands);
    setDeckName(saved.deckName);
  }, [storageKey, poolMap]);

  useEffect(() => {
    if (hydratedKeyRef.current !== storageKey) return;
    try {
      const payload: SavedDeckLayout = {
        commanderIds,
        sideboardIds,
        basicLands,
        deckName,
      };
      localStorage.setItem(storageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota or access errors
    }
  }, [storageKey, commanderIds, sideboardIds, basicLands, deckName]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setHoveredCard(null);
  }, [viewMode]);

  const showToast = (msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 2600);
  };

  const handleCardHover = (card: CardInstance) => {
    setHoveredCard(card);
    setInspectedCard(card);
  };

  const handleCardHoverEnd = (card: CardInstance) => {
    setHoveredCard((prev) => (prev?.instanceId === card.instanceId ? null : prev));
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

  const resolvedInspectedCard = useMemo(() => {
    if (!inspectedCard) return null;
    return poolMap.get(inspectedCard.instanceId) ?? inspectedCard;
  }, [inspectedCard, poolMap]);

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
      if (frontTypeLine(card).includes('Land')) {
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
    for (const c of [...commanders, ...mainboard]) {
      const t = frontTypeLine(c);
      if (t.includes('Land')) lands++;
      else if (t.includes('Creature')) creatures++;
      else noncreature++;
    }
    return { creatures, noncreature, lands };
  }, [commanders, mainboard, totalBasics]);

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
    setHoveredCard((prev) => (prev?.instanceId === card.instanceId ? null : prev));
  };

  const toggleSideboard = (card: CardInstance) => {
    setHoveredCard((prev) => (prev?.instanceId === card.instanceId ? null : prev));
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
    const movedSet = new Set(ids);
    setSideboardIds((prev) => Array.from(new Set([...prev, ...ids])));
    setHoveredCard((prev) => (prev && movedSet.has(prev.instanceId) ? null : prev));
    showToast(`Moved ${ids.length} off-color card(s) to sideboard.`);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key.toLowerCase() !== 'c') return;
      if (isTextInputTarget(e.target) || isTextInputTarget(document.activeElement)) return;
      if (!hoveredCard || !poolMap.has(hoveredCard.instanceId)) return;

      const latestCard = poolMap.get(hoveredCard.instanceId);
      if (!latestCard) return;

      e.preventDefault();
      const wasCommander = commanderSet.has(latestCard.instanceId);
      toggleCommander(latestCard);
      showToast(
        wasCommander
          ? `Removed "${latestCard.name}" from Commander Slot.`
          : `Set "${latestCard.name}" as Commander.`,
      );
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [hoveredCard, poolMap, commanderSet]);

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
                    <span className="muted-tiny">Hover a card + <kbd className="kbd">C</kbd></span>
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
                    Hover any card and press <kbd className="kbd">C</kbd>, or select it and click <strong>&ldquo;Set as Commander&rdquo;</strong> in the right inspector (supports up to 2 for Partner).
                  </div>
                ) : (
                  commanders.map((cmd) => (
                    <div key={cmd.instanceId} className="commander-mini">
                      <CardTile
                        card={cmd}
                        isCommander
                        onHover={handleCardHover}
                        onHoverEnd={handleCardHoverEnd}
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
              <span className="muted-tiny">Click to Sideboard / Cut • Hover + <kbd className="kbd">C</kbd> for Commander</span>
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
                              onHover={handleCardHover}
                              onHoverEnd={handleCardHoverEnd}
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
                      onHover={handleCardHover}
                      onHoverEnd={handleCardHoverEnd}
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
              <span className="muted-tiny">Click to move to Main Deck • Hover + <kbd className="kbd">C</kbd> for Commander</span>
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
                      onHover={handleCardHover}
                      onHoverEnd={handleCardHoverEnd}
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
          card={resolvedInspectedCard}
          actionLabel={
            resolvedInspectedCard
              ? commanderSet.has(resolvedInspectedCard.instanceId)
                ? 'Remove from Commander Slot'
                : 'Set as Commander'
              : undefined
          }
          onAction={resolvedInspectedCard ? () => toggleCommander(resolvedInspectedCard) : undefined}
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
