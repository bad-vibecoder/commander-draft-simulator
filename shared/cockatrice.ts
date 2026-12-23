import { BASIC_LAND_NAMES, BasicLandName, CardInstance } from './types';

export interface ExportDeckOptions {
  deckName: string;
  commanders: CardInstance[];
  mainboard: CardInstance[];
  sideboard: CardInstance[];
  basicLands: Record<BasicLandName, number>;
  commanderInSideboard: boolean;
  includeUnusedInSideboard: boolean;
  comments?: string;
}

const COLOR_TO_BASIC: Record<string, BasicLandName> = {
  W: 'Plains',
  U: 'Island',
  B: 'Swamp',
  R: 'Mountain',
  G: 'Forest',
};

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getExportCardName(card: CardInstance): string {
  return card.metadata?.cockatriceName?.trim() || card.name.trim();
}

function aggregateCards(cards: CardInstance[], extraBasics?: Record<BasicLandName, number>): Array<{ name: string; count: number }> {
  const counts = new Map<string, number>();
  for (const card of cards) {
    const name = getExportCardName(card);
    if (!name) continue;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  if (extraBasics) {
    for (const land of BASIC_LAND_NAMES) {
      const qty = Math.floor(extraBasics[land] ?? 0);
      if (qty > 0) {
        counts.set(land, (counts.get(land) ?? 0) + qty);
      }
    }
  }
  return Array.from(counts.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, count]) => ({ name, count }));
}

function splitZones(opts: ExportDeckOptions): {
  main: Array<{ name: string; count: number }>;
  side: Array<{ name: string; count: number }>;
} {
  const mainCards = opts.commanderInSideboard
    ? [...opts.mainboard]
    : [...opts.commanders, ...opts.mainboard];

  const sideCards: CardInstance[] = [];
  if (opts.commanderInSideboard) {
    sideCards.push(...opts.commanders);
  }
  if (opts.includeUnusedInSideboard) {
    sideCards.push(...opts.sideboard);
  }

  return {
    main: aggregateCards(mainCards, opts.basicLands),
    side: aggregateCards(sideCards),
  };
}

export function exportCockatriceCod(opts: ExportDeckOptions): string {
  const { main, side } = splitZones(opts);
  const deckName = opts.deckName.trim() || 'Commander Draft Deck';
  const comments = opts.comments ?? 'Exported from Commander Draft Simulator';

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<cockatrice_deck version="1">',
    `  <deckname>${escapeXml(deckName)}</deckname>`,
    `  <comments>${escapeXml(comments)}</comments>`,
    '  <zone name="main">',
  ];

  for (const card of main) {
    lines.push(`    <card number="${card.count}" name="${escapeXml(card.name)}"/>`);
  }

  lines.push('  </zone>');
  lines.push('  <zone name="side">');

  for (const card of side) {
    lines.push(`    <card number="${card.count}" name="${escapeXml(card.name)}"/>`);
  }

  lines.push('  </zone>');
  lines.push('</cockatrice_deck>');
  return lines.join('\n');
}

export function exportCockatriceDec(opts: ExportDeckOptions): string {
  const { main, side } = splitZones(opts);
  const lines: string[] = [];
  for (const card of main) {
    lines.push(`${card.count} ${card.name}`);
  }
  for (const card of side) {
    lines.push(`SB: ${card.count} ${card.name}`);
  }
  return lines.join('\n');
}

export function computeColorIdentity(commanders: CardInstance[]): Set<string> {
  const identity = new Set<string>();
  for (const cmd of commanders) {
    for (const c of cmd.metadata?.colorIdentity ?? []) {
      identity.add(c.toUpperCase());
    }
  }
  return identity;
}

export function isCardLegalInIdentity(card: CardInstance, identity: Set<string>): boolean {
  const cardIdentity = card.metadata?.colorIdentity ?? [];
  for (const c of cardIdentity) {
    if (!identity.has(c.toUpperCase())) return false;
  }
  return true;
}

export function emptyBasicLands(): Record<BasicLandName, number> {
  return {
    Plains: 0,
    Island: 0,
    Swamp: 0,
    Mountain: 0,
    Forest: 0,
    Wastes: 0,
  };
}

export function suggestBasicLands(
  mainboard: CardInstance[],
  commanders: CardInstance[],
  targetDeckSize = 60,
): Record<BasicLandName, number> {
  const result = emptyBasicLands();
  const needed = Math.max(0, targetDeckSize - mainboard.length - commanders.length);
  if (needed === 0) return result;

  const allowedColors = commanders.length > 0 ? computeColorIdentity(commanders) : null;
  const pipCounts: Record<string, number> = { W: 0, U: 0, B: 0, R: 0, G: 0 };
  const pipRegex = /\{([^}]+)\}/g;

  for (const card of [...commanders, ...mainboard]) {
    const manaCost = card.metadata?.manaCost ?? '';
    pipRegex.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pipRegex.exec(manaCost)) !== null) {
      const symbol = match[1].toUpperCase();
      const matchedColors = Array.from(symbol).filter((ch) => ch in pipCounts);
      if (matchedColors.length === 0) continue;
      const weight = matchedColors.length > 1 ? 0.5 : 1;
      for (const ch of matchedColors) {
        if (!allowedColors || allowedColors.has(ch)) {
          pipCounts[ch] += weight;
        }
      }
    }
  }

  let totalPips = Object.values(pipCounts).reduce((a, b) => a + b, 0);

  if (totalPips === 0) {
    const identity = computeColorIdentity(commanders);
    if (identity.size === 0) {
      result.Wastes = needed;
      return result;
    }
    for (const c of identity) {
      if (c in pipCounts) pipCounts[c] = 1;
    }
    totalPips = Object.values(pipCounts).reduce((a, b) => a + b, 0);
  }

  const activeColors = (['W', 'U', 'B', 'R', 'G'] as const).filter((c) => pipCounts[c] > 0);
  if (activeColors.length === 0) {
    result.Wastes = needed;
    return result;
  }

  // Largest remainder method for clean integer allocation
  const rawAllocations = activeColors.map((color) => {
    const exact = (pipCounts[color] / totalPips) * needed;
    const base = Math.floor(exact);
    return { color, base, remainder: exact - base };
  });

  let assigned = 0;
  for (const alloc of rawAllocations) {
    result[COLOR_TO_BASIC[alloc.color]] = alloc.base;
    assigned += alloc.base;
  }

  rawAllocations.sort((a, b) => b.remainder - a.remainder);
  let i = 0;
  while (assigned < needed) {
    const color = rawAllocations[i % rawAllocations.length].color;
    result[COLOR_TO_BASIC[color]] += 1;
    assigned++;
    i++;
  }

  return result;
}
