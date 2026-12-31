# How the code is laid out

One Node server, one browser app, and the rules both of them share. There is no database and no framework on the server; Node runs the TypeScript files directly.

```
shared/    the rules: no files, no network, no browser. Used by the server, the browser and the tests
server/    keeps the files, checks who may see and do what, tells open pages that something changed
web/       the interface (Preact, built by Vite into dist/)
content/   the built-in rules content, made from sources/ by scripts/build-content.ts
helper/    the program a visitor can run on their own computer for AI imports
scripts/   content building, exports, imports, and package/ for the downloads
tests/     everything `npm test` runs
data/      what people created, when started from source. Never in git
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
| `items.ts`, `worn.ts` | One thing somebody owns, with everything put into it; which hand or part of the body it is on |
| `making.ts`, `known.ts`, `craft.ts` | What a class can make, such as infusions: finding it, the ones known by name, and making, limiting, handing over and ending it |
| `rest.ts` | What a rest brought back, and what a character may change after it |
| `summon.ts` | Creatures that spells bring: which may come, how many, and their numbers for this caster and slot |
| `supplies.ts`, `stock.ts` | Shops, free supplies and money; the ready-made sets of ordinary items |
| `ready.ts` | The spells someone can cast right now |
| `assist/` | Help for casual players: `favorites.ts` which options are good and what they do in plain words, `suggest.ts` what to pick and filling it in, `quick.ts` what matters most right now, and a player's favorites, `remind.ts` when to say something |
| `conditions.ts` | Every condition: its group, text, effects on a sheet, and the spells that leave it |
| `progression.ts`, `terms.ts` | A class's table by level; what conditions and words such as Heavy or Finesse mean |
| `sources.ts`, `quality.ts` | Which book and pack an entry is from; what looks missing in its text |
| `picked.ts` | Spells once they are picked: how many count, which don't fit the rules, what the DM allows |
| `connect.ts` | What follows when the library changes: renamed and removed entries, characters, creatures, references in other packs |
| `sheetfile/` | A character from another sheet: `fields.ts` reads form fields and `text.ts` the words on a page into what `found.ts` describes; `names.ts` finds it in the library, `make.ts` makes the character, `compare.ts` says what differs |
| `merge.ts` | Two people changed one character at once |
| `fight/` | `encounter.ts` what a fight is, `act.ts` every action in it, `view.ts` what players see |
| `map/` | `grid.ts` the map itself, `sight.ts` who sees what, `aim.ts` how far a spell goes and what it covers, `moving.ts` steps and distances, `change.ts` every map action, `layers.ts` areas, falling floor and objects, `rooms.ts` rooms that slide and turn, `view.ts` a player's map, `kept.ts` the starting point |
| `monsters.ts` | Reading stat blocks, and how hard a fight is |
| `tourney.ts`, `posts.ts`, `stage.ts` | The tournament, table tools and the table |
| `sample.ts` | The sample campaign |
| `kits.ts` | Parts lists, and the creature made from one |
| `game.ts` | Game files: what is in one, choosing from it, and what an update would do |
| `markdown.ts` | Reading and searching the handbook's documents |
| `import/` | `blocks.ts` turns any text into headings, paragraphs and tables; `recognise.ts` finds entries; `mechanics.ts` and `effects.ts` find rules; one file each for Kammerer, Open5e, items, monsters and AI |

## server/

`index.ts` starts it from source and `desktop.ts` as a download (through `launch.ts`); both use `start.ts`, which finds a port and never lets two servers write to one folder. `app.ts` answers requests and `routes/` has one file per subject. `assets.ts` reads the app's own files, from the folder or from inside the program. `about.ts` knows the version and the latest errors, `net.ts` the addresses phones can use. `hub.ts` holds every campaign and decides who may do what in which; `campaign.ts` puts together the parts of one. `shelf.ts` keeps what campaigns share, the characters and the library, and `store.ts` is one campaign's view of it plus its encounters; every write goes to a temporary file first. `upgrade.ts` brings a data folder from an earlier version up to date, after copying it. `table.ts` runs the game and the live updates. `summons.ts` follows what characters summoned into the fight and out of it again. `posts.ts`, `stage.ts`, `tourney.ts`, `kits.ts` and `handbook.ts` keep the matching files in `data/`. `game.ts` makes and adds game files, using a few methods the others have for it; `games.ts` remembers what each one brought, so that a newer version can replace it as a whole and be undone. Every change to the library runs through its `change`, and `connected.ts` then lets characters, prepared fights and other packs follow. `pdf.ts` and `docx.ts` get the form fields and words out of a PDF or Word file, for `routes/sheets.ts`. `pictures.ts` cuts map pictures into squares, so that a player's device never holds more than its player has seen.

## web/

`main.tsx` picks the page. `pages/` has one file or folder per page: `play/` and `items/` are parts of the sheet, `fight/`, `dmmap/` and `dmtourney/` are the DM's, `library/` has the lists, entries and sources, `games.tsx` updates whole games, and `creature.tsx` is what a player sees of a creature they run. `mapaim.tsx` has the ranges and other ways to move on a player's map, `fold.tsx` panels that fold, and `play/star.tsx` the favorites' star. `quick.tsx` is the short sheet; it and `play/` share `play/doing.tsx`, which carries out attacks, casting and rests. `check.tsx` says which picks to look at again. `sheetfile.tsx` imports characters, and shows on the review what differs from their sheet. `menu.tsx` has the menus. `tour.tsx` shows people around, `pages/guide.tsx` shows the guide, and `about.tsx` the version. `help.tsx` knows which help someone wants, `suggest.tsx` has the buttons that fill in choices, and `remind.tsx` the reminder cards. `character.ts` loads a character and keeps it up to date. `rules.tsx` keeps the rules someone doesn't use out of sight. `gear.tsx` and `classtable.tsx` show items and class tables. `board.tsx` draws a map and never moves anyone by itself. `ui.tsx` and `tips.tsx` are the shared pieces. `styles/` is loaded in the order given in `main.tsx`.

## To change something

| To | Go to |
| --- | --- |
| Correct built-in rules | `scripts/mechanics.ts`, or `scripts/summons.ts` for what a spell summons, then `npm run content` |
| Complete a built-in text | `sources/texts/` for whole texts, `scripts/repairs.ts` for small corrections, then `npm run content` |
| Add a kind of effect | `types.ts`, `schema.ts`, `engine.ts`, the form in `web/editor/rules.tsx`, and [CONTENT-FORMAT](CONTENT-FORMAT.md) |
| Add an action in a fight | `shared/fight/act.ts` and `schema.ts`. For the map: `shared/map/change.ts`; to let players use it, `PLAYER_OPS` there |
| Show players something new | `shared/fight/view.ts` or `shared/map/view.ts`, with a test that what is hidden stays hidden |
| Read another kind of character sheet | The names of its form fields in `shared/sheetfile/fields.ts`, or its labels in `shared/sheetfile/text.ts`, with a sheet like it in `tests/sheets.ts` |
| Improve a suggestion or its wording | `shared/assist/favorites.ts`; for the Quick view, `shared/assist/quick.ts` |
| Add a reminder | `shared/assist/remind.ts`, with a test that it stays quiet otherwise |
| Add a page | `web/pages/`, then `web/main.tsx`, and its tour in `web/tour.tsx` |
| Release a version | `package.json`, `CHANGELOG.md`, then a tag |

## Tests

| File | Checks |
| --- | --- |
| `engine`, `combat`, `content`, `spells`, `item-actions`, `small-parts` | The rules, both editions, every class at every level |
| `picks` | How many spells of which level and school each class may pick, and what is said about picks that don't fit |
| `assist` | The order of choices; suggestions that finish every class; the quick view, favorites and reminders in each situation |
| `worn`, `craft` | Where gear is and what it does there; infusions, replicated items, companions and elixirs |
| `strikes` | What adds to an attack reaches every weapon, also claws, fists and gauntlets |
| `rest` | What a rest reports, what may be changed after which rest, and choices that take effect |
| `summon` | Creatures from spells, their numbers, and their way from the sheet into a fight and out |
| `supplies` | Ready-made stock, shops, limits, taking back, chests on the map: money and items add up |
| `import`, `books`, `monsters`, `export` | Reading and writing content |
| `complete` | No built-in text lacks a table, an ending or a description; how entries are judged and sorted by source |
| `encounter`, `fight-actions`, `map`, `stealth`, `noticed`, `conditions`, `hands-on`, `areas`, `rooms`, `kits`, `creatures`, `contest`, `tourney` | Fights, maps and tournaments |
| `moves`, `aim` | Jumping, flying, teleporting and passing through; ranges and areas read from spells, and the squares they cover |
| `playing` | A DM who plays too, what players may know of each other, areas players put on the map, resets |
| `random-play` | Thousands of random actions: nothing breaks, and hidden monsters stay hidden |
| `server`, `map-server`, `explore`, `posts`, `offers`, `tourney-steps`, `handbook`, `game`, `games`, `connect`, `safety`, `stand-in` | A real server with several people at once, permissions, damaged files |
| `sample`, `start`, `package` | The sample campaign works in both editions; starting up, ports and versions; the archives of the downloads |
| `joining` | New players and their characters reach the DM's list, whichever way they came in |
| `campaigns` | What campaigns share and what stays apart, roles, the character list, and folders from before campaigns |
| `sheets` | Characters of every class written onto the sheets people use elsewhere come back the same; what doesn't fit is said; files that can't be read say why |
| `docs`, `qr` | That these documents match the code; QR codes |

`tests/table.ts` sets up a fight without a server, `tests/sheets.ts` writes characters onto other sheets, and `tests/app.ts` a real server with an empty data folder.
