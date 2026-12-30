/** What you carry: what's in use and why it matters, attunement, then everything else by kind. */
import * as K from '../../../shared/combat.ts';
import { useMemo, useState } from 'preact/hooks';
import { playActions } from '../../../shared/actions.ts';
import { doAction } from '../../../shared/combat.ts';
import { lacks, resolveItem, signed } from '../../../shared/engine.ts';
import { groupOf } from '../../../shared/gear.ts';
import { itemFact } from '../../../shared/terms.ts';
import type { InventoryEntry, Item, Spot } from '../../../shared/types.ts';
import { StallsPanel } from '../../stalls.tsx';
import { GROUPS, ItemBrowser } from '../../gear.tsx';
import { plainText, Term } from '../../tips.tsx';
import { Dialog, Field, Icon, Note, NumberInput, useApp, useChar } from '../../ui.tsx';
import { ItemView } from '../library/entry.tsx';
import { uid } from '../../../shared/util.ts';
import { placeOf, spotName, spotsFor, wear } from '../../../shared/worn.ts';
import { Give } from './give.tsx';
import { Makings } from './made.tsx';
import { canUse, InUse, trouble, useWear } from './worn.tsx';

/** An item in one line, where there's no room to explain its words. */
const itemLine = (i?: Item) =>
  !i
    ? ''
    : [
        itemFact(i),
        i.weapon?.properties.join(', ').toLowerCase(),
        i.armor && `${i.armor.kind} armor`,
        i.kind === 'shield' && `+${2 + (i.bonus ?? 0)} AC`,
        i.rarity,
        i.attunement && 'needs attunement',
      ]
        .filter(Boolean)
        .join(' · ');
export function Inventory() {
  const { c, live, content, sheet, update } = useChar();
  const { say, dice } = useApp();
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const item = (e: InventoryEntry) => resolveItem(e, content);
  const nameOf = (e: InventoryEntry) => {
    const i = item(e);
    const base = e.base && content.items[e.base]?.name;
    return e.name || (i ? `${i.name}${base && i.base && i.base.length > 1 ? ` (${base})` : ''}` : (e.item ?? 'Item'));
  };
  const wearable = (e: InventoryEntry) => canUse(e, content);
  const { put, away } = useWear();
  const flip = (e: InventoryEntry) => (e.equipped ? away(e) : put(e));
  const bad = (e: InventoryEntry) => trouble(e, content, sheet);
  const attune = (e: InventoryEntry) => {
    if (!e.attuned && sheet.attuned >= sheet.attunement) {
      say(`You can be attuned to ${sheet.attunement} items. End another one first.`, true);
      return;
    }
    update((x) => {
      const y = !e.attuned && !e.equipped ? wear(x, content, e.id).c : x;
      return { ...y, inventory: y.inventory.map((o) => (o.id === e.id ? { ...o, attuned: !e.attuned } : o)) };
    });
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
  const tuned = c.inventory.filter((e) => e.attuned);
  const idle = c.inventory.filter((e) => item(e)?.attunement && !e.attuned && e.equipped);
  return (
    <div class="stack">
      <InUse onOpen={setOpen} onAdd={() => setAdding(true)}>
        <div class="attune">
          <h4>
            <Term tip="A bond with a magic item, made over a short rest. Some items do nothing without it. Most characters can have three.">
              Attuned items
            </Term>
          </h4>
          <div class="row">
            {Array.from({ length: Math.max(sheet.attunement, tuned.length) }, (_, i) => i).map((i) =>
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
      </InUse>
      <Makings onOpen={setOpen} />
      <StallsPanel char={c.id} first={() => live.flush()} />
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
                            {e.equipped && bad(e) && <b class="danger"> {bad(e)}</b>}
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
                                {spotName(sheet.spots.get(e.id) ?? 'extra')}
                              </>
                            ) : placeOf(i) === 'hand' ? (
                              'Hold'
                            ) : (
                              'Put on'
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
          trouble={bad(cur)}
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
  const { c, content, sheet, update } = useChar();
  const { say } = useApp();
  const { put } = useWear();
  const spent = sheet.resources.filter((r) => r.id.startsWith(`${e.id}/`) && c.play.resourcesUsed[r.id]);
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
            {e.equipped ? 'Put away' : placeOf(it) === 'hand' ? 'Hold it' : 'Put it on'}
          </button>
        )}
        {it?.attunement && (
          <button class={e.attuned ? '' : 'primary'} onClick={attune}>
            {e.attuned ? 'End attunement' : 'Attune'}
          </button>
        )}
      </div>
      {flip && e.equipped && (
        <Field label="Where it is">
          <select value={sheet.spots.get(e.id)} onChange={(ev) => put(e, ev.currentTarget.value as Spot)}>
            {spotsFor(it).map((s) => (
              <option key={s} value={s}>
                {spotName(s)}
              </option>
            ))}
          </select>
        </Field>
      )}
      {spent.length > 0 && (
        <div class="row">
          <span>
            {spent
              .map((r) => `${r.name}: ${Math.max(0, r.max - (c.play.resourcesUsed[r.id] ?? 0))} of ${r.max} left`)
              .join('. ')}
            .
          </span>
          <button
            onClick={() => {
              update((x) =>
                K.resetUses(
                  x,
                  sheet,
                  spent.map((r) => r.id),
                ),
              );
              say(`${name} is back to full.`);
            }}
          >
            <Icon n="undo" />
            Reset its uses
          </button>
        </div>
      )}
      {it && <ItemView i={it} content={content} />}
      <Give e={e} onDone={onClose} />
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
  const { content } = useChar();
  const items = useMemo(() => Object.values(content.items), [content]);
  return (
    <Dialog title="Add item" onClose={onClose} wide>
      <ItemBrowser
        items={items}
        verb="Add"
        onPick={(i) => onAdd({ item: i.id, qty: 1 })}
        own={(name) => onAdd({ name, qty: 1 })}
      />
    </Dialog>
  );
}
