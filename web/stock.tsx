/** Fills a shop or supply with ordinary things, a set at a time. */
import { useMemo, useState } from 'preact/hooks';
import { fill, stocks } from '../shared/stock.ts';
import type { Supply, Ware } from '../shared/supplies.ts';
import type { Content } from '../shared/types.ts';
import { uid } from '../shared/util.ts';
import { Dialog, Field, Note, NumberInput } from './ui.tsx';

const MOST = 400;
export function StockDialog({
  s,
  content,
  onAdd,
  onRemove,
  onClose,
}: {
  s: Supply;
  content: Content;
  onAdd: (l: Ware[]) => void;
  onRemove: (ids: string[]) => void;
  onClose: () => void;
}) {
  const sets = useMemo(() => stocks(content), [content]);
  const [on, setOn] = useState(() => sets.filter((x) => x.basic).map((x) => x.id));
  const [most, setMost] = useState(0);
  const [each, setEach] = useState(0);
  const picked = sets.filter((x) => on.includes(x.id));
  const add = fill(picked, s.wares, most ? most * 100 : undefined);
  const ids = new Set(picked.flatMap((x) => x.items.map((i) => i.id)));
  const there = s.wares.filter((w) => w.item && ids.has(w.item) && !w.like);
  const have = new Set(s.wares.map((w) => w.item));
  const room = s.wares.length + add.length <= MOST;
  const things = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;
  return (
    <Dialog title="Ready-made stock" onClose={onClose}>
      <p class="soft">Ordinary things, all at once. You can change or remove any of them afterwards.</p>
      <fieldset class="stack tight">
        <legend>What to add</legend>
        {sets.map((x) => {
          const n = x.items.filter((i) => have.has(i.id)).length;
          return (
            <label class="check" key={x.id}>
              <input
                type="checkbox"
                checked={on.includes(x.id)}
                onChange={() => setOn(on.includes(x.id) ? on.filter((y) => y !== x.id) : [...on, x.id])}
              />
              <span>
                <b>{x.name}</b> <small>{x.items.length}</small>
                <small class="block">
                  {x.about}
                  {n > 0 && `. ${n === x.items.length ? 'All' : n} already here`}
                </small>
              </span>
            </label>
          );
        })}
      </fieldset>
      <div class="edgrid">
        <Field label="Nothing worth more than, in gp" hint="0: no limit">
          <NumberInput max={100000} value={most} onSet={setMost} />
        </Field>
        <Field label="Each character may take, of every item" hint="0: as many as they want">
          <NumberInput max={999} value={each} onSet={setEach} />
        </Field>
      </div>
      {!room && <Note bad>There is room for {MOST} different items. Untick something.</Note>}
      <div class="row end">
        {there.length > 0 && (
          <button
            onClick={() => {
              onRemove(there.map((w) => w.id));
              onClose();
            }}
          >
            Remove the {there.length} already here
          </button>
        )}
        <button
          class="primary"
          disabled={!add.length || !room}
          onClick={() => {
            onAdd(add.map((i) => ({ id: uid(), item: i.id, name: i.name.slice(0, 200), ...(each ? { each } : {}) })));
            onClose();
          }}
        >
          {add.length ? `Add ${things(add.length)}` : 'Nothing to add'}
        </button>
      </div>
    </Dialog>
  );
}
