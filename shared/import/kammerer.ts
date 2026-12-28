/**
 * Converts custom content for Walter Kammerer's "Fifth Edition Character Sheet" into a Loreforge pack.
 * Its features are instructions run in order ("add this line of text", "raise this number"); ours are
 * descriptions of what is true. Whatever can't be carried over is reported, never dropped silently.
 */
import { toolName, toolsIn } from '../engine.ts';
import {
  ABILITIES,
  ABILITY_NAMES,
  SKILLS,
  type Ability,
  type Background,
  type Choice,
  type ClassDef,
  type Edition,
  type Effect,
  type Feat,
  type Feature,
  type Item,
  type Option,
  type OptionSet,
  type Pack,
  type Resource,
  type Species,
  type Spellcasting,
  type Subclass,
  type Subspecies,
} from '../types.ts';
import { gearFromWords } from './gear.ts';
import { spellFinder, withSpells } from '../spells.ts';
import { slug, title } from '../util.ts';

/* eslint-disable @typescript-eslint/no-explicit-any */
type J = any;
export const isKammerer = (d: J): boolean =>
  !!d &&
  typeof d === 'object' &&
  !d.format &&
  [
    'backgrounds',
    'races',
    'subraces',
    'classes',
    'archetypes',
    'sharedclassfeatures',
    'sharedclassfeaturemenus',
    'feats',
    'weapons',
  ].some((k) => Array.isArray(d[k])) &&
  !JSON.stringify(d).slice(0, 4000).includes('"index"');

const AB: Record<string, Ability> = Object.fromEntries(ABILITIES.map((a) => [ABILITY_NAMES[a].toLowerCase(), a]));
const arr = (x: J): J[] => (Array.isArray(x) ? x : x === undefined || x === null || x === '' ? [] : [x]);
const nameOf = (o: J) => String(o.displayname ?? o.name ?? '').trim();
const plain = (s: string) => s.replace(/^[\s•-]+/, '').trim();

const ARMOR: [RegExp, string][] = [
  [/light/i, 'light'],
  [/medium/i, 'medium'],
  [/heavy/i, 'heavy'],
  [/shield/i, 'shield'],
  [/all armor/i, 'all'],
];
const armorIds = (list: J) => {
  const s = arr(list).join(', ');
  const out = ARMOR.filter(([re]) => re.test(s)).map(([, v]) => v);
  return out.includes('all') ? ['light', 'medium', 'heavy', ...(out.includes('shield') ? ['shield'] : [])] : out;
};
const weaponIds = (list: J) =>
  arr(list)
    .flatMap((x) => String(x).split(','))
    .map((w) => w.trim())
    .filter(Boolean)
    .map((w) =>
      /simple/i.test(w)
        ? 'simple'
        : /martial/i.test(w)
          ? 'martial'
          : slug(w)
              .replace(/^throwing-hammers?$/, 'light-hammer')
              .replace(/^(light|hand|heavy)-crossbows?$/, 'crossbow-$1')
              .replace(/^(?!.*(?:ss)$)(.+)s$/, '$1'),
    );

export interface Converted {
  pack: Pack;
  notes: string[];
}

