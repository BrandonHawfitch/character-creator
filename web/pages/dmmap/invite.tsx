/** The QR code and address players join with. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { qr } from '../../../shared/qr.ts';
import { api } from '../../api.ts';
import { Dialog, errorText, Field, Note, useApp } from '../../ui.tsx';

// ---------------------------------------------------------------- inviting players

export function Invite({
  fight,
  onClose,
  onShown,
}: {
  fight?: { id: string; shown: boolean; map: boolean };
  onClose: () => void;
  onShown?: () => void;
}) {
  const { say } = useApp();
  const [s, setS] = useState<{ join: string; address: string } | null>(null);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const ask = async (b: object) => {
    setError('');
    try {
      const r = await api('POST', 'table/invite', b);
      setS(r);
      return r;
    } catch (e) {
      setError(errorText(e));
      return null;
    }
  };
  useEffect(() => {
    void (async () => {
      try {
        const r = await api('GET', 'table/settings');
        setTyped(r.address || r.suggested || location.origin);
        await ask({});
      } catch (e) {
        setError(errorText(e));
      }
    })();
  }, []);
  const base = (/^https?:\/\//i.test(typed.trim()) ? typed.trim() : `http://${typed.trim()}`).replace(/\/+$/, '');
  const link = s?.join ? `${base}/#/join/${s.join}` : '';
  const code = useMemo(() => {
    try {
      return link ? qr(link) : null;
    } catch {
      return null;
    }
  }, [link]);
  const local = /\/\/(localhost|127\.|\[::1)/i.test(base);
  return (
    <Dialog title="Invite players" onClose={onClose}>
      <div class="stack tight invite">
        {error && <Note bad>{error}</Note>}
        {fight && !fight.shown && (
          <div class="note stack tight">
            <p>Players can join once you show them this.</p>
            <button
              class="primary"
              onClick={async () => {
                try {
                  await api('POST', 'table/show', { id: fight.id, open: fight.map });
                  onShown?.();
                } catch (e) {
                  setError(errorText(e));
                }
              }}
            >
              Show it to players
            </button>
          </div>
        )}
        {code && s?.join ? (
          <>
            <p>Players scan this with their phone’s camera, on the same Wi-Fi.</p>
            <svg
              class="qr"
              role="img"
              aria-label={`QR code for ${link}`}
              viewBox={`-4 -4 ${code.length + 8} ${code.length + 8}`}
              shape-rendering="crispEdges"
            >
              <rect x="-4" y="-4" width="100%" height="100%" fill="#fff" />
              <path
                fill="#000"
                d={code.flatMap((r, y) => r.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : ''))).join('')}
              />
            </svg>
            <p class="linkline">
              <a href={link}>{link}</a>
            </p>
            <p>
              Or they open the Map tab and type the code <b class="codeword">{s.join}</b>
            </p>
          </>
        ) : (
          !error && <p>{s ? 'Joining by code is off.' : 'Loading…'}</p>
        )}
        {local && (
          <Note bad>
            Phones can’t open this address, because it means “this same device”. Type the address they use, such as your
            Pi’s.
          </Note>
        )}
        <form
          class="row"
          style={{ alignItems: 'end' }}
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await ask({ address: typed });
            if (r) {
              setTyped(r.address || location.origin);
              say('Address saved.');
            }
          }}
        >
          <Field
            label="Address players use"
            hint={
              /\.local\b/i.test(base)
                ? 'Some Android phones can’t find names ending in .local. If scanning fails, type the Pi’s number address, such as http://192.168.0.10:4008.'
                : undefined
            }
          >
            <input value={typed} onInput={(e) => setTyped(e.currentTarget.value)} />
          </Field>
          <button>Save</button>
        </form>
        <div class="row">
          {s?.join ? (
            <>
              <button onClick={() => void ask({ renew: true })}>New code</button>
              <button onClick={() => void ask({ off: true })}>Turn off joining</button>
            </>
          ) : (
            <button onClick={() => void ask({})}>Turn on joining</button>
          )}
        </div>
        <p class="soft">A new code stops the old one from working. People already in the game stay in.</p>
      </div>
    </Dialog>
  );
}
