import fs from 'node:fs/promises';
import path from 'node:path';
import { CardMetadata } from '../shared/types';

interface ScryfallCardFace {
  name?: string;
  mana_cost?: string;
  type_line?: string;
  oracle_text?: string;
  colors?: string[];
  image_uris?: {
    normal?: string;
    large?: string;
    small?: string;
  };
}

interface ScryfallCard {
  name: string;
  layout?: string;
  mana_cost?: string;
  cmc?: number;
  type_line?: string;
  oracle_text?: string;
  colors?: string[];
  color_identity?: string[];
  rarity?: string;
  image_uris?: {
    normal?: string;
    large?: string;
    small?: string;
  };
  card_faces?: ScryfallCardFace[];
}

interface ScryfallCollectionResponse {
  data?: ScryfallCard[];
  not_found?: Array<{ name?: string }>;
}

const SINGLE_FACE_COCKATRICE_LAYOUTS = new Set([
  'transform',
  'modal_dfc',
  'adventure',
  'flip',
  'meld',
  'double_faced_token',
  'reversible_card',
]);

const REQUEST_DELAY_MS = 110;
const CHUNK_SIZE = 75;
const HEADERS = {
  'User-Agent': 'CommanderDraftApp/1.0',
  Accept: 'application/json',
  'Content-Type': 'application/json',
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function mapScryfallCard(card: ScryfallCard): CardMetadata {
  const layout = card.layout ?? 'normal';
  const faces = card.card_faces ?? [];
  const frontFace = faces[0];
  const backFace = faces[1];

  const cockatriceName =
    SINGLE_FACE_COCKATRICE_LAYOUTS.has(layout) && frontFace?.name
      ? frontFace.name
      : card.name;

  const manaCost = card.mana_cost ?? frontFace?.mana_cost ?? '';
  const typeLine = card.type_line ?? frontFace?.type_line ?? '';
  const oracleText =
    card.oracle_text ??
    faces
      .map((f) => [f.name, f.oracle_text].filter(Boolean).join('\n'))
      .filter(Boolean)
      .join('\n---\n');

  const imageUrl =
    card.image_uris?.normal ??
    frontFace?.image_uris?.normal ??
    card.image_uris?.large ??
    frontFace?.image_uris?.large ??
    null;

  const backImageUrl =
    backFace?.image_uris?.normal ?? backFace?.image_uris?.large ?? null;

  const frontOracleLower = (frontFace?.oracle_text ?? card.oracle_text ?? '').toLowerCase();
  const frontTypeLine = frontFace?.type_line ?? card.type_line ?? '';
  const isLegendary = frontTypeLine.includes('Legendary');
  const canBeCommander =
    (isLegendary &&
      (frontTypeLine.includes('Creature') || frontTypeLine.includes('Background'))) ||
    frontOracleLower.includes('can be your commander');

  const colors =
    card.colors ??
    Array.from(
      new Set(faces.flatMap((f) => f.colors ?? [])),
    );

  return {
    name: card.name,
    cockatriceName,
    manaCost,
    cmc: typeof card.cmc === 'number' ? card.cmc : 0,
    typeLine,
    oracleText,
    colors,
    colorIdentity: card.color_identity ?? [],
    rarity: card.rarity ?? 'common',
    imageUrl,
    backImageUrl,
    backName: backFace?.name ?? null,
    backOracleText: backFace?.oracle_text ?? null,
    canBeCommander,
    layout,
  };
}

export class ScryfallService {
  private readonly cachePath: string | null;
  private cache: Map<string, CardMetadata> = new Map();
  private loaded = false;

  constructor(cacheDir?: string) {
    this.cachePath = cacheDir ? path.join(cacheDir, 'scryfall-cache.json') : null;
  }

  private async loadCache(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    if (!this.cachePath) return;
    try {
      const raw = await fs.readFile(this.cachePath, 'utf8');
      const parsed = JSON.parse(raw) as Record<string, CardMetadata>;
      for (const [k, v] of Object.entries(parsed)) {
        this.cache.set(k.toLowerCase(), v);
      }
    } catch {
      // Cache doesn't exist yet or is unreadable
    }
  }

  private async saveCache(): Promise<void> {
    if (!this.cachePath) return;
    try {
      await fs.mkdir(path.dirname(this.cachePath), { recursive: true });
      const obj: Record<string, CardMetadata> = {};
      for (const [k, v] of this.cache.entries()) {
        obj[k] = v;
      }
      await fs.writeFile(this.cachePath, JSON.stringify(obj), 'utf8');
    } catch {
      // Non-fatal cache write failure
    }
  }

  getCached(names: string[]): Record<string, CardMetadata> {
    const out: Record<string, CardMetadata> = {};
    for (const name of names) {
      const hit = this.cache.get(name.toLowerCase());
      if (hit) out[name.toLowerCase()] = hit;
    }
    return out;
  }

  async resolveCardNames(
    rawNames: string[],
    onProgress?: (
      progress: { resolved: number; total: number; missing: number },
      newlyResolved: Record<string, CardMetadata>,
    ) => void,
  ): Promise<{ catalog: Record<string, CardMetadata>; resolved: number; missing: number }> {
    await this.loadCache();

    const uniqueNames: string[] = [];
    const seen = new Set<string>();
    for (const n of rawNames) {
      const trimmed = n.trim();
      const key = trimmed.toLowerCase();
      if (!trimmed || seen.has(key)) continue;
      seen.add(key);
      uniqueNames.push(trimmed);
    }

    const total = uniqueNames.length;
    const catalog: Record<string, CardMetadata> = {};
    const uncached: string[] = [];
    let resolved = 0;
    let missing = 0;

    for (const name of uniqueNames) {
      const key = name.toLowerCase();
      const hit = this.cache.get(key);
      if (hit) {
        catalog[key] = hit;
        resolved++;
      } else {
        uncached.push(name);
      }
    }

    if (resolved > 0) {
      onProgress?.({ resolved, total, missing }, catalog);
    }

    const notFoundNames: string[] = [];

    for (let i = 0; i < uncached.length; i += CHUNK_SIZE) {
      const chunk = uncached.slice(i, i + CHUNK_SIZE);
      const batchUpdates: Record<string, CardMetadata> = {};

      try {
        const res = await fetch('https://api.scryfall.com/cards/collection', {
          method: 'POST',
          headers: HEADERS,
          body: JSON.stringify({
            identifiers: chunk.map((name) => ({ name })),
          }),
          signal: AbortSignal.timeout(12000),
        });

        if (!res.ok) {
          throw new Error(`Scryfall HTTP ${res.status}`);
        }

        const payload = (await res.json()) as ScryfallCollectionResponse;
        const foundLower = new Set<string>();

        for (const card of payload.data ?? []) {
          const meta = mapScryfallCard(card);
          const nameKey = meta.name.toLowerCase();
          this.cache.set(nameKey, meta);
          catalog[nameKey] = meta;
          batchUpdates[nameKey] = meta;
          foundLower.add(nameKey);

          const frontName = card.card_faces?.[0]?.name?.toLowerCase();
          if (frontName) {
            this.cache.set(frontName, meta);
            catalog[frontName] = meta;
            batchUpdates[frontName] = meta;
            foundLower.add(frontName);
          }
        }

        for (const nf of payload.not_found ?? []) {
          if (nf.name) {
            notFoundNames.push(nf.name);
          }
        }

        for (const name of chunk) {
          if (foundLower.has(name.toLowerCase())) {
            resolved++;
          }
        }
      } catch {
        // Offline or Scryfall unavailable: treat remaining chunk items as missing gracefully
        missing += chunk.length;
        onProgress?.({ resolved, total, missing }, batchUpdates);
        continue;
      }

      onProgress?.({ resolved, total, missing }, batchUpdates);
      if (i + CHUNK_SIZE < uncached.length) {
        await sleep(REQUEST_DELAY_MS);
      }
    }

    // Fuzzy fallback for any cards not found in exact collection lookup (capped to avoid long stalls)
    const fuzzyTargets = notFoundNames.slice(0, 40);
    for (const name of fuzzyTargets) {
      await sleep(REQUEST_DELAY_MS);
      try {
        const url = `https://api.scryfall.com/cards/named?fuzzy=${encodeURIComponent(name)}`;
        const res = await fetch(url, {
          headers: { 'User-Agent': HEADERS['User-Agent'], Accept: 'application/json' },
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) {
          missing++;
          onProgress?.({ resolved, total, missing }, {});
          continue;
        }
        const card = (await res.json()) as ScryfallCard;
        const meta = mapScryfallCard(card);
        const queryKey = name.toLowerCase();
        const nameKey = meta.name.toLowerCase();
        this.cache.set(queryKey, meta);
        this.cache.set(nameKey, meta);
        catalog[queryKey] = meta;
        catalog[nameKey] = meta;
        resolved++;
        onProgress?.({ resolved, total, missing }, { [queryKey]: meta, [nameKey]: meta });
      } catch {
        missing++;
        onProgress?.({ resolved, total, missing }, {});
      }
    }

    if (notFoundNames.length > fuzzyTargets.length) {
      missing += notFoundNames.length - fuzzyTargets.length;
      onProgress?.({ resolved, total, missing }, {});
    }

    await this.saveCache();
    return { catalog, resolved, missing };
  }
}
