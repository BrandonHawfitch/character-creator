/** What an entry will do in play, what it won't, and a character to try it on. */
import { useEffect, useMemo, useState } from 'preact/hooks';
import { playActions, TIME_NAMES } from '../shared/actions.ts';
import { signed } from '../shared/engine.ts';
import { checkEntry, testDrive, type FeatureCheck, type Report, type Status } from '../shared/import/check.ts';
import type { Kind } from '../shared/import/index.ts';
import { ABILITY_NAMES, type Content, type Feature } from '../shared/types.ts';
import { errorText, Field, Icon, Note } from './ui.tsx';

const STATUS: Record<Status, { name: string; text: string }> = {
  auto: { name: 'Works', text: 'Applied to the sheet or offered on the Play page.' },
  partial: { name: 'Partly', text: 'Some of it is applied. The rest is shown as text.' },
  manual: { name: 'By hand', text: 'The app shows the text, but you apply it yourself or add the rule in the editor.' },
  text: { name: 'Text only', text: 'Nothing here to calculate.' },
};
export function useReport(kind: Kind | undefined, entry: any, content: Content | undefined): Report | string | null {
  const [r, set] = useState<Report | string | null>(null);
  // typing shouldn't rebuild twenty test characters per key
  useEffect(() => {
    if (!kind || !content || !entry?.id) {
      set(null);
      return;
    }
    const t = setTimeout(() => {
      try {
        set(checkEntry(kind, entry, content));
      } catch (e) {
        set(errorText(e));
      }
    }, 350);
    return () => clearTimeout(t);
  }, [kind, entry, content]);
  return r;
}
export function Tally({ r }: { r: Report | string | null }) {
  if (!r || typeof r === 'string') return null;
  const fail = r.tests.filter((t) => t.ok === 'fail').length;
  return (
    <span class="tally">
      {(['auto', 'partial', 'manual'] as const).map(
        (s) =>
          r.counts[s] > 0 && (
            <span key={s} class={`st ${s}`}>
              {r.counts[s]} {STATUS[s].name.toLowerCase()}
            </span>
          ),
      )}
      {fail > 0 && (
        <span class="st fail">
          {fail} {fail === 1 ? 'problem' : 'problems'}
        </span>
      )}
    </span>
  );
}
export function ReportView({ r, onFix }: { r: Report | string | null; onFix?: () => void }) {
  const [only, setOnly] = useState<'all' | 'todo'>('all');
  if (!r) return <p class="soft">Checking…</p>;
  if (typeof r === 'string') return <Note bad>This can’t be checked yet: {r}</Note>;
  const todo = r.features.filter((f) => f.status === 'manual' || f.status === 'partial');
  const rules = r.features.filter((f) => f.status !== 'text').length;
  const shown = only === 'todo' ? todo : r.features;
  const row = (f: FeatureCheck, i: number) => (
    <tr key={`${f.id}${i}`}>
      <td>
        <span class={`st ${f.status}`}>{STATUS[f.status].name}</span>
      </td>
      <th scope="row">
        {f.option && <small>{f.option}: </small>}
        {f.name}
        {f.level ? <small> level {f.level}</small> : null}
      </th>
      <td>
        {f.does.length > 0 && (
          <ul class="does">
            {f.does.map((d, j) => (
              <li key={j}>{d}</li>
            ))}
          </ul>
        )}
        {f.missing.map((m, j) => (
          <p class="miss" key={j}>
            Not applied: “{m.length > 240 ? `${m.slice(0, 240)}…` : m}”
          </p>
        ))}
        {!f.does.length && !f.missing.length && <span class="soft">Shown to read</span>}
      </td>
    </tr>
  );
  return (
    <div class="stack">
      {rules > 0 && (
        <Note>
          {todo.length ? (
            <>
              <b>
                {rules - todo.length} of {rules}
              </b>{' '}
              features with rules will work by themselves. The other {todo.length}{' '}
              {todo.length === 1 ? 'needs' : 'need'} a person: the wording is kept, but its rule isn’t applied in full.
              {onFix && <> You can add it under “Edit”.</>} The AI helper wouldn’t change this: it sorts out messy
              pages, but doesn’t read rules.
            </>
          ) : (
            <>
              All <b>{rules}</b> features with rules will work by themselves.
            </>
          )}
        </Note>
      )}
      {r.tests.length > 0 && (
        <div>
          <h4>Tests</h4>
          <ul class="tests">
            {r.tests.map((t) => (
              <li key={t.name} class={t.ok}>
                <Icon n={t.ok === 'pass' ? 'check' : t.ok === 'fail' ? 'close' : 'warn'} />
                <span>
                  <b>{t.name}</b>{' '}
                  <span class="sr">{t.ok === 'pass' ? 'passed' : t.ok === 'fail' ? 'failed' : 'worth a look'}.</span>{' '}
                  <small>{t.detail}</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {r.features.length > 0 && (
        <div>
          <div class="row between">
            <h4>Feature by feature</h4>
            {todo.length > 0 && todo.length < r.features.length && (
              <label class="check">
                <input
                  type="checkbox"
                  checked={only === 'todo'}
                  onChange={() => setOnly(only === 'todo' ? 'all' : 'todo')}
                />
                Only what needs a person
              </label>
            )}
          </div>
          <div class="scroll">
            <table class="data report">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Feature</th>
                  <th>What the app does</th>
                </tr>
              </thead>
              <tbody>{shown.map(row)}</tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/** A made-up character of the class, at any level. */
export function TestDrive({ content, classId, subclass }: { content: Content; classId: string; subclass?: string }) {
  const cls = content.classes[classId];
  const subs = Object.values(content.subclasses).filter((s) => s.classId === classId);
  const [level, setLevel] = useState(5);
  const [sub, setSub] = useState(subclass ?? subs[0]?.id ?? '');
  const t = useMemo(() => {
    try {
      return testDrive(content, classId, level, cls && level >= cls.subclassLevel ? sub || undefined : undefined);
    } catch (e) {
      return errorText(e);
    }
  }, [content, classId, level, sub]);
  if (!cls) return null;
  if (typeof t === 'string') return <Note bad>{t}</Note>;
  const { c, sheet } = t;
  const picked = sheet.allSlots.filter((s) => s.group === 'class' && s.choice.kind === 'option' && s.chosen.length);
  return (
    <div class="stack tight">
      <p class="soft">A made-up character with the first allowed pick for every choice. Nothing is saved.</p>
      <div class="row">
        <Field label={`Level ${level}`}>
          <input type="range" min={1} max={20} value={level} onInput={(e) => setLevel(Number(e.currentTarget.value))} />
        </Field>
        {subs.length > 0 && (
          <Field label="Subclass">
            <select value={sub} disabled={!!subclass} onChange={(e) => setSub(e.currentTarget.value)}>
              {subs.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        )}
      </div>
      <p class="facts">
        <span>
          HP <b>{sheet.hp.value}</b>
        </span>
        <span>
          AC <b>{sheet.ac.value}</b>
        </span>
        <span>
          Saves <b>{cls.saves.map((a) => `${ABILITY_NAMES[a]} ${signed(sheet.saves[a].value)}`).join(', ')}</b>
        </span>
        <span>
          Attacks <b>{sheet.attacksPerAction}</b>
        </span>
        {sheet.values.map((v) => (
          <span key={v.name}>
            {v.name} <b>{v.value}</b>
          </span>
        ))}
        {sheet.casters.map((k) => (
          <span key={k.id}>
            Spell save DC <b>{k.dc.value}</b>
          </span>
        ))}
      </p>
      <div class="scroll">
        <table class="data">
          <thead>
            <tr>
              <th>On the Play page</th>
              <th>Takes</th>
              <th>Uses</th>
              <th>Rolls</th>
            </tr>
          </thead>
          <tbody>
            {playActions(c, sheet).map((a) => (
              <tr key={a.key}>
                <th scope="row">{a.name}</th>
                <td>{TIME_NAMES[a.time]}</td>
                <td>{a.uses ? (a.uses.max >= 99 ? 'Unlimited' : `${a.uses.max} of ${a.uses.name}`) : '–'}</td>
                <td>
                  {[
                    a.roll && `${a.roll}${a.damageType ? ` ${a.damageType}` : ''}`,
                    a.save && `${ABILITY_NAMES[a.save]} save${a.dc ? ` DC ${a.dc}` : ''}`,
                  ]
                    .filter(Boolean)
                    .join(', ') || '–'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {picked.length > 0 && (
        <p>
          <b>Picked:</b>{' '}
          {picked
            .map(
              (s) =>
                `${s.choice.label} (${s.chosen.map((x) => [...(s.choice.options ?? []), ...(typeof s.choice.from === 'string' ? (content.optionSets[s.choice.from]?.options ?? []) : [])].find((o) => o.id === x)?.name ?? x).join(', ')})`,
            )
            .join('; ')}
        </p>
      )}
      <p>
        <b>Features:</b>{' '}
        {sheet.features
          .filter((f) => f.group === 'class' && (f.feature as Feature).level)
          .map((f) => f.feature.name)
          .join(', ')}
      </p>
      {t.stuck.length > 0 && <Note bad>{t.stuck.join('; ')}</Note>}
    </div>
  );
}
