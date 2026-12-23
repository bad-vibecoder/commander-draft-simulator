import { describe, expect, it } from 'vitest';
import { parseCardList } from '../shared/cardParser';

describe('parseCardList', () => {
  it('parses plain text, quantities, comments, headers, and set annotations', () => {
    const raw = `
      # My Commander Cube
      // Comments ignored
      Deck
      1 Sol Ring (CMR) 332 *F*
      2x Arcane Signet [CLB]
      Lightning Bolt
      SB: 1 Command Tower (CMR) 350
      Sideboard:
      1 Rhystic Study (WOT) 25
    `;

    const result = parseCardList(raw);
    expect(result.format).toBe('text');
    expect(result.totalCards).toBe(6);

    const byName = new Map(result.entries.map((e) => [e.name, e.count]));
    expect(byName.get('Sol Ring')).toBe(1);
    expect(byName.get('Arcane Signet')).toBe(2);
    expect(byName.get('Lightning Bolt')).toBe(1);
    expect(byName.get('Command Tower')).toBe(1);
    expect(byName.get('Rhystic Study')).toBe(1);
  });

  it('parses Cockatrice .cod XML with escaped characters', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<cockatrice_deck version="1">
  <deckname>Test</deckname>
  <zone name="main">
    <card number="1" name="Lim-Dûl&apos;s Vault"/>
    <card number="2" name="Fire // Ice"/>
    <card number="1" name="Sword of Fire &amp; Ice"/>
  </zone>
</cockatrice_deck>`;

    const result = parseCardList(xml, 'cube.cod');
    expect(result.format).toBe('cod');
    expect(result.totalCards).toBe(4);
    const byName = new Map(result.entries.map((e) => [e.name, e.count]));
    expect(byName.get("Lim-Dûl's Vault")).toBe(1);
    expect(byName.get('Fire // Ice')).toBe(2);
    expect(byName.get('Sword of Fire & Ice')).toBe(1);
  });

  it('parses CubeCobra CSV format', () => {
    const csv = `name,CMC,Type,Color
"Sol Ring",1,Artifact,C
"Teysa Karlov",4,"Legendary Creature — Human Advisor",WB
"Swords to Plowshares",1,Instant,W`;

    const result = parseCardList(csv, 'cubecobra.csv');
    expect(result.format).toBe('csv');
    expect(result.totalCards).toBe(3);
    expect(result.entries.map((e) => e.name)).toEqual([
      'Sol Ring',
      'Teysa Karlov',
      'Swords to Plowshares',
    ]);
  });

  it('handles UTF-8 BOM CSV, quoted multiline notes, and skips maybeboard rows', () => {
    const csv = `\uFEFFname,Quantity,Maybeboard,Notes
"Sol Ring",1,false,"Great ramp
staple"
"Counterspell",1,true,"Cut card"
"sol ring",1,false,""`;

    const result = parseCardList(csv, 'cube.csv');
    expect(result.format).toBe('csv');
    expect(result.totalCards).toBe(2);
    expect(result.entries).toEqual([{ name: 'Sol Ring', count: 2 }]);
  });

  it('ignores .cod token/maybe zones and decodes numeric XML entities', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<cockatrice_deck version="1">
  <zone name="main">
    <card number="1" name="Lim-D&#251;l&#x27;s Vault"/>
    <card number="1" name="Sol Ring"/>
  </zone>
  <zone name="side">
    <card number="1" name="Teysa Karlov"/>
  </zone>
  <zone name="tokens">
    <card number="5" name="Treasure"/>
  </zone>
  <zone name="maybeboard">
    <card number="1" name="Cut Card"/>
  </zone>
</cockatrice_deck>`;

    const result = parseCardList(xml, 'deck.cod');
    expect(result.format).toBe('cod');
    expect(result.totalCards).toBe(3);
    const byName = new Map(result.entries.map((e) => [e.name, e.count]));
    expect(byName.get("Lim-Dûl's Vault")).toBe(1);
    expect(byName.get('Sol Ring')).toBe(1);
    expect(byName.get('Teysa Karlov')).toBe(1);
    expect(byName.has('Treasure')).toBe(false);
    expect(byName.has('Cut Card')).toBe(false);
  });

  it('deduplicates plain text case-insensitively and strips Moxfield tags and star markers', () => {
    const raw = `
      1 Sol Ring (CMR) 332 ★ #Ramp #Artifact
      1 sol ring (C21) 263 *F* #FastMana
      1 Arcane Signet ★
    `;

    const result = parseCardList(raw);
    expect(result.format).toBe('text');
    expect(result.totalCards).toBe(3);
    expect(result.entries).toEqual([
      { name: 'Sol Ring', count: 2 },
      { name: 'Arcane Signet', count: 1 },
    ]);
  });
});
