/** Creatures that characters' spells have called, waiting for the DM to put them in. */
import { useEffect, useState } from 'preact/hooks';
import type { Waiting } from '../../../server/summons.ts';
import { crText } from '../../../shared/monsters.ts';
import { api } from '../../api.ts';
import { type Pick_, pickName } from '../play/called.tsx';
import { Dialog, errorText, Field, Note, NumberInput } from '../../ui.tsx';

export type Answer = (b: {
  character: string;
  call: string;
  no?: boolean;
  monster?: string;
  from?: number;
  n?: number;
}) => Promise<boolean>;

/** The DM may always choose something else than what the spell suggests. */
function Choose({ w, answer, onClose }: { w: Waiting; answer: Answer; onClose: () => void }) {
  const [picks, setPicks] = useState<Pick_[]>();
  const [error, setError] = useState('');
  const [i, setI] = useState(w.x.from ?? 0);
  const [id, setId] = useState(w.x.monster ?? '');
  const [n, setN] = useState(w.x.n);
  const [q, setQ] = useState('');
  useEffect(() => {
    api<{ picks: Pick_[] }>('GET', `characters/${w.character}/summons/${w.x.spell}/${w.x.slot}`).then(
      (r) => {
        setPicks(r.picks);
        const p = r.picks.find((x) => x.i === i) ?? r.picks[0];
        if (p) {
          setI(p.i);
          if (w.open) setN(p.n);
        }
      },
      (e) => setError(errorText(e)),
    );
  }, []);
  const p = picks?.find((x) => x.i === i);
  const list = p?.list.filter((m) => m.name.toLowerCase().includes(q.trim().toLowerCase())) ?? [];
  return (
    <Dialog title={`${w.caster}: ${w.spell}`} onClose={onClose}>
      {error && <Note bad>{error}</Note>}
      {picks && picks.length > 1 && (
        <Field label="What comes">
          <select
            value={i}
            onChange={(e) => {
              const now = picks.find((x) => x.i === Number(e.currentTarget.value))!;
              setI(now.i);
              setN(now.n);
              setId('');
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
      <div class="row">
        <Field label="Find a creature">
          <input type="search" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
        </Field>
        <Field label="How many">
          <NumberInput value={n} min={1} max={50} onSet={setN} />
        </Field>
      </div>
      <div class="calllist" role="group" aria-label="Creatures">
        {list.map((m) => (
          <button key={m.id} class="chip" aria-pressed={id === m.id} onClick={() => setId(m.id)}>
            {m.name} <small>CR {crText(m.cr)}</small>
          </button>
        ))}
        {picks && !list.length && <p class="soft">No creature in the library fits.</p>}
      </div>
      <button
        class="primary"
        disabled={!id}
        onClick={async () => {
          if (await answer({ character: w.character, call: w.x.id, monster: id, from: i, n })) onClose();
        }}
      >
        Add {n > 1 ? `${n} of them` : 'it'}
      </button>
    </Dialog>
  );
}

export function Calls({ list, answer, map }: { list: Waiting[]; answer: Answer; map: boolean }) {
  const [open, setOpen] = useState<string>();
  const [all, setAll] = useState(false);
  const now = list.filter((w) => !w.passed);
  const later = list.filter((w) => w.passed);
  const it = list.find((w) => w.x.id === open);
  const row = (w: Waiting) => {
    const n = w.x.n - (w.x.lost ?? 0);
    const base = { character: w.character, call: w.x.id };
    return (
      <div class="line" key={w.x.id}>
        <span class="grow">
          <b>{w.caster}</b> {w.open ? 'cast' : w.x.stays ? 'has' : 'summoned'}{' '}
          <b>{w.open ? w.spell : `${w.x.name}${n > 1 ? ` × ${n}` : ''}`}</b>
          <small class="block">
            {w.open
              ? 'You choose what comes.'
              : `${w.x.name === w.spell ? '' : `From ${w.spell}. `}${w.x.dm ? 'You play it.' : 'They play it once you add it.'}`}
          </small>
        </span>
        {w.open ? (
          <button class="primary" onClick={() => setOpen(w.x.id)}>
            Choose…
          </button>
        ) : (
          <>
            <button
              class="primary"
              data-tip={map ? 'It appears beside them. You can drag it anywhere.' : 'It joins on their side'}
              onClick={() => void answer(base)}
            >
              Add {n > 1 ? 'them' : 'it'}
            </button>
            {w.x.monster && <button onClick={() => setOpen(w.x.id)}>Another…</button>}
          </>
        )}
        {!w.passed && (
          <button data-tip="You can still add it later" onClick={() => void answer({ ...base, no: true })}>
            Not now
          </button>
        )}
      </div>
    );
  };
  return (
    <>
      {now.map(row)}
      {all && later.map(row)}
      {later.length > 0 && (
        <button class="link" onClick={() => setAll(!all)}>
          {all ? 'Hide what you left out' : `${later.length} summoned and left out`}
        </button>
      )}
      {it && <Choose w={it} answer={answer} onClose={() => setOpen(undefined)} />}
    </>
  );
}
