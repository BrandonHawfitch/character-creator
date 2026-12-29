import { describe, expect, it } from 'vitest';
import { compute, levelDown, picksFor, prune } from '../shared/engine.ts';
import { checkFormula, evaluate } from '../shared/formula.ts';
import { PACK_LISTS, type Effect } from '../shared/types.ts';
import { c14, c24, gear, make } from './helpers.ts';

describe('formulas', () => {
  const env = { vars: { dex: 3, con: 2, classLevel: 5, armor: 'none', shield: false } };
  it('does arithmetic, tables and conditions', () => {
    expect(evaluate('10 + dex + con', env)).toBe(15);
    expect(evaluate('dex-1', env)).toBe(2);
    expect(evaluate('2 + 3 * 2 - 4 / 2', env)).toBe(6);
    expect(evaluate('step(classLevel, 1,2, 3,3, 6,4)', env)).toBe(3);
    expect(evaluate("armor == 'none' and not shield", env)).toBe(true);
  });
  it('rejects what it does not know', () => {
    expect(() => evaluate('process', env)).toThrow();
    expect(checkFormula('dex +')).toBeTruthy();
    expect(checkFormula('max(1, wis)')).toBeNull();
  });
});

describe('2014', () => {
  it('fighter 5, half-orc, chain mail, shield, longsword, defense', () => {
    const c = make(
      '2014',
      'fighter',
      5,
      [16, 12, 14, 10, 10, 8],
      {
        species: 'half-orc',
        choices: {
          'fighter/fighting-style': ['defense'],
          'fighter/asi-4': ['str', 'str'],
          'fighter/skills': ['athletics', 'perception'],
        },
      },
      { inventory: gear('chain-mail', 'shield', 'longsword') },
    );
    const s = compute(c, c14);
    expect(s.scores.str.value).toBe(20);
    expect(s.ac.value).toBe(19);
    expect(s.hp.value).toBe(10 + 4 * 6 + 5 * 2); // con 15
    expect(s.attacks[0]).toMatchObject({ damage: '1d8 + 5', versatile: undefined, at: 'main' });
    expect(s.attacks[0].toHit.value).toBe(8);
    expect(s.attacksPerAction).toBe(2);
    expect(s.saves.con.value).toBe(5);
    expect(s.skills.athletics.value).toBe(8);
    expect(s.skills.stealth.dis).toEqual(['Chain Mail']);
    expect(s.resources.map((r) => [r.id, r.max])).toEqual(
      expect.arrayContaining([
        ['second-wind', 1],
        ['action-surge', 1],
        ['relentless-endurance', 1],
      ]),
    );
  });
  it('barbarian: unarmored defense, rage as a switch', () => {
    const c = make('2014', 'barbarian', 5, [16, 14, 16, 8, 10, 8], {}, { inventory: gear('greataxe') });
    expect(compute(c, c14).ac.value).toBe(15);
    expect(compute(c, c14).speed.value).toBe(40);
    c.play.buffs = ['rage'];
    const s = compute(c, c14);
    expect(s.attacks[0].damage).toBe('1d12 + 5');
    expect(s.saves.str.adv).toEqual(['Rage']);
    expect(s.defenses.map((d) => d.value)).toContain('slashing');
  });
  it('monk loses unarmored defense with a shield, uses Dexterity and the martial arts die', () => {
    const c = make('2014', 'monk', 5, [10, 18, 14, 10, 16, 8], {}, { inventory: gear('quarterstaff') });
    let s = compute(c, c14);
    expect(s.ac.value).toBe(17);
    expect(s.speed.value).toBe(40);
    expect(s.attacks[0].toHit.value).toBe(7);
    expect(s.attacks.at(-1)!.damage).toBe('1d6 + 4');
    c.inventory.push(...gear('shield'));
    s = compute(c, c14);
    expect(s.ac.value).toBe(16);
  });
  it('wizard 5: slots, preparation, mage armor', () => {
    const c = make('2014', 'wizard', 5, [8, 14, 14, 16, 12, 10], { species: 'elf', subspecies: 'high-elf' });
    let s = compute(c, c14);
    expect(s.slots.slice(0, 4)).toEqual([4, 3, 2, 0]);
    expect(s.casters[0]).toMatchObject({ mode: 'spellbook', cantrips: 4, count: 8, maxSpellLevel: 3 });
    expect(s.casters[0].dc.value).toBe(14);
    expect(s.ac.value).toBe(13);
    c.play.buffs = ['mage-armor'];
    s = compute(c, c14);
    expect(s.ac.value).toBe(16);
  });
  it('multiclass slots, pact magic kept apart', () => {
    const c = make('2014', 'paladin', 3, [14, 10, 12, 10, 14, 16]);
    expect(compute(c, c14).slots[0]).toBe(3);
    c.build.levels.push(
      ...Array.from({ length: 3 }, () => ({ class: 'sorcerer', hp: 'avg' as const })),
      ...Array.from({ length: 2 }, () => ({ class: 'warlock', hp: 'avg' as const })),
    );
    const s = compute(c, c14);
    expect(s.slots.slice(0, 3)).toEqual([4, 3, 0]); // 1 + 3 = caster level 4
    expect(s.pact).toEqual({ count: 2, level: 1 });
    expect(s.level).toBe(8);
    expect(s.casters).toHaveLength(3);
  });
  it('warns about multiclass prerequisites', () => {
    const c = make('2014', 'fighter', 1, [16, 10, 14, 8, 10, 8]);
    c.build.levels.push({ class: 'wizard', hp: 'avg' });
    expect(compute(c, c14).warnings.join()).toMatch(/INT 13/);
  });
  it('half-elf bard: skills, expertise only on proficient skills, jack of all trades', () => {
    const c = make('2014', 'bard', 3, [8, 14, 12, 10, 12, 16], {
      species: 'half-elf',
      choices: {
        'half-elf/abilities': ['dex', 'con'],
        'bard/skills': ['persuasion', 'stealth', 'insight'],
        'bard/expertise': ['persuasion', 'stealth'],
      },
    });
    const s = compute(c, c14);
    expect(s.scores.cha.value).toBe(18);
    expect(s.skills.persuasion.value).toBe(8);
    expect(s.skills.arcana.value).toBe(1);
    const slot = s.allSlots.find((x) => x.key === 'bard/expertise')!;
    expect(picksFor(slot, c, c14, s).find((p) => p.id === 'arcana')!.locked).toMatch(/proficiency/);
    expect(s.slotsToFill.map((x) => x.key)).toContain('bard/subclass');
  });
  it('invocation prerequisites', () => {
    const c = make('2014', 'warlock', 5, [8, 14, 14, 10, 10, 16], {
      choices: { 'warlock/pact-boon': ['pact-of-the-tome'] },
    });
    const s = compute(c, c14);
    const picks = picksFor(
      s.allSlots.find((x) => x.key === 'warlock/invocations')!,
      c,
      c14,
      s,
    );
    expect(picks.find((p) => p.id === 'thirsting-blade')!.locked).toMatch(/blade/);
    expect(picks.find((p) => p.id === 'book-of-ancient-secrets')!.locked).toBeUndefined();
    expect(s.pact).toEqual({ count: 2, level: 3 });
  });
  it('levelling down drops what the level brought', () => {
    const c = make('2014', 'fighter', 4, [16, 12, 14, 10, 10, 8], {
      choices: { 'fighter/asi-4': ['str', 'str'], 'fighter/fighting-style': ['defense'], 'nonsense/x': ['y'] },
    });
    expect(levelDown(c, c14).build.choices).toEqual({ 'fighter/fighting-style': ['defense'] });
    expect(prune(c, c14).build.choices['nonsense/x']).toBeUndefined();
  });
  it('exhaustion', () => {
    const c = make('2014', 'fighter', 1, [16, 12, 14, 10, 10, 8]);
    c.play.exhaustion = 4;
    const s = compute(c, c14);
    expect(s.hp.value).toBe(6);
    expect(s.speed.value).toBe(15);
    expect(s.saves.str.dis).toBeTruthy();
  });
  it('an override wins and keeps the calculated value', () => {
    const c = make('2014', 'fighter', 1, [16, 12, 14, 10, 10, 8], {}, { overrides: { ac: 20 } });
    expect(compute(c, c14).ac).toMatchObject({ value: 20, calculated: 11 });
  });
});

