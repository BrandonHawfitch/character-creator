/** What a character makes and keeps: infusions, replicated items, companions, devices and elixirs. */
import { useState } from 'preact/hooks';
import {
  active,
  endMade,
  endsFirst,
  fitsText,
  infused,
  itemName,
  make,
  type Plan,
  plainOf,
  spare,
  storable,
} from '../../../shared/craft.ts';
import { makingAt } from '../../../shared/making.ts';
import type { Made, SheetMaking } from '../../../shared/types.ts';
import { uid } from '../../../shared/util.ts';
import { plainText, Term } from '../../tips.tsx';
import { Confirm, Dialog, Field, Icon, Note, NumberInput, Prose, useApp, useChar } from '../../ui.tsx';

export function Makings({ onOpen }: { onOpen: (entry: string) => void }) {
  const { c, content, sheet, update } = useChar();
  const { say } = useApp();
  const [making, setMaking] = useState<SheetMaking | null>(null);
  const [end, setEnd] = useState<Made | null>(null);
  const have = active(c);
  if (!sheet.makes.length && !have.length) return null;
  const inf = infused(c, content);
  const other = have.filter((m) => !inf.includes(m));
  const known = sheet.makes.filter((m) => m.making.infusion);
  const rest = sheet.makes.filter((m) => !m.making.infusion);
  const by = (m: Made) => sheet.makes.find((x) => x.from === m.from);
  const row = (m: Made) => {
    const x = by(m);
    const entry = !m.holder && c.inventory.find((e) => e.id === m.entry);
    const kind = x?.making.kinds?.find((k) => k.id === m.kind);
    const text = kind?.text ?? x?.making.text ?? makingAt(content, m.from)?.text;
    const hp = x?.hp;
    return (
      <li key={m.id} class="madeitem">
        <div class="grow">
          <b data-tip={plainText(text)} data-tip-title={m.name}>
            {m.name}
            {kind ? `: ${kind.name}` : ''}
          </b>
          <small>
            {[
              m.holder
                ? `with ${m.holder.name}`
                : entry && !m.whole
                  ? `in ${itemName({ ...entry, marks: undefined }, content)}`
                  : '',
              m.pick && (content.spells[m.pick]?.name ?? m.pick),
              x?.ac && `AC ${x.ac}`,
              x?.making.body?.speed,
              m.ends && 'until a long rest',
              !x && 'you no longer know how to make this',
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
        {hp !== undefined && (
          <Field label={`HP of ${hp}`}>
            <NumberInput
              max={hp}
              value={m.hp ?? hp}
              onSet={(n) =>
                update((y) => ({
                  ...y,
                  made: y.made?.map((z) => (z.id === m.id ? { ...z, hp: n === hp ? undefined : n } : z)),
                }))
              }
            />
          </Field>
        )}
        {entry && <button onClick={() => onOpen(entry.id)}>Details</button>}
        <button onClick={() => setEnd(m)} aria-label={`End ${m.name}`}>
          End
        </button>
      </li>
    );
  };
  const buttons = (l: SheetMaking[]) => (
    <div class="chips">
      {l.map((m) => {
        const on = have.some((x) => x.from === m.from);
        return (
          <button
            key={m.from}
            class="chip"
            aria-pressed={on}
            data-tip={plainText(m.making.text ?? makingAt(content, m.from)?.text)}
            data-tip-title={m.making.name}
            onClick={() => setMaking(m)}
          >
            <Icon n={on ? 'check' : 'plus'} />
            {m.making.name}
          </button>
        );
      })}
    </div>
  );
  return (
    <section class="panel stack" data-tour="made">
      <div class="row between">
        <h2>What you make</h2>
        {sheet.infusions > 0 && (
          <span class="facts">
            <span>
              Infused <b>{inf.length}</b> of {sheet.infusions}
            </span>
          </span>
        )}
      </div>
      {known.length > 0 && (
        <div class="stack tight">
          <h4>
            <Term tip="Magic you put into ordinary things at the end of a long rest. Each one you know can be in one thing at a time.">
              Infusions you know
            </Term>
          </h4>
          {buttons(known)}
        </div>
      )}
      {inf.length > 0 && <ul class="madelist">{inf.map(row)}</ul>}
      {rest.length > 0 && (
        <div class="stack tight">
          {known.length > 0 && <h4>Other things</h4>}
          {buttons(rest)}
        </div>
      )}
      {other.length > 0 && <ul class="madelist">{other.map(row)}</ul>}
      {making && (
        <MakeDialog
          m={making}
          onClose={() => setMaking(null)}
          onMake={(plan) => {
            const r = make(c, content, sheet, making, plan, uid);
            if (!r.made) return say('That item isn’t in your inventory any more.', true);
            update(() => r.c);
            say(`${r.made[0].toUpperCase() + r.made.slice(1)}: done.`);
            setMaking(null);
          }}
        />
      )}
      {end && (
        <Confirm
          title={`End ${end.name}?`}
          yes="End it"
          onClose={() => setEnd(null)}
          onYes={() => update((x) => endMade(x, content, end.id))}
        >
          <p>
            {end.whole
              ? `The item disappears${end.holder ? ` from ${end.holder.name}’s inventory` : ''}.`
              : end.entry
                ? `The item itself stays${end.holder ? ` with ${end.holder.name}` : ''}, without this magic.`
                : 'You can make another one later.'}
          </p>
        </Confirm>
      )}
    </section>
  );
}

function MakeDialog({ m, onClose, onMake }: { m: SheetMaking; onClose: () => void; onMake: (p: Plan) => void }) {
  const { c, content, sheet, update } = useChar();
  const { dice } = useApp();
  const { making } = m;
  const things = making.on ? spare(c, content, m) : [];
  const plain = plainOf(making);
  const key = (e: string, part?: string) => `${e}|${part ?? ''}`;
  const [into, setInto] = useState(things[0] ? key(things[0].entry.id, things[0].part) : plain ? 'plain' : '');
  const [kind, setKind] = useState(making.random ? '' : (making.kinds?.[0]?.id ?? ''));
  const [pick, setPick] = useState('');
  const spells = making.spell ? storable(content, making) : [];
  const ends = endsFirst(c, content, sheet, m);
  const cost = making.uses ? sheet.resources.find((r) => r.id === making.uses) : undefined;
  const left = cost ? cost.max - (c.play.resourcesUsed[cost.id] ?? 0) : 0;
  const slots = sheet.slots
    .map((max, i) => ({ level: i + 1, left: max - (c.play.slotsUsed[i + 1] ?? 0) }))
    .filter((x) => x.left > 0);
  const [slot, setSlot] = useState(String(slots[0]?.level ?? ''));
  const ready = (!making.on || into) && (!making.kinds || kind) && ((!making.pick && !making.spell) || pick);
  const text = making.text ?? makingAt(content, m.from)?.text;
  return (
    <Dialog title={making.name} onClose={onClose} wide>
      <Prose text={text} />
      {making.on && (
        <Field
          label="Put it into"
          hint={`It goes into ${fitsText(making.on)}${making.infusion ? ' that isn’t magic yet' : ''}.`}
        >
          <select value={into} onChange={(e) => setInto(e.currentTarget.value)}>
            {!into && <option value="">Choose…</option>}
            {things.map((x) => (
              <option key={key(x.entry.id, x.part)} value={key(x.entry.id, x.part)}>
                {x.name}
              </option>
            ))}
            {plain && <option value="plain">{plain} (adds a plain one)</option>}
          </select>
        </Field>
      )}
      {making.on && !things.length && !plain && (
        <Note bad>You have nothing it can go into. Add {fitsText(making.on)} to your inventory first.</Note>
      )}
      {making.kinds && (
        <Field label={making.random ? 'Its effect' : 'Which kind'}>
          <div class="row">
            <select value={kind} onChange={(e) => setKind(e.currentTarget.value)}>
              {!kind && <option value="">Choose…</option>}
              {making.kinds.map((k, i) => (
                <option key={k.id} value={k.id}>
                  {making.random ? `${i + 1}. ` : ''}
                  {k.name}
                </option>
              ))}
            </select>
            {making.random && (
              <button
                onClick={() => {
                  const n = dice(`1d${making.kinds!.length}`, making.name).total;
                  setKind(making.kinds![n - 1]?.id ?? '');
                }}
              >
                <Icon n="d20" />
                Roll for it
              </button>
            )}
          </div>
        </Field>
      )}
      {kind && making.kinds?.find((k) => k.id === kind)?.text && (
        <p class="soft">{making.kinds.find((k) => k.id === kind)!.text}</p>
      )}
      {making.kinds?.find((k) => k.id === kind)?.actions && making.carried && (
        <p class="soft">{making.kinds.find((k) => k.id === kind)!.actions![0].text}</p>
      )}
      {making.pick && (
        <Field label={making.pick.label}>
          <select value={pick} onChange={(e) => setPick(e.currentTarget.value)}>
            <option value="">Choose…</option>
            {making.pick.from.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </Field>
      )}
      {making.spell && (
        <Field
          label="Spell to store"
          hint={`Level 1 to ${making.spell.max}, cast with an action. You don’t need to know it.`}
        >
          <select value={pick} onChange={(e) => setPick(e.currentTarget.value)}>
            <option value="">Choose…</option>
            {spells.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} (level {s.level})
              </option>
            ))}
          </select>
        </Field>
      )}
      {ends.length > 0 && (
        <Note>
          {ends.map((e) => (e.holder ? `${e.name} (with ${e.holder.name})` : e.name)).join(' and ')} will end:{' '}
          {ends.some((e) => e.from === m.from)
            ? 'you can have only so many of these at once.'
            : `you can have ${sheet.infusions} infused items at once.`}
        </Note>
      )}
      {cost && left > 0 && <p class="soft">This uses the free one you get for each long rest.</p>}
      {cost && left <= 0 && (
        <Field label="You’ve used the free one. Spell slot to spend">
          <select value={slot} onChange={(e) => setSlot(e.currentTarget.value)}>
            {slots.map((x) => (
              <option key={x.level} value={x.level}>
                Level {x.level} ({x.left} left)
              </option>
            ))}
            <option value="">None: the DM allows it</option>
          </select>
        </Field>
      )}
      <div class="row end">
        <button onClick={onClose}>Cancel</button>
        <button
          class="primary"
          disabled={!ready}
          onClick={() => {
            const [entry, part] = into.split('|');
            onMake({
              ...(into === 'plain' ? { plain } : into ? { entry, part: (part || undefined) as Plan['part'] } : {}),
              ...(kind ? { kind } : {}),
              ...(pick ? { pick } : {}),
            });
            if (cost && (left > 0 || slot)) {
              const [at, id] = left > 0 ? (['resourcesUsed', cost.id] as const) : (['slotsUsed', slot] as const);
              update((x) => ({
                ...x,
                play: {
                  ...x.play,
                  [at]: { ...x.play[at], [id]: ((x.play[at] as Record<string, number>)[id] ?? 0) + 1 },
                },
              }));
            }
          }}
        >
          {making.on ? 'Put it in' : 'Make it'}
        </button>
      </div>
    </Dialog>
  );
}
