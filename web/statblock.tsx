/** A monster as printed, with everything in it that can be rolled or used up. */
import type { ComponentChildren } from 'preact';
import {
  crText,
  legendaryOf,
  modOf,
  profOf,
  readPower,
  ROLLS,
  saveOf,
  tidyDice,
  usesOf,
  xpOf,
} from '../shared/monsters.ts';
import { signed } from '../shared/engine.ts';
import { ABILITIES, ABILITY_NAMES, SKILLS, type Ability, type Monster, type Power } from '../shared/types.ts';
import { Icon, useApp } from './ui.tsx';

export const Pips = ({
  max,
  used,
  label,
  onSet,
}: {
  max: number;
  used: number;
  label: string;
  onSet: (by: number) => void;
}) => (
  <div class="pips" role="group" aria-label={`${label}: ${max - used} of ${max} left`}>
    {Array.from({ length: Math.min(max, 12) }, (_, i) => {
      const left = i < max - used;
      return (
        <button
          key={i}
          type="button"
          class={left ? 'left' : ''}
          aria-label={left ? `Use one ${label}` : `Regain one ${label}`}
          onClick={() => onSet(left ? 1 : -1)}
        >
          <i />
        </button>
      );
    })}
  </div>
);

/** Text whose dice and to-hit numbers are buttons. */
function Rolling({ text, label, onDamage }: { text: string; label: string; onDamage?: (n: number) => void }) {
  const { roll, dice } = useApp();
  const line = (l: string) => {
    const out: ComponentChildren[] = [];
    for (const [i, part] of l.split(/\*\*([^*]+)\*\*/).entries()) {
      if (i % 2) {
        out.push(<b>{part}</b>);
        continue;
      }
      let at = 0;
      for (const m of part.matchAll(ROLLS)) {
        out.push(part.slice(at, m.index));
        out.push(
          m[1] ? (
            <button
              type="button"
              class="inroll"
              onClick={() => {
                const n = dice(tidyDice(m[1]), label).total;
                onDamage?.(n);
              }}
              aria-label={`Roll ${m[1]}`}
            >
              {m[1]}
            </button>
          ) : (
            <button
              type="button"
              class="inroll"
              onClick={() => roll({ value: Number(m[0].replace('−', '-')), parts: [] }, label)}
              aria-label={`Roll to hit, ${m[0]}`}
            >
              {m[0]}
            </button>
          ),
        );
        at = m.index + m[0].length;
      }
      out.push(part.slice(at));
    }
    return out;
  };
  return (
    <>
      {text
        .split(/\n+/)
        .filter((l) => l.trim())
        .map((l, i) => (
          <p key={i} class={/^\s*[-•]/.test(l) ? 'li' : undefined}>
            {line(l.replace(/^\s*[-•]\s*/, '').replace(/(?<!\*)\*(?!\*)|(?<!\w)_|_(?!\w)/g, ''))}
          </p>
        ))}
    </>
  );
}

