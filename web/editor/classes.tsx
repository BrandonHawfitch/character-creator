/** Features by level, spellcasting, starting gear and ability bonuses. */
import { useState } from 'preact/hooks';
import { parseGear } from '../../shared/import/gear.ts';
import { RULE_KEYS } from '../../shared/import/reread.ts';
import type { Content, Feature, GearChoice, Spellcasting } from '../../shared/types.ts';
import { SCHOOLS } from '../../shared/util.ts';
import { abil, type Any, Area, byName, Calc, idFor, Num, Pickers, Rows, Sel, Tick, Txt } from './fields.tsx';
import { clean } from './index.tsx';
import { named, Rules } from './rules.tsx';
import { Icon } from '../ui.tsx';

export function Features({
  rows,
  set,
  content,
  classId,
  levels = true,
}: {
  rows: Feature[];
  set: (l: Feature[]) => void;
  content: Content;
  classId?: string;
  levels?: boolean;
}) {
  return (
    <Rows
      title={levels ? 'Features' : 'Traits'}
      one={levels ? 'feature' : 'trait'}
      rows={rows as Any[]}
      set={(l) => set((levels ? [...l] : l) as Feature[])}
      make={() => ({
        id: idFor(
          'feature',
          rows.map((f) => f.id),
          'feature',
        ),
        name: '',
        level: rows.at(-1)?.level ?? 1,
        text: '',
      })}
      name={(f) => (
        <>
          {levels && <b class="lv">{f.level}</b>} {f.name}
        </>
      )}
      sub={(f) => {
        const n = RULE_KEYS.reduce((a, k) => a + (f[k]?.length ?? 0), 0);
        return n ? `${n} ${n === 1 ? 'rule' : 'rules'}` : 'text only';
      }}
    >
      {(f, put) => (
        <>
          <div class="edgrid">
            <Txt
              label="Name"
              v={f.name}
              set={(name) =>
                put(
                  named(
                    f,
                    { name },
                    rows.map((x) => x.id),
                  ),
                )
              }
            />
            {levels && (
              <Num
                label="Level"
                min={1}
                v={f.level}
                set={(level) => put({ level: Math.min(20, Math.max(1, level ?? 1)) })}
              />
            )}
            <Txt label="Shown beside the name" v={f.note} set={(note) => put({ note })} ph="{ceil(classLevel / 2)}d6" />
          </div>
          <Area label="Text" v={f.text} set={(text) => put({ text })} />
          <Rules x={f} set={(p) => put({ text: f.text, ...p })} content={content} classId={classId} />
        </>
      )}
    </Rows>
  );
}

// ---------------------------------------------------------------- the entries

