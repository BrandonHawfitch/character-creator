/** What the DM puts on the table: scenes, scores, weather and one-off effects. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Fx, Mood, ShownScene, Stage, StageView } from '../shared/stage.ts';
import { api } from './api.ts';
import { useFresh, useNews } from './live.ts';
import { Paragraphs } from './posts.tsx';
import { Icon, useApp } from './ui.tsx';

/** all is only sent to a DM */
export type StageAnswer = StageView & { all?: Stage };
export const useStage = (from = 'stage') =>
  useFresh<StageAnswer>(
    () => api('GET', from),
    (w) => w === 'stage',
    from,
  );
const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function SceneView({
  s,
  pic,
  big,
}: {
  s: ShownScene;
  /** where its picture is */ pic: (id: string) => string;
  big?: boolean;
}) {
  const words = !!(s.title || s.text || s.lines.length);
  return (
    <section class={`scene${big ? ' big' : ''}${s.image && s.fit === 'fill' ? ' fill' : ''}`} aria-live="polite">
      {s.image && <img key={s.image} src={pic(s.image)} alt={s.title ?? 'Picture from the DM'} />}
      {words && (
        <div class="scenewords">
          {s.title && <h2>{s.title}</h2>}
          {s.text && <Paragraphs text={s.text} />}
          {s.lines.length > 0 && <Scores lines={s.lines} />}
        </div>
      )}
    </section>
  );
}
export function Scores({ lines }: { lines: ShownScene['lines'] }) {
  return (
    <ul class="scores">
      {lines.map((l) => (
        <li key={l.id}>
          <b class="grow">{l.name}</b>
          {l.max && l.max <= 12 ? (
            <span class="pips" role="img" aria-label={`${l.value} of ${l.max}`}>
              {Array.from({ length: l.max }, (_, i) => (
                <i key={i} class={i < l.value ? 'on' : ''} />
              ))}
            </span>
          ) : l.max ? (
            <>
              <span class="scorebar" aria-hidden="true">
                <i style={{ width: `${(Math.max(0, l.value) / l.max) * 100}%` }} />
              </span>
              <b class="score">
                {l.value}
                <small>/{l.max}</small>
              </b>
            </>
          ) : (
            <b class="score" key={l.value}>
              {l.value}
            </b>
          )}
        </li>
      ))}
    </ul>
  );
}

// ---------------------------------------------------------------- weather

