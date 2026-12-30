/** Writes characters onto the sheets people use elsewhere, as real PDFs, to read them back in. */
import zlib from 'node:zlib';
import { compute, picksFor } from '../shared/engine.ts';
import { resolveItem } from '../shared/items.ts';
import { ABILITIES, ABILITY_NAMES, type Character, type Content, type Sheet, SKILLS } from '../shared/types.ts';

export type Fields = Record<string, string | boolean>;
const signed = (n: number) => (n < 0 ? String(n) : `+${n}`);

/** What a player would write down, whatever the sheet looks like. */
export function facts(c: Character, content: Content) {
  const s = compute(c, content);
  const names = s.allSlots.flatMap((slot) => {
    if (['skill', 'expertise', 'language', 'tool', 'ability', 'spell'].includes(slot.choice.kind)) return [];
    const kind = slot.choice.kind === 'asi' ? 'feat' : slot.choice.kind;
    const ids = slot.chosen
      .filter((x) => slot.choice.kind !== 'asi' || x.startsWith('feat:'))
      .map((x) => x.replace(/^feat:/, ''));
    const from = kind === 'feat' ? content.feats : undefined;
    const picks = from ? [] : picksFor(slot, c, content, s);
    return ids.map((id) => from?.[id]?.name ?? picks.find((p) => p.id === id)?.name ?? '').filter(Boolean);
  });
  const known = new Map<string, boolean>();
  for (const l of Object.values(c.spells)) {
    for (const id of l.known) known.set(id, known.get(id) ?? false);
    for (const id of l.prepared) known.set(id, true);
  }
  for (const g of s.granted) known.set(g.spell, true);
  for (const slot of s.allSlots)
    if (slot.choice.kind === 'spell') for (const id of slot.chosen) if (!known.has(id)) known.set(id, false);
  return {
    s,
    classes: s.classes.map((k) => `${k.name} ${k.level}`).join(' / '),
    features: [
      ...s.classes.flatMap((k) => (k.subclass ? [k.subclass] : [])),
      ...names,
      ...s.features.map((f) => f.feature.name),
    ],
    species: content.subspecies[c.build.subspecies ?? '']?.name ?? content.species[c.build.species ?? '']?.name ?? '',
    background: content.backgrounds[c.build.background ?? '']?.name ?? '',
    spells: [...known]
      .filter(([id]) => content.spells[id])
      .map(([id, prepared]) => ({ ...content.spells[id], prepared })),
    items: c.inventory.map((e) => ({ name: `${resolveItem(e, content)?.name ?? e.name ?? ''}`, qty: e.qty })),
    attacks: s.attacks.filter((a) => c.inventory.some((e) => e.id === a.id)),
  };
}
type Facts = ReturnType<typeof facts>;
const equipment = (f: Facts) => f.items.map((i) => (i.qty > 1 ? `${i.name} (${i.qty})` : i.name)).join(', ');
const languages = (s: Sheet) =>
  `Languages: ${s.proficiencies.language.join(', ')}\nTools: ${s.proficiencies.tool.join(', ')}\nArmor: ${s.proficiencies.armor.join(', ')}`;

