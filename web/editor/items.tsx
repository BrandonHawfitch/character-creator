/** Weapons, armor, magic items and monsters. */
import { useState } from 'preact/hooks';
import { signed } from '../../shared/engine.ts';
import { BODY, placeOf } from '../../shared/worn.ts';
import { crText, readPower } from '../../shared/monsters.ts';
import { ABILITY_NAMES, type Content, type Item, PLACES, type Power, SKILLS } from '../../shared/types.ts';

import {
  abil,
  type Any,
  Area,
  Calc,
  F,
  Num,
  orNone,
  Pickers,
  Rows,
  Sel,
  type Set_,
  Tick,
  Txt,
  Words,
} from './fields.tsx';
import { clean } from './index.tsx';
import { Rules } from './rules.tsx';
import { PicturePick } from '../statblock.tsx';

const dieText = (d?: Any) =>
  Object.entries(d ?? {})
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ');

const where = (i: Item) => {
  const p = placeOf(i);
  return !p ? 'nowhere special' : p === 'hand' ? 'in hand' : BODY[p].name.toLowerCase();
};

export function Dice({ v, set }: { v?: Any; set: (d: Any | undefined) => void }) {
  const [t, setT] = useState<string | null>(null);
  return (
    <F
      label="Dice by slot level"
      hint="3: 8d6, 4: 9d6. For cantrips, by character level: 1: 1d10, 5: 2d10. + MOD adds the casting ability"
    >
      <input
        value={t ?? dieText(v)}
        onInput={(e) => {
          const s = e.currentTarget.value;
          setT(s);
          const o = Object.fromEntries([...s.matchAll(/(\d+)\s*:\s*([^,]+)/g)].map((m) => [m[1], m[2].trim()]));
          set(Object.keys(o).length ? o : undefined);
        }}
        onBlur={() => setT(null)}
      />
    </F>
  );
}

const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'].map((s): [string, string] => [s, s]);

const CRS = [0, 0.125, 0.25, 0.5, ...Array.from({ length: 30 }, (_, i) => i + 1)].map((n): [string, string] => [
  String(n),
  crText(n),
]);

