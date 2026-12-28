/** What a magic item does, from its description: bonuses, charges, spells, what it can be made from. */
import { ABILITIES, ABILITY_NAMES, type Action, type Item, type Mechanics } from '../types.ts';
import { DAMAGE, slug } from '../util.ts';
import { inferEffects, sentencesOf } from './effects.ts';

type Extra = Mechanics & Pick<Item, 'base' | 'bonus' | 'attuneIf' | 'attuneText'>;
const CLASSES = 'artificer|barbarian|bard|cleric|druid|fighter|monk|paladin|ranger|rogue|sorcerer|warlock|wizard';

/** "any sword", "medium or heavy, but not hide" → the ordinary items meant. */
function basesOf(first: string, items: Item[]): string[] {
  const m = /^\W*(weapons?|armor|shield)\s*\(([^)]*)\)/i.exec(first);
  const say = (m?.[2] ?? '').toLowerCase();
  const plain = items.filter((i) => i.kind !== 'magic');
  if (/^armor$/i.test(m?.[1] ?? '')) {
    if (/shield/.test(say)) return plain.filter((i) => i.kind === 'shield').map((i) => i.id);
    const not = /but not (\w+)|except (\w+)/.exec(say);
    const kinds = ['light', 'medium', 'heavy'].filter((k) => say.includes(k));
    const out = plain.filter(
      (i) =>
        i.armor &&
        (kinds.length ? kinds.includes(i.armor.kind) : say.includes(i.name.toLowerCase().replace(/ armor$/, ''))),
    );
    // "chain shirt" also contains "chain": prefer full names
    return out.filter((i) => !(not && i.name.toLowerCase().includes(not[1] ?? not[2]))).map((i) => i.id);
  }
  if (!/^weapon/i.test(m?.[1] ?? '')) return [];
  if (/ammunition|arrow|bolt/.test(say)) return [];
  const w = plain.filter((i) => i.kind === 'weapon' && i.weapon);
  if (/^(uncommon|rare|very rare)$/.test(say.trim()) || /any (simple or martial|weapon)?$|^any$/.test(say.trim()))
    return w.map((i) => i.id);
  if (/any melee/.test(say)) return w.filter((i) => !i.weapon!.ranged).map((i) => i.id);
  const SWORDS = ['greatsword', 'longsword', 'rapier', 'scimitar', 'shortsword'];
  const AXES = ['battleaxe', 'greataxe', 'handaxe', 'halberd'];
  const group = [
    ...(/sword/.test(say) && /any/.test(say)
      ? SWORDS.filter((x) => !/slashing/.test(say) || !['rapier', 'shortsword'].includes(x))
      : []),
    ...(/\baxe/.test(say) && /any/.test(say) ? AXES : []),
  ];
  if (group.length) return w.filter((i) => group.includes(i.id)).map((i) => i.id);
  return w.filter((i) => new RegExp(`\\b${i.name.toLowerCase()}\\b`).test(say)).map((i) => i.id);
}

