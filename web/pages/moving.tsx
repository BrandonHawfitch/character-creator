/** Moving, copying and handing over characters: the Characters page and a campaign's own page both use these. */
import { useEffect, useState } from 'preact/hooks';
import type { RosterRow } from '../../shared/types.ts';
import { api } from '../api.ts';
import { Dialog, errorText, Note, Segmented, useApp } from '../ui.tsx';
import { Dot } from './campaigns.tsx';

export const n_ = (n: number) => `${n} character${n === 1 ? '' : 's'}`;
export type Change = (what: string, list: RosterRow[], done: string, more?: object) => Promise<boolean>;

export function Move({ rows, onClose, change }: { rows: RosterRow[]; onClose: () => void; change: Change }) {
  const { campaigns } = useApp();
  const [how, setHow] = useState<'move' | 'copy'>('move');
  const all = (id?: string) => rows.every((r) => r.campaign === id);
  const go_ = async (to: string | undefined, name: string) => {
    onClose();
    const who = rows.length > 1 ? n_(rows.length) : rows[0].name || 'The character';
    await change(how, rows, how === 'copy' ? `Copied ${who} to ${name}.` : `${who}: now in ${name}.`, {
      to: to ?? null,
    });
  };
  return (
    <Dialog
      title={`Move or copy ${rows.length > 1 ? n_(rows.length) : rows[0].name || 'this character'}`}
      onClose={onClose}
    >
      <div class="stack">
        <Segmented
          label="Move or copy"
          value={how}
          onSet={setHow}
          options={[
            { id: 'move', name: 'Move' },
            { id: 'copy', name: 'Copy' },
          ]}
        />
        <p>
          {how === 'move'
            ? 'A character is in one campaign at a time. This takes them from one to the other.'
            : 'The one here stays as it is. The copy goes its own way from now on.'}
        </p>
        <div class="stack tight">
          {campaigns
            .filter((c) => c.role && !c.archived)
            .map((c) => (
              <button key={c.id} class="movebtn" disabled={all(c.id)} onClick={() => void go_(c.id, c.name)}>
                <Dot c={c.color} />
                {c.name}
                {all(c.id) && <small>already here</small>}
              </button>
            ))}
          {how === 'move' && (
            <button class="movebtn" disabled={all()} onClick={() => void go_(undefined, 'no campaign')}>
              <Dot />
              No campaign
            </button>
          )}
        </div>
        <small>
          What they have from a pack the new campaign doesn’t use won’t count there until its DM switches that pack on.
        </small>
      </div>
    </Dialog>
  );
}
export function Give({ r, onClose, change }: { r: RosterRow; onClose: () => void; change: Change }) {
  const { me } = useApp();
  const [list, setList] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    api('GET', `campaigns/${r.campaign}/members`).then(setList, (e) => setError(errorText(e)));
  }, []);
  return (
    <Dialog title={`Give ${r.name || 'this character'} to`} onClose={onClose}>
      {error && <Note bad>{error}</Note>}
      <div class="stack tight">
        {list
          ?.filter((p) => p.id !== r.owner)
          .map((p) => (
            <button
              key={p.id}
              class="movebtn"
              onClick={() => {
                onClose();
                void change(
                  'give',
                  [r],
                  `${r.name || 'The character'} is ${p.id === me.id ? 'yours' : `${p.name}’s`} now.`,
                  {
                    to: p.id,
                  },
                );
              }}
            >
              {p.name}
              {p.id === me.id && <small>you</small>}
            </button>
          ))}
        {list?.length === 1 && <p>Nobody else is in this campaign yet.</p>}
      </div>
    </Dialog>
  );
}