export function MonsterFields({ e, set }: { e: Any; set: Set_ }) {
  const number = (s: string) => Math.trunc(Number(s.replace(/[−–]/g, '-').replace(/[^\d-]/g, ''))) || 0;
  const skillText = Object.entries(e.skills ?? {})
    .map(([k, v]) => `${SKILLS[k]?.name ?? k} ${v}`)
    .join(', ');
  const [sk, setSk] = useState<string | null>(null);
  const powers = (k: string, title: string, one: string) => (
    <Rows
      title={title}
      one={one}
      rows={e[k]}
      set={(l) => set({ [k]: l })}
      name={(p) => p.name}
      sub={(p) => {
        const r = readPower(p as Power);
        return [
          r.attack !== undefined && `${signed(r.attack)} to hit`,
          r.damage.map((d) => d.dice).join(' + '),
          r.save && `DC ${r.dc} ${ABILITY_NAMES[r.save]}`,
          r.uses &&
            (r.uses.per === 'day'
              ? `${r.uses.max} a day`
              : r.uses.per === 'recharge'
                ? `recharges on ${r.uses.on}+`
                : 'once per rest'),
        ]
          .filter(Boolean)
          .join(', ');
      }}
      make={() => ({ name: '', text: '' })}
    >
      {(p, put) => (
        <>
          <Txt
            label="Name"
            v={p.name}
            set={(name) => put({ name })}
            hint="Limits go in the name: Fire Breath (Recharge 5–6), Web (3/Day)"
          />
          <Area
            label="Text"
            v={p.text}
            set={(text) => put({ text })}
            hint="Rolls are read from the words, such as “+5 to hit … Hit: 7 (1d8 + 3) slashing damage” or “DC 13 Dexterity saving throw”."
          />
        </>
      )}
    </Rows>
  );
  return (
    <>
      <div class="edgrid">
        <Sel label="Size" v={e.size} set={(size) => set({ size })} options={SIZES} />
        <Txt label="Type" v={e.type} set={(type) => set({ type })} ph="humanoid (goblinoid)" />
        <Txt label="Alignment" v={e.alignment} set={(alignment) => set({ alignment })} />
        <Sel
          label="Challenge"
          v={String(e.cr)}
          set={(v) => set({ cr: Number(v), xp: undefined, prof: undefined })}
          options={CRS}
          hint="Sets the XP and proficiency bonus"
        />
        <Num label="Armor Class" min={0} v={e.ac} set={(ac) => set({ ac: Math.max(0, Math.trunc(ac ?? 10)) })} />
        <Txt label="Armor, in words" v={e.acNote} set={(acNote) => set({ acNote })} ph="natural armor" />
        <Num label="Hit points" min={1} v={e.hp} set={(hp) => set({ hp: Math.max(1, Math.trunc(hp ?? 1)) })} />
        <Txt
          label="Hit dice"
          v={e.hpDice}
          set={(hpDice) => set({ hpDice })}
          ph="2d8 + 2"
          hint="For rolling its hit points"
        />
        <Txt label="Speed" v={e.speed} set={(speed) => set({ speed })} ph="30 ft., fly 60 ft." />
        <Num
          label="Initiative bonus"
          v={e.initiative}
          set={(n) => set({ initiative: n === undefined ? undefined : Math.trunc(n) })}
          hint="Empty: its Dexterity modifier"
        />
      </div>
      <fieldset class="field">
        <legend>Ability scores</legend>
        <div class="edgrid six">
          {abil.map(([k, n]) => (
            <Num
              key={k}
              label={n}
              min={0}
              v={e.scores?.[k]}
              set={(x) => set({ scores: { ...e.scores, [k]: Math.min(60, Math.trunc(x ?? 10)) } })}
            />
          ))}
        </div>
      </fieldset>
      <fieldset class="field">
        <legend>Saving throws, where they differ from the plain modifier</legend>
        <div class="edgrid six">
          {abil.map(([k, n]) => (
            <Num
              key={k}
              label={n}
              v={e.saves?.[k]}
              set={(x) => {
                const o = clean({ ...e.saves, [k]: x === undefined ? undefined : Math.trunc(x) });
                set({ saves: Object.keys(o).length ? o : undefined });
              }}
            />
          ))}
        </div>
      </fieldset>
      <div class="edgrid">
        <F label="Skills" hint="Stealth 6, Perception 3">
          <input
            value={sk ?? skillText}
            onInput={(ev) => {
              const t = ev.currentTarget.value;
              setSk(t);
              const o = Object.fromEntries(
                t.split(',').flatMap((x) => {
                  const m = /^\s*([a-z ]+?)\s*([+−–-]?\s*\d+)\s*$/i.exec(x);
                  const id = m && Object.keys(SKILLS).find((s) => SKILLS[s].name.toLowerCase() === m[1].toLowerCase());
                  return id ? [[id, number(m![2])]] : [];
                }),
              );
              set({ skills: Object.keys(o).length ? o : undefined });
            }}
            onBlur={() => setSk(null)}
          />
        </F>
        {(
          [
            ['vulnerable', 'Vulnerable to'],
            ['resist', 'Resists'],
            ['immune', 'Immune to'],
            ['conditionImmune', 'Conditions it can’t have'],
            ['senses', 'Senses'],
            ['languages', 'Languages'],
            ['gear', 'Gear'],
          ] as const
        ).map(([k, n]) => (
          <Txt key={k} label={n} v={e[k]} set={(v) => set({ [k]: v })} />
        ))}
      </div>
      {powers('traits', 'Traits', 'trait')}
      {powers('actions', 'Actions', 'action')}
      {powers('bonus', 'Bonus actions', 'bonus action')}
      {powers('reactions', 'Reactions', 'reaction')}
      {powers('legendary', 'Legendary actions', 'legendary action')}
      {e.legendary?.length > 0 && (
        <Num
          label="Legendary actions each round"
          min={0}
          v={e.legendaryCount ?? 3}
          set={(n) => set({ legendaryCount: Math.min(20, Math.trunc(n ?? 3)) })}
        />
      )}
      <PicturePick v={e.image} set={(image) => set({ image })} />
    </>
  );
}