function PowerView({
  p,
  used,
  onUse,
  onDamage,
  who,
}: {
  p: Power;
  used: Record<string, number>;
  onUse?: (key: string, by: number) => void;
  onDamage?: (n: number) => void;
  who: string;
}) {
  const { roll, dice } = useApp();
  const r = readPower(p);
  const label = `${who}: ${r.name}`;
  const hurt = r.damage.map((d) => d.dice).join(' + ');
  const spent = r.uses ? (used[p.name] ?? 0) : 0;
  return (
    <div class={`power${r.uses && spent >= r.uses.max ? ' spent' : ''}`}>
      <div class="row">
        <h5>{p.name}</h5>
        {r.attack !== undefined && (
          <button
            type="button"
            class="rollbtn"
            onClick={() => roll({ value: r.attack!, parts: [] }, `${label}, to hit`)}
            aria-label={`${r.name}: roll to hit, ${signed(r.attack)}`}
          >
            {signed(r.attack)} to hit
          </button>
        )}
        {hurt && (
          <button
            type="button"
            class="rollbtn"
            onClick={() => {
              const n = dice(hurt, `${label}, damage`).total;
              onDamage?.(n);
            }}
            aria-label={`${r.name}: roll ${hurt} damage`}
          >
            {r.damage.map((d) => `${d.dice} ${d.type}`).join(' + ')}
          </button>
        )}
        {r.damage.length > 0 && r.attack !== undefined && /d\d/.test(hurt) && (
          <button
            type="button"
            class="rollbtn"
            onClick={() => {
              const n = dice(hurt, `${label}, critical`, true).total;
              onDamage?.(n);
            }}
            aria-label={`${r.name}: roll critical damage`}
          >
            Crit
          </button>
        )}
        {r.save && (
          <span class="savedc">
            DC {r.dc} {ABILITY_NAMES[r.save]}
            {r.half ? ', half on a save' : ''}
          </span>
        )}
        {r.uses && onUse && <Pips max={r.uses.max} used={spent} label={r.name} onSet={(by) => onUse(p.name, by)} />}
      </div>
      <Rolling text={p.text} label={label} onDamage={onDamage} />
    </div>
  );
}

/** Something typed in by hand may have nothing to read. */
export const hasBlock = (m: Monster) =>
  !!(m.text || m.traits?.length || m.actions?.length || m.bonus?.length || m.reactions?.length || m.legendary?.length);