export function itemMechanics(
  id: string,
  name: string,
  text: string,
  items: Item[],
  spellId?: (n: string) => string | undefined,
): { mechanics: Extra; notes: string[] } {
  const out: Extra = {};
  const body = text.replace(/\*\*/g, '').replace(/’/g, "'");
  const first = body.trim().slice(0, 260);
  const isWeapon = /^\W*weapon/i.test(first);
  const isArmor = /^\W*armor/i.test(first);
  const staff = /^\W*(staff|rod)/i.test(first);
  const base = /ammunition/i.test(name) ? [] : basesOf(first, items);
  if (base.length) out.base = base;
  const plus =
    /\+(\d) bonus to (?:the )?attack (?:rolls )?and damage rolls/i.exec(body) ??
    (isWeapon ? /\+(\d) bonus to attack rolls and damage rolls/i.exec(body) : null);
  if (isWeapon && plus) out.bonus = Number(plus[1]);
  // a magic staff is also a quarterstaff
  const asWeapon = staff && (plus ?? /\+(\d) bonus to attack rolls and damage rolls/i.exec(body));
  if (asWeapon) {
    out.bonus = Number(asWeapon[1]);
    out.base = [/^\W*rod/i.test(first) ? 'mace' : 'quarterstaff'];
  }
  const ac = /\+(\d) bonus to (?:your )?(?:AC|armor class)/i.exec(body);
  if (isArmor && ac && !/against/i.test(sentencesOf(body).find((s) => s.includes(ac[0])) ?? ''))
    out.bonus = Number(ac[1]);
  const named = /, \+(\d)$/.exec(name);
  if ((isWeapon || isArmor) && named) out.bonus = Number(named[1]);

  // only the wearer's lasting benefits: "While wearing this ring, you gain…"
  const worn = sentencesOf(body)
    .slice(0, 14)
    .map((s) =>
      s
        .replace(
          /^(?:while|when) (?:you(?:'re| are)? )?(?:wear|wearing|hold|holding|carrying|attuned to|bearing|wielding)[^,]*,\s*/i,
          '',
        )
        .replace(
          /\s*(?:while|when|as long as) (?:you(?:'re| are)? )?(?:wear|wearing|hold|holding|carrying|attuned)[^.,]*/i,
          '',
        ),
    )
    .filter(
      (s) =>
        !/\b(?:in addition to|instead|curse|cursed|sentient)\b/i.test(s) &&
        !/\+\d bonus to AC against/i.test(s) &&
        !(/\b(?:immun|resist)/i.test(s) && !/\byou\b/i.test(s)),
    )
    .join('\n');
  const score = new RegExp(
    `your (${Object.values(ABILITY_NAMES).join('|')})(?: score)? (?:is|changes to|becomes)(?: an?)? (\\d+)`,
    'i',
  ).exec(body);
  const potion = /\bpotion\b/i.test(`${name} ${first.slice(0, 60)}`);
  const read = /\b(?:manual|tome) of\b/i.test(name);
  const found = potion || read ? { effects: [], notes: [] } : inferEffects(name, worn, { spellId: () => undefined });
  let effects = found.effects.filter(
    (e) =>
      !(e.type === 'spell') &&
      !(e.type === 'advantage' && e.on === 'attack') &&
      !(e.type === 'ability' && isWeapon) &&
      !(
        e.type === 'bonus' &&
        (((isWeapon || isArmor) && e.target === 'ac') ||
          ((isWeapon || isArmor || asWeapon) && /^(attack|damage)/.test(e.target)))
      ),
  );
  if (score && !potion && !effects.some((e) => e.type === 'set' && e.target.startsWith('score.')))
    effects = [
      ...effects,
      {
        type: 'set',
        target: `score.${ABILITIES.find((a) => ABILITY_NAMES[a].toLowerCase() === score[1].toLowerCase())}`,
        value: score[2],
      },
    ];
  const extra =
    isWeapon && new RegExp(`(?:deals?|takes?|take) an extra (\\d+d\\d+) (${DAMAGE}) damage`, 'i').exec(body);
  const all = sentencesOf(body);
  const at = extra ? all.findIndex((s) => s.includes(extra[0])) : -1;
  const near = all.slice(Math.max(0, at - 1), at + 1).join(' ');
  const rare = /\b20\b/.test(all.slice(Math.max(0, at - 3), at + 1).join(' '));
  const always = extra && !rare && !/\bif\b|against|command word|ablaze|fiend|undead|giant|dragon|sworn/i.test(near);
  if (extra && always)
    effects = [...effects, { type: 'bonus', target: 'damage.this', value: `'${extra[1]} ${extra[2].toLowerCase()}'` }];
  if (extra && !always && !rare)
    out.buffs = [
      {
        id: `${id}-on`,
        name: /command word|ablaze/i.test(near) ? name : `${name}: extra damage`,
        text: all[at],
        effects: [{ type: 'bonus', target: 'damage.this', value: `'${extra[1]} ${extra[2].toLowerCase()}'` }],
      },
    ];
  if (effects.length) out.effects = effects;

  // ---- charges and what they are spent on
  const charges = /\bha(?:s|ve) (\d+) charges|\b(\d+) charges\b/i.exec(body);
  const n = charges?.[1] ?? charges?.[2];
  const actions: Action[] = [];
  if (n)
    out.resources = [
      {
        id,
        name: `${name} charges`,
        max: n,
        reset: /\bregains\b|\bdawn|\bdaily|long rest|each day/i.test(body) ? 'long' : 'none',
        ...(/regains (\d+d\d+(?: ?\+ ?\d+)?)/i.test(body)
          ? { regain: /regains (\d+d\d+(?: ?\+ ?\d+)?)/i.exec(body)![1] }
          : {}),
      },
    ];
  const spells = (s: string) => {
    const k = slug(s.replace(/^the /i, ''));
    return spellId ? spellId(s.trim()) : items.length ? k : undefined;
  };
  if (n)
    for (const m of body.matchAll(/([a-z][a-z'/ -]{3,36}?) \((\d+) charges?(?: per| for|,|\))/gi)) {
      const sp = spells(m[1].replace(/^.*?\b(?:or|spells|following spells from it|and|cast)\s+/i, ''));
      if (sp && !actions.some((a) => a.spell === sp))
        actions.push({
          id: `${id}-${sp}`,
          name: `${name}: ${sp.replace(/-/g, ' ')}`,
          time: 'action',
          uses: id,
          cost: m[2],
          spell: sp,
        });
    }
  // 2024 tables run together: "Burning Hands 1 Fireball 3"
  if (n && !actions.length)
    for (const m of body.matchAll(
      /((?:[A-Z][a-z']+)(?:[ /](?:of|the|and|[A-Z][a-z']+))*)[^\w.]{1,6}(\d+)(?= |\n|[A-Z]|$|,)/g,
    )) {
      const ws = m[1].split(' ');
      for (let i = 0; i < ws.length; i++) {
        const sp = spells(ws.slice(i).join(' '));
        if (sp && Number(m[2]) <= 9) {
          if (!actions.some((a) => a.spell === sp))
            actions.push({
              id: `${id}-${sp}`,
              name: `${name}: ${sp.replace(/-/g, ' ')}`,
              time: 'action',
              uses: id,
              cost: m[2],
              spell: sp,
            });
          break;
        }
      }
    }
  if (!actions.length)
    for (const m of body.matchAll(
      /cast (?:the )?([a-z][a-z'/ -]{3,36}?)(?: spell)?(?: \([^)]*\))?(?: from (?:it|the \w+)| on yourself| at will| using| with (?:it|this)|[,.])/gi,
    )) {
      const sp = spells(m[1]);
      if (!sp || actions.some((a) => a.spell === sp)) continue;
      actions.push({
        id: `${id}-${sp}`,
        name: `${name}: ${sp.replace(/-/g, ' ')}`,
        time: /bonus action/i.test(body.slice(Math.max(0, (m.index ?? 0) - 160), m.index)) ? 'bonus' : 'action',
        spell: sp,
        ...(n ? { uses: id } : {}),
      });
      if (!n && /can't be used again until|once (?:per|each) day|until the next dawn/i.test(body)) {
        out.resources = [{ id, name, max: '1', reset: 'long' }];
        actions.at(-1)!.uses = id;
      }
    }
  // ---- drink it, throw it
  const heal = /regains? (\d+d\d+(?: ?\+ ?\d+)?) hit points/i.exec(body);
  const running = Object.entries({ speed: 'haste', growth: 'enlarge-reduce', flying: 'fly', heroism: 'bless' }).find(
    ([k]) => new RegExp(`of ${k}$`, 'i').test(name),
  )?.[1];
  const resist = potion && new RegExp(`resistance to (${DAMAGE}) damage`, 'i').exec(body)?.[1];
  if (resist)
    out.buffs = [
      {
        id: `${id}-drunk`,
        name,
        text: 'Lasts 1 hour.',
        effects: [{ type: 'defense', kind: 'resistance', value: resist.toLowerCase() }],
      },
    ];
  if (potion)
    actions.push({
      id: `${id}-drink`,
      name: `Drink ${name}`,
      time: 'action',
      consume: true,
      ...(heal ? { roll: heal[1], effect: 'heal' as const } : {}),
      ...(running
        ? { buff: running }
        : resist || (/giant strength/i.test(name) && score)
          ? { buff: `${id}-drunk` }
          : {}),
    });
  if (potion && /giant strength/i.test(name) && score)
    out.buffs = [
      {
        id: `${id}-drunk`,
        name,
        text: 'Lasts 1 hour.',
        effects: [{ type: 'set', target: 'score.str', value: score[2] }],
      },
    ];
  if (actions.length) out.actions = actions;

  const who = /requires attunement by (?:an? )?([^)\n]+)/i.exec(body)?.[1].trim();
  if (who) {
    out.attuneText = who.slice(0, 150);
    const cs = [
      ...new Set([...who.matchAll(new RegExp(`\\b(${CLASSES})\\b`, 'gi'))].map((x) => `has('${x[0].toLowerCase()}')`)),
    ];
    if (/spellcaster/i.test(who)) out.attuneIf = "has('spellcaster')";
    else if (cs.length) out.attuneIf = cs.join(' or ');
  }
  return { mechanics: out, notes: found.notes.slice(0, 3) };
}