export function Casting({
  v,
  set,
  content,
  self,
}: {
  v?: Spellcasting;
  set: (s: Spellcasting | undefined) => void;
  content: Content;
  self: string;
}) {
  const put = (p: Partial<Spellcasting>) => set({ ...v!, ...p });
  return (
    <div class="edrows">
      <Tick
        label="Casts spells"
        v={!!v}
        set={(b) =>
          set(
            b
              ? {
                  ability: 'int',
                  progression: 'full',
                  mode: 'prepared',
                  cantrips: '3',
                  count: 'max(1, classLevel + int)',
                  list: self,
                }
              : undefined,
          )
        }
      />
      {v && (
        <div class="edgrid">
          <Sel label="Ability" v={v.ability} set={(a) => put({ ability: a as 'int' })} options={abil} />
          <Sel
            label="Spell slots"
            v={v.progression}
            set={(p) => put({ progression: p as 'full' })}
            options={[
              ['full', 'Full caster (wizard)'],
              ['half', 'Half caster (paladin)'],
              ['half-up', 'Half caster from level 1 (artificer)'],
              ['third', 'Third caster (eldritch knight)'],
              ['pact', 'Pact magic (warlock)'],
              ['third-pact', 'Pact magic at a third of the pace (profane soul)'],
            ]}
          />
          <Sel
            label="Method"
            v={v.mode}
            set={(m) => put({ mode: m as 'known' })}
            options={[
              ['known', 'Knows a fixed set'],
              ['prepared', 'Prepares from the whole list'],
              ['spellbook', 'Prepares from a spellbook'],
            ]}
          />
          <Calc label="Cantrips known" v={v.cantrips} set={(cantrips) => put({ cantrips })} />
          <Calc
            label={v.mode === 'known' ? 'Spells known' : 'Spells prepared'}
            v={v.count}
            set={(count) => put({ count })}
          />
          <Sel
            label="Uses the spell list of"
            v={v.list}
            set={(list) => put({ list })}
            options={[
              [self, 'This class'],
              ...byName(content.classes).filter(([id]) => id !== self && content.classes[id].spellcasting),
            ]}
          />
          <Pickers
            label="Only from these schools (none ticked: any)"
            v={v.limit?.schools}
            set={(schools) => put({ limit: { free: '0', ...v.limit, schools } })}
            options={SCHOOLS.map((s): [string, string] => [s, s])}
          />
          {!!v.limit?.schools.length && (
            <Calc
              label="How many may be from any school"
              v={v.limit.free}
              set={(free) => put({ limit: { ...v.limit!, free } })}
            />
          )}
        </div>
      )}
    </div>
  );
}

export function Gear({
  rows = [],
  set,
  content,
}: {
  rows?: GearChoice[];
  set: (g: GearChoice[]) => void;
  content: Content;
}) {
  const [t, setT] = useState('');
  const got = t.trim() ? parseGear(t.split('\n'), Object.values(content.items)) : null;
  return (
    <div class="edrows">
      <h4>Starting equipment</h4>
      {rows.map((g, i) => (
        <div class="edrow" key={i}>
          <div class="row edhead">
            <span class="grow">{g.options.map((o) => o.label).join('  or  ')}</span>
            <button
              type="button"
              class="iconbtn"
              aria-label="Remove this line"
              onClick={() => set(rows.filter((_, j) => j !== i))}
            >
              <Icon n="close" />
            </button>
          </div>
        </div>
      ))}
      <Area
        rows={3}
        label="Add lines"
        v={t}
        set={setT}
        hint="One line for each choice, as the books write it: (a) a longsword or (b) any simple weapon"
      />
      {got && (
        <>
          <ul class="log">
            {got.gear.map((g, i) => (
              <li key={i}>
                {g.options
                  .map((o) =>
                    [
                      ...o.items.map(
                        (x) =>
                          `${x.qty > 1 ? `${x.qty} × ` : ''}${content.items[x.item]?.name ?? x.item.replace(/^text:/, '')}`,
                      ),
                      ...(o.picks ?? []).map((p) => `${p.count} of ${p.from.length} (${p.label})`),
                      ...(o.gold ? [`${o.gold} gp`] : []),
                    ].join(', '),
                  )
                  .join('  or  ')}
              </li>
            ))}
          </ul>
          {got.unknown.length > 0 && (
            <small>Not in the item list, so added by name only: {got.unknown.join(', ')}</small>
          )}
          <div>
            <button
              type="button"
              onClick={() => {
                set([...rows, ...got.gear]);
                setT('');
              }}
            >
              Add {got.gear.length === 1 ? 'this line' : 'these lines'}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export const Bonuses = ({ v = {}, set }: { v?: Any; set: (a: Any | undefined) => void }) => (
  <fieldset class="field">
    <legend>Ability score increases</legend>
    <div class="edgrid six">
      {abil.map(([k, n]) => (
        <Num
          key={k}
          label={n}
          v={v[k]}
          set={(x) => {
            const o = clean({ ...v, [k]: x || undefined });
            set(Object.keys(o).length ? o : undefined);
          }}
        />
      ))}
    </div>
  </fieldset>
);