export function ItemFields({ e, set, content }: { e: Any; set: Set_; content: Content }) {
  const ordinary = Object.values(content.items)
    .filter((i) => i.weapon || i.armor || i.kind === 'shield')
    .filter((i) => i.kind !== 'magic')
    .sort((a, b) => a.name.localeCompare(b.name));
  const w = e.weapon as Any | undefined;
  const a = e.armor as Any | undefined;
  const kind = (k: string) =>
    set({
      kind: k,
      weapon: k === 'weapon' ? (w ?? { dice: '1d8', type: 'slashing', properties: [], martial: true }) : undefined,
      armor: k === 'armor' ? (a ?? { kind: 'light', base: 11 }) : undefined,
    });
  const magic = e.kind === 'magic';
  return (
    <>
      <div class="edgrid">
        <Sel
          label="Kind"
          v={e.kind}
          set={kind}
          options={[
            ['weapon', 'Weapon'],
            ['armor', 'Armor'],
            ['shield', 'Shield'],
            ['magic', 'Magic item'],
            ['gear', 'Other gear'],
          ]}
        />
        <Txt
          label="Category"
          v={e.category}
          set={(category) => set({ category })}
          ph={magic ? 'Wondrous item' : 'Adventuring gear'}
        />
        <Txt label="Rarity" v={e.rarity} set={(rarity) => set({ rarity })} ph={magic ? 'Rare' : ''} />
        <Txt label="Cost" v={e.cost} set={(cost) => set({ cost })} ph="50 gp" />
        <Num label="Weight in pounds" min={0} v={e.weight} set={(weight) => set({ weight })} />
        <Num
          label="Magic bonus"
          v={e.bonus}
          set={(bonus) => set({ bonus: bonus || undefined })}
          hint="Attack and damage for a weapon, AC for armor or a shield"
        />
      </div>
      {w && (
        <div class="edgrid">
          <Txt label="Damage" v={w.dice} set={(dice) => set({ weapon: { ...w, dice } })} />
          <Txt label="Damage type" v={w.type} set={(type) => set({ weapon: { ...w, type } })} list="ed-damage" />
          <Txt
            label="Two-handed damage"
            v={w.versatile}
            set={(versatile) => set({ weapon: { ...w, versatile: orNone(versatile) } })}
          />
          <Txt
            label="Range"
            v={w.range}
            set={(range) => set({ weapon: { ...w, range: orNone(range) } })}
            ph="80/320 ft"
          />
          <Words
            label="Properties"
            v={w.properties}
            set={(properties) => set({ weapon: { ...w, properties } })}
            hint="Finesse, Light, Heavy, Reach, Thrown, Two-Handed, Versatile…"
          />
          <Txt
            label="Mastery"
            v={w.mastery}
            set={(mastery) => set({ weapon: { ...w, mastery: orNone(mastery) } })}
            hint="2024 rules"
          />
          <Tick label="Martial weapon" v={w.martial} set={(b) => set({ weapon: { ...w, martial: b || undefined } })} />
          <Tick label="Ranged weapon" v={w.ranged} set={(b) => set({ weapon: { ...w, ranged: b || undefined } })} />
        </div>
      )}
      {a && (
        <div class="edgrid">
          <Sel
            label="Armor kind"
            v={a.kind}
            set={(k) => set({ armor: { ...a, kind: k } })}
            options={[
              ['light', 'Light'],
              ['medium', 'Medium'],
              ['heavy', 'Heavy'],
            ]}
          />
          <Num label="Armor Class" v={a.base} set={(base) => set({ armor: { ...a, base: base ?? 10 } })} />
          <Num
            label="Most Dexterity it allows"
            v={a.dexMax}
            set={(dexMax) => set({ armor: clean({ ...a, dexMax }) })}
            hint="Empty: no limit"
          />
          <Num label="Needs Strength" v={a.strength} set={(strength) => set({ armor: clean({ ...a, strength }) })} />
          <Tick
            label="Disadvantage on Stealth"
            v={a.stealthDis}
            set={(b) => set({ armor: clean({ ...a, stealthDis: b || undefined }) })}
          />
        </div>
      )}
      {magic && (
        <details class="edbase">
          <summary>Made from an ordinary weapon or armor{e.base?.length ? `: ${e.base.length} allowed` : ''}</summary>
          <p class="soft">
            For a magic sword or armor, tick what it can be. The player picks one, and it gives the damage or AC.
          </p>
          <Pickers
            label="Allowed"
            v={e.base}
            set={(base) => set({ base })}
            options={ordinary.map((i) => [i.id, i.name])}
          />
        </details>
      )}
      <Sel
        label="Worn or held"
        v={e.place}
        set={(v) => set({ place: orNone(v) as Item['place'] })}
        empty={`Work it out (${where({ ...e, place: undefined } as Item)})`}
        options={[
          ...PLACES.map((p): [string, string] => [p, BODY[p].name]),
          ['hand', 'In hand'],
          ['none', 'Nowhere special'],
        ]}
        hint="One item fits in each place, two rings, and as much as you like in no place."
      />
      <Tick
        label="Requires attunement"
        v={e.attunement}
        set={(b) => set({ attunement: b || undefined, ...(b ? {} : { attuneIf: undefined, attuneText: undefined }) })}
      />
      {e.attunement && (
        <div class="edgrid">
          <Txt label="Only by" v={e.attuneText} set={(attuneText) => set({ attuneText })} ph="a wizard" />
          <Calc
            label="Checked as"
            optional
            v={e.attuneIf}
            set={(attuneIf) => set({ attuneIf })}
            ph="level('wizard') >= 1"
          />
        </div>
      )}
      <Rules x={e} set={set} content={content} kind="item" choices={false} />
    </>
  );
}