/** used and onUse are for a monster in a fight; without them it's only a page to read. */
export function StatBlock({
  m,
  name = m.name,
  used = {},
  onUse,
  onDamage,
  plain,
  play,
}: {
  m: Monster;
  name?: string;
  used?: Record<string, number>;
  onUse?: (key: string, by: number) => void;
  onDamage?: (n: number) => void;
  /** the numbers above are shown elsewhere */ plain?: boolean;
  /** for whoever runs it: what it can do comes first */ play?: boolean;
}) {
  const { roll } = useApp();
  const check = (value: number, what: string) => roll({ value, parts: [] }, `${name}: ${what}`);
  const list = (title: string, l: Power[] | undefined, extra?: ComponentChildren) =>
    l?.length ? (
      <section>
        <h4>{title}</h4>
        {extra}
        {l.map((p, i) => (
          <PowerView key={i} {...{ p, used, onUse, onDamage }} who={name} />
        ))}
      </section>
    ) : null;
  const fact = (k: string, v?: ComponentChildren) =>
    v ? (
      <p key={k}>
        <b>{k}</b> {v}
      </p>
    ) : null;
  const extra = onUse ? usesOf(m).filter((u) => /^(slot|spell) /.test(u.key)) : [];
  const quick = m.id === 'quick';
  const stats = (
    <>
      {!quick && (
        <div class="mabil">
          {ABILITIES.map((a: Ability) => (
            <div key={a}>
              <b>{ABILITY_NAMES[a].slice(0, 3)}</b>
              <span>{m.scores[a]}</span>
              <button
                type="button"
                class="rollbtn"
                onClick={() => check(modOf(m.scores[a]), `${ABILITY_NAMES[a]} check`)}
                aria-label={`Roll a ${ABILITY_NAMES[a]} check, ${signed(modOf(m.scores[a]))}`}
              >
                {signed(modOf(m.scores[a]))}
              </button>
              <button
                type="button"
                class={`rollbtn${saveOf(m, a) !== modOf(m.scores[a]) ? ' strong' : ''}`}
                onClick={() => check(saveOf(m, a), `${ABILITY_NAMES[a]} save`)}
                aria-label={`Roll a ${ABILITY_NAMES[a]} save, ${signed(saveOf(m, a))}`}
              >
                <small>save</small> {signed(saveOf(m, a))}
              </button>
            </div>
          ))}
        </div>
      )}
      <div class="mfacts">
        {m.skills && (
          <p>
            <b>Skills</b>{' '}
            {Object.entries(m.skills).map(([k, v]) => (
              <button type="button" class="inroll" key={k} onClick={() => check(v, SKILLS[k]?.name ?? k)}>
                {SKILLS[k]?.name ?? k} {signed(v)}
              </button>
            ))}
          </p>
        )}
        {fact('Vulnerable to', m.vulnerable)}
        {fact('Resists', m.resist)}
        {fact('Immune to', m.immune)}
        {fact('Can’t be', m.conditionImmune)}
        {fact('Senses', m.senses)}
        {fact('Languages', m.languages)}
        {fact('Gear', m.gear)}
        {!quick &&
          fact('Challenge', `${crText(m.cr)} (${xpOf(m).toLocaleString('en')} XP, proficiency ${signed(profOf(m))})`)}
      </div>
    </>
  );
  const powers = (
    <>
      {extra.length > 0 && (
        <section>
          <h4>Spells to spend</h4>
          {extra.map((u) => (
            <div class="res" key={u.key}>
              <span class="grow">{u.name}</span>
              <Pips max={u.max} used={used[u.key] ?? 0} label={u.name} onSet={(by) => onUse!(u.key, by)} />
            </div>
          ))}
        </section>
      )}
      {list('Traits', m.traits)}
      {list('Actions', m.actions)}
      {list('Bonus actions', m.bonus)}
      {list('Reactions', m.reactions)}
      {list(
        'Legendary actions',
        m.legendary,
        <div class="res">
          <span class="grow">{legendaryOf(m)} a round, at the end of others’ turns</span>
          {onUse && (
            <Pips
              max={legendaryOf(m)}
              used={used.legendary ?? 0}
              label="legendary action"
              onSet={(by) => onUse('legendary', by)}
            />
          )}
        </div>,
      )}
    </>
  );
  return (
    <div class="statblock">
      {!plain && (
        <p class="soft">
          {[m.size, m.type].filter(Boolean).join(' ')}
          {m.alignment && `, ${m.alignment}`}
        </p>
      )}
      {!plain && (
        <p class="facts">
          <span>
            AC <b>{m.ac}</b>
            {m.acNote && ` (${m.acNote})`}
          </span>
          <span>
            HP <b>{m.hp}</b>
            {m.hpDice && ` (${m.hpDice})`}
          </span>
          <span>
            Speed <b>{m.speed}</b>
          </span>
          {m.initiative !== undefined && (
            <span>
              Initiative <b>{signed(m.initiative)}</b>
            </span>
          )}
        </p>
      )}
      {plain && !quick && (
        <p class="facts">
          <span>{[m.size, m.type].filter(Boolean).join(' ')}</span>
          <span>
            Speed <b>{m.speed}</b>
          </span>
          {m.acNote && (
            <span>
              AC {m.ac} ({m.acNote})
            </span>
          )}
        </p>
      )}
      {play ? [powers, stats] : [stats, powers]}
      {m.text && (
        <details>
          <summary>About</summary>
          {m.text.split(/\n+/).map((t, i) => (
            <p key={i}>{t}</p>
          ))}
        </details>
      )}
    </div>
  );
}

/** A picture small enough to live inside the file. */
async function shrink(file: File, size = 320): Promise<string> {
  const img = await createImageBitmap(file).catch(() => {
    throw new Error('That file isn’t a picture this browser can read.');
  });
  const k = Math.min(1, size / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k));
  c.height = Math.max(1, Math.round(img.height * k));
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/webp', 0.82);
}
export function PicturePick({ v, set }: { v?: string; set: (s: string | undefined) => void }) {
  const { say } = useApp();
  return (
    <div class="row picpick">
      {v && <img src={v} alt="" />}
      <label class="btn">
        <Icon n="plus" />
        {v ? 'Change picture' : 'Add a picture'}
        <input
          type="file"
          accept="image/*"
          class="sr"
          onChange={async (e) => {
            const f = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (f)
              try {
                set(await shrink(f));
              } catch (x) {
                say((x as Error).message, true);
              }
          }}
        />
      </label>
      {v && (
        <button type="button" class="quiet" onClick={() => set(undefined)}>
          Remove
        </button>
      )}
    </div>
  );
}