export function official2014(c: Character, content: Content): Fields {
  const f = facts(c, content);
  const { s } = f;
  const box = (n: number | string) => `Check Box ${n}`;
  const out: Fields = {
    CharacterName: c.name,
    ClassLevel: f.classes,
    Background: f.background,
    PlayerName: 'Somebody',
    'Race ': f.species,
    Alignment: 'Neutral Good',
    XP: '6,500',
    ProfBonus: signed(s.prof),
    AC: String(s.ac.value),
    Initiative: signed(s.initiative.value),
    Speed: `${s.speed.value} ft`,
    HPMax: String(s.hp.value),
    HDTotal: `${s.level}d${s.classes[0]?.hitDie ?? 8}`,
    Passive: String(s.passive.value),
    'PersonalityTraits ': 'Always polite.',
    ProficienciesLang: languages(s),
    Equipment: equipment(f),
    'Features and Traits': f.features.join('\n'),
    GP: '15',
    'Spellcasting Class 2': s.casters[0]?.name ?? '',
    'SpellSaveDC  2': s.casters[0] ? String(s.casters[0].dc.value) : '',
    'SpellAtkBonus 2': s.casters[0] ? signed(s.casters[0].attack.value) : '',
  };
  const odd: Record<string, string> = { dex: 'DEXmod ', cha: 'CHamod' };
  const saves = [11, 18, 19, 20, 21, 22];
  ABILITIES.forEach((a, i) => {
    out[a.toUpperCase()] = String(s.scores[a].value);
    out[odd[a] ?? `${a.toUpperCase()}mod`] = signed(s.mods[a]);
    out[`ST ${ABILITY_NAMES[a]}`] = signed(s.saves[a].value);
    out[box(saves[i])] = s.saves[a].prof >= 1;
  });
  const short: Record<string, string> = {
    'animal-handling': 'Animal',
    'sleight-of-hand': 'SleightofHand',
    stealth: 'Stealth ',
    history: 'History ',
  };
  Object.entries(SKILLS).forEach(([id, k], i) => {
    out[short[id] ?? k.name] = signed(s.skills[id].value);
    out[box(23 + i)] = s.skills[id].prof >= 1;
  });
  const [w1, w2, w3] = f.attacks;
  for (const [i, w] of [w1, w2, w3].entries()) {
    out[i ? `Wpn Name ${i + 1}` : 'Wpn Name'] = w?.name ?? '';
    out[`Wpn${i + 1} AtkBonus${i ? ' ' : ''}`] = w ? signed(w.toHit?.value ?? 0) : '';
    out[`Wpn${i + 1} Damage `] = w ? '1d8 slashing' : '';
  }
  const first = [1014, 1015, 1046, 1048, 1061, 1074, 1083, 1092, 10101, 10108];
  const rest = [1016, 1023, 1034, 1047, 1060, 1073, 1082, 1091, 10100, 10107];
  const boxes = [
    [],
    [251, 309, 3010],
    [313, 310, 3020],
    [315, 314, 3031],
    [317, 316, 3042],
    [319, 318, 3053],
    [321, 320, 3060],
    [323, 322, 3067],
    [325, 324, 3074],
    [327, 326, 3079],
  ];
  const room = [8, 12, 13, 13, 13, 9, 9, 9, 7, 7];
  for (let l = 0; l < 10; l++) {
    const lines = [first[l], rest[l]];
    // the second line of most levels has a number of its own
    let n = l < 3 ? rest[l] + 1 : { 3: 1049, 4: 1062, 5: 1075, 6: 1084, 7: 1093, 8: 10102, 9: 10109 }[l]!;
    while (lines.length < room[l]) {
      lines.push(n);
      n = n === 10109 ? 101010 : n + 1;
    }
    const ticks = [...boxes[l]];
    while (ticks.length && ticks.length < room[l]) ticks.push(ticks.at(-1)! + 1);
    f.spells
      .filter((x) => x.level === l)
      .slice(0, room[l])
      .forEach((x, i) => {
        out[`Spells ${lines[i]}`] = x.name;
        if (ticks[i]) out[box(ticks[i])] = x.prepared;
      });
  }
  return out;
}

