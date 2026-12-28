/** Who shares sight with whom. */
import type { Combatant, Encounter } from '../../../shared/fight/index.ts';
import { type BattleMap, type MapOp, type Share, shareOf, teamOf, TEAMS } from '../../../shared/map/index.ts';
import type { Do } from '../fight/parts.tsx';
import { Segmented } from '../../ui.tsx';

export function AlliancePanel({
  e,
  m,
  op,
  act,
  name,
  people_,
  rest,
}: {
  e: Encounter;
  m: BattleMap;
  op: (o: MapOp) => Promise<boolean>;
  act: Do;
  name: (c: Combatant) => string;
  people_: Combatant[];
  rest: Combatant[];
}) {
  return (
    <>
      <label class="check set_">
        <input type="checkbox" checked={!!e.ffa} onChange={() => void act({ do: 'ffa', on: !e.ffa })} />
        <span>
          <b>Free-for-all</b>
          <small class="block">
            Every character for themselves: rivals block each other’s way and see each other’s health only in words. You
            can still put some in a group.
          </small>
        </span>
      </label>
      <div>
        <b>Allies share</b>
        <Segmented
          label="Allies share"
          value={shareOf(m)}
          onSet={(share: Share) => void op({ m: 'set', put: { share } })}
          options={[
            {
              id: 'sight',
              name: 'Sight',
              tip: 'Everything any of them sees or has explored, and where they all are',
            },
            { id: 'place', name: 'Position only', tip: 'Where they all are, but not what the others see' },
            { id: 'none', name: 'Nothing', tip: 'Each sees only for themselves' },
          ]}
        />
      </div>
      <p>
        {
          {
            sight: 'People in the same group see everything each other sees, and always know where the others are.',
            place: 'People in the same group always know where the others are, but not what they see.',
            none: 'Groups share nothing right now. They only matter for painting fog.',
          }[shareOf(m)]
        }{' '}
        Changes reach players at once.
      </p>
      <div class="row">
        <button
          data-tip="Puts every character in one group"
          onClick={() => void op({ m: 'team', ids: people_.map((c) => c.id), to: 'party' })}
        >
          All in the party
        </button>
        <button
          data-tip="Each character sees only for themselves"
          onClick={() => void op({ m: 'team', ids: people_.map((c) => c.id), to: '' })}
        >
          Everyone on their own
        </button>
      </div>
      {[
        ['Characters', people_],
        ['Monsters and others', rest],
      ].map(
        ([t, l]) =>
          (l as Combatant[]).length > 0 && (
            <section key={t as string}>
              <h3>{t as string}</h3>
              {(l as Combatant[]).map((c) => (
                <label class="line" key={c.id}>
                  <span class="grow">
                    <b>{name(c)}</b>
                  </span>
                  <select
                    value={teamOf(m, c)}
                    onChange={(x) => void op({ m: 'team', ids: [c.id], to: x.currentTarget.value })}
                  >
                    <option value="">On their own</option>
                    {TEAMS.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </section>
          ),
      )}
    </>
  );
}
