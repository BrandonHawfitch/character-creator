# Loreforge file formats

All of them are plain JSON. The exact definitions are in [shared/types.ts](../shared/types.ts), and [shared/schema.ts](../shared/schema.ts) checks every file that comes in.

## Content pack

One pack belongs to one edition. Every list is optional.

```json
{
  "format": "loreforge.pack",
  "version": 1,
  "id": "my-homebrew",
  "name": "My homebrew",
  "edition": "2014",
  "subclasses": [
    {
      "id": "ember-knight",
      "name": "Ember Knight",
      "classId": "fighter",
      "features": [
        {
          "id": "ember-knight-kindled-guard",
          "name": "Kindled Guard",
          "level": 3,
          "text": "While you wear no armor, your AC is 13 + your Constitution modifier.",
          "effects": [
            { "type": "ac", "formula": "13 + con", "shield": true, "when": "armor == 'none'" },
            { "type": "defense", "kind": "resistance", "value": "fire" }
          ],
          "resources": [
            { "id": "flare", "name": "Flare", "max": "prof", "reset": "long" }
          ]
        }
      ]
    }
  ]
}
```

Lists: `classes`, `subclasses`, `species`, `subspecies`, `backgrounds`, `feats`, `spells`, `items`, `optionSets`, `buffs`, `monsters`.

Entries refer to each other by `id`, a lower-case name with hyphens. When two packs have the same id in the same list, the later pack's entry is used. Option sets with the same id are combined.

A pack with `synced` (a date) is a whole book kept in step with Open5e. Entries can't be added to it; edits go in the homebrew pack.

A file with the `id` of a pack that is there is a newer version of it and takes its place. Keep the `id` of an entry too, where you can. An entry that has another one is still recognized by its name, and so are options and choices. Where several packs have the same entry, the one added last is used.

Packs whose id starts with `homebrew-` hold what a DM edited in the app. They're always read last, and an option set in one replaces the whole list instead of adding to it.

### What a feature can do

`text` is what the player reads. The rest is what the app calculates:

| Part | For |
| --- | --- |
| `effects` | Changes that always apply, or apply while `when` is true |
| `choices` | Something the player picks: a skill, spell, feat, option… |
| `rest` in a choice | `short` or `long`: may be chosen again after such a rest. If left out, it's worked out from the feature's text |
| `resources` | Limited uses, with `reset` of `short`, `long`, `event` (when the DM begins a new event) or `none` |
| `buffs` | Something switched on during play, such as Rage |
| `actions` | What appears on the Play page. If left out, it's worked out from the text |
| `note` | A short live value: `"{ceil(classLevel / 2)}d6"` |

