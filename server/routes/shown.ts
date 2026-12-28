/** The table: one and the same for everyone who looks at it, on a big screen or on their own. */
import { type App, type Call, lost } from './call.ts';

export async function shown(c: Call, app: App, sub?: string, subId?: string): Promise<void> {
  const { m, res, ok, bytes, picture, json } = c;
  const { table, stage, posts, tourney } = app;
  if (m === 'GET' && sub === 'handout') return picture(await posts.picture(subId ?? '', null));
  if (m === 'GET' && sub === 'scene') return picture(await stage.picture(subId ?? '', null));
  if (m === 'GET')
    return sub === 'live'
      ? table.listen(res, null)
      : ok(
          sub === 'map'
            ? table.map()
            : sub === 'pic'
              ? { image: table.picture(subId ?? '') }
              : sub === 'posts'
                ? posts.view()
                : sub === 'stage'
                  ? stage.view()
                  : sub === 'tourney'
                    ? tourney.view()
                    : table.view(),
        );
  if (m === 'POST' && sub === 'squares') return bytes(await table.squares(await json()));
  throw lost();
}