interface Bit {
  x: number;
  y: number;
  z: number;
  a: number;
}
export function Weather({ mood }: { mood: Mood }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext('2d');
    if (!c || !g || mood === 'none') return;
    const calm = still();
    const wet = mood === 'rain' || mood === 'storm';
    const bits: Bit[] = Array.from(
      { length: { rain: 130, storm: 190, snow: 110, embers: 60, fog: 14, stars: 140 }[mood] },
      () => ({ x: Math.random(), y: Math.random(), z: 0.3 + Math.random() * 0.7, a: Math.random() * 7 }),
    );
    let ink = '';
    let w = 0;
    let h = 0;
    let last = 0;
    let id = 0;
    let bolt = 6 + Math.random() * 10;
    let glow = 0;
    const fit = () => {
      const k = Math.min(1.5, devicePixelRatio || 1);
      w = c.clientWidth;
      h = c.clientHeight;
      c.width = w * k;
      c.height = h * k;
      g.setTransform(k, 0, 0, k, 0, 0);
      ink = getComputedStyle(document.body).color;
    };
    const draw = (now: number) => {
      const t = Math.min(0.05, last ? (now - last) / 1000 : 0);
      last = now;
      g.clearRect(0, 0, w, h);
      // distant lightning: rare and soft, never a strobe
      if (mood === 'storm' && !calm) {
        bolt -= t;
        if (bolt < 0) {
          bolt = 9 + Math.random() * 14;
          glow = 1;
        }
        if (glow > 0) {
          g.globalAlpha = glow * 0.22;
          g.fillStyle = '#cfe2ff';
          g.fillRect(0, 0, w, h);
          glow = Math.max(0, glow - t * 1.3);
        }
      }
      for (const b of bits) {
        b.a += t;
        if (wet) {
          b.y += t * (0.9 + b.z) * 1.1;
          b.x -= t * 0.12;
          g.globalAlpha = 0.2 + b.z * 0.3;
          g.strokeStyle = '#7fa9c4';
          g.lineWidth = b.z * 1.6;
          g.beginPath();
          g.moveTo(b.x * w, b.y * h);
          g.lineTo(b.x * w + b.z * 3, b.y * h - 10 - b.z * 16);
          g.stroke();
        } else if (mood === 'snow') {
          b.y += t * 0.07 * (0.5 + b.z);
          b.x += Math.sin(b.a) * t * 0.02;
          g.globalAlpha = 0.25 + b.z * 0.5;
          g.fillStyle = ink;
          g.beginPath();
          g.arc(b.x * w, b.y * h, 1 + b.z * 2.6, 0, 7);
          g.fill();
        } else if (mood === 'embers') {
          b.y -= t * 0.09 * (0.4 + b.z);
          b.x += Math.sin(b.a * 1.4) * t * 0.03;
          g.globalAlpha = (0.35 + 0.35 * Math.sin(b.a * 3)) * b.z + 0.15;
          g.fillStyle = '#ff8b3d';
          g.beginPath();
          g.arc(b.x * w, b.y * h, 0.8 + b.z * 2.2, 0, 7);
          g.fill();
        } else if (mood === 'stars') {
          g.globalAlpha = 0.25 + 0.5 * Math.abs(Math.sin(b.a * 0.5)) * b.z;
          g.fillStyle = ink;
          g.beginPath();
          g.arc(b.x * w, b.y * h, 0.6 + b.z * 1.3, 0, 7);
          g.fill();
        } else {
          b.x += t * 0.012 * b.z;
          const r = Math.max(w, h) * (0.16 + b.z * 0.18);
          const [x, y] = [b.x * (w + 2 * r) - r, (0.35 + b.y * 0.65) * h];
          const f = g.createRadialGradient(x, y, 0, x, y, r);
          f.addColorStop(0, '#aebcc0');
          f.addColorStop(1, '#aebcc000');
          g.globalAlpha = 0.16;
          g.fillStyle = f;
          g.fillRect(x - r, y - r, 2 * r, 2 * r);
        }
        if (b.y > 1.05) {
          b.y = -0.05;
          b.x = Math.random() * 1.1;
        }
        if (b.y < -0.06) b.y = 1.04;
        if (b.x > 1.1) b.x = -0.05;
        if (b.x < -0.06) b.x = 1.05;
      }
      g.globalAlpha = 1;
      if (!calm) id = requestAnimationFrame(draw);
    };
    const again = () => {
      fit();
      if (calm) draw(0);
    };
    fit();
    draw(0);
    addEventListener('resize', again);
    return () => {
      cancelAnimationFrame(id);
      removeEventListener('resize', again);
    };
  }, [mood]);
  return mood === 'none' ? null : <canvas ref={ref} class="weather" aria-hidden="true" />;
}

// ---------------------------------------------------------------- effects