describe('2024', () => {
  it('cleric with background increases, divine order and nested choices', () => {
    const c = make(
      '2024',
      'cleric',
      3,
      [14, 10, 14, 8, 15, 12],
      {
        species: 'dwarf',
        background: 'acolyte',
        choices: {
          'acolyte/abilities': ['wis', 'wis', 'cha'],
          'cleric/divine-order': ['protector'],
          'cleric/subclass': ['life-domain'],
        },
      },
      { inventory: gear('chain-mail', 'shield') },
    );
    const s = compute(c, c24);
    expect(s.scores.wis.value).toBe(17);
    expect(s.proficiencies.armor).toContain('heavy');
    expect(s.hp.value).toBe(8 + 5 * 2 + 2 * 3 + 3);
    expect(s.granted.map((g) => g.spell)).toEqual(expect.arrayContaining(['bless', 'aid']));
    expect(s.granted.map((g) => g.spell)).not.toContain('revivify');
    expect(s.casters[0].count).toBe(6);
    expect(s.slotsToFill.some((x) => x.key.startsWith('acolyte/magic-initiate'))).toBe(true);
  });
  it('subclasses start at 3, half casters at 1', () => {
    const s = compute(make('2024', 'paladin', 1, [16, 10, 14, 8, 10, 16]), c24);
    expect(s.slots[0]).toBe(2);
    expect(s.allSlots.some((x) => x.choice.kind === 'subclass')).toBe(false);
  });
  it('exhaustion lowers every d20 roll by 2 a level', () => {
    const c = make('2024', 'rogue', 1, [10, 16, 12, 10, 10, 10], {}, { inventory: gear('shortsword') });
    c.play.exhaustion = 2;
    const s = compute(c, c24);
    expect(s.attacks[0].toHit.value).toBe(5 - 4);
    expect(s.speed.value).toBe(20);
  });
  it('wood elf speed, fighting style feat, weapon mastery', () => {
    const c = make(
      '2024',
      'fighter',
      1,
      [16, 14, 14, 10, 10, 8],
      {
        species: 'elf',
        subspecies: 'elven-lineage-wood-elf',
        choices: {
          'fighter/fighting-style': ['archery'],
          'fighter/weapon-mastery': ['longbow', 'longsword', 'greataxe'],
        },
      },
      { inventory: gear('longbow') },
    );
    const s = compute(c, c24);
    expect(s.speed.value).toBe(35);
    expect(s.attacks[0].toHit.value).toBe(6);
    expect(s.attacks[0].mastery).toBe('Slow');
  });
});