export function convertKammerer(
  data: J,
  meta: {
    id: string;
    name: string;
    edition: Edition;
    known?: {
      classes?: Record<string, { id: string }>;
      species?: Record<string, { id: string; features?: Feature[] }>;
      spells?: Record<string, unknown>;
      items?: Record<string, Item>;
    };
  },
): Converted {
  const lost = new Map<string, Set<string>>();
  const note = (what: string, where: string) => (lost.get(what) ?? lost.set(what, new Set()).get(what)!).add(where);
  const shared = new Map<string, J>([...arr(data.sharedclassfeatures)].map((f) => [f.name, f]));
  const menus = new Map<string, J>(arr(data.sharedclassfeaturemenus).map((m) => [m.name, m]));
  // entries without a name can't be referred to: leave them out, and say so
  data = { ...data };
  const strays = arr(data.feats).filter((f) => !f?.name && f?.menu?.name);
  if (strays.length) {
    data.sharedclassfeaturemenus = [...arr(data.sharedclassfeaturemenus), ...strays.map((f) => f.menu)];
    data.feats = arr(data.feats).filter((f) => !strays.includes(f));
    for (const f of strays) menus.set(f.menu.name, f.menu);
  }
  for (const [k, v] of Object.entries(data) as [string, J][]) {
    if (!Array.isArray(v) || k === 'license') continue;
    data[k] = v.filter((x: J, i: number) => {
      const ok = typeof x?.name === 'string' && x.name.trim();
      if (!ok) note(`${k} entry ${i + 1}, which has no name`, String(x?.previewtext ?? '').slice(0, 60) || '(no text)');
      return ok;
    });
  }

  // ---- values and conditions → formulas
  const OPS: Record<string, string> = { add: '+', subtract: '-', multiply: '*', divide: '/' };
  const value = (v: J, where: string): string => {
    if (typeof v === 'number') return String(v);
    if (typeof v === 'string') {
      const s = v.trim().toLowerCase();
      if (/^-?\d+$/.test(s)) return s;
      const m = /^(\w+?)(modifier|score)?$/.exec(s);
      if (m && AB[m[1]]) return m[2] === 'modifier' ? AB[m[1]] : `${AB[m[1]]}Score`;
      if (s === 'proficiencybonus') return 'prof';
      if (s === 'level') return 'level';
    }
    if (v && typeof v === 'object') {
      if (v.classlevel) return `level('${slug(v.classlevel)}')`;
      for (const [k, op] of Object.entries(OPS))
        if (v[k]) {
          const f = `(${value(v[k].first, where)} ${op} ${value(v[k].second, where)})`;
          return k === 'divide' ? `floor${f}` : f;
        }
    }
    note('a formula it uses', where);
    return '0';
  };
  const CMP: Record<string, string> = {
    equal: '==',
    greaterthan: '>',
    greaterthanorequal: '>=',
    greatherthanorequal: '>=',
    lessthan: '<',
    lessthanorequal: '<=',
  };
  /** null: can't be expressed */
  const cond = (c: J, where: string): string | null => {
    if (c === true || c === 'true') return 'true';
    if (c === false || c === 'false') return 'false';
    if (Array.isArray(c)) {
      const p = c.map((x) => cond(x, where));
      return p.includes(null) ? null : p.length === 1 ? p[0] : `(${p.join(' and ')})`;
    }
    if (!c || typeof c !== 'object') return null;
    const parts: (string | null)[] = Object.entries(c).map(([k, v]: [string, J]) => {
      if (k === 'and') return cond(arr(v), where);
      if (k === 'or') {
        const p = arr(v).map((x) => cond(x, where));
        return p.includes(null) ? null : `(${p.join(' or ')})`;
      }
      if (k === 'not') {
        const p = cond(arr(v), where);
        return p && `not (${p})`;
      }
      if (CMP[k]) return `${value(v.first, where)} ${CMP[k]} ${value(v.second, where)}`;
      if (k === 'class') return `level('${slug(v)}') >= 1`;
      if (k === 'race' || k === 'subrace' || k === 'background') return `has('${slug(v)}')`;
      if (k === 'classfeature') return `has('${slug(typeof v === 'string' ? v : v.name)}')`;
      if (k === 'archetype') return `has('${slug(typeof v === 'string' ? v : v.name)}')`;
      if (k === 'sharedclassfeatureclass')
        return data.archetypes?.some((a: J) => a.name === v) || !menus ? `has('${slug(v)}')` : `class == '${slug(v)}'`;
      return null;
    });
    return parts.includes(null) ? null : parts.join(' and ');
  };
  const condText = (c: J): string =>
    arr(c)
      .map((x) => {
        const e = Object.entries(x ?? {})[0] as [string, J] | undefined;
        if (!e) return '';
        const [k, v] = e;
        if (CMP[k]) {
          const f = v.first;
          return `${typeof f === 'object' ? `${f.classlevel} level` : title(String(f).replace(/score|modifier/, ''))} ${v.second}`;
        }
        if (k === 'not') return `not ${condText(v)}`;
        if (k === 'or')
          return arr(v)
            .map((y) => condText(y))
            .join(' or ');
        return typeof v === 'string' ? v : (v?.name ?? k);
      })
      .filter(Boolean)
      .join(', ');

  // ---- instructions → what is true
  interface Bag {
    lines: string[];
    effects: Effect[];
    choices: Choice[];
    resources: Resource[];
    flags: string[];
  }
  const newBag = (): Bag => ({ lines: [], effects: [], choices: [], resources: [], flags: [] });
  const abilityMap = (v: J, f: (a: Ability, x: J) => void) => {
    for (const [k, x] of Object.entries(v ?? {})) if (AB[k.toLowerCase()]) f(AB[k.toLowerCase()], x);
  };
  const RESET: Record<string, Resource['reset']> = { shortrest: 'short', longrest: 'long', none: 'none' };

  /** running resource totals, as levels are read in order */
  const totals = new Map<string, Resource>();
  const find = spellFinder(Object.keys(meta.known?.spells ?? {}));
  const spellId = (n: string) => find(n) ?? slug(n);

  function run(
    list: J,
    b: Bag,
    where: string,
    ctx: { classId?: string; menu?: string },
    when?: string,
    depth = 0,
  ): void {
    if (depth > 6) return;
    const push = (e: Effect) => {
      if (when && !['ability', 'proficiency', 'sense', 'crit', 'attacks', 'unarmed'].includes(e.type))
        b.effects.push({ ...e, when } as Effect);
      else if (when) note(`a condition on "${e.type}"`, where);
      else b.effects.push(e);
    };
    const bonus = (target: string, v: J) => push({ type: 'bonus', target, value: value(v, where) });
    for (const instr of arr(list)) {
      if (!instr || typeof instr !== 'object') continue;
      for (const [k, v] of Object.entries(instr) as [string, J][]) {
        switch (k) {
          case 'featuretextwithbullet':
          case 'featuretext':
          case 'appendstoredstring': {
            const t =
              typeof v === 'string'
                ? v
                : typeof v?.text === 'string'
                  ? v.text
                  : arr(v?.combinestrings)
                      .map((x) => (typeof x === 'string' ? x : x?.value ? `{${value(x.value, where)}}` : ''))
                      .join('');
            if (t && !/Features?:$/.test(t)) b.lines.push(plain(t));
            break;
          }
          case 'addspell':
            push({ type: 'spell', spell: spellId(v.name) });
            if (meta.known?.spells && !meta.known.spells[spellId(v.name)])
              note(`the spell "${v.name}" (not in your library)`, where);
            break;
          case 'modifyabilityscore':
            abilityMap(v, (ability, x) =>
              push({ type: 'ability', ability, value: Number(x) || 0, ...(Number(x) >= 4 ? { max: 24 } : {}) }),
            );
            break;
          case 'setskillproficiency':
          case 'setskilldoubleproficiency':
            for (const s of Object.keys(v))
              if (SKILLS[slug(s)])
                push({
                  type: 'proficiency',
                  kind: 'skill',
                  value: slug(s),
                  ...(k.includes('double') ? { level: 'expertise' as const } : {}),
                });
            break;
          case 'setsaveproficiency':
            abilityMap(v, (a) => push({ type: 'proficiency', kind: 'save', value: a }));
            break;
          case 'setskillbonus':
          case 'modifyskillbonus':
            for (const [s, x] of Object.entries(v)) bonus(`skill.${slug(s)}`, x);
            break;
          case 'sethalfproficiencyabilitycheck':
          case 'sethalfproficiencyabilitycheckroundup':
            abilityMap(v, (a) => {
              for (const [id, s] of Object.entries(SKILLS))
                if (s.ability === a) push({ type: 'proficiency', kind: 'skill', value: id, level: 'half' });
            });
            break;
          case 'addweaponproficiencies':
            weaponIds(v).forEach((x) => push({ type: 'proficiency', kind: 'weapon', value: x }));
            break;
          case 'addarmorproficiencies':
            armorIds(v).forEach((x) => push({ type: 'proficiency', kind: 'armor', value: x }));
            break;
          case 'addtoolproficiencies':
            arr(v).forEach((x) => push({ type: 'proficiency', kind: 'tool', value: toolName(String(x)) }));
            break;
          case 'toolproficiencytext':
            if (/^(one|any)\b/i.test(v))
              b.choices.push({
                id: `tool-${b.choices.length}`,
                label: 'Tool proficiency',
                kind: 'tool',
                count: '1',
                ...(toolsIn(v) ? { from: toolsIn(v) } : {}),
              });
            else if (/ or /i.test(v))
              b.choices.push({
                id: `tool-${b.choices.length}`,
                label: 'Tool proficiency',
                kind: 'tool',
                count: '1',
                from: String(v).split(/ or /i).map(toolName),
              });
            else push({ type: 'proficiency', kind: 'tool', value: toolName(v) });
            break;
          case 'addlanguagesknown':
          case 'languagesknowntext':
            for (const l of arr(v)) language(l, b, push);
            break;
          case 'modifyspeedbonus':
          case 'modifybasespeed':
          case 'setspeedbonus':
            bonus('speed', v);
            break;
          case 'setbasespeed':
            push({ type: 'set', target: 'speed', value: value(v, where) });
            break;
          case 'modifyarmorclassbonus':
            bonus('ac', v);
            if (/while wearing armor/i.test(b.lines.join()))
              (b.effects.at(-1) as { when?: string }).when = "armor != 'none'";
            break;
          case 'modifyarmorclass':
          case 'setarmorclassbonus':
            bonus('ac', v);
            break;
          case 'setarmorclass':
            push({
              type: 'ac',
              formula: `${value(v, where)}${arr(list).some((x) => x?.setarmorclassmaxdex === '0') ? '' : ' + dex'}`,
            });
            break;
          case 'setarmorclassmaxdex':
            break;
          case 'setmediumarmormaxdex':
            bonus('medium-dex-max', '1');
            break;
          case 'setextraabilitymodifiertoarmorclass':
            push({ type: 'ac', formula: `10 + dex + ${AB[v] ?? 'con'}` });
            break;
          case 'setextraabilitymodifiertoinitiative':
            push({ type: 'bonus', target: 'initiative', value: AB[v] ?? '0' });
            break;
          case 'modifyinitiativebonus':
          case 'setinitiativebonus':
            bonus('initiative', v);
            break;
          case 'setinitiativeproficiency':
            push({ type: 'bonus', target: 'initiative', value: 'prof' });
            break;
          case 'setabilitymodifiertoallsaves':
            push({ type: 'bonus', target: 'save', value: `max(1, ${AB[v] ?? 'cha'})` });
            break;
          case 'modifyhitpointslevelupbonus':
            push({
              type: 'bonus',
              target: 'hp',
              value: `${value(v, where)} * ${ctx.classId && !ctx.menu ? 'classLevel' : 'level'}`,
            });
            break;
          case 'modifyrangedattackbonus':
            bonus('attack.ranged', v);
            break;
          case 'modifymeleeattackbonus':
            bonus('attack.melee', v);
            break;
          case 'modifyonehandedmeleedamagebonus':
            bonus('damage.onehanded', v);
            break;
          case 'modifymeleedamagebonus':
            bonus('damage.melee', v);
            break;
          case 'modifyrangeddamagebonus':
            bonus('damage.ranged', v);
            break;
          case 'modifyspellattackbonus':
            bonus('spell-attack', v);
            break;
          case 'modifyspelldcbonus':
            bonus('spell-dc', v);
            break;
          case 'increaseunarmedstrikedamage':
            push({ type: 'unarmed', die: String(v.diesize ?? 4), dex: ctx.classId === 'monk' });
            break;
          case 'setresource': {
            // no amount: only what's given changes (a bigger die, say), and the count stays
            const have = totals.get(slug(v.name));
            const die = v.diesize ? String(v.diesize) : have?.die;
            const r: Resource = {
              id: slug(v.name),
              name: String(v.name),
              max: v.amount === undefined ? (have?.max ?? '0') : value(v.amount, where),
              reset: RESET[v.reset] ?? have?.reset ?? 'long',
              ...(die ? { die } : {}),
              ...((v.restoreshortrest ?? have?.shortRegain)
                ? { shortRegain: v.restoreshortrest ? value(v.restoreshortrest, where) : have!.shortRegain }
                : {}),
            };
            totals.set(r.id, r);
            b.resources = [...b.resources.filter((x) => x.id !== r.id), r];
            break;
          }
          case 'modifyresource': {
            const have = totals.get(slug(v.name));
            const n = Number(v.amount);
            if (when || !Number.isFinite(n)) {
              note('a change to a resource', where);
              break;
            }
            const now: Resource = {
              ...have,
              id: slug(v.name),
              name: String(v.name),
              reset: have?.reset ?? RESET[v.reset] ?? 'long',
              max: String((Number(have?.max) || 0) + n),
            };
            totals.set(now.id, now);
            b.resources = [...b.resources.filter((x) => x.id !== now.id), now];
            break;
          }
          case 'abilityscoreimprovement':
            b.choices.push({ id: 'asi', label: 'Ability increase or feat', kind: 'asi', count: '1' });
            break;
          case 'selectfeat':
            b.choices.push({ id: 'feat', label: 'Feat', kind: 'feat', count: '1' });
            break;
          case 'skillmenu':
            b.choices.push({
              id: `skill-${b.choices.length}`,
              label: v.title ?? 'Skill proficiency',
              kind: 'skill',
              count: String(v.selections ?? 1),
              from: arr(v.skills).map(slug),
            });
            break;
          case 'menu':
            b.choices.push({
              id: slug(v.title ?? `menu-${b.choices.length}`),
              label: v.title ?? 'Choose',
              kind: 'option',
              count: String(v.selections ?? 1),
              options: arr(v.entries).map((e) => option(e, `${where} › ${v.title}`, ctx, depth)),
            });
            break;
          case 'sharedclassfeaturemenu': {
            const id = slug(v.name);
            if (id === 'expertise')
              b.choices.push({
                id: 'expertise',
                label: 'Expertise',
                kind: 'expertise',
                count: String(v.selections ?? menus.get(v.name)?.selections ?? 1),
              });
            else {
              b.choices.push({
                id,
                label: menus.get(v.name)?.title ?? v.name,
                kind: 'option',
                from: id === 'combat-superiority-maneuvers' ? 'maneuvers' : id,
                count: String(v.selections ?? menus.get(v.name)?.selections ?? 1),
              });
              if (!menus.has(v.name)) note(`the option list "${v.name}"`, where);
            }
            break;
          }
          case 'sharedclassfeature': {
            const n = String(v.name);
            if (/^Darkvision/i.test(n)) push({ type: 'sense', name: 'Darkvision', range: 60 });
            else if (/^Extra Attack$/i.test(n)) {
              push({ type: 'attacks', count: '2' });
              b.lines.push('You can attack twice when you take the Attack action.');
            } else if (shared.has(n)) run(shared.get(n).effects, b, `${where} › ${n}`, ctx, when, depth + 1);
            else note(`the shared feature "${n}"`, where);
            break;
          }
          case 'ifthenelse': {
            // "if you don't already have X" only guards against repeats, which we don't need
            const guard = JSON.stringify(v.if);
            const flag = /^\[?\{"not":\[?\{"classfeature":"([^"]+)"\}\]?\}\]?$/.exec(guard)?.[1];
            const have = /^\[?\{"classfeature":"([^"]+)"\}\]?$/.exec(guard)?.[1];
            if (flag) run(v.then, b, where, ctx, when, depth + 1);
            else if (have && !v.then) run(v.else, b, where, ctx, when, depth + 1);
            else {
              const c = cond(v.if, where);
              if (c === null) note('an if/then rule', where);
              else {
                run(v.then, b, where, ctx, when ? `${when} and ${c}` : c, depth + 1);
                if (v.else) run(v.else, b, where, ctx, `not (${c})`, depth + 1);
              }
            }
            break;
          }
          case 'showyesnodialog':
            b.choices.push({
              id: slug(v.title ?? `yes-no-${b.choices.length}`),
              label: v.title ?? 'Optional',
              kind: 'option',
              count: '1',
              options: [
                {
                  ...option({ name: v.acceptbuttontext ?? 'Accept', effects: v.accepteffects }, where, ctx, depth),
                  id: 'yes',
                  name: v.acceptbuttontext ?? 'Accept',
                },
                {
                  ...option({ name: v.declinebuttontext ?? 'Decline', effects: v.declineeffects }, where, ctx, depth),
                  id: 'no',
                  name: v.declinebuttontext ?? 'Decline',
                },
              ],
            });
            break;
          case 'addclassfeatureflag':
            b.flags.push(String(v));
            break;
          case 'setcustomspellslots':
          case 'modifycustomspellslots':
          case 'modifyrestorecustomspellslotsonshortrest':
            if (ctx.classId !== 'warlock') note('custom spell slots', where);
            break;
          case 'archetypemenu':
          case 'showresource':
          case 'storestring':
          case 'appendstoredstringwithseparator':
          case 'setabilityscoremax':
          case 'meleeclassweaponscanusedexterity':
          case 'useunarmedstrikedamageforclassweapons':
            break;
          case 'replacestringfromfeaturetext':
          case 'replacelinefromfeaturetext': {
            const t = typeof v.replacementtext === 'string' ? v.replacementtext : '';
            if (t) b.lines.push(`Improves an earlier feature: ${plain(t)}`);
            else note('a rewrite of earlier text', where);
            break;
          }
          default:
            note(`"${k}"`, where);
        }
      }
    }
  }
  function language(l: string, b: Bag, push: (e: Effect) => void) {
    const m = /^(one|two|three|an)?\s*extra languages?/i.exec(l) ?? /^(one|two|three|an?)\b.*language/i.exec(l);
    if (m)
      b.choices.push({
        id: `language-${b.choices.length}`,
        label: 'Extra language',
        kind: 'language',
        count: { two: '2', three: '3' }[m[1]?.toLowerCase() ?? ''] ?? '1',
      });
    else push({ type: 'proficiency', kind: 'language', value: l });
  }
  function option(e: J, where: string, ctx: { classId?: string; menu?: string }, depth = 0): Option {
    const b = newBag();
    run(e.effects, b, `${where} › ${nameOf(e)}`, { ...ctx, menu: 'x' }, undefined, depth + 1);
    const pre = e.prerequisites !== undefined ? cond(arr(e.prerequisites), where) : null;
    const text = String(e.previewtext ?? '') || b.lines.join('\n');
    return {
      id: slug(e.name),
      name: nameOf(e),
      text,
      ...(pre && pre !== 'true' && arr(e.prerequisites).length
        ? { prereq: pre, prereqText: condText(e.prerequisites) }
        : {}),
      ...tidy(b),
    };
  }
  const tidy = (b: Bag) => ({
    ...(b.effects.length ? { effects: b.effects } : {}),
    ...(b.choices.length ? { choices: b.choices } : {}),
    ...(b.resources.length ? { resources: b.resources } : {}),
  });

  /** One feature per level, named from its text: this format has no feature names. */
  function features(list: J, level: number, where: string, id: string, ctx: { classId?: string } = {}): Feature[] {
    const b = newBag();
    run(list, b, where, ctx);
    if (!b.lines.length && !b.effects.length && !b.choices.length && !b.resources.length) return [];
    b.choices = b.choices.map((c) => ({ ...c, id: `${c.id}-${level}` }));
    const lines = b.lines.filter((l) => !/^(Cleric )?Archetype:|^\w+ Archetype: /.test(l));
    const named = lines.map((l) => /^([A-Z][\w'’\- ]{2,34}):\s+(.+)$/s.exec(l));
    const shortName = (l: string) => {
      if (/ proficienc(y|ies)\.?$/i.test(l) && l.length < 120)
        return /armor|shield/i.test(l)
          ? 'Armor proficiency'
          : /tools?|suppl|\bkit\b/i.test(l)
            ? 'Tool proficiency'
            : /sword|axe|bow|hammer|spear|weapon|trident|rapier|dagger|net\b/i.test(l)
              ? 'Weapon proficiency'
              : 'Proficiency';
      const w = l.split(/[.,;:(]/)[0].split(' ');
      return w.length <= 7 ? w.join(' ') : `${w.slice(0, 7).join(' ')}…`;
    };
    const all = b.effects.every((e) => e.type === 'spell') && b.effects.length && !lines.length;
    // "(5th level) 1/day you can fly": from then on, not from the start
    const later = lines.map((l) => /^\(?(\d+)(?:st|nd|rd|th) (?:lvl|level)\)?:?\s+(?=\S)/i.exec(l));
    const made: Feature[] = lines.map((l, i) => {
      const text = later[i] ? l.slice(later[i]![0].length) : (named[i]?.[2] ?? l);
      return {
        id: `${id}-${level}-${i + 1}`,
        name: (later[i] ? undefined : named[i]?.[1]) ?? (shortName(text).trim() || b.choices[0]?.label || 'Benefits'),
        level: Math.max(level, Number(later[i]?.[1]) || 0),
        text,
      };
    });
    if (!made.length)
      made.push({
        id: `${id}-${level}`,
        name: all ? 'Bonus spells' : (b.choices[0]?.label ?? 'Benefits'),
        level,
        text: '',
      });
    Object.assign(made[0], tidy(b));
    for (const fl of b.flags) made.push({ id: slug(fl), name: fl, level, text: '' });
    return made.filter((f, i) => i === 0 || f.text);
  }

  const abilities = (list: J) => {
    const out: Partial<Record<Ability, number>> = {};
    const choices: Choice[] = [];
    for (const x of arr(list))
      for (const [k, v] of Object.entries(x) as [string, J][]) {
        const m = /^select(\d)$/.exec(k);
        if (m) {
          const from = arr(v)
            .flatMap((o) => Object.keys(o))
            .map((n) => AB[n.toLowerCase()])
            .filter(Boolean);
          const amount = Number(Object.values(arr(v)[0] ?? {})[0]) || 1;
          choices.push({
            id: `abilities-${choices.length}`,
            label: `Ability increase (+${amount})`,
            kind: 'ability',
            count: m[1],
            from,
            amount,
          });
        } else if (AB[k.toLowerCase()]) out[AB[k.toLowerCase()]] = (out[AB[k.toLowerCase()]] ?? 0) + (Number(v) || 0);
      }
    return { out, choices };
  };
  const languages = (list: J) => {
    const b = newBag();
    const known: string[] = [];
    for (const l of arr(list)) language(l, b, (e) => known.push((e as { value: string }).value));
    return { known, choices: b.choices };
  };
  /** its "all" level runs at every level; what it adds holds from the first */
  const levelsOf = (o: J): [number, J][] => {
    totals.clear();
    return Object.entries(o.level ?? {})
      .map(([k, v]): [number, J] => [Number(k) || 1, v])
      .sort((a, b) => a[0] - b[0]);
  };
  const src = (o: J) => (o.source ? { source: String(o.source) } : {});

  const pack: Pack = {
    format: 'loreforge.pack',
    version: 1,
    id: meta.id,
    name: meta.name,
    edition: meta.edition,
    description: 'Converted from Kammerer custom data.',
  };

  /** its ability scores are left to the player: +2 and +1, or +1 three times */
  const floating = (r: J): Choice[] =>
    String(r.basicscores) === 'true'
      ? [
          {
            id: 'abilities',
            label: 'Ability score increases',
            kind: 'ability',
            count: '3',
            repeat: true,
            text: 'Place three points. No ability can take more than two.',
          },
        ]
      : [];
  const sizeOf = (r: J) => {
    const m = /\b(?:size is|you are) (Tiny|Small|Large)\b/i.exec(JSON.stringify(r.features ?? ''))?.[1];
    return m && m[0].toUpperCase() + m.slice(1).toLowerCase();
  };
  const heritage = (r: J, id: string, extra: Choice[]): Feature[] => {
    const f = features(r.features, 1, nameOf(r), id);
    // subraces here repeat their race's traits: don't ask for the same choice twice
    const same = (c: Choice) =>
      `${c.kind} ${c.count} ${[c.from ?? []]
        .flat()
        .map((x) => x.toLowerCase())
        .sort()}`;
    const asked = new Set(
      (r.race ? (meta.known?.species?.[slug(r.race)]?.features ?? []) : []).flatMap((x) => (x.choices ?? []).map(same)),
    );
    for (const x of f) {
      x.choices = x.choices?.filter((c) => !asked.has(same(c)));
      if (!x.choices?.length) delete x.choices;
    }
    if (extra.length)
      f.unshift({ id: `${id}-choices`, name: 'Ability and language choices', level: 1, text: '', choices: extra });
    return f;
  };
  const speciesIds: Record<string, string> = Object.fromEntries(
    Object.keys(meta.known?.species ?? {}).map((k) => [k, k]),
  );
  pack.species = arr(data.races).map((r): Species => {
    const id = slug(r.name);
    speciesIds[id] = id;
    const a = abilities(r.abilityscorebonuses);
    const l = languages(r.languages);
    const subs = arr(data.subraces).filter((s) => slug(s.race) === id);
    return {
      id,
      name: nameOf(r),
      size: sizeOf(r) ?? subs.map(sizeOf).find(Boolean) ?? 'Medium',
      speed: Number(r.speed ?? subs[0]?.speed ?? 30),
      abilities: a.out,
      languages: l.known,
      features: heritage(r, id, [...floating(r), ...a.choices, ...l.choices]),
      ...(subs.length ? { subspeciesLabel: 'Subrace' } : {}),
      ...src(r),
    };
  });
  pack.subspecies = arr(data.subraces).map((r): Subspecies => {
    const id = slug(`${r.name}`.toLowerCase() === String(r.race).toLowerCase() ? `${r.name}-standard` : r.name);
    const a = abilities(r.abilityscorebonuses);
    const l = languages(r.languages);
    if (!speciesIds[slug(r.race)]) note(`its race "${r.race}" (not found)`, nameOf(r));
    return {
      id,
      speciesId: slug(r.race),
      name: nameOf(r),
      abilities: a.out,
      replacesAbilities: arr(r.abilityscorebonuses).length > 0 || !!floating(r).length,
      ...(r.speed ? { speed: Number(r.speed) } : {}),
      ...(l.known.length ? { languages: l.known } : {}),
      features: heritage(r, id, [...floating(r), ...a.choices, ...l.choices]),
      ...src(r),
    };
  });
  pack.backgrounds = arr(data.backgrounds).map((g): Background => {
    const id = slug(g.name);
    const l = languages(g.languages);
    const tools = newBag();
    for (const t of arr(g.toolproficiencies)) {
      if (/^(one|any)\b/i.test(t))
        tools.choices.push({
          id: `tool-${tools.choices.length}`,
          label: t,
          kind: 'tool',
          count: '1',
          ...(toolsIn(t) ? { from: toolsIn(t) } : {}),
        });
      else tools.lines.push(toolName(t));
    }
    const gp = Number(g.currency?.gp ?? 0);
    const f = features(g.features, 1, nameOf(g), id);
    const extra = [...l.choices, ...tools.choices];
    if (extra.length) f.push({ id: `${id}-choices`, name: 'Languages and tools', level: 1, text: '', choices: extra });
    const eq = arr(g.equipment).filter((x) => typeof x === 'string');
    return {
      id,
      name: nameOf(g),
      skills: arr(g.skills)
        .map(slug)
        .filter((s) => SKILLS[s]),
      tools: tools.lines,
      languages: l.known,
      features: f,
      equipment: gearFromWords(eq, gp, Object.values(meta.known?.items ?? {})),
      ...src(g),
    };
  });
  const PROG: Record<string, Spellcasting['progression']> = {
    full: 'full',
    half: 'half',
    third: 'third',
    onethird: 'third',
    custom: 'pact',
  };
  pack.classes = arr(data.classes).map((c): ClassDef => {
    const id = slug(c.name);
    const f = levelsOf(c)
      .flatMap(([lv, list]) => features(list, lv, `${nameOf(c)} ${lv}`, id, { classId: id }))
      .sort((a, b) => a.level - b.level);
    const ability = AB[String(c.spellcastingability ?? '').toLowerCase()];
    const artificer = id === 'artificer';
    const p = PROG[c.spellprogression];
    if (ability && p) note('how many spells it knows or prepares (a standard rule was assumed)', nameOf(c));
    return {
      id,
      name: nameOf(c),
      hitDie: Number(c.hitdie) || 8,
      saves: arr(c.saveproficiencies)
        .map((s) => AB[String(s).toLowerCase()])
        .filter(Boolean),
      armor: armorIds(c.armorproficiencies),
      weapons: weaponIds(c.weaponproficiencies),
      tools: arr(c.toolproficiencies).filter((t) => typeof t === 'string'),
      skills: {
        count: Number(c.skillcount) || 2,
        from: arr(c.classskills)
          .map(slug)
          .filter((s) => SKILLS[s]),
      },
      multiclass: c.multiclass
        ? {
            ...(cond(c.multiclass.abilityscoreprerequisites, nameOf(c))
              ? {
                  prereq: cond(c.multiclass.abilityscoreprerequisites, nameOf(c))!,
                  prereqText: condText(c.multiclass.abilityscoreprerequisites),
                }
              : {}),
            armor: armorIds(c.multiclass.armorproficiencies),
            weapons: weaponIds(c.multiclass.weaponproficiencies),
            tools: arr(c.multiclass.toolproficiencies),
          }
        : undefined,
      subclassLevel: Number(
        Object.entries(c.level ?? {}).find(([, l]) => arr(l).some((x) => 'archetypemenu' in x))?.[0] ?? 3,
      ),
      spellcasting:
        ability && p
          ? {
              ability,
              progression: artificer ? 'half-up' : p,
              mode: 'prepared',
              cantrips: artificer
                ? 'step(classLevel, 1,2, 10,3, 14,4)'
                : p === 'half'
                  ? '0'
                  : 'step(classLevel, 1,3, 4,4, 10,5)',
              count: p === 'half' ? `max(1, floor(classLevel / 2) + ${ability})` : `max(1, classLevel + ${ability})`,
              list: id,
            }
          : undefined,
      features: f,
      ...src(c),
    };
  });
  const classIds = new Set([...pack.classes.map((c) => c.id), ...Object.keys(meta.known?.classes ?? {})]);
  pack.subclasses = arr(data.archetypes).map((a): Subclass => {
    const classId = slug(a.class);
    const id = slug(a.name);
    if (!classIds.has(classId)) note(`its class "${a.class}" (not found)`, nameOf(a));
    const third =
      JSON.stringify(a.level).includes('"setspellprogression"') ||
      a.spellprogression ||
      /eldritch-knight|arcane-trickster/.test(id);
    return {
      id,
      name: String(a.name),
      classId,
      text: String(a.previewtext ?? ''),
      features: levelsOf(a)
        .flatMap(([lv, l]) => features(l, lv, `${a.name} ${lv}`, id, { classId }))
        .sort((x, y) => x.level - y.level),
      ...(third
        ? {
            spellcasting: {
              ability: AB[String(a.spellcastingability ?? 'intelligence').toLowerCase()] ?? 'int',
              progression: 'third',
              mode: 'known',
              cantrips: id === 'arcane-trickster' ? 'step(classLevel, 3,3, 10,4)' : 'step(classLevel, 3,2, 10,3)',
              count: 'step(classLevel, 3,3, 4,4, 7,5, 8,6, 10,7, 11,8, 13,9, 14,10, 16,11, 19,12, 20,13)',
              list: 'wizard',
            } as Spellcasting,
          }
        : {}),
      ...src(a),
    };
  });
  pack.feats = arr(data.feats).map((f): Feat => ({ ...option(f, 'Feat', {}), category: 'general', ...src(f) }));
  const setOf = (name: string) => (slug(name) === 'combat-superiority-maneuvers' ? 'maneuvers' : slug(name));
  const sets = new Map<string, OptionSet>();
  for (const m of arr(data.sharedclassfeaturemenus))
    if (arr(m.entries).length && slug(m.name) !== 'expertise')
      sets.set(setOf(m.name), {
        id: setOf(m.name),
        name: m.title ?? m.name,
        options: arr(m.entries).map((e) => option(e, m.name, { menu: m.name })),
      });
  for (const e of arr(data.menuentries)) {
    const id = setOf(e.menuname ?? '');
    const s: OptionSet = sets.get(id) ?? { id, name: e.menuname, options: [] };
    s.options.push(option(e, e.menuname, { menu: e.menuname }));
    sets.set(id, s);
  }
  pack.optionSets = [...sets.values()];
  pack.items = [
    ...arr(data.weapons).map((w): Item => ({
      id: slug(w.name).replace(/^crossbow-(\w+)$/, 'crossbow-$1'),
      name: title(w.name),
      kind: 'weapon',
      category: `${title(w.type ?? 'simple')} ${w.rangetype ?? 'melee'} weapon`,
      cost:
        typeof w.cost === 'object'
          ? Object.entries(w.cost)
              .map(([k, v]) => `${v} ${k}`)
              .join(' ')
          : w.cost
            ? `${w.cost} gp`
            : undefined,
      weight: parseFloat(w.weight) || undefined,
      weapon: {
        dice: `${w.damagedienumber ?? 1}d${w.damagediesize ?? 4}`,
        type: w.damagetype ?? '',
        martial: w.type === 'martial' || undefined,
        ranged: w.rangetype === 'ranged' || undefined,
        range: w.rangedistance ? `${w.rangedistance} ft` : undefined,
        properties: ['finesse', 'light', 'thrown', 'heavy', 'reach', 'versatile']
          .filter((p) => w[p] === 'true')
          .map(title)
          .concat(w.twohanded === 'true' ? ['Two-Handed'] : []),
        ...(w.versatile === 'true' ? { versatile: `${w.damagedienumber}d${Number(w.damagediesize) + 2}` } : {}),
      },
    })),
    ...arr(data.armor).map((a): Item => ({
      id: /armor|mail|breastplate|plate/i.test(a.name) ? slug(a.name) : `${slug(a.name)}-armor`,
      name: title(a.name),
      kind: 'armor',
      category: `${title(a.type)} armor`,
      weight: parseFloat(a.weight) || undefined,
      armor: {
        kind: a.type,
        base: Number(a.armorclass),
        dexMax: a.type === 'heavy' ? 0 : a.type === 'medium' ? 2 : undefined,
        strength: Number(a.minstrength) || undefined,
        stealthDis: a.stealthdisadvantage === 'true' || undefined,
      },
    })),
  ];
  for (const k of Object.keys(pack) as (keyof Pack)[])
    if (Array.isArray(pack[k]) && !(pack[k] as unknown[]).length) delete pack[k];

  const notes = [...lost].map(([what, where]) => {
    const w = [...where];
    return `Could not carry over ${what}: ${w.slice(0, 4).join('; ')}${w.length > 4 ? ` and ${w.length - 4} more` : ''}`;
  });
  for (const l of ['subclasses', 'species', 'subspecies', 'backgrounds', 'feats'] as const)
    if (pack[l]) (pack as unknown as Record<string, unknown[]>)[l] = pack[l]!.map((e) => withSpells(e, l, find, true));
  return { pack, notes };
}
