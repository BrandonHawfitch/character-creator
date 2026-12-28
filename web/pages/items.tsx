/** What you carry: what's in use and why it matters, attunement, then everything else by kind. */
import { useMemo, useState } from 'preact/hooks';
import { playActions } from '../../shared/actions.ts';
import { doAction } from '../../shared/combat.ts';
import { lacks, resolveItem, signed } from '../../shared/engine.ts';
import { equip } from '../../shared/gear.ts';
import type { InventoryEntry, Item } from '../../shared/types.ts';
import { plainText, Term } from '../tips.tsx';
import { Dialog, Field, Icon, Note, NumberInput, useApp, useChar } from '../ui.tsx';
import { ItemView } from './library/entry.tsx';
import { uid } from '../../shared/util.ts';

export const itemLine = (i?: Item) =>
  !i
    ? ''
    : [
        i.weapon && `${i.weapon.dice} ${i.weapon.type}`,
        i.weapon?.properties.join(', ').toLowerCase(),
        i.armor && `${i.armor.kind} armor, AC ${i.armor.base}`,
        i.kind === 'shield' && '+2 AC',
        i.rarity,
        i.attunement && 'needs attunement',
      ]
        .filter(Boolean)
        .join(' · ');
const groupOf = (i?: Item) =>
  !i
    ? 'Your own'
    : i.weapon
      ? 'Weapons'
      : i.armor || i.kind === 'shield'
        ? 'Armor and shields'
        : /potion|scroll/i.test(i.category ?? '') || i.actions?.some((a) => a.consume)
          ? 'Potions and scrolls'
          : i.kind === 'magic'
            ? 'Magic items'
            : /ammunition/i.test(i.category ?? '')
              ? 'Ammunition'
              : 'Gear';
const GROUPS = ['Weapons', 'Armor and shields', 'Magic items', 'Potions and scrolls', 'Ammunition', 'Gear', 'Your own'];