export function official2024(c: Character, content: Content): Fields {
  const f = facts(c, content);
  const { s } = f;
  const at: Record<string, [number, number, number, number]> = {
    str: [21, 64, 91, 37],
    dex: [22, 66, 87, 33],
    con: [24, 67, 86, 32],
    int: [20, 63, 69, 4],
    wis: [23, 65, 75, 21],
    cha: [25, 68, 81, 26],
  };
  const skills: Record<string, [number, number]> = {
    athletics: [92, 38],
    acrobatics: [88, 34],
    'sleight-of-hand': [89, 35],
    stealth: [90, 36],
    arcana: [70, 16],
    history: [71, 17],
    investigation: [72, 19],
    nature: [73, 20],
    religion: [74, 18],
    'animal-handling': [76, 22],
    insight: [77, 23],
    medicine: [78, 25],
    perception: [79, 31],
    survival: [80, 24],
    deception: [82, 27],
    intimidation: [83, 28],
    performance: [84, 30],
    persuasion: [85, 29],
  };
  const text: Record<number, string> = {
    1: c.name,
    6: f.background,
    7: s.classes.map((k) => k.name).join(' / '),
    8: f.species,
    9: s.classes
      .map((k) => k.subclass ?? '')
      .filter(Boolean)
      .join(' / '),
    11: String(s.level),
    13: String(s.ac.value),
    14: '',
    15: '',
    16: String(s.hp.value),
    17: `${s.level}d${s.classes[0]?.hitDie}`,
    19: signed(s.prof),
    26: signed(s.initiative.value),
    27: String(s.speed.value),
    28: 'Medium',
    29: String(s.passive.value),
    54: f.features.join('\n'),
    59: 'Simple weapons',
    60: s.proficiencies.tool.join(', '),
    93: '',
    94: s.casters[0] ? String(s.casters[0].dc.value) : '',
    95: s.casters[0] ? signed(s.casters[0].attack.value) : '',
    96: 'Tall',
    97: 'Grew up by the sea.',
    98: s.proficiencies.language.join(', '),
    99: equipment(f),
    100: 'Lawful Good',
    111: s.casters[0] ? ABILITY_NAMES[s.casters[0].ability] : '',
    269: '40',
  };
  const out: Fields = {};
  for (const a of ABILITIES) {
    const [mod, score, save, box] = at[a];
    Object.assign(text, {
      [mod]: signed(s.mods[a]),
      [score]: String(s.scores[a].value),
      [save]: signed(s.saves[a].value),
    });
    out[`Check Box${box}`] = s.saves[a].prof >= 1;
  }
  for (const [id, [n, box]] of Object.entries(skills)) {
    text[n] = signed(s.skills[id].value);
    out[`Check Box${box}`] = s.skills[id].prof >= 1;
  }
  f.attacks
    .slice(0, 6)
    .forEach((w, i) => Object.assign(text, { [30 + i * 4]: w.name, [31 + i * 4]: signed(w.toHit?.value ?? 0) }));
  for (const [n, v] of Object.entries(text)) out[`Text${n}`] = v;
  for (let i = 0; i < 30; i++) {
    out[`Text106.${i}`] = f.spells[i]?.name ?? '';
    out[`Text105.${i}`] = f.spells[i] ? (f.spells[i].level ? String(f.spells[i].level) : 'C') : '';
  }
  return out;
}