describe('content', () => {
  it.each([c14, c24])('every formula, reference and level 1–20 character works ($edition)', (content) => {
    const bad: string[] = [];
    const walk = (o: unknown, at: string) => {
      if (Array.isArray(o)) o.forEach((x, i) => walk(x, `${at}[${i}]`));
      else if (o && typeof o === 'object') {
        const e = o as Record<string, unknown> & Effect;
        if (e.type === 'spell' && !content.spells[(e as { spell: string }).spell])
          bad.push(`${at}: no spell ${(e as { spell: string }).spell}`);
        for (const k of ['value', 'when', 'formula', 'prereq', 'max', 'count', 'die', 'maxSpellLevel']) {
          const f = (o as Record<string, unknown>)[k];
          if (typeof f === 'string' && !['proficiency', 'defense'].includes(e.type) && checkFormula(f))
            bad.push(`${at}.${k}: ${checkFormula(f)}`);
        }
        for (const [k, v] of Object.entries(o)) walk(v, `${at}.${k}`);
      }
    };
    for (const l of PACK_LISTS)
      if (l !== 'spells') for (const [id, e] of Object.entries(content[l])) walk(e, `${l}.${id}`);
    expect(bad).toEqual([]);
    for (const cls of Object.values(content.classes)) {
      for (let lv = 1; lv <= 20; lv++) {
        const subs = Object.values(content.subclasses).filter((s) => s.classId === cls.id);
        for (const sub of subs) {
          const c = make(content.edition, cls.id, lv, [14, 14, 14, 14, 14, 14], {
            choices: { [`${cls.id}/subclass`]: [sub.id] },
          });
          const s = compute(c, content);
          for (const slot of s.allSlots)
            if (
              slot.choice.kind !== 'expertise' &&
              !slot.choice.book && // needs a spellbook with something in it
              picksFor(slot, c, content, s).filter((p) => !p.locked).length < Math.min(1, slot.count)
            )
              bad.push(`${slot.key}: nothing to pick`);
        }
      }
    }
    expect([...new Set(bad)]).toEqual([]);
  });
});

describe('backgrounds', () => {
  it('Sage fixes Magic Initiate to the wizard list, and a doubled skill is pointed out', () => {
    const s = compute(
      make('2024', 'wizard', 1, [8, 13, 14, 15, 12, 10], {
        background: 'sage',
        choices: { 'wizard/skills': ['arcana', 'insight'] },
      }),
      c24,
    );
    expect(s.slotsToFill.map((x) => x.choice.label)).toContain('Magic Initiate cantrips (wizard)');
    expect(s.slotsToFill.map((x) => x.choice.label)).not.toContain('Magic Initiate spell list');
    expect(s.warnings.join()).toMatch(/Arcana comes from both Sage and Wizard/);
  });
});
