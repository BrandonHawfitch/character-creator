/** Creatures that spells bring: choosing one while casting, and keeping an eye on those that are there. */
import { useEffect, useState } from 'preact/hooks';
import * as K from '../../../shared/combat.ts';
import { crText } from '../../../shared/monsters.ts';
import { spiritOf, summonsOf } from '../../../shared/summon.ts';
import type { Monster, Spell, Summoned } from '../../../shared/types.ts';
import { api } from '../../api.ts';
import { useFresh } from '../../live.ts';
import { StatBlock } from '../../statblock.tsx';
import { Dialog, errorText, Field, Icon, Note, useApp, useChar } from '../../ui.tsx';

export interface Pick_ {
  i: number;
  label?: string;
  n: number;
  cr?: number;
  types?: string[];
  list: { id: string; name: string; cr: number; type: string; size: string }[];
}
export interface Choice {
  kind?: string;
  from?: number;
  monster?: { id: string; name: string };
}

/** "4 beasts of challenge rating 1/2 or lower", or "3 × Ghoul" when there is only that one. */
export const pickName = (p: Pick_) =>
  p.label ??
  (p.types
    ? `${p.n} ${p.types.map((t) => (p.n > 1 && t !== 'undead' && t !== 'fey' ? `${t}s` : t)).join(' or ')}${p.cr === undefined ? '' : ` of challenge rating ${crText(p.cr)}${p.cr ? ' or lower' : ''}`}`
    : p.list.length === 1
      ? `${p.n > 1 ? `${p.n} × ` : ''}${p.list[0].name}`
      : `${p.n > 1 ? `${p.n} creatures` : 'One creature'} of your choice`);

export function WhichOne({ sp, slot, v, set }: { sp: Spell; slot: number; v: Choice; set: (c: Choice) => void }) {
  const { c } = useChar();
  const s = summonsOf(sp)!;
  const kinds = s.from ? [] : (spiritOf(sp)?.kinds ?? []);
  const [picks, setPicks] = useState<Pick_[]>();
  const [error, setError] = useState('');
  useEffect(() => {
    if (!s.from || s.dm) return;
    let on = true;
    api<{ picks: Pick_[] }>('GET', `characters/${c.id}/summons/${sp.id}/${slot}`).then(
      (r) => {
        if (!on) return;
        setPicks(r.picks);
        const now = r.picks.find((p) => p.i === v.from) ?? r.picks[0];
        const same = v.monster && now?.list.find((m) => m.id === v.monster!.id);
        set({ from: now?.i, monster: same ?? (now && !now.types && now.list.length === 1 ? now.list[0] : undefined) });
      },
      (e) => on && setError(errorText(e)),
    );
    return () => {
      on = false;
    };
  }, [sp.id, slot]);
  if (s.dm) return <Note>The DM decides who answers, and plays them.</Note>;
  if (kinds.length > 1)
    return (
      <Field label="Which kind comes">
        <select value={v.kind ?? kinds[0]} onChange={(e) => set({ kind: e.currentTarget.value })}>
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </Field>
    );
  if (!s.from) return null;
  if (error) return <Note bad>{error} You can still cast it, and the DM chooses what comes.</Note>;
  const p = picks?.find((x) => x.i === v.from);
  return (
    <>
      {picks && picks.length > 1 && (
        <Field label="What comes">
          <select
            value={v.from}
            onChange={(e) => {
              const now = picks.find((x) => x.i === Number(e.currentTarget.value))!;
              set({ from: now.i, monster: !now.types && now.list.length === 1 ? now.list[0] : undefined });
            }}
          >
            {picks.map((x) => (
              <option key={x.i} value={x.i}>
                {pickName(x)}
              </option>
            ))}
          </select>
        </Field>
      )}
      {p && picks!.length === 1 && p.list.length === 1 && <p>It brings {pickName(p)}.</p>}
      {p && p.list.length !== 1 && (
        <Field label={`Which creature${p.n > 1 ? `, ${p.n} of them` : ''}`}>
          <select
            value={v.monster?.id ?? ''}
            onChange={(e) => set({ from: v.from, monster: p.list.find((m) => m.id === e.currentTarget.value) })}
          >
            <option value="">Let the DM choose</option>
            {p.list.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
                {p.types && p.cr ? ` (CR ${crText(m.cr)})` : ''}
              </option>
            ))}
          </select>
        </Field>
      )}
    </>
  );
}

