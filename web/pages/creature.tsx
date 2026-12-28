/** A creature the DM handed to this player: what it can do, with its rolls, and the way to tell the DM what it hits. */
import { useState } from 'preact/hooks';
import { useTable } from '../live.ts';
import { hasBlock, StatBlock } from '../statblock.tsx';
import { CONDITION } from '../../shared/terms.ts';
import { errorText, Note, useTitle } from '../ui.tsx';
import { AtTable, MyCreatures, Suggest, useTell } from './table.tsx';

export function CreaturePage({ id }: { id: string }) {
  const t = useTable();
  const tell = useTell(t.again);
  const [amount, setAmount] = useState<{ n: number }>();
  const [on, setOn] = useState<string[]>([]);
  const v = t.v;
  const c = v?.combatants.find((x) => x.id === id && x.mine && x.block);
  useTitle(c?.name ?? 'Creature');
  if (v === undefined) return t.error ? <Note bad>{errorText(t.error)}</Note> : <p>Loading…</p>;
  if (!v || !c?.block)
    return (
      <div class="stack" style={{ justifyItems: 'start' }}>
        <h1>This one isn’t yours to play right now</h1>
        <p>The DM hands out creatures during a fight. When you get one, it appears here and on the Table page.</p>
        <a class="btn" href="#/table">
          Open the table
        </a>
      </div>
    );
  const others = v.combatants.filter((x) => !x.waiting && x.id !== id && x.health !== 'down');
  const targets = on.filter((x) => others.some((o) => o.id === x));
  return (
    <div class="stack creature">
      <AtTable id={id} />
      {v.combatants.filter((x) => x.mine && x.block).length > 1 && <MyCreatures v={v} not={id} />}
      <div class="pagehead" style={{ marginBottom: 0 }}>
        <h1>{c.name}</h1>
        <p class="crhp">
          <b>{c.hp}</b> hit points
          {c.ac !== undefined && (
            <>
              , AC <b>{c.ac}</b>
            </>
          )}
        </p>
      </div>
      {c.waiting && <Note>It isn’t in the fight yet. Read what it can do until the DM brings it in.</Note>}
      {c.with && <p class="soft">You share it with {c.with.join(' and ')}. Any of you can move it and end its turn.</p>}
      {c.tags.length > 0 && (
        <span class="tags_">
          {c.tags.map((x) => (
            <span class="tag_" key={x.text} data-tip={CONDITION[x.text]}>
              {x.text}
            </span>
          ))}
        </span>
      )}
      <section class="panel">
        {hasBlock(c.block) ? (
          <StatBlock
            m={c.block}
            name={c.name}
            plain
            play
            used={c.used}
            onUse={(key, by) => void tell({ do: 'use', id, key, by })}
            onDamage={(n) => setAmount({ n })}
          />
        ) : (
          <p>The DM hasn’t written down what it can do. Ask them.</p>
        )}
      </section>
      {v.suggest && !c.waiting && others.length > 0 && (
        <section class={`panel stack tight sendbar${amount ? ' up' : ''}`} aria-label="Tell the DM">
          <h2>Who does it hit?</h2>
          <p class="soft">Damage you roll above is filled in here. The DM decides what happens.</p>
          <div class="chips">
            {others.map((o) => (
              <button
                key={o.id}
                class="chip"
                aria-pressed={targets.includes(o.id)}
                onClick={() => setOn(on.includes(o.id) ? on.filter((x) => x !== o.id) : [...targets, o.id])}
              >
                {o.name}
              </button>
            ))}
          </div>
          <Suggest
            targets={targets}
            tell={tell}
            amount={amount}
            done={() => {
              setAmount(undefined);
              setOn([]);
            }}
          />
          {v.waiting > 0 && <p class="soft">{v.waiting} waiting for the DM.</p>}
        </section>
      )}
    </div>
  );
}
