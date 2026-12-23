import { CardListEntry } from './types';

export interface ParseResult {
  entries: CardListEntry[];
  totalCards: number;
  format: 'cod' | 'csv' | 'text';
}

const SECTION_HEADERS = new Set([
  'deck',
  'commander',
  'commanders',
  'sideboard',
  'maybeboard',
  'considering',
  'companion',
  'mainboard',
  'main',
  'about',
  'cards',
]);

function unescapeXml(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (match, hex: string) => {
      const code = Number.parseInt(hex, 16);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&#(\d+);/g, (match, dec: string) => {
      const code = Number.parseInt(dec, 10);
      return code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function addEntry(
  map: Map<string, { name: string; count: number }>,
  rawName: string,
  count: number,
): void {
  const name = rawName.trim().replace(/\s+/g, ' ');
  if (!name || !Number.isFinite(count) || count <= 0) return;
  const key = name.toLowerCase();
  const existing = map.get(key);
  if (existing) {
    existing.count += Math.floor(count);
  } else {
    map.set(key, { name, count: Math.floor(count) });
  }
}

function toEntries(
  map: Map<string, { name: string; count: number }>,
  format: ParseResult['format'],
): ParseResult {
  const entries: CardListEntry[] = [];
  let totalCards = 0;
  for (const entry of map.values()) {
    entries.push({ name: entry.name, count: entry.count });
    totalCards += entry.count;
  }
  return { entries, totalCards, format };
}

const SKIPPED_COD_ZONES = new Set(['tokens', 'token', 'maybe', 'maybeboard']);

function parseCodCardsFromFragment(
  fragment: string,
  map: Map<string, { name: string; count: number }>,
): void {
  const cardTagRegex = /<card\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = cardTagRegex.exec(fragment)) !== null) {
    const attrs = match[1];
    const nameMatch = attrs.match(/\bname\s*=\s*"([^"]+)"/i) ?? attrs.match(/\bname\s*=\s*'([^']+)'/i);
    if (!nameMatch) continue;
    const countMatch =
      attrs.match(/\bnumber\s*=\s*"(\d+)"/i) ??
      attrs.match(/\bnumber\s*=\s*'(\d+)'/i) ??
      attrs.match(/\bcount\s*=\s*"(\d+)"/i);
    const name = unescapeXml(nameMatch[1]);
    const count = countMatch ? parseInt(countMatch[1], 10) : 1;
    addEntry(map, name, count);
  }
}

function parseCodXml(rawText: string): ParseResult {
  const map = new Map<string, { name: string; count: number }>();
  const zoneRegex = /<zone\b([^>]*)>([\s\S]*?)<\/zone>/gi;
  let sawZone = false;
  let zoneMatch: RegExpExecArray | null;
  while ((zoneMatch = zoneRegex.exec(rawText)) !== null) {
    sawZone = true;
    const zoneAttrs = zoneMatch[1];
    const zoneNameMatch =
      zoneAttrs.match(/\bname\s*=\s*"([^"]*)"/i) ??
      zoneAttrs.match(/\bname\s*=\s*'([^']*)'/i);
    const zoneName = (zoneNameMatch?.[1] ?? '').trim().toLowerCase();
    if (SKIPPED_COD_ZONES.has(zoneName)) continue;
    parseCodCardsFromFragment(zoneMatch[2], map);
  }
  if (!sawZone) {
    parseCodCardsFromFragment(rawText, map);
  }
  return toEntries(map, 'cod');
}

function parseCsvRows(rawText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < rawText.length; i++) {
    const ch = rawText[i];
    if (ch === '"') {
      if (inQuotes && rawText[i + 1] === '"') {
        cell += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      row.push(cell.trim());
      cell = '';
    } else if ((ch === '\r' || ch === '\n') && !inQuotes) {
      if (ch === '\r' && rawText[i + 1] === '\n') {
        i++;
      }
      row.push(cell.trim());
      cell = '';
      if (row.some((c) => c.length > 0)) {
        rows.push(row);
      }
      row = [];
    } else {
      cell += ch;
    }
  }

  row.push(cell.trim());
  if (row.some((c) => c.length > 0)) {
    rows.push(row);
  }
  return rows;
}

