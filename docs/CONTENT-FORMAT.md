# Loreforge file formats

Both formats are plain JSON. The exact definitions are in [shared/types.ts](../shared/types.ts), and [shared/schema.ts](../shared/schema.ts) checks every file that comes in.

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

Packs whose id starts with `homebrew-` hold what a DM edited in the app. They're always read last, and an option set in one replaces the whole list instead of adding to it.

### What a feature can do

`text` is what the player reads. The rest is what the app calculates:

| Part | For |
| --- | --- |
| `effects` | Changes that always apply, or apply while `when` is true |
| `choices` | Something the player picks: a skill, spell, feat, option… |
| `resources` | Limited uses, with `reset` of `short`, `long`, `event` (when the DM begins a new event) or `none` |
| `buffs` | Something switched on during play, such as Rage |
| `actions` | What appears on the Play page. If left out, it's worked out from the text |
| `note` | A short live value: `"{ceil(classLevel / 2)}d6"` |

### Items

Besides `effects`, `resources`, `buffs` and `actions`, items can have:

| Part | For |
| --- | --- |
| `weapon`, `armor` | Dice, damage type and properties; base AC, kind, Strength needed |
| `bonus` | Magic bonus: attack and damage for a weapon, AC for armor and shields |
| `base` | Ordinary items it can be made from, for "any sword". The player picks one, which sets its numbers and the training it needs |
| `attunement`, `attuneText` | Effects wait until it's attuned; who can attune, in words |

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

A class or subclass casts spells through `spellcasting`. Its `progression` is `full`, `half`, `half-up` (half, rounded up), `third`, `pact` or `third-pact` (pact magic at a third of the level); `or` gives another ability under a condition: `{ "when": "…", "ability": "wis" }`.

Targets for `bonus`: `ac`, `initiative`, `speed`, `hp`, `passive-perception`, `spell-attack`, `spell-dc`, `save`, `save.dex`, `check`, `skill.stealth`, `attack`, `attack.ranged`, `damage`, `damage.onehanded`.

### Formulas

Short text, worked out by a small safe reader. It can't run code.

- **Values:** `str` `dex` `con` `int` `wis` `cha` (modifiers), `strScore` and so on (scores), `prof`, `level`, `classLevel`, `speed`, `armor` (`'none'`, `'light'`, `'medium'`, `'heavy'`), `shield`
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
| `overrides` | Values set by hand, such as `{ "ac": 21 }` |
| `play` | Hit points, slots and uses spent, conditions, concentration, turn |

**Export** on the characters page saves this file, and **Import a character file** reads it back.

## Encounter

One file each in `data/encounters`, with `"format": "loreforge.encounter"`. It has `name`, `folder`, `edition`, `round`, `active` (whose turn it is) and `combatants`. A monster keeps its own copy of its stat block in `block`, with its `hp`, `max`, `temp`, `tags` and `used`. A character is only a reference (`character`), because its hit points and conditions live in the character's own file. `data/table.json` holds the table settings, the link for the table on a big screen, and the code and address for joining.

An encounter with a battle map has `map`:

- `cols`, `rows`, and `ground`, one letter per square, row by row: `.` floor, `g` grass, `d` difficult, `w` water, `x` hazard, `#` solid.
- `walls`: grid lines by name. `"4,2,v"` is the left side of square 4,2 and `"4,2,h"` its top, counted from 0 at the top left. Values: `wall`, `window`, `secret`, `door`, `open`, `locked`.
- `light` (`bright`, `dim`, `dark`) and `lamps`, with `bright` and `dim` in feet.
- `tokens`: where each combatant stands, by combatant id.
- `teams`: which group each combatant shares sight with. Characters not listed are in `party`; an empty text means on their own. `share` is what a group shares: `sight` (the usual), `place` or `none`.
- `brush`: the DM's fog for `all`, `t:<group>` or `c:<combatant id>`, one sign per square: `+` shown, `-` hidden, `.` automatic.
- `seen`: squares each combatant has explored, four to a character.
- `image`: the picture's id in `data/maps/`, and how the grid lies on it.
- `open`: players may see it without a fight. `roam` is then `free` or `locked`; in a fight `moves` counts instead.
- `start`: the starting point the DM saved, and `home`: the same, kept by itself when combat last started. Each has `at` (time), `tokens`, `walls`, `ground`, `lamps`, `light`, `teams`, `brush` and `seen` as they were. Both are optional, and older files have only `tokens` and `walls` in `home`.

`place: true` marks a map that stands on its own. A combatant with `out: true` is on the map but not in the fight.

`data/tournament.json` holds the tournament: its `trials` with their votes, bets and results, the `rules`, and what was given by hand (`extra`). Totals aren't stored.

`data/stage.json` holds the table: what it shows (`mode`, `scene`, `mood`) and the prepared `scenes`.