/** Plays whatever the DM sets off while this is on the page. */
export function Effects() {
  const [list, setList] = useState<(Fx & { key: number })[]>([]);
  const n = useRef(0);
  useNews((w, d) => {
    if (w !== 'fx') return;
    const key = ++n.current;
    const f = d as unknown as Fx;
    if (f.kind === 'shake') {
      if (still()) return;
      document.body.classList.remove('shaken');
      void document.body.offsetWidth;
      document.body.classList.add('shaken');
      setTimeout(() => document.body.classList.remove('shaken'), 700);
      return;
    }
    // the newest words or die take the place of the last ones
    setList((l) => [
      ...l.filter((x) =>
        f.kind === 'words' || f.kind === 'die' ? x.kind !== 'words' && x.kind !== 'die' : x.kind !== f.kind,
      ),
      { ...f, key },
    ]);
    setTimeout(
      () => setList((l) => l.filter((x) => x.key !== key)),
      f.kind === 'flash' ? 900 : f.kind === 'confetti' ? 5000 : 5500,
    );
  });
  return (
    <div class="effects" aria-live="assertive">
      {list.map((f) =>
        f.kind === 'flash' ? (
          <i key={f.key} class="flash_" aria-hidden="true" />
        ) : f.kind === 'confetti' ? (
          <Confetti key={f.key} />
        ) : f.kind === 'die' ? (
          <BigDie key={f.key} f={f} />
        ) : (
          <p key={f.key} class="bigwords">
            {f.text}
          </p>
        ),
      )}
    </div>
  );
}
function BigDie({ f }: { f: Fx }) {
  const [n, setN] = useState(still() ? f.result! : 0);
  useEffect(() => {
    if (still()) return;
    const from = Date.now();
    const t = setInterval(() => {
      if (Date.now() - from > 1300) {
        clearInterval(t);
        setN(f.result!);
      } else setN(-1 - Math.floor(Math.random() * f.sides!));
    }, 70);
    return () => clearInterval(t);
  }, []);
  const done = n > 0;
  return (
    <div class={`bigdie${done ? ' done' : ''}`}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <path d="M50 3 91 26v48L50 97 9 74V26z" />
        <path
          class="edge_"
          d="M50 22 78 68H22zM50 3v19M91 26 50 22 9 26M9 74l13-6M91 74l-13-6M50 97 22 68M50 97l28-29M9 26l13 42M91 26 78 68"
        />
      </svg>
      <b>{done ? n : n < 0 ? -n : ''}</b>
      <span>{done ? `d${f.sides}${f.text ? `, ${f.text}` : ''}` : ''}</span>
    </div>
  );
}
function Confetti() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const g = c?.getContext('2d');
    if (!c || !g || still()) return;
    c.width = c.clientWidth;
    c.height = c.clientHeight;
    const colors = ['#e2b04a', '#c8503c', '#4f9d69', '#4a86b8', '#8e6bbf'];
    const bits = Array.from({ length: 140 }, (_, i) => ({
      x: Math.random() * c.width,
      y: -Math.random() * c.height * 0.6,
      v: 130 + Math.random() * 190,
      a: Math.random() * 6,
      s: 5 + Math.random() * 7,
      c: colors[i % 5],
    }));
    let id = 0;
    let last = performance.now();
    const draw = (now: number) => {
      const t = Math.min(0.05, (now - last) / 1000);
      last = now;
      g.clearRect(0, 0, c.width, c.height);
      for (const b of bits) {
        b.y += b.v * t;
        b.a += t * 4;
        b.x += Math.sin(b.a) * 40 * t;
        g.save();
        g.translate(b.x, b.y);
        g.rotate(b.a);
        g.fillStyle = b.c;
        g.fillRect(-b.s / 2, (-b.s / 2) * Math.cos(b.a), b.s, b.s * Math.cos(b.a));
        g.restore();
      }
      id = requestAnimationFrame(draw);
    };
    id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  }, []);
  return <canvas ref={ref} class="confetti" aria-hidden="true" />;
}

/** On a player's other pages: a way to what the DM is showing. On the map only a passing word, so nothing covers it. */
export function ShowingBar({ page }: { page?: string }) {
  const { me, say } = useApp();
  const v = useStage().v;
  const on =
    me.role !== 'dm' && v && (v.scene || v.mode === 'party' || v.mode === 'tourney') ? (v.scene?.id ?? v.mode) : '';
  const [shut, setShut] = useState('');
  const was = useRef<string>();
  useEffect(() => {
    if (!v) return;
    if (was.current !== undefined && was.current !== on && on && page === 'map')
      say('The DM put something on the table.');
    was.current = on;
    if (!on) setShut('');
  }, [on, !!v]);
  if (!on || shut === on || page === 'table' || page === 'map') return null;
  return (
    <div class="showing_">
      <a href="#/table">
        On the table now: {v?.scene?.title ? `“${v.scene.title}”` : v?.scene ? 'something to see' : 'the party'}. Look
      </a>
      <button class="quiet iconbtn" aria-label="Dismiss" onClick={() => setShut(on)}>
        <Icon n="close" />
      </button>
    </div>
  );
}