function parseCsv(rawText: string): ParseResult {
  const map = new Map<string, { name: string; count: number }>();
  const rows = parseCsvRows(rawText);
  if (rows.length === 0) return { entries: [], totalCards: 0, format: 'csv' };

  const headers = rows[0].map((h) => h.toLowerCase());
  const nameIdx = headers.indexOf('name');
  const qtyIdx =
    headers.indexOf('quantity') !== -1
      ? headers.indexOf('quantity')
      : headers.indexOf('count');
  const maybeIdx = headers.indexOf('maybeboard');

  if (nameIdx === -1) {
    return parsePlainText(rawText);
  }

  for (let i = 1; i < rows.length; i++) {
    const cells = rows[i];
    if (maybeIdx !== -1 && (cells[maybeIdx] ?? '').toLowerCase() === 'true') {
      continue;
    }
    const name = cells[nameIdx] ?? '';
    const count = qtyIdx !== -1 && cells[qtyIdx] ? parseInt(cells[qtyIdx], 10) : 1;
    if (name) {
      addEntry(map, name, Number.isNaN(count) ? 1 : count);
    }
  }

  return toEntries(map, 'csv');
}

function cleanCardLineName(raw: string): string {
  let name = raw.trim();
  // Strip trailing Moxfield tags like #Ramp #Draw
  name = name.replace(/(?:\s+#[^\s]+)+$/g, '').trim();
  // Strip trailing foil/etched/altered/star markers like *F*, *E*, *A*, ★
  name = name.replace(/(?:\s+(?:\*[A-Z]{1,3}\*|★))+$/gi, '').trim();
  // Strip trailing Moxfield/MTGA set & collector number e.g. (CMR) 332 or (CMR) 332 *F*
  name = name
    .replace(/\s+\([A-Z0-9]{2,6}\)(?:\s+[A-Z0-9-]+)?(?:\s+(?:\*[A-Z]{1,3}\*|★))*$/i, '')
    .trim();
  // Strip trailing bracketed set code e.g. [CMR]
  name = name.replace(/\s+\[[A-Z0-9]{2,6}\](?:\s+[A-Z0-9-]+)?$/i, '').trim();
  return name;
}

function parsePlainText(rawText: string): ParseResult {
  const map = new Map<string, { name: string; count: number }>();
  const lines = rawText.split(/\r?\n/);

  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith('#') || line.startsWith('//')) continue;

    // Skip section headers like "Deck", "Sideboard:", "Commander"
    const normalizedHeader = line.replace(/:$/, '').trim().toLowerCase();
    if (SECTION_HEADERS.has(normalizedHeader)) continue;

    // Strip leading SB: prefix used in .dec files
    if (/^sb:\s*/i.test(line)) {
      line = line.replace(/^sb:\s*/i, '').trim();
    }

    let count = 1;
    let namePart = line;

    const qtyMatch = line.match(/^(\d+)\s*[xX]?\s+(.+)$/);
    if (qtyMatch) {
      count = parseInt(qtyMatch[1], 10);
      namePart = qtyMatch[2];
    }

    const cleanedName = cleanCardLineName(namePart);
    addEntry(map, cleanedName, count);
  }

  return toEntries(map, 'text');
}

function looksLikeCsv(rawText: string, filename?: string): boolean {
  if (filename?.toLowerCase().endsWith('.csv')) return true;
  const rows = parseCsvRows(rawText);
  if (rows.length === 0) return false;
  const headers = rows[0].map((h) => h.toLowerCase());
  return headers.includes('name') && headers.length >= 2;
}

export function parseCardList(rawText: string, filename?: string): ParseResult {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) {
    return { entries: [], totalCards: 0, format: 'text' };
  }

  if (filename?.toLowerCase().endsWith('.cod') || /<cockatrice_deck\b/i.test(trimmed)) {
    return parseCodXml(trimmed);
  }

  if (looksLikeCsv(trimmed, filename)) {
    return parseCsv(trimmed);
  }

  return parsePlainText(trimmed);
}
