import { describe, expect, it } from 'vitest';
import { importText } from '../shared/import/index.ts';
import { crText, modOf } from '../shared/monsters.ts';
import { ABILITIES, ABILITY_NAMES, SKILLS, type Monster } from '../shared/types.ts';
import { c14, c24 } from './helpers.ts';

const plus = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
const list = (o: Record<string, number> | undefined, name: (k: string) => string) =>
  Object.entries(o ?? {})
    .map(([k, v]) => `${name(k)} ${plus(v)}`)
    .join(', ');
const spelled = (l?: { name: string; text: string }[]) => (l ?? []).flatMap((p) => [`${p.name}. ${p.text}`]);
/** A stat block as the 2014 and 2024 books lay it out, and as people copy it. */
const as14 = (m: Monster) =>
  [
    m.name,
    `${m.size} ${m.type}, ${m.alignment}`,
    `Armor Class ${m.ac}`,
    `Hit Points ${m.hp} (${m.hpDice})`,
    `Speed ${m.speed}`,
    'STR DEX CON INT WIS CHA',
    ABILITIES.map((a) => `${m.scores[a]} (${plus(modOf(m.scores[a]))})`).join(' '),
    m.saves && `Saving Throws ${list(m.saves, (k) => ABILITY_NAMES[k as 'str'].slice(0, 3))}`,
    m.skills && `Skills ${list(m.skills, (k) => SKILLS[k].name)}`,
    m.resist && `Damage Resistances ${m.resist}`,
    m.immune && `Damage Immunities ${m.immune}`,
    m.conditionImmune && `Condition Immunities ${m.conditionImmune}`,
    `Senses ${m.senses}`,
    `Languages ${m.languages ?? '—'}`,
    `Challenge ${crText(m.cr)} (${m.xp} XP)`,
    ...spelled(m.traits),
    m.actions && 'Actions',
    ...spelled(m.actions),
    m.reactions && 'Reactions',
    ...spelled(m.reactions),
    m.legendary && 'Legendary Actions',
    m.legendary && `The ${m.name} can take 3 legendary actions, choosing from the options below.`,
    ...spelled(m.legendary),
  ]
    .filter(Boolean)
    .join('\n');
const as24 = (m: Monster) =>
  [
    m.name,
    `${m.size} ${m.type}, ${m.alignment}`,
    `AC ${m.ac} Initiative ${plus(modOf(m.scores.dex))} (${10 + modOf(m.scores.dex)})`,
    `HP ${m.hp} (${m.hpDice})`,
    `Speed ${m.speed}`,
    ...ABILITIES.map(
      (a) =>
        `${ABILITY_NAMES[a].slice(0, 3)} ${m.scores[a]} ${plus(modOf(m.scores[a]))} ${plus(m.saves?.[a] ?? modOf(m.scores[a]))}`,
    ),
    m.skills && `Skills ${list(m.skills, (k) => SKILLS[k].name)}`,
    `Senses ${m.senses}`,
    `Languages ${m.languages ?? 'None'}`,
    `CR ${crText(m.cr)} (XP ${m.xp}; PB ${plus(m.prof ?? 2)})`,
    m.traits && 'Traits',
    ...spelled(m.traits),
    m.actions && 'Actions',
    ...spelled(m.actions),
    m.bonus && 'Bonus Actions',
    ...spelled(m.bonus),
    m.reactions && 'Reactions',
    ...spelled(m.reactions),
    m.legendary && 'Legendary Actions',
    m.legendary && 'Legendary Action Uses: 3 (4 in Lair).',
    ...spelled(m.legendary),
  ]
    .filter(Boolean)
    .join('\n');

