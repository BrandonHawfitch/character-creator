/** Putting a creature together from a parts list, and handing it to a player. */
import { useEffect, useState } from 'preact/hooks';
import { buildKit, type Kit, kitText, type Pick, type Quality } from '../../../shared/kits.ts';
import type { Character } from '../../../shared/types.ts';
import { readFiles } from '../../../shared/util.ts';
import { api } from '../../api.ts';
import { errorText, Field, Icon, Note, Segmented, useApp } from '../../ui.tsx';
import type { Do, Full } from './parts.tsx';

type Kept = { id: string; kit: Kit };
const fresh = (k?: Kit): Pick[] => k?.parts.map(() => ({ option: 0, quality: 'plain' as Quality })) ?? [];

export function FromParts({ full, act }: { full: Full; act: Do }) {
  const { say, profiles, me } = useApp();
  const [list, setList] = useState<Kept[] | null>(null);
  const [id, setId] = useState('');
  const [picks, setPicks] = useState<Pick[]>([]);
  const [name, setName] = useState('');
  const [extra, setExtra] = useState('');
  const [owner, setOwner] = useState(me.id);
  const [busy, setBusy] = useState(false);
  const show = (l: Kept[], want = id) => {
    const k = l.find((x) => x.id === want) ?? l[0];
    setList(l);
    setId(k?.id ?? '');
    setPicks(fresh(k?.kit));
  };
  useEffect(() => {
    void api<Kept[]>('GET', 'kits').then(show, (x) => {
      setList([]);
      say(errorText(x), true);
    });
  }, []);
  const kit = list?.find((x) => x.id === id)?.kit;
  const pick = (i: number, p: Partial<Pick>) => setPicks(picks.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const load = async (files: FileList | null) => {
    if (!files?.length) return;
    try {
      let l: Kept[] = [];
      for (const k of await readFiles([...files], 'loreforge.kit', 'isn’t a parts list.'))
        l = await api<Kept[]>('POST', 'kits', k);
      show(l, l.at(-1)?.id);
      say('Parts list added.');
    } catch (x) {
      say(errorText(x), true);
    }
  };
  const file = (
    <label class="btn">
      <Icon n="plus" />
      Import a parts list
      <input
        class="sr"
        type="file"
        accept=".json"
        multiple
        onChange={(x) => {
          const el = x.currentTarget;
          void load(el.files).then(() => (el.value = ''));
        }}
      />
    </label>
  );
  const send = async () => {
    if (!kit) return;
    try {
      await api('POST', 'posts', {
        do: 'send',
        post: { tool: 'handout', title: `${kit.name}: the parts`, text: kitText(kit) },
      });
      say('Sent to everyone. It stays in their inbox.');
    } catch (x) {
      say(errorText(x), true);
    }
  };
  const build = async () => {
    if (!kit) return;
    setBusy(true);
    try {
      const sheet = buildKit(kit, picks, { name, extra, owner, edition: full.e.edition, id: 'new' });
      const c = await api<Character>('POST', 'characters', sheet);
      if (await act({ do: 'add-characters', ids: [c.id] })) {
        say(`${c.name} is ready, played by ${profiles.find((p) => p.id === owner)?.name ?? 'you'}.`);
        setPicks(fresh(kit));
        setName('');
        setExtra('');
      }
    } catch (x) {
      say(errorText(x), true);
    }
    setBusy(false);
  };
  if (!list) return <p>Loading…</p>;
  if (!kit)
    return (
      <div class="stack tight" style={{ justifyItems: 'start' }}>
        <p>Players choose parts, and you put their creature together here. Import a parts list to begin.</p>
        {file}
      </div>
    );
  const big = kit.parts.some((p, i) => {
    const s = p.options[picks[i]?.option ?? 0]?.set?.size;
    return s && s !== 'Medium';
  });
  return (
    <form
      class="stack kit"
      onSubmit={(x) => {
        x.preventDefault();
        void build();
      }}
    >
      <div class="row">
        {list.length > 1 && (
          <select
            aria-label="Parts list"
            value={id}
            onChange={(x) => show(list, x.currentTarget.value)}
            style={{ width: 'auto' }}
          >
            {list.map((x) => (
              <option key={x.id} value={x.id}>
                {x.kit.name}
              </option>
            ))}
          </select>
        )}
        <button
          type="button"
          data-tip="Everyone gets the whole list as a handout, to choose from"
          onClick={() => void send()}
        >
          Send the parts to players
        </button>
        {file}
        <button
          type="button"
          class="quiet"
          data-tip="Only the list goes. What was built from it stays."
          onClick={() =>
            void api<Kept[]>('DELETE', `kits/${id}`).then(
              (l) => show(l, ''),
              (x) => say(errorText(x), true),
            )
          }
        >
          Remove this list
        </button>
      </div>
      {kit.parts.map((p, i) => {
        const o = p.options[picks[i].option];
        return (
          <fieldset key={p.name} class="stack tight">
            <legend>
              {p.name} {p.check && <small class="soft">{p.check}</small>}
            </legend>
            <div class="row">
              <Segmented
                label={p.name}
                value={String(picks[i].option)}
                onSet={(v) => pick(i, { option: Number(v) })}
                options={p.options.map((x, j) => ({ id: String(j), name: x.name }))}
              />
              <Segmented
                label={`How good the ${p.name.toLowerCase()} is`}
                value={picks[i].quality}
                onSet={(quality) => pick(i, { quality })}
                options={[
                  ...(kit.poor ? [{ id: 'poor' as const, name: kit.poor, tip: kit.poorText }] : []),
                  { id: 'plain' as const, name: kit.plain },
                  { id: 'best' as const, name: kit.best },
                ]}
              />
            </div>
            <p>
              {o.text} {picks[i].quality === 'best' && <b>{o.best}</b>}
            </p>
          </fieldset>
        );
      })}
      <Field label="Anything else" tip="Whatever the team adds themselves. It goes on the sheet as you write it.">
        <textarea rows={2} maxLength={2000} value={extra} onInput={(x) => setExtra(x.currentTarget.value)} />
      </Field>
      <div class="edgrid">
        <Field label="Name">
          <input maxLength={120} value={name} placeholder={kit.name} onInput={(x) => setName(x.currentTarget.value)} />
        </Field>
        <Field label="Played by" tip="They move it on their own phone, and see its parts on its sheet.">
          <select value={owner} onChange={(x) => setOwner(x.currentTarget.value)}>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {big && <Note>This one is large. Once it’s on the map, select it and set Size to 2×2.</Note>}
      <div class="row end">
        <button class="primary" disabled={busy}>
          Build it and add it
        </button>
      </div>
    </form>
  );
}