interface Known {
  id: string;
  block: Monster | null;
  here: { id: string; name: string; hp: number; max: number }[];
  placed: boolean;
  asked: boolean;
}

/** What this character has called and is still there. */
export function Called() {
  const { c, update } = useChar();
  const { say } = useApp();
  const list = c.play.summons ?? [];
  const f = useFresh<Known[]>(
    () => (list.length ? api('GET', `characters/${c.id}/summons`) : Promise.resolve([])),
    // the server hears of it a moment after the sheet does
    (w, d) => list.length > 0 && (w === 'table' || (w === 'character' && d.id === c.id)),
    list.map((x) => `${x.id}${x.monster ?? ''}${x.loose ?? ''}`).join(),
  );
  const [open, setOpen] = useState<string>();
  if (!list.length) return null;
  const it = list.find((x) => x.id === open);
  const block = f.v?.find((k) => k.id === open)?.block;
  const send = (x: Summoned) => {
    update((y) => K.dismiss(y, x.id, x.loose ? 'is no longer listed' : 'was sent away'));
    setOpen(undefined);
    say(x.loose ? 'Taken off your sheet.' : `${x.name} is gone.`);
  };
  return (
    <section class="panel stack tight called" aria-label="Summoned">
      <h2>Summoned</h2>
      {list.map((x) => {
        const k = f.v?.find((y) => y.id === x.id);
        const left = x.n - (x.lost ?? 0);
        return (
          <div class="line" key={x.id}>
            <span>
              <b>{x.name}</b>
              {left > 1 && ` × ${left}`}
              <small class="block">
                {x.loose
                  ? 'It turned on you, and the DM plays it now.'
                  : k?.here.length
                    ? `${k.here.length > 1 ? 'You play them' : 'You play it'}${x.own ? '' : ', right after your own turn'}`
                    : x.dm
                      ? 'The DM plays it.'
                      : k?.placed
                        ? 'It is there. The DM moves it for you.'
                        : k?.asked
                          ? `The DM has been asked to add ${left > 1 ? 'them' : 'it'}.`
                          : x.held
                            ? 'There while you concentrate.'
                            : x.stays
                              ? 'Stays with you until it drops to 0 hit points.'
                              : 'There until the spell ends.'}
              </small>
            </span>
            <div class="row">
              {k?.here.map((h) => (
                <a key={h.id} class="btn" href={`#/creature/${h.id}`} aria-label={`Play ${h.name}`}>
                  {k.here.length > 1 ? h.name : 'Play it'}{' '}
                  <small>
                    {h.hp}/{h.max} HP
                  </small>
                </a>
              ))}
              {k?.block && !k.here.length && !x.loose && (
                <button onClick={() => setOpen(x.id)} aria-label={`What ${x.name} can do`}>
                  What it can do
                </button>
              )}
              <button
                class="quiet"
                aria-label={x.loose ? `Take ${x.name} off your sheet` : `Send ${x.name} away`}
                data-tip={x.held && !x.loose ? 'This also ends your concentration' : undefined}
                onClick={() => send(x)}
              >
                {x.loose ? <Icon n="close" /> : 'Send away'}
              </button>
            </div>
          </div>
        );
      })}
      {it && block && (
        <Dialog title={it.name} onClose={() => setOpen(undefined)}>
          <StatBlock m={block} name={it.name} />
        </Dialog>
      )}
    </section>
  );
}