export function Inventory() {
  const { c, content, sheet, update } = useChar();
  const { say, dice } = useApp();
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const item = (e: InventoryEntry) => resolveItem(e, content);
  const nameOf = (e: InventoryEntry) => {
    const i = item(e);
    const base = e.base && content.items[e.base]?.name;
    return e.name || (i ? `${i.name}${base && i.base && i.base.length > 1 ? ` (${base})` : ''}` : (e.item ?? 'Item'));
  };
  const wearable = (e: InventoryEntry) => {
    const i = item(e);
    return i
      ? ['weapon', 'armor', 'shield'].includes(i.kind) || (i.kind === 'magic' && groupOf(i) !== 'Potions and scrolls')
      : !!e.bonus;
  };
  const flip = (e: InventoryEntry) => {
    const i = item(e);
    const need = lacks(e, i, sheet);
    update((x) =>
      equip(x, e.id, (o) => {
        const y = resolveItem(o, content);
        return y?.armor ? 'armor' : y?.kind === 'shield' ? 'shield' : 'other';
      }),
    );
    if (!e.equipped && need)
      say(
        `You aren’t trained with ${need}. ${i?.weapon ? 'Attacks with it don’t add your proficiency bonus.' : 'You’ll have disadvantage on Strength and Dexterity rolls and can’t cast spells.'}`,
        true,
      );
  };
  const attune = (e: InventoryEntry) => {
    if (!e.attuned && sheet.attuned >= 3) {
      say('You can be attuned to three items. End another one first.', true);
      return;
    }
    update((x) => ({
      ...x,
      inventory: x.inventory.map((o) =>
        o.id === e.id ? { ...o, attuned: !e.attuned, ...(!e.attuned ? { equipped: true } : {}) } : o,
      ),
    }));
  };
  const acts = playActions(c, sheet);
  const use = (e: InventoryEntry) => {
    const a = acts.find((x) => x.entry === e.id && x.consume);
    if (!a) return;
    const n = a.roll ? dice(a.roll, a.name).total : undefined;
    const r = doAction(c, sheet, content, a, n);
    if (r.note) say(r.note, true);
    else update(() => r.c);
  };
  const cap = sheet.scores.str.value * 15;
  const cur = c.inventory.find((e) => e.id === open);
  const worn = c.inventory.filter((e) => e.equipped);
  const armor = worn.filter((e) => item(e)?.armor);
  const shield = worn.filter((e) => item(e)?.kind === 'shield');
  const hands = worn.filter((e) => item(e)?.weapon);
  const other = worn.filter((e) => !armor.includes(e) && !shield.includes(e) && !hands.includes(e));
  const tuned = c.inventory.filter((e) => e.attuned);
  const idle = c.inventory.filter((e) => item(e)?.attunement && !e.attuned && e.equipped);
  const trouble = (e: InventoryEntry) => {
    const i = item(e);
    const need = lacks(e, i, sheet);
    return [
      need && `not trained with ${need}`,
      i?.base?.length && !i.weapon && !i.armor && i.kind !== 'shield' && 'choose which kind it is',
      e.equipped && i?.attunement && !e.attuned && 'does nothing until you attune',
    ]
      .filter(Boolean)
      .join('; ');
  };
  const slot = (label: string, list: InventoryEntry[], none: string, tip?: string) => (
    <div class={`slot${list.length ? '' : ' none'}`}>
      <h4 data-tip={tip} data-tip-more>
        {label}
      </h4>
      {list.map((e) => (
        <div class="slotitem" key={e.id}>
          <button class="rowname" onClick={() => setOpen(e.id)}>
            <b>{nameOf(e)}</b>
            {trouble(e) && <small class="danger">{trouble(e)}</small>}
            {!trouble(e) && (
              <small>
                {item(e)?.weapon
                  ? (() => {
                      const a = sheet.attacks.find((x) => x.id === e.id);
                      return a ? `${signed(a.toHit.value)} to hit, ${a.damage}` : '';
                    })()
                  : itemLine(item(e))}
              </small>
            )}
          </button>
          <button class="iconbtn" aria-label={`Put away ${nameOf(e)}`} data-tip="Put away" onClick={() => flip(e)}>
            <Icon n="close" />
          </button>
        </div>
      ))}
      {!list.length && <p class="soft">{none}</p>}
    </div>
  );
  return (
    <div class="stack">
      <section class="panel">
        <div class="row between">
          <h2>In use</h2>
          <span class="facts">
            <span data-tip="ac">
              AC <b>{sheet.ac.value}</b>
            </span>
            <span>
              Attuned <b>{sheet.attuned}</b> of 3
            </span>
          </span>
        </div>
        <div class="slots">
          {slot('Armor', armor, 'No armor', 'One suit at a time.')}
          {slot('Shield', shield, 'No shield')}
          {slot('In hand', hands, 'No weapon ready', 'Weapons here appear as attacks on the Play page.')}
          {slot(
            'Worn or carried ready',
            other,
            'Nothing else',
            'Rings, cloaks, wands: magic items work only while they’re in use.',
          )}
        </div>
        <div class="attune">
          <h4>
            <Term tip="A bond with a magic item, made over a short rest. Some items do nothing without it. Three at most.">
              Attuned items
            </Term>
          </h4>
          <div class="row">
            {[0, 1, 2, ...tuned.slice(3).map((_, i) => i + 3)].map((i) =>
              tuned[i] ? (
                <button key={i} class="chip" aria-pressed="true" onClick={() => setOpen(tuned[i].id)}>
                  <Icon n="spells" />
                  {nameOf(tuned[i])}
                </button>
              ) : (
                <span key={i} class="chip emptychip">
                  Free
                </span>
              ),
            )}
            {idle.map((e) => (
              <button key={e.id} onClick={() => attune(e)}>
                Attune to {nameOf(e)}
              </button>
            ))}
          </div>
        </div>
      </section>
      <section class="panel stack tight">
        <div class="row between">
          <h2>Everything you have</h2>
          <button class="primary" onClick={() => setAdding(true)}>
            <Icon n="plus" />
            Add item
          </button>
        </div>
        {!c.inventory.length && <p class="soft">Nothing here yet.</p>}
        {GROUPS.map((g) => {
          const l = c.inventory
            .filter((e) => groupOf(item(e)) === g)
            .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
          return (
            l.length > 0 && (
              <div key={g}>
                <h4 class="grouphead">{g}</h4>
                <ul class="inv">
                  {l.map((e) => {
                    const i = item(e);
                    return (
                      <li key={e.id} class={e.equipped ? 'on' : ''}>
                        <button
                          class="rowname"
                          onClick={() => setOpen(e.id)}
                          data-tip={plainText(i?.text)}
                          data-tip-more
                          data-tip-title={i?.name}
                        >
                          <b>{nameOf(e)}</b>
                          {e.bonus ? ` ${signed(e.bonus)}` : ''}
                          {e.attuned && <span class="st auto">Attuned</span>}
                          <small>
                            {itemLine(i) || e.notes || i?.category}
                            {trouble(e) && <b class="danger"> {trouble(e)}</b>}
                          </small>
                        </button>
                        <span class="qty">{e.qty !== 1 && `× ${e.qty}`}</span>
                        {groupOf(i) === 'Potions and scrolls' && acts.some((a) => a.entry === e.id && a.consume) ? (
                          <button onClick={() => use(e)} aria-label={`Use ${nameOf(e)}`}>
                            Use
                          </button>
                        ) : wearable(e) ? (
                          <button
                            class="chip"
                            aria-pressed={!!e.equipped}
                            aria-label={`${e.equipped ? 'Put away' : 'Use'} ${nameOf(e)}`}
                            onClick={() => flip(e)}
                          >
                            {e.equipped ? (
                              <>
                                <Icon n="check" />
                                In use
                              </>
                            ) : i?.armor || i?.kind === 'magic' ? (
                              'Put on'
                            ) : (
                              'Ready'
                            )}
                          </button>
                        ) : (
                          <span />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )
          );
        })}
      </section>
      <section class="panel row between">
        <div class="row coins">
          <h2>Coins</h2>
          {(['pp', 'gp', 'ep', 'sp', 'cp'] as const).map((k) => (
            <Field key={k} label={k.toUpperCase()}>
              <NumberInput
                max={999999}
                value={c.coins[k]}
                onSet={(n) => update((x) => ({ ...x, coins: { ...x.coins, [k]: n } }))}
              />
            </Field>
          ))}
        </div>
        <p data-tip="Strength × 15 pounds." data-tip-more>
          Carrying <b>{Math.round(sheet.weight * 10) / 10}</b> of {cap} lb
          {sheet.weight > cap && <b class="danger"> over the limit</b>}
        </p>
      </section>
      {adding && (
        <AddItem
          onClose={() => setAdding(false)}
          onAdd={(e) => {
            update((x) => ({ ...x, inventory: [...x.inventory, { id: uid(), ...e }] }));
            say(`Added ${e.name ?? content.items[e.item ?? '']?.name}.`);
          }}
        />
      )}
      {cur && (
        <ItemDialog
          e={cur}
          name={nameOf(cur)}
          trouble={trouble(cur)}
          onClose={() => setOpen(null)}
          flip={wearable(cur) ? () => flip(cur) : undefined}
          attune={() => attune(cur)}
        />
      )}
    </div>
  );
}

function ItemDialog({
  e,
  name,
  trouble,
  flip,
  attune,
  onClose,
}: {
  e: InventoryEntry;
  name: string;
  trouble: string;
  flip?: () => void;
  attune: () => void;
  onClose: () => void;
}) {
  const { content, sheet, update } = useChar();
  const { say } = useApp();
  const raw = content.items[e.item ?? ''];
  const it = resolveItem(e, content);
  const set = (p: Partial<InventoryEntry>, key = '') =>
    update((x) => ({ ...x, inventory: x.inventory.map((o) => (o.id === e.id ? { ...o, ...p } : o)) }), key);
  const kinds = (raw?.base ?? [])
    .map((b) => content.items[b])
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Dialog wide title={name} onClose={onClose}>
      {trouble && <Note bad>{trouble[0].toUpperCase() + trouble.slice(1)}.</Note>}
      {kinds.length > 1 && (
        <Field label="Which one is it?" hint="Sets its damage or AC, and the training it needs.">
          <select value={e.base ?? ''} onChange={(ev) => set({ base: ev.currentTarget.value || undefined })}>
            <option value="">Choose…</option>
            {kinds.map((k) => {
              const l = lacks({ ...e, base: undefined }, k, sheet);
              return (
                <option key={k.id} value={k.id}>
                  {k.name}
                  {l ? ' (not trained)' : ''}
                </option>
              );
            })}
          </select>
        </Field>
      )}
      <div class="row">
        {flip && (
          <button class={e.equipped ? '' : 'primary'} onClick={flip}>
            {e.equipped ? 'Put away' : it?.weapon ? 'Ready it' : 'Put it on'}
          </button>
        )}
        {raw?.attunement && (
          <button class={e.attuned ? '' : 'primary'} onClick={attune}>
            {e.attuned ? 'End attunement' : 'Attune'}
          </button>
        )}
      </div>
      {it && <ItemView i={it} content={content} />}
      <details>
        <summary>Quantity, name, notes and bonus</summary>
        <div class="stack tight">
          <div class="row">
            <Field label="How many">
              <NumberInput value={e.qty} onSet={(n) => set({ qty: n })} />
            </Field>
            <Field label="Magic bonus">
              <NumberInput
                min={-10}
                max={10}
                value={e.bonus ?? raw?.bonus ?? 0}
                onSet={(n) => set({ bonus: n === (raw?.bonus ?? 0) ? undefined : n })}
              />
            </Field>
          </div>
          <small>The bonus is added to attack and damage for weapons, and to AC for anything else.</small>
          <Field label="Name on your sheet">
            <input
              value={e.name ?? ''}
              placeholder={it?.name}
              onInput={(ev) => set({ name: ev.currentTarget.value || undefined }, 'item-name')}
            />
          </Field>
          <Field label="Notes">
            <textarea
              value={e.notes ?? ''}
              onInput={(ev) => set({ notes: ev.currentTarget.value || undefined }, 'item-notes')}
            />
          </Field>
        </div>
      </details>
      <div>
        <button
          class="danger"
          onClick={() => {
            onClose();
            update((x) => ({ ...x, inventory: x.inventory.filter((o) => o.id !== e.id) }));
            say('Item removed. Undo brings it back.');
          }}
        >
          Remove from inventory
        </button>
      </div>
    </Dialog>
  );
}

function AddItem({ onClose, onAdd }: { onClose: () => void; onAdd: (e: Omit<InventoryEntry, 'id'>) => void }) {
  const { content, sheet } = useChar();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState('');
  const [fits, setFits] = useState(false);
  const list = useMemo(
    () =>
      Object.values(content.items)
        .filter(
          (i) =>
            (!kind || groupOf(i) === kind) &&
            (!fits || !lacks({ id: '', qty: 1 }, i, sheet)) &&
            i.name.toLowerCase().includes(q.trim().toLowerCase()),
        )
        .sort((a, b) => a.name.localeCompare(b.name)),
    [content, q, kind, fits],
  );
  return (
    <Dialog title="Add item" onClose={onClose} wide>
      <div class="filterbar">
        <input
          type="search"
          autoFocus
          placeholder="Search, or type anything"
          aria-label="Item name"
          value={q}
          onInput={(e) => setQ(e.currentTarget.value)}
        />
        <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.currentTarget.value)}>
          <option value="">All kinds</option>
          {GROUPS.slice(0, -1).map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <label class="check">
          <input type="checkbox" checked={fits} onChange={() => setFits(!fits)} />
          Only what I’m trained with
        </label>
      </div>
      {q.trim() && (
        <div>
          <button
            onClick={() => {
              onAdd({ name: q.trim(), qty: 1 });
              setQ('');
            }}
          >
            <Icon n="plus" />
            Add “{q.trim()}” as your own item
          </button>
        </div>
      )}
      <ul class="inv pick">
        {list.slice(0, 60).map((i) => {
          const l = lacks({ id: '', qty: 1 }, i, sheet);
          return (
            <li key={i.id}>
              <span data-tip={plainText(i.text)} data-tip-more data-tip-title={i.name}>
                <b>{i.name}</b>
                <small class="block">
                  {itemLine(i) || i.category}
                  {i.cost && ` · ${i.cost}`}
                  {l && <b class="danger"> not trained with {l}</b>}
                </small>
              </span>
              <button onClick={() => onAdd({ item: i.id, qty: 1 })} aria-label={`Add ${i.name}`}>
                Add
              </button>
            </li>
          );
        })}
      </ul>
      {list.length > 60 && <Note>{list.length - 60} more. Type to narrow the list.</Note>}
      {!list.length && <Note>Nothing matches.</Note>}
    </Dialog>
  );
}
