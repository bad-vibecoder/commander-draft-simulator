import { describe, expect, it } from 'vitest';
import {
  computeColorIdentity,
  emptyBasicLands,
  exportCockatriceCod,
  exportCockatriceDec,
  isCardLegalInIdentity,
  suggestBasicLands,
} from '../shared/cockatrice';
import { CardInstance } from '../shared/types';

function makeCard(
  id: string,
  name: string,
  colorIdentity: string[],
  manaCost = '',
  cockatriceName?: string,
): CardInstance {
  return {
    instanceId: id,
    name,
    metadata: {
      name,
      cockatriceName: cockatriceName ?? name,
      manaCost,
      cmc: 1,
      typeLine: 'Creature',
      oracleText: '',
      colors: colorIdentity,
      colorIdentity,
      rarity: 'rare',
      imageUrl: null,
      backImageUrl: null,
      backName: null,
      backOracleText: null,
      canBeCommander: false,
      layout: 'normal',
    },
  };
}

describe('Cockatrice Exporter & Helpers', () => {
  it('exports valid .cod XML with escaping and commander in sideboard', () => {
    const cmdr = makeCard('1', 'Teysa Karlov', ['W', 'B'], '{2}{W}{B}');
    const main = [
      makeCard('2', "Lim-Dûl's Vault", ['U', 'B'], '{U}{B}'),
      makeCard('3', 'Fire // Ice', ['U', 'R'], '{1}{R} // {1}{U}'),
      makeCard('4', 'Esika, God of the Tree // The Prismatic Bridge', ['W', 'U', 'B', 'R', 'G'], '{1}{G}{G}', 'Esika, God of the Tree'),
      makeCard('5', 'Sword of Fire & Ice', [], '{3}'),
    ];
    const basics = { ...emptyBasicLands(), Plains: 5, Swamp: 5 };

    const xml = exportCockatriceCod({
      deckName: 'Orzhov & Friends',
      commanders: [cmdr],
      mainboard: main,
      sideboard: [],
      basicLands: basics,
      commanderInSideboard: true,
      includeUnusedInSideboard: false,
    });

    expect(xml).toContain('<cockatrice_deck version="1">');
    expect(xml).toContain('<deckname>Orzhov &amp; Friends</deckname>');
    expect(xml).toContain('name="Lim-Dûl&apos;s Vault"');
    expect(xml).toContain('name="Fire // Ice"');
    expect(xml).toContain('name="Esika, God of the Tree"');
    expect(xml).toContain('name="Sword of Fire &amp; Ice"');
    expect(xml).toContain('<card number="5" name="Plains"/>');
    expect(xml).toContain('<zone name="side">');
    expect(xml).toContain('<card number="1" name="Teysa Karlov"/>');
  });

  it('exports .dec format with SB: prefix for commander', () => {
    const cmdr = makeCard('1', 'Krenko, Mob Boss', ['R'], '{2}{R}{R}');
    const main = [makeCard('2', 'Sol Ring', [], '{1}')];
    const dec = exportCockatriceDec({
      deckName: 'Krenko',
      commanders: [cmdr],
      mainboard: main,
      sideboard: [],
      basicLands: { ...emptyBasicLands(), Mountain: 10 },
      commanderInSideboard: true,
      includeUnusedInSideboard: false,
    });

    expect(dec).toContain('10 Mountain');
    expect(dec).toContain('1 Sol Ring');
    expect(dec).toContain('SB: 1 Krenko, Mob Boss');
  });

  it('checks color identity legality and suggests proportional basic lands', () => {
    const cmdr = makeCard('1', 'Teysa Karlov', ['W', 'B'], '{2}{W}{B}');
    const identity = computeColorIdentity([cmdr]);
    expect(isCardLegalInIdentity(makeCard('2', 'Sol Ring', []), identity)).toBe(true);
    expect(isCardLegalInIdentity(makeCard('3', 'Swords', ['W']), identity)).toBe(true);
    expect(isCardLegalInIdentity(makeCard('4', 'Counterspell', ['U']), identity)).toBe(false);

    const mainboard = [
      makeCard('a', 'W1', ['W'], '{W}{W}'),
      makeCard('b', 'B1', ['B'], '{B}'),
    ];
    const suggested = suggestBasicLands(mainboard, [cmdr], 23);
    const total = Object.values(suggested).reduce((a, b) => a + b, 0);
    expect(total).toBe(20); // 23 - 2 main - 1 cmdr
    expect(suggested.Plains).toBeGreaterThan(suggested.Swamp);
    expect(suggested.Island).toBe(0);
  });

  it('ignores off-color mainboard pips, supports colorless commanders, and weights hybrid/Phyrexian accurately', () => {
    const cmdr = makeCard('1', 'Teysa Karlov', ['W', 'B'], '{2}{W}{B}');
    const mainboard = [
      makeCard('a', 'Off-color UUU', ['U'], '{U}{U}{U}{U}'),
      makeCard('b', 'Phyrexian White', ['W'], '{W/P}'),
      makeCard('c', 'Monocolor Hybrid Black', ['B'], '{2/B}'),
      makeCard('d', 'True Hybrid WU', ['W', 'U'], '{W/U}'),
    ];
    // Teysa: W=1, B=1; Phyrexian W=+1; MonoHybrid B=+1; TrueHybrid W=+0.5 (U ignored)
    // Total W=2.5, B=2, U=0
    const suggested = suggestBasicLands(mainboard, [cmdr], 14); // 14 - 4 - 1 = 9 basics
    expect(suggested.Island).toBe(0);
    expect(suggested.Mountain).toBe(0);
    expect(suggested.Forest).toBe(0);
    expect(suggested.Plains).toBe(5);
    expect(suggested.Swamp).toBe(4);

    // Colorless commander ignores off-color mainboard pips and suggests Wastes
    const colorlessCmdr = makeCard('c1', 'Karn, Silver Golem', [], '{5}');
    const colorlessSuggested = suggestBasicLands(
      [makeCard('x', 'Counterspell', ['U'], '{U}{U}')],
      [colorlessCmdr],
      10,
    );
    expect(colorlessSuggested.Wastes).toBe(8);
    expect(colorlessSuggested.Island).toBe(0);
  });
});