A **resource** has `max` (a formula), and can have a `die`, `shortRegain` (what a short rest gives back when `reset` is `long`) and `regain` (the dice an item's charges regain each dawn). With `"adds": true`, its uses are added to a resource with the same id, such as one more superiority die.

An **action** has a `time`: `action`, `bonus`, `reaction`, `free` or `special`. It can spend `uses` of a resource (`cost` of them), `roll` dice whose `effect` is `damage`, `heal` or `temp`, ask for a `save` against a `dc`, switch on a `buff`, or cast a `spell`. `attack` is a bonus to hit, such as `spellAttack`; `condition` is one it puts on you, such as `Invisible`; `consume` uses up the item. A buff with `brief` ends by itself when your next turn starts.

A **choice** has a `count` and a `kind`:

| Kind | The player picks |
| --- | --- |
| `option` | From `options` written here, or an option set named in `from` |
| `skill`, `expertise`, `tool`, `language` | A proficiency. `from` can limit it, and `grant` can make it `expertise` |
| `ability`, `asi` | Abilities to raise by `amount`; or the usual increase or feat |
| `feat`, `subclass`, `mastery` | What it says |
| `spell` | Spells from the lists in `from`, of `spellLevel` or up to `maxSpellLevel`, and only of `schools` if given. `only` narrows it to `ritual`, `attack` or `action` (cast as an action); `orCantrip` allows a cantrip too; `book` takes it from the spellbook, `ready` if it is then always prepared, `marked` if it is only noted |

`given` lists picks already decided by whatever grants the choice, and `repeat` lets one ability be raised twice. Options can have a `prereq` (a formula) with `prereqText` for the player, and choices of their own.

### Classes, species and the rest

| Entry | Besides `features` |
| --- | --- |
| Class | `hitDie`, `saves`, `armor`, `weapons`, `tools`, `skills` (`count`, `from`), `subclassLevel`, `spellcasting`, `equipment`, `multiclass` |
| Subclass | `classId`, `spellcasting` |
| Species, subspecies | `size`, `speed`, `abilities`, `languages`. A subspecies also has `speciesId`, and can have `replacesAbilities` and `replaces` (ids of the species' features it doesn't have) |
| Background | `skills`, `tools`, `languages`, `feat`, `abilityOptions` (2024), `equipment` |
| Feat | An option: `text`, `prereq`, `choices` and any mechanics, without `features` |
| Spell | `level`, `school`, `classes`, `time`, `range`, `components`, `material`, `duration`, `concentration`, `ritual`, `higher`; for rolling: `attack`, `save`, `dice` by slot or character level, `damageType`, `heals`, `buff`; and `summons`, below |
| Option set | `options`, shared by every choice that names it |

### Spells that summon

A spell with a stat block in its `text` or `higher` summons that creature; nothing else is needed. Write it the way books do: the name, then a line such as `Medium construct`, `Armor Class: 13 + the level of the spell`, `Hit Points: 40 + 15 for each spell level above 4th`, `Speed: 30 ft.`, and so on. `your spell attack modifier to hit` and `your spell save DC` become the caster's numbers. Parts that belong to one kind say so, as in `Heated Body (Metal Only).`, and the player picks the kind.

For creatures from the library, `summons` has a list `from`. Each choice has `n` (how many) and either `of` (ids of monsters) or `types` with a highest `cr`; `up` adds more for higher slots. Next to the list, `stays` keeps the creature after the spell ends, `own` gives it its own initiative, `dm` lets the DM choose and play it, and `wild` turns it loose when concentration breaks.

### Items

Besides `effects`, `resources`, `buffs` and `actions`, items can have:

| Part | For |
| --- | --- |
| `weapon`, `armor` | Dice, damage type and properties; base AC, kind, Strength needed |
| `bonus` | Magic bonus: attack and damage for a weapon, AC for armor and shields |
| `base` | Ordinary items it can be made from, for "any sword". The player picks one, which sets its numbers and the training it needs |
| `attunement`, `attuneText` | Effects wait until it's attuned; who can attune, in words |
| `place` | Where it goes: `head`, `eyes`, `neck`, `back`, `armor`, `clothes`, `wrists`, `hands`, `finger`, `waist`, `feet`, `hand` (held) or `none`. Left out: worked out from its name |

### Monsters

Only DMs receive these.

| Field | Meaning |
|---|---|
| `size`, `type`, `alignment` | As printed |
| `ac`, `acNote`, `hp`, `hpDice`, `speed` | `hpDice` (`"3d6 + 3"`) is used for rolled hit points |
| `scores` | `{ "str": 8, "dex": 14, … }` |
| `saves`, `skills` | Totals, only where they differ from the plain modifier |
| `cr`, `xp`, `prof`, `initiative` | `cr` is a number (`0.25`). The rest follow from it and Dexterity when left out |
| `vulnerable`, `resist`, `immune`, `conditionImmune`, `senses`, `languages`, `gear` | Text |
| `traits`, `actions`, `bonus`, `reactions`, `legendary` | Lists of `{ "name", "text" }` |
| `legendaryCount` | Legendary actions each round |
| `image` | A small picture as a `data:` address |

Attacks, damage, save DCs and limits are read from the words: `+5 to hit`, `Hit: 7 (1d8 + 3)`, `DC 13 Dexterity saving throw`, `(Recharge 5-6)`, `(3/Day)`.

### Effects

| Type | Example |
| --- | --- |
| `bonus` | `{ "type": "bonus", "target": "initiative", "value": "prof" }` |
| `set` | `{ "type": "set", "target": "speed.fly", "value": "30" }` (used only if higher) |
| `ac` | `{ "type": "ac", "formula": "10 + dex + wis", "when": "armor == 'none' and not shield" }` |
| `ability` | `{ "type": "ability", "ability": "str", "value": 1 }` |
| `proficiency` | `{ "type": "proficiency", "kind": "skill", "value": "stealth" }` |
| `spell` | `{ "type": "spell", "spell": "fire-bolt", "ability": "int" }` |
| `spell-list` | `{ "type": "spell-list", "spells": ["thunderwave"], "lists": ["cleric"] }` (adds to what may be chosen; use either or both) |
| `sense` | `{ "type": "sense", "name": "Darkvision", "range": 60 }` |
| `defense` | `{ "type": "defense", "kind": "immunity", "value": "poison" }` |
| `advantage` | `{ "type": "advantage", "on": "save.dex", "note": "against traps" }` |
| `attacks` | `{ "type": "attacks", "count": "2" }` |
| `crit` | `{ "type": "crit", "range": 19 }` |
| `unarmed` | `{ "type": "unarmed", "die": "6", "dex": true }` |
| `weapon` | `{ "type": "weapon", "id": "bite", "name": "Bite", "die": "8", "damage": "piercing" }` (a weapon that is part of them; also `ability`, `ranged`, `range`, `properties`, `magic`, `spell`, `text`) |

A class or subclass casts spells through `spellcasting`. Its `progression` is `full`, `half`, `half-up` (half, rounded up), `third`, `pact` or `third-pact` (pact magic at a third of the level); `or` gives another ability under a condition: `{ "when": "…", "ability": "wis" }`. `limit` holds the class to certain schools, apart from some picks: `{ "schools": ["Enchantment", "Illusion"], "free": "step(classLevel, 3,1, 8,2, 14,3, 20,4)" }`. `always` lists cantrips it always knows, which are part of the number in `cantrips`.

Targets for `bonus`: `ac`, `initiative`, `speed`, `hp`, `passive-perception`, `attunement`, `spell-attack`, `spell-dc`, `save`, `save.dex`, `check`, `skill.stealth`, `attack`, `attack.ranged`, `damage`, `damage.weapon`, `damage.unarmed`, `damage.onehanded`.

### Formulas

Short text, worked out by a small safe reader. It can't run code.

- **Values:** `str` `dex` `con` `int` `wis` `cha` (modifiers), `strScore` and so on (scores), `prof`, `level`, `classLevel`, `speed`, `armor` (`'none'`, `'light'`, `'medium'`, `'heavy'`), `shield`, `weapons` (melee weapons in hand), `attuned` (magic items attuned to)
- **Operators:** `+ - * /`, `== != < <= > >=`, `and or not`, brackets
- **Functions:** `min`, `max`, `floor`, `ceil`, `if(test, a, b)`, `level('fighter')`, `has('feature-id')`, `active('buff-id')`
- **Tables:** `step(classLevel, 1,2, 3,3, 6,4)` is 2 from level 1, 3 from level 3 and 4 from level 6

## Character

A character file stores decisions, manual overrides and what changed at the table, kept apart. Calculated values are never stored, so a rules fix reaches every existing character.

| Field | Holds |
| --- | --- |
| `edition` | `2014` or `2024`; fixed when the character is created |
| `build` | Species, background, ability scores, class levels, and `choices` such as `{ "fighter/fighting-style": ["defense"] }` |
| `inventory`, `coins` | What they carry, and whether it's equipped or attuned |
| `spells` | Spells known and prepared, by class |
| `quick` | Their favorites: `pins` in order (`atk:`, `spell:`, `act:` or `std:` and an id), and `only` to see nothing else in the Quick view |
| `overrides` | Values set by hand, such as `{ "ac": 21 }` |
| `imported` | Only until someone is done checking a character read from another sheet: the sheet's numbers in `says`, `notes` about it, and its other words in `rest` |
| `play` | Hit points, slots and uses spent, conditions, concentration, turn |

**Export** on the characters page saves this file, and **Import** reads one or more of them back. **Import** also reads sheets made with something else: see the [guide](GUIDE.md#for-players).

## Encounter

One file each in `data/encounters`, with `"format": "loreforge.encounter"`. It has `name`, `folder`, `edition`, `round`, `active` (whose turn it is) and `combatants`. A monster keeps its own copy of its stat block in `block`, with its `hp`, `max`, `temp`, `tags` and `used`. A character is only a reference (`character`), because its hit points and conditions live in the character's own file. `data/table.json` holds the table settings, the link for the table on a big screen, and the code and address for joining.

An encounter with a battle map has `map`:

- `cols`, `rows`, and `ground`, one letter per square, row by row: `.` floor, `g` grass, `d` difficult, `w` water, `x` hazard, `#` solid.
- `walls`: grid lines by name. `"4,2,v"` is the left side of square 4,2 and `"4,2,h"` its top, counted from 0 at the top left. Values: `wall`, `window`, `secret`, `ajar` (a secret door that stands open), `door`, `open`, `locked`.
- `light` (`bright`, `dim`, `dark`) and `lamps`, with `bright` and `dim` in feet.
- `tokens`: where each combatant stands, by combatant id.
- `teams`: which group each combatant shares sight with. Characters not listed are in `party`; an empty text means on their own. `share` is what a group shares: `sight` (the usual), `place` or `none`.
- `brush`: the DM's fog for `all`, `t:<group>` or `c:<combatant id>`, one sign per square: `+` shown, `-` hidden, `.` automatic.
- `seen`: squares each combatant has explored, four to a character.
- `image`: the picture's id in `data/maps/`, and how the grid lies on it.
- `areas`: each with `name`, `color` and its squares in `at`. `smoke` blocks sight, `slow` makes it difficult terrain, `text` is what players read when they tap it, `hidden` hides it from players, and `gives` adds to a counter (`counter`, `alone`, `shared`) for whoever ends a turn there, or starts one there with `start`.
- `rooms`: rooms that slide and turn. `size` is squares to a side, `doors` has one text for each room from the top left with its doorways (`n`, `e`, `s`, `w`, in that order), and `still` lists the rooms that never move. The walls between rooms are made from `doors`. The app adds `before` (the walls that stood on those lines until the rooms were made), `from` (where each room began) and `turns` (its quarter turns); leave them out of a file you write yourself.
- `floor`: a falling floor of tiles `size` squares wide. `state` has one sign per tile: `.` standing, `!` warning, `o` fallen, `#` never falls. With `auto`, every round `random` tiles and every `ring` rounds the outer ring get a warning.
- `things`: objects with `name`, `color`, `x`, `y`, and `by` for whoever carries it. Optional: `lamp`, `worth`, `hidden`, `fixed`, `grab` (rivals can snatch it from whoever carries it) `heals` (dice regained by whoever uses it up), `text` (what players read when they tap it), `items` (what lies in it: `item`, `name`, `qty`, or `cp` for coins in copper) and `supply` (the id of the shop that stands there).
- `ceiling`: the greatest height in feet. A token's own is its `height`. `strict`: only the DM teleports anyone or lets them through walls.
- `diagonals` (`simple` or `alternate`), `memory` (explored squares stay visible) and `order` (when true, the turn order leaves out creatures a player can't see).
- `open`: players may see it without a fight. `roam` is then `free` or `locked`; in a fight `moves` (`turns`, `free` or `locked`) counts instead, and `off` hides the map from players altogether.
- `heard`: squares where someone invisible was noticed, `who` it is, and `by` whom. A token's `tried` says it has tried to snatch something this turn.
- `start`: the starting point the DM saved, and `home`: the same, kept by itself when combat last started. Each has `at` (time), `tokens`, `walls`, `ground`, `lamps`, `light`, `teams`, `brush` and `seen` as they were. Both are optional, and older files have only `tokens` and `walls` in `home`.

`place: true` marks a map that stands on its own, and `ffa: true` a free-for-all. `tallies` are the counters; a combatant's own are in its `counts`, `ko` is the place of someone who is out, and `won` means they finished instead of being knocked out. `limit` is the seconds for a player's turn, if this fight has its own. `audience` is what those who are out may choose: its `favors`, each with `name`, `text`, `on` (`who`, `square` or `none`) and optionally a condition in `tag` or an object in `thing`. A combatant's `players` are the profiles that run a creature. A combatant with `out: true` is on the map but not in the fight, and one with `reserve: true` begins every fight out of it.

`data/handbook.json` holds the handbook's documents, with `to` for who may read each: `all`, or a list of profiles. Their pictures are in `data/handbook/`.

`data/tournament.json` holds the tournament: its `trials` with their votes, bets and results, the `rules`, and what was given by hand (`extra`). Totals aren't stored.

## Game file

A file with `"format": "loreforge.game"`, for **Workshop > Game files** or **Import**: any mix of what a game needs. Every field but the first four is optional.

| Field | Holds |
| --- | --- |
| `version`, `name`, `made` | `1`, a name, and when it was made |
| `packs`, `characters`, `encounters`, `kits` | Whole files of those formats, as described on this page |
| `people` | Names for the `ownerId`s of the characters, to find the same players elsewhere |
| `docs`, `pictures` | Handbook documents (`title`, `text`, and `file`, the name it came from), and the pictures they show, by file name |
| `tourney` | A tournament's `name`, `rules` and `trials`, without votes or results |
| `supplies` | Shops and free supplies: `kind`, `wares` with `item`, `name`, `qty`, `price` in copper and `each`, and their settings. They arrive closed |
| `scenes`, `kept` | Scenes for the table, and what was kept for later with the table tools |
| `settings` | `table`: the table settings. `tools`: which table tools are on |
| `retired` | What earlier versions had and this one takes away: a list of `part`, `id` and `name`. Only needed for what was added before the app kept track itself |

Pictures are base64 text. An encounter has its map's in `picture`: `squares`, the picture cut up as in `data/maps/`, and `source`, the whole one. A scene or a kept message has its own in `picture`. Everything is checked as if it came in by itself, before anything is saved. Files with the same `name` are versions of one game: a newer one replaces an older one as a whole.

## Parts list

A file with `"format": "loreforge.kit"`, for **Add > From parts** in a fight.

| Field | Holds |
| --- | --- |
| `version` | `1` |
| `name` | What is being built, such as `Golem` |
| `base` | `hp`, `ac` and `speed` before any part, and an optional `text` |
| `best`, `plain`, `poor` | What the qualities are called. Without `poor` there are only two |
| `poorText` | What a poor part does |
| `about` | How players choose and roll; sent with the handout |
| `parts` | Each with `name`, an optional `check`, and `options` |

An option has a `name`, a `text`, and in `best` what the best quality adds. `set` changes `hp`, `ac`, `speed` or `size` (`Medium`, `Large`, `Huge`), and its `damage` is added to every hit. `powers` holds lines for the stat block, in lists named `traits`, `actions`, `bonus` and `reactions`; players can roll and tick these off. `bestPowers` takes their place at the best quality. In such a line, `{+4}` becomes 4 plus the `damage` of all the parts: `Hit: 2d8{+4} force damage`. The lists you import are kept in `data/kits.json`.

`data/stage.json` holds the table: what it shows (`mode`, `scene`, `mood`) and the prepared `scenes`.

`data/posts.json` holds what was sent with the table tools, with every answer.