describe('stat blocks from text', () => {
  for (const [y, k, write] of [
    ['2014', c14, as14],
    ['2024', c24, as24],
  ] as const)
    it(`reads nearly every ${y} SRD monster back from its printed form`, () => {
      const wrong: string[] = [];
      for (const m of Object.values(k.monsters)) {
        const r = importText(write(m), k, { edition: y });
        const e = r.drafts[0]?.entry as Monster | undefined;
        const bad =
          !e || r.drafts[0].kind !== 'monster'
            ? 'not found'
            : ((['ac', 'hp', 'cr', 'xp', 'speed', 'name'] as const).find((f) => e[f] !== m[f]) ??
              (JSON.stringify(e.scores) !== JSON.stringify(m.scores)
                ? 'scores'
                : JSON.stringify(e.skills ?? {}) !== JSON.stringify(m.skills ?? {})
                  ? 'skills'
                  : (['traits', 'actions', 'bonus', 'reactions', 'legendary'] as const).flatMap((l) =>
                      (m[l] ?? []).filter((p) => !e[l]?.some((x) => x.name === p.name)).map((p) => p.name),
                    )[0])); // parts of an ability may be listed on their own
        if (bad) wrong.push(`${m.name}: ${bad}`);
      }
      if (wrong.length) console.log(y, wrong.length, wrong.slice(0, 25));
      expect(wrong.length).toBeLessThan(Object.keys(k.monsters).length * 0.05);
    });
  it('reads Markdown and several monsters at once', () => {
    const one = (n: string) =>
      `## ${n}\n*Small beast, unaligned*\n\n**Armor Class** 13 (natural armor)\n**Hit Points** 9 (2d6 + 2)\n**Speed** 30 ft., burrow 10 ft.\n\n| STR | DEX | CON | INT | WIS | CHA |\n|---|---|---|---|---|---|\n| 8 (-1) | 14 (+2) | 12 (+1) | 2 (-4) | 10 (+0) | 5 (-3) |\n\n**Senses** passive Perception 10\n**Languages** —\n**Challenge** 1/8 (25 XP)\n\n***Burrow Snap (Recharge 5-6).*** It pops up.\n\n### Actions\n***Nip.*** *Melee Weapon Attack:* +4 to hit, reach 5 ft., one target. *Hit:* 4 (1d4 + 2) piercing damage.`;
    const r = importText(`${one('Mole Pup')}\n\n${one('Mole Queen')}`, c14, { edition: '2014' });
    expect(r.drafts.map((d) => d.entry.name)).toEqual(['Mole Pup', 'Mole Queen']);
    expect(r.drafts[0].entry).toMatchObject({
      ac: 13,
      acNote: 'natural armor',
      hp: 9,
      hpDice: '2d6 + 2',
      cr: 0.125,
      scores: { str: 8, cha: 5 },
      traits: [{ name: 'Burrow Snap (Recharge 5-6)' }],
      actions: [{ name: 'Nip' }],
    });
  });
  it('reads Improved Initiative creatures, and leaves its characters out', () => {
    const imp = {
      Id: 'x',
      Name: 'Mud Imp',
      Source: 'Mine',
      Type: 'Small elemental, neutral evil',
      HP: { Value: 22, Notes: '(5d6 + 5)' },
      AC: { Value: 14, Notes: '(mud)' },
      InitiativeModifier: 1,
      Speed: ['30 ft.'],
      Abilities: { Str: 8, Dex: 13, Con: 12, Int: 6, Wis: 9, Cha: 7 },
      Saves: [{ Name: 'Dex', Modifier: 3 }],
      Skills: [{ Name: 'Stealth', Modifier: 5 }],
      DamageImmunities: ['poison'],
      Challenge: '1/2',
      Traits: [{ Name: 'Splash', Content: 'Mud.', Usage: 'Recharge 6' }],
      Actions: [{ Name: 'Fist', Content: '+3 to hit' }],
      Reactions: [],
      LegendaryActions: [],
      Description: '',
      Player: '',
    };
    const r = importText(
      JSON.stringify({
        'Creatures.x': imp,
        'Characters.y': { ...imp, Name: 'Bob', Player: 'player' },
        'Spells.z': { Name: 'Zap' },
      }),
      c14,
      { edition: '2014' },
    );
    expect(r.drafts.length).toBe(1);
    expect(r.drafts[0]).toMatchObject({
      kind: 'monster',
      entry: {
        id: 'mud-imp',
        hp: 22,
        hpDice: '5d6 + 5',
        ac: 14,
        saves: { dex: 3 },
        skills: { stealth: 5 },
        cr: 0.5,
        traits: [{ name: 'Splash (Recharge 6)' }],
      },
    });
  });
});
