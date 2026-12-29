# How the code is laid out

One Node server, one browser app, and the rules both of them share. There is no database and no framework on the server; Node runs the TypeScript files directly.

```
shared/    the rules: no files, no network, no browser. Used by the server, the browser and the tests
server/    keeps the files, checks who may see and do what, tells open pages that something changed
web/       the interface (Preact, built by Vite into dist/)
content/   the built-in rules content, made from sources/ by scripts/build-content.ts
helper/    the program a visitor can run on their own computer for AI imports
scripts/   content building, exports, imports and copying to the Pi
tests/     everything `npm test` runs
data/      what people created. Never in git
```

## Three ideas behind it

1. **Store decisions, work out the rest.** A character file holds choices, never totals. `compute(character, content)` makes the sheet, and `ledger(tournament)` makes the standings. A corrected rule or result corrects everything.
2. **Every change is a small action.** A fight changes only through `act(encounter, action, world)`, which returns the new state and touches nothing else. That is what makes undo, saving and testing simple.
3. **The server decides what each person may see.** Pages get a view made for them; what is hidden isn't in it. The news a page receives is only "this changed", and it then asks again.

## shared/

| File | Holds |
| --- | --- |
| `types.ts`, `schema.ts` | The file formats, and the check that everything from outside goes through |
| `engine.ts`, `formula.ts` | From a character to a sheet; the small formula language |
| `combat.ts`, `actions.ts`, `gear.ts`, `spells.ts` | Play on the sheet: damage, rests, casting; what a character can do; starting equipment, getting an item, and what one would be for someone; which spells may be picked |
| `ready.ts` | The spells someone can cast right now |
| `assist/` | Help for casual players: `favorites.ts` which options are good and what they do in plain words, `suggest.ts` what to pick and filling it in, `quick.ts` what matters most right now, `remind.ts` when to say something |
| `progression.ts`, `terms.ts` | A class's table by level; what conditions and words such as Heavy or Finesse mean |
| `sources.ts`, `quality.ts` | Which book and pack an entry is from; what looks missing in its text |
| `picked.ts` | Spells once they are picked: how many count, which don't fit the rules, what the DM allows |
| `connect.ts` | What follows when the library changes: renamed and removed entries, characters, creatures, references in other packs |
| `merge.ts` | Two people changed one character at once |
| `fight/` | `encounter.ts` what a fight is, `act.ts` every action in it, `view.ts` what players see |
| `map/` | `grid.ts` the map itself, `sight.ts` who sees what, `moving.ts` steps and distances, `change.ts` every map action, `layers.ts` areas, falling floor and objects, `rooms.ts` rooms that slide and turn, `view.ts` a player's map, `kept.ts` the starting point |
| `monsters.ts` | Reading stat blocks, and how hard a fight is |
| `tourney.ts`, `posts.ts`, `stage.ts` | The tournament, table tools and the table |
| `kits.ts` | Parts lists, and the creature made from one |
| `game.ts` | Game files: what is in one, choosing from it, and what an update would do |
| `markdown.ts` | Reading and searching the handbook's documents |
| `import/` | `blocks.ts` turns any text into headings, paragraphs and tables; `recognise.ts` finds entries; `mechanics.ts` and `effects.ts` find rules; one file each for Kammerer, Open5e, items, monsters and AI |

## server/

`index.ts` answers requests and `routes/` has one file per subject. `store.ts` keeps characters, packs and encounters; every write goes to a temporary file first. `table.ts` runs the game and the live updates. `posts.ts`, `stage.ts`, `tourney.ts`, `kits.ts` and `handbook.ts` keep the matching files in `data/`. `game.ts` makes and adds game files, using a few methods the others have for it; `games.ts` remembers what each one brought, so that a newer version can replace it as a whole and be undone. Every change to the library runs through its `change`, and `connected.ts` then lets characters, prepared fights and other packs follow. `pictures.ts` cuts map pictures into squares, so that a player's device never holds more than its player has seen.

## web/

`main.tsx` picks the page. `pages/` has one file or folder per page: `play/` and `items.tsx` are parts of the sheet, `fight/`, `dmmap/` and `dmtourney/` are the DM's, `library/` has the lists, entries and sources, `games.tsx` updates whole games, and `creature.tsx` is what a player sees of a creature they run. `quick.tsx` is the short sheet; it and `play/` share `play/doing.tsx`, which carries out attacks, casting and rests. `check.tsx` says which picks to look at again. `help.tsx` knows which help someone wants, `suggest.tsx` has the buttons that fill in choices, and `remind.tsx` the reminder cards. `character.ts` loads a character and keeps it up to date. `rules.tsx` keeps the rules someone doesn't use out of sight. `gear.tsx` and `classtable.tsx` show items and class tables. `board.tsx` draws a map and never moves anyone by itself. `ui.tsx` and `tips.tsx` are the shared pieces. `styles/` is loaded in the order given in `main.tsx`.

## To change something

| To | Go to |
| --- | --- |
| Correct built-in rules | `scripts/mechanics.ts`, then `npm run content` |
| Complete a built-in text | `sources/texts/` for whole texts, `scripts/repairs.ts` for small corrections, then `npm run content` |
| Add a kind of effect | `types.ts`, `schema.ts`, `engine.ts`, the form in `web/editor/rules.tsx`, and [CONTENT-FORMAT](CONTENT-FORMAT.md) |
| Add an action in a fight | `shared/fight/act.ts` and `schema.ts`. For the map: `shared/map/change.ts`; to let players use it, `PLAYER_OPS` there |
| Show players something new | `shared/fight/view.ts` or `shared/map/view.ts`, with a test that what is hidden stays hidden |
| Improve a suggestion or its wording | `shared/assist/favorites.ts` |
| Add a reminder | `shared/assist/remind.ts`, with a test that it stays quiet otherwise |
| Add a page | `web/pages/`, then `web/main.tsx` |

## Tests

| File | Checks |
| --- | --- |
| `engine`, `combat`, `content`, `spells`, `item-actions`, `small-parts` | The rules, both editions, every class at every level |
| `picks` | How many spells of which level and school each class may pick, and what is said about picks that don't fit |
| `assist` | The order of choices; suggestions that finish every class; the quick view and reminders in each situation |
| `import`, `books`, `monsters`, `export` | Reading and writing content |
| `complete` | No built-in text lacks a table, an ending or a description; how entries are judged and sorted by source |
| `encounter`, `fight-actions`, `map`, `stealth`, `noticed`, `hands-on`, `areas`, `rooms`, `kits`, `creatures`, `contest`, `tourney` | Fights, maps and tournaments |
| `random-play` | Thousands of random actions: nothing breaks, and hidden monsters stay hidden |
| `server`, `map-server`, `explore`, `posts`, `offers`, `tourney-steps`, `handbook`, `game`, `games`, `connect`, `safety`, `stand-in` | A real server with several people at once, permissions, damaged files |
| `docs`, `qr` | That these documents match the code; QR codes |

`tests/table.ts` sets up a fight without a server, and `tests/app.ts` a real server with an empty data folder.