export function beyond(c: Character, content: Content): Fields {
  const f = facts(c, content);
  const { s } = f;
  const out: Fields = {
    CharacterName: c.name,
    'CLASS  LEVEL': f.classes,
    'PLAYER NAME': 'somebody',
    RACE: f.species,
    BACKGROUND: f.background,
    'EXPERIENCE POINTS': '(Milestone)',
    AC: String(s.ac.value),
    Init: signed(s.initiative.value),
    ProfBonus: signed(s.prof),
    'Speed ': `${s.speed.value} ft. (Walking)`,
    MaxHP: String(s.hp.value),
    CurrentHP: '',
    TempHP: '--',
    Total: `${s.level}d${s.classes[0]?.hitDie}`,
    Passive1: String(s.passive.value),
    ProficienciesLang: `=== ARMOR ===\nLight Armor\n\n=== TOOLS ===\n${s.proficiencies.tool.join(', ')}\n\n=== LANGUAGES ===\n${s.proficiencies.language.join(', ')}`,
    FeaturesTraits1: f.features.map((x) => `* ${x} • PHB 72\nSome words about it, up to 3 times.\n`).join('\n'),
    spellCastingClass0: s.casters[0]?.name ?? '',
    spellSaveDC0: s.casters[0] ? String(s.casters[0].dc.value) : '',
    spellAtkBonus0: s.casters[0] ? signed(s.casters[0].attack.value) : '',
    GP: '',
  };
  const odd: Record<string, string> = { dex: 'DEXmod ', cha: 'CHamod' };
  for (const a of ABILITIES) {
    out[a.toUpperCase()] = String(s.scores[a].value);
    out[odd[a] ?? `${a.toUpperCase()}mod`] = signed(s.mods[a]);
    out[`ST ${ABILITY_NAMES[a]}`] = signed(s.saves[a].value);
    out[`${a.toUpperCase()[0]}${a.slice(1)}Prof`] = s.saves[a].prof >= 1 ? '•' : '';
  }
  const short: Record<string, string> = { 'animal-handling': 'Animal', 'sleight-of-hand': 'SleightofHand' };
  for (const [id, k] of Object.entries(SKILLS)) {
    const n = short[id] ?? k.name;
    out[n] = signed(s.skills[id].value);
    out[`${n}Prof`] = { 0: '', 0.5: 'H', 1: 'P', 2: 'E' }[s.skills[id].prof];
    out[`${n}Mod`] = k.ability.toUpperCase();
  }
  f.attacks.forEach((w, i) => {
    out[i ? `Wpn Name ${i + 1}` : 'Wpn Name'] = w.name;
    out[`Wpn${i + 1} AtkBonus`] = signed(w.toHit?.value ?? 0);
    out[`Wpn${i + 1} Damage`] = '1d8 Slashing';
  });
  let at = 0;
  for (let l = 0; l < 10; l++)
    f.spells
      .filter((x) => x.level === l)
      .forEach((x, i) => {
        if (!i) out[`spellHeader${l}`] = l ? `=== ${l} LEVEL ===` : '=== CANTRIPS ===';
        out[`spellPrepared${at}`] = l ? (x.prepared ? 'P' : 'O') : '';
        out[`spellName${at}`] = x.ritual ? `${x.name} [R]` : x.name;
        out[`spellSource${at++}`] = s.casters[0]?.name ?? '';
      });
  f.items.forEach((i, n) => {
    out[`Eq Name${n}`] = i.name;
    out[`Eq Qty${n}`] = String(i.qty);
    out[`Eq Weight${n}`] = '1 lb.';
  });
  return out;
}

/** The same as a text document somebody typed. */
export function typed(c: Character, content: Content): string {
  const f = facts(c, content);
  const { s } = f;
  return `${c.name}
Race: ${f.species}
Class: ${f.classes}
Background: ${f.background}
Alignment: Chaotic Good

STR DEX CON INT WIS CHA
${ABILITIES.map((a) => `${s.scores[a].value} (${signed(s.mods[a])})`).join(' ')}

AC ${s.ac.value}
Hit Points: ${s.hp.value}
Speed: ${s.speed.value} ft.
Proficiency Bonus: ${signed(s.prof)}

Saving Throws
${ABILITIES.map((a) => `${ABILITY_NAMES[a]} save: ${signed(s.saves[a].value)}`).join('\n')}

Skills
${Object.entries(SKILLS)
  .map(([id, k]) => `${k.name}: ${signed(s.skills[id].value)}`)
  .join('\n')}

Languages: ${s.proficiencies.language.join(', ')}
Tools: ${s.proficiencies.tool.join(', ')}

Equipment
${f.items.map((i) => `- ${i.qty > 1 ? `${i.qty}x ` : ''}${i.name}`).join('\n')}

Features
${f.features.map((x) => `- ${x}`).join('\n')}

Spells
${f.spells.map((x) => `- ${x.name}${x.prepared ? ' (prepared)' : ''}`).join('\n')}
`;
}

// ---------------------------------------------------------------- the file itself

const str = (s: string) =>
  [...s].every((c) => c.charCodeAt(0) < 128)
    ? `(${s.replace(/[\\()]/g, '\\$&').replace(/\n/g, '\\r')})`
    : `<FEFF${[...Buffer.from(s, 'utf16le').swap16()].map((b) => b.toString(16).padStart(2, '0')).join('')}>`;

