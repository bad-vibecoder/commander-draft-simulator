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
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

function addEntry(map: Map<string, number>, rawName: string, count: number): void {
  const name = rawName.trim().replace(/\s+/g, ' ');
  if (!name || !Number.isFinite(count) || count <= 0) return;
  map.set(name, (map.get(name) ?? 0) + Math.floor(count));
}

function toEntries(map: Map<string, number>, format: ParseResult['format']): ParseResult {
  const entries: CardListEntry[] = [];
  let totalCards = 0;
  for (const [name, count] of map.entries()) {
    entries.push({ name, count });
    totalCards += count;
  }
  return { entries, totalCards, format };
}

function parseCodXml(rawText: string): ParseResult {
  const map = new Map<string, number>();
  const cardTagRegex = /<card\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = cardTagRegex.exec(rawText)) !== null) {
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
  return toEntries(map, 'cod');
}

function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseCsv(rawText: string): ParseResult {
  const map = new Map<string, number>();
  const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { entries: [], totalCards: 0, format: 'csv' };

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
  const nameIdx = headers.indexOf('name');
  const qtyIdx =
    headers.indexOf('quantity') !== -1
      ? headers.indexOf('quantity')
      : headers.indexOf('count');

  if (nameIdx === -1) {
    return parsePlainText(rawText);
  }

  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvLine(lines[i]);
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
  // Strip trailing foil/etched/altered markers like *F*, *E*, *A*
  name = name.replace(/\s+\*[A-Z]{1,3}\*$/i, '').trim();
  // Strip trailing Moxfield/MTGA set & collector number e.g. (CMR) 332 or (CMR) 332 *F*
  name = name.replace(/\s+\([A-Z0-9]{2,6}\)(?:\s+[A-Z0-9-]+)?(?:\s+\*[A-Z]{1,3}\*)?$/i, '').trim();
  // Strip trailing bracketed set code e.g. [CMR]
  name = name.replace(/\s+\[[A-Z0-9]{2,6}\](?:\s+[A-Z0-9-]+)?$/i, '').trim();
  return name;
}

function parsePlainText(rawText: string): ParseResult {
  const map = new Map<string, number>();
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
  const firstLine = rawText.split(/\r?\n/).find((l) => l.trim().length > 0);
  if (!firstLine) return false;
  if (!firstLine.includes(',')) return false;
  const headers = parseCsvLine(firstLine).map((h) => h.toLowerCase());
  return headers.includes('name') && headers.length >= 2;
}

export function parseCardList(rawText: string, filename?: string): ParseResult {
  const trimmed = rawText.trim();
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
