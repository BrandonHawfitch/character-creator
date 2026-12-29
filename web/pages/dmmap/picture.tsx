/** Laying a picture under the grid. */
import { asThem } from '../../as.ts';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Encounter } from '../../../shared/fight/index.ts';
import { MAX_SIDE, type Picture } from '../../../shared/map/index.ts';

import { errorText, Field, Icon, Note } from '../../ui.tsx';
import type { Do } from '../fight/parts.tsx';

// ---------------------------------------------------------------- laying a picture under the grid

const toBlob = (c: HTMLCanvasElement, type: string) =>
  new Promise<Blob>((ok, no) =>
    c.toBlob((b) => (b ? ok(b) : no(new Error('This browser couldn’t save the picture.'))), type, 0.85),
  );

const upload = async (url: string, body: Blob) => {
  const r = await fetch(asThem(`/api/${url}`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body,
  });
  const d = await r.json().catch(() => null);
  if (!r.ok) throw new Error(d?.error ?? 'The picture couldn’t be saved.');
  return d.id as string;
};

function sheet(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function Lay({ e, act, onClose, inline }: { e: Encounter; act: Do; onClose: () => void; inline?: boolean }) {
  const had = e.map?.image;
  const [img, setImg] = useState<ImageBitmap | null>(null);
  const [across, setAcross] = useState(had?.across ?? 24);
  const [[dx, dy], setOff] = useState<[number, number]>([had?.dx ?? 0, had?.dy ?? 0]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const source = useRef(had?.source ?? '');
  const view = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);
  useEffect(() => {
    if (had)
      fetch(asThem(`/api/maps/${had.source}/source`))
        .then(async (r) => {
          if (r.ok) setImg(await createImageBitmap(await r.blob()));
        })
        .catch(() => undefined);
  }, []);
  const px = img ? img.width / across : 1;
  const cols = img ? Math.min(MAX_SIDE, Math.floor(across - dx + 0.02)) : 0;
  const rows = img ? Math.min(MAX_SIDE, Math.floor(img.height / px - dy + 0.02)) : 0;
  const pickFile = async (file: File) => {
    setError('');
    try {
      const b = await createImageBitmap(file);
      source.current = '';
      setImg(b);
      setOff([0, 0]);
      // many maps say their size in the name, such as "Cave 30x20.png"
      const said = /(\d{1,3})\s*[x×]\s*(\d{1,3})/i.exec(file.name);
      const [w, h] = said ? [Number(said[1]), Number(said[2])] : [0, 0];
      if (w >= 3 && w <= 200 && h >= 3 && Math.abs(w / h - b.width / b.height) < 0.06 * (w / h)) setAcross(w);
      else {
        const step = [70, 100, 140, 50, 64, 72, 128, 150, 200].find(
          (n) => b.width % n === 0 && b.height % n === 0 && b.width / n >= 8 && b.width / n <= MAX_SIDE,
        );
        setAcross(step ? b.width / step : (e.map?.cols ?? 24));
      }
    } catch {
      setError('This browser can’t open that file as a picture. PNG, JPEG and WebP work.');
    }
  };
  useEffect(() => {
    const el = view.current;
    if (!el || !img) return;
    const w = el.parentElement!.clientWidth;
    const s = Math.min(w / img.width, (innerHeight * 0.45) / img.height);
    const r = Math.min(2, devicePixelRatio || 1);
    el.width = Math.round(img.width * s * r);
    el.height = Math.round(img.height * s * r);
    el.style.width = `${img.width * s}px`;
    el.style.height = `${img.height * s}px`;
    const g = el.getContext('2d')!;
    const k = el.width / img.width;
    const z = px * k;
    g.drawImage(img, 0, 0, el.width, el.height);
    g.fillStyle = '#0009';
    const [x0, y0, x1, y1] = [dx * z, dy * z, (dx + cols) * z, (dy + rows) * z];
    g.fillRect(0, 0, x0, el.height);
    g.fillRect(x1, 0, el.width, el.height);
    g.fillRect(x0, 0, x1 - x0, y0);
    g.fillRect(x0, y1, x1 - x0, el.height);
    for (const [c, lw] of [
      ['#000a', 3],
      ['#ffe05c', 1],
    ] as const) {
      g.strokeStyle = c;
      g.lineWidth = lw;
      g.beginPath();
      for (let i = 0; i <= cols; i++) {
        g.moveTo((dx + i) * z, y0);
        g.lineTo((dx + i) * z, y1);
      }
      for (let j = 0; j <= rows; j++) {
        g.moveTo(x0, (dy + j) * z);
        g.lineTo(x1, (dy + j) * z);
      }
      g.stroke();
    }
  }, [img, across, dx, dy, cols, rows]);
  const wrap = (n: number) => Math.round((((n % 1) + 1) % 1) * 1000) / 1000;
  const save = async () => {
    if (!img) return;
    setError('');
    setBusy('Saving the picture…');
    try {
      const type = (await toBlob(sheet(1, 1), 'image/webp')).type === 'image/webp' ? 'image/webp' : 'image/jpeg';
      if (!source.current) {
        const s = Math.min(1, 4096 / Math.max(img.width, img.height));
        const c = sheet(img.width * s, img.height * s);
        c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
        source.current = await upload('maps', await toBlob(c, type));
      }
      // each square is its own small picture, so a player can be sent only those they've seen
      const size = Math.max(16, Math.min(80, Math.ceil(px), Math.floor(Math.sqrt(24e6 / (cols * rows)))));
      const parts: Blob[] = [];
      const list: [number, number][] = [];
      const n = cols * rows;
      for (let i = 0; i < n; i += 32) {
        const some = await Promise.all(
          Array.from({ length: Math.min(32, n - i) }, async (_, k) => {
            const c = sheet(size, size);
            const g = c.getContext('2d')!;
            g.fillStyle = '#d8d0bd';
            g.fillRect(0, 0, size, size);
            g.drawImage(
              img,
              (((i + k) % cols) + dx) * px,
              (Math.floor((i + k) / cols) + dy) * px,
              px,
              px,
              0,
              0,
              size,
              size,
            );
            return toBlob(c, type);
          }),
        );
        some.forEach((b, k) => {
          parts.push(b);
          list.push([i + k, b.size]);
        });
        setBusy(`Cutting it into squares: ${Math.round(((i + some.length) / n) * 100)}%`);
      }
      const head = new TextEncoder().encode(JSON.stringify({ cols, rows, px: size, type, list }));
      const len = new DataView(new ArrayBuffer(4));
      len.setUint32(0, head.length, true);
      const id = await upload('maps/squares', new Blob([len.buffer as ArrayBuffer, head, ...parts]));
      const image: Picture = { id, source: source.current, across, dx, dy };
      if (!e.map) {
        if (!(await act({ do: 'map', map: { m: 'new', cols, rows } }))) throw new Error('The map couldn’t be made.');
      } else if (
        (e.map.cols !== cols || e.map.rows !== rows) &&
        !(await act({ do: 'map', map: { m: 'size', cols, rows } }))
      )
        throw new Error('The map couldn’t be resized.');
      if (await act({ do: 'map', map: { m: 'set', put: { image } } })) onClose();
    } catch (x) {
      setError(errorText(x));
    }
    setBusy('');
  };
  return (
    <div class="stack tight" style={{ width: '100%' }}>
      <Field
        label="Picture of the map"
        hint="PNG, JPEG or WebP, seen straight from above. Something like “Cave 30x20.jpg” is measured by its name."
      >
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(x) => {
            const f = x.currentTarget.files?.[0];
            if (f) void pickFile(f);
          }}
        />
      </Field>
      {error && <Note bad>{error}</Note>}
      {img && (
        <>
          <p>Set how many squares fit across, then drag the picture until the yellow grid lies on its squares.</p>
          <canvas
            ref={view}
            class="layview"
            aria-label="The picture with the grid on it"
            onPointerDown={(x) => {
              x.currentTarget.setPointerCapture(x.pointerId);
              drag.current = { x: x.clientX, y: x.clientY, dx, dy };
            }}
            onPointerMove={(x) => {
              const d = drag.current;
              if (!d || !view.current) return;
              const z = view.current.width / Math.min(2, devicePixelRatio || 1) / across;
              setOff([wrap(d.dx + (x.clientX - d.x) / z), wrap(d.dy + (x.clientY - d.y) / z)]);
            }}
            onPointerUp={() => {
              drag.current = null;
            }}
          />
          <div class="row">
            <Field label="Squares across">
              <input
                class="num"
                inputMode="decimal"
                value={String(across)}
                onInput={(x) => {
                  const n = Number(x.currentTarget.value);
                  if (n >= 3 && n <= 200) setAcross(n);
                }}
              />
            </Field>
            <div class="stepper">
              <button
                aria-label="A little fewer squares"
                onClick={() => setAcross(Math.max(3, Math.round((across - 0.1) * 10) / 10))}
              >
                −
              </button>
              <span>fine</span>
              <button
                aria-label="A little more squares"
                onClick={() => setAcross(Math.min(200, Math.round((across + 0.1) * 10) / 10))}
              >
                +
              </button>
            </div>
            <div class="row" role="group" aria-label="Move the grid">
              {(
                [
                  ['left', -0.02, 0],
                  ['right', 0.02, 0],
                  ['up', 0, -0.02],
                  ['down', 0, 0.02],
                ] as const
              ).map(([t, a, b]) => (
                <button
                  key={t}
                  class="iconbtn"
                  aria-label={`Grid a little ${t}`}
                  onClick={() => setOff([wrap(dx + a), wrap(dy + b)])}
                >
                  <span
                    style={{
                      rotate: { left: '-90deg', right: '90deg', up: '0deg', down: '180deg' }[t],
                      display: 'inline-flex',
                    }}
                  >
                    <Icon n="up" />
                  </span>
                </button>
              ))}
            </div>
          </div>
          <p>
            The map will be{' '}
            <b>
              {cols} × {rows}
            </b>{' '}
            squares, or {cols * 5} × {rows * 5} feet.
            {across - dx > MAX_SIDE + 1 && ` Only ${MAX_SIDE} squares fit each way.`}
            {e.map &&
              (e.map.cols !== cols || e.map.rows !== rows) &&
              ` It is ${e.map.cols} × ${e.map.rows} now; walls keep their squares, and anything outside is removed.`}
          </p>
        </>
      )}
      <div class="row end">
        {busy && <span role="status">{busy}</span>}
        <button onClick={onClose} disabled={!!busy}>
          Cancel
        </button>
        <button class="primary" disabled={!img || !!busy || cols < 3 || rows < 3} onClick={() => void save()}>
          {inline ? 'Make the map' : 'Use this picture'}
        </button>
      </div>
    </div>
  );
}