/** A PDF with these fields. packed: with compressed objects, as Acrobat saves them. */
export function pdf(
  fields: Fields,
  o: { packed?: boolean; page?: string; encrypt?: boolean; grouped?: boolean } = {},
): Buffer {
  const objects = new Map<number, string>();
  const names = Object.keys(fields);
  const first = 10;
  const groups = new Map<string, number>();
  function groupId(g: string) {
    if (!groups.has(g)) groups.set(g, first + names.length + groups.size);
    return groups.get(g)!;
  }
  names.forEach((n, i) => {
    const v = fields[n];
    const y = 760 - (i % 70) * 10;
    // a dot in a name makes it part of a group
    const [group, own] = o.grouped && n.includes('.') ? [n.split('.')[0], n.split('.')[1]] : ['', n];
    const kind =
      typeof v === 'boolean' ? `/FT /Btn /V /${v ? 'Yes' : 'Off'} /AS /${v ? 'Yes' : 'Off'}` : `/FT /Tx /V ${str(v)}`;
    objects.set(
      first + i,
      `<< /Type /Annot /Subtype /Widget /T ${str(own)} ${group ? `/Parent ${groupId(group)} 0 R` : ''} ${kind} /P 3 0 R /Rect [50 ${y} 150 ${y + 9}] >>`,
    );
  });
  const tops = names.map((n, i) => [n, i] as const).filter(([n]) => !(o.grouped && n.includes('.')));
  for (const [g, id] of groups)
    objects.set(
      id,
      `<< /T ${str(g)} /Kids [${names.flatMap((n, i) => (n.startsWith(`${g}.`) ? [`${first + i} 0 R`] : [])).join(' ')}] >>`,
    );
  objects.set(1, '<< /Type /Catalog /Pages 2 0 R /AcroForm 4 0 R >>');
  objects.set(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 612 792] >>');
  objects.set(
    3,
    `<< /Type /Page /Parent 2 0 R /Contents 5 0 R /Resources << /Font << /F1 6 0 R >> >> /Annots [${names.map((_, i) => `${first + i} 0 R`).join(' ')}] >>`,
  );
  objects.set(
    4,
    `<< /Fields [${[...tops.map(([, i]) => first + i), ...groups.values()].map((i) => `${i} 0 R`).join(' ')}] >>`,
  );
  objects.set(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const parts: Buffer[] = [Buffer.from('%PDF-1.6\n%\xe2\xe3\xcf\xd3\n', 'latin1')];
  const stream = (id: number, dict: string, data: Buffer) => {
    const z = zlib.deflateSync(data);
    parts.push(
      Buffer.from(`${id} 0 obj\n<< ${dict} /Filter /FlateDecode /Length ${z.length} >>\nstream\n`, 'latin1'),
      z,
      Buffer.from('\nendstream\nendobj\n'),
    );
  };
  stream(5, '', Buffer.from(o.page ?? '', 'latin1'));
  if (o.packed) {
    const all = [...objects];
    let body = '';
    const heads = all.map(([id, v]) => {
      const at = body.length;
      body += `${v}\n`;
      return `${id} ${at}`;
    });
    const head = `${heads.join(' ')} `;
    stream(9000, `/Type /ObjStm /N ${all.length} /First ${head.length}`, Buffer.from(head + body, 'latin1'));
    stream(9001, '/Type /XRef /Size 9002 /W [1 2 1] /Root 1 0 R', Buffer.alloc(4));
    parts.push(Buffer.from('startxref\n0\n%%EOF\n'));
  } else {
    for (const [id, v] of objects) parts.push(Buffer.from(`${id} 0 obj\n${v}\nendobj\n`, 'latin1'));
    parts.push(
      Buffer.from(`trailer\n<< /Root 1 0 R /Size 9999 ${o.encrypt ? '/Encrypt 7 0 R' : ''} >>\nstartxref\n0\n%%EOF\n`),
    );
  }
  return Buffer.concat(parts);
}

const ascii = (s: string) => s.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, "'");
/** The official sheet after printing: no form left, only words and numbers next to their labels. */
export function printed(c: Character, content: Content): Buffer {
  const f = facts(c, content);
  const { s } = f;
  let page = 'BT\n';
  const t = (x: number, y: number, size: number, v: string | number) =>
    (page += `/F1 ${size} Tf 1 0 0 1 ${x} ${y} Tm (${ascii(String(v))}) Tj\n`);
  t(60, 722, 14, c.name);
  t(60, 706, 6, 'CHARACTER NAME');
  const tops: [number, number, string, string][] = [
    [270, 732, f.classes, 'CLASS & LEVEL'],
    [380, 732, f.background, 'BACKGROUND'],
    [480, 732, 'Somebody', 'PLAYER NAME'],
    [270, 708, f.species, 'RACE'],
    [380, 708, 'Neutral Good', 'ALIGNMENT'],
  ];
  for (const [x, y, value, label] of tops) {
    t(x, y, 9, value);
    t(x, y - 10, 6, label);
  }
  ABILITIES.forEach((a, i) => {
    const y = 650 - i * 72;
    t(38, y, 6, ABILITY_NAMES[a].toUpperCase());
    t(48, y - 24, 16, signed(s.mods[a]));
    t(52, y - 42, 9, s.scores[a].value);
    t(108, 620 - i * 13, 8, signed(s.saves[a].value));
    t(124, 620 - i * 13, 7, ABILITY_NAMES[a]);
  });
  t(96, 650, 10, signed(s.prof));
  t(120, 650, 6, 'PROFICIENCY BONUS');
  t(130, 535, 6, 'SAVING THROWS');
  Object.entries(SKILLS).forEach(([id, k], i) => {
    t(108, 510 - i * 13, 8, signed(s.skills[id].value));
    t(124, 510 - i * 13, 7, `${k.name} (${ABILITY_NAMES[k.ability].slice(0, 3)})`);
  });
  t(42, 215, 10, s.passive.value);
  t(68, 215, 6, 'PASSIVE WISDOM (PERCEPTION)');
  t(236, 650, 14, s.ac.value);
  t(230, 630, 6, 'ARMOR');
  t(232, 623, 6, 'CLASS');
  t(292, 650, 14, signed(s.initiative.value));
  t(286, 625, 6, 'INITIATIVE');
  t(350, 650, 14, s.speed.value);
  t(350, 625, 6, 'SPEED');
  t(232, 600, 6, 'Hit Point Maximum');
  t(300, 600, 8, s.hp.value);
  t(290, 560, 6, 'CURRENT HIT POINTS');
  f.items.forEach((x, i) => t(262, 250 - i * 11, 8, `${x.qty > 1 ? `${x.qty} ` : ''}${x.name}`));
  t(290, 40, 6, 'EQUIPMENT');
  languages(s)
    .split('\n')
    .forEach((l, i) => t(35, 190 - i * 11, 8, l.slice(0, 60)));
  t(60, 40, 6, 'OTHER PROFICIENCIES & LANGUAGES');
  [...new Set(f.features)].forEach((x, i) => t(415, 400 - i * 11, 8, x));
  t(450, 40, 6, 'FEATURES & TRAITS');
  return pdf({}, { page: `${page}ET` });
}

/** A Word document with these lines. */
export function docx(lines: string[]): Buffer {
  const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const files: [string, Buffer][] = [
    ['[Content_Types].xml', Buffer.from('<Types/>')],
    [
      'word/document.xml',
      Buffer.from(
        `<w:document><w:body>${lines.map((l) => `<w:p><w:r><w:t>${xml(l)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`,
      ),
    ],
  ];
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const [name, data] of files) {
    const z = zlib.deflateRawSync(data);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(8, 4);
    head.writeUInt32LE(zlib.crc32(data), 10);
    head.writeUInt32LE(z.length, 14);
    head.writeUInt32LE(data.length, 18);
    head.writeUInt16LE(name.length, 22);
    const local = Buffer.concat([Buffer.from('PK\x03\x04', 'latin1'), head, Buffer.from(name), z]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    index.push(Buffer.concat([Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, tail, Buffer.from(name)]));
    parts.push(local);
    at += local.length;
  }
  const dir = Buffer.concat(index);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4);
  end.writeUInt16LE(files.length, 6);
  end.writeUInt32LE(dir.length, 8);
  end.writeUInt32LE(at, 12);
  return Buffer.concat([...parts, dir, Buffer.from('PK\x05\x06', 'latin1'), end]);
}
