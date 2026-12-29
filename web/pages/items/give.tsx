/** Handing something to another character in the campaign. */
import { useState } from 'preact/hooks';
import { itemName } from '../../../shared/craft.ts';
import type { InventoryEntry } from '../../../shared/types.ts';
import { api } from '../../api.ts';
import { errorText, Field, NumberInput, useApp, useChar } from '../../ui.tsx';

interface Mate {
  id: string;
  name: string;
}
export function Give({ e, onDone }: { e: InventoryEntry; onDone: () => void }) {
  const { c, content, live } = useChar();
  const { say } = useApp();
  const [mates, setMates] = useState<Mate[] | null>(null);
  const [to, setTo] = useState('');
  const [n, setN] = useState(e.qty);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (mates) return;
    try {
      const l = await api<Mate[]>('GET', `characters/${c.id}/mates`);
      setMates(l);
      setTo(l[0]?.id ?? '');
    } catch (x) {
      say(errorText(x), true);
    }
  };
  const give = async () => {
    setBusy(true);
    try {
      // what was changed a moment ago goes first
      await live.flush();
      await api('POST', `characters/${c.id}/give`, { to, entry: e.id, qty: n });
      await live.refresh();
      say(`Gave ${itemName(e, content)} to ${mates?.find((m) => m.id === to)?.name}.`);
      onDone();
    } catch (x) {
      say(errorText(x), true);
      setBusy(false);
    }
  };
  return (
    <details onToggle={(ev) => ev.currentTarget.open && void load()}>
      <summary>Give it to someone</summary>
      {mates && !mates.length && <p class="soft">There is nobody else in this campaign who plays by the same rules.</p>}
      {!!mates?.length && (
        <div class="row">
          <Field label="To">
            <select value={to} onChange={(ev) => setTo(ev.currentTarget.value)}>
              {mates.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          {e.qty > 1 && (
            <Field label={`How many of ${e.qty}`}>
              <NumberInput min={1} max={e.qty} value={n} onSet={setN} />
            </Field>
          )}
          <button class="primary" disabled={busy || !to} onClick={() => void give()}>
            Give
          </button>
        </div>
      )}
    </details>
  );
}
