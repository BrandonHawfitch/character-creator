# Loreforge: requirements

What Loreforge does and why. When the code and this document disagree, one of them has a bug.

## 1. Purpose

A web app that one person in a D&D group starts on a computer at home, and everyone uses from their own device to create, level up and play fifth edition characters. It keeps what works in Walter Kammerer's *Fifth Edition Character Sheet* (a simple interface, and a walkthrough that offers you options at each level) and adds what that app lacks: live combat and spell tracking, importing from outside sources, and a better-looking, clearer interface.

**Who it is for**

| Person | Needs |
| --- | --- |
| New player | To be led through creation without knowing the rules, and to see why each number is what it is |
| Experienced player | Fast level-ups, multiclassing, homebrew, overrides |
| DM | To see every character, and to run fights, maps, the table and whole tournaments from one place |

## 2. Decisions

| # | Question | Decision |
| --- | --- | --- |
| D1 | Content format | Our own schema. Kammerer JSON is **converted** on import; there is no export back to it |
| D2 | Editions | 2014 and 2024, kept fully separate. Edition is chosen first, fixed for the character's life, and always visible. Conversion may come later |
| D3 | Users | Player profiles with an optional PIN, on the home network. Players see their own characters; a campaign's DMs see all of its characters |
| D4 | Rules strictness | Legal options by default. Any calculated value can be overridden, and overrides are always marked |
| D5 | Importing | Rule-based parsing first, always followed by a review screen |
| D6 | AI importing | Optional second route. The model runs on the **visitor's own computer**, never on the server. The user picks and downloads a model from the app |
| D7 | Devices | Phones and laptops equally |
| D8 | Look | Modern, high contrast, with fantasy accents; light and dark |
| D9 | Host | Any Windows, macOS or Linux computer; small enough for a Raspberry Pi 4 |
| D10 | Who changes content | Only people who are a DM in some campaign. Creating, importing, editing and deleting content live in the Workshop; players read the library |
| D11 | Editing built-in or imported content | Edits are kept in a separate “Homebrew” pack that takes priority, so the original can always be restored |
| D12 | DM screen | Modelled on Improved Initiative, which it replaces: prepared encounters, initiative, stat blocks, timed conditions, player view |
| D13 | Characters in a fight | Live, both ways. A character has one set of hit points and conditions, whoever changes them |
| D14 | Players in a fight | They see the turn order, set their own initiative, end their own turn, and suggest damage or conditions, which the DM accepts, halves or rejects |
| D15 | What players see of monsters | Health in words by default. Hidden monsters, stat blocks and DM notes never leave the server for a player |
| D16 | Fog of war | Automatic sight, plus the DM's brush, which always wins |
| D17 | Alliances | Allies share all sight, including squares painted for one of them. The DM can limit this to position, or to nothing. After a break, each sees only through their own character |
| D18 | Moving on the map | With an on-screen arrow pad: freely while exploring, by turns in a fight. The DM can move anyone |
| D19 | Maps and fights | Separate. The DM can show a map without a fight, and starting combat switches it to turns by itself |
| D20 | The table | One shared view, controlled by the DM, the same on a big screen and on every player's Table page. Players look up their own turn order, party and map beside it |
| D21 | Help for casual players | Three kinds, each on or off per profile: suggested choices, a quick view and reminders. Asked when a profile is made. They advise and never act by themselves; without them nothing changes |
| D22 | Campaigns | One copy holds several, open side by side. Each has its own people, characters, encounters, maps, table, messages, tournament and handbook. Someone can be DM in one and player in another |
| D23 | What campaigns share | The library. A campaign can leave out packs it doesn't use. Copying content per campaign would mean correcting everything several times |
| D24 | Who looks after a copy | The host: whoever made the first profile, and anyone they name. A host manages profiles and campaigns |
| D25 | Distribution | One download that runs without installing anything, plus the source and a container image |

Smaller choices that shape the rest:

- **Storage is plain JSON files**, one per character and one per content pack, instead of a database. This serves the "highly interpretable data" goal: you can read, diff, back up and fix them by hand.
- **Multiclassing** is included.
- **Hit points** per level: average, rolled in the app, or typed in.
- **Content beyond the SRD** isn't included. What people import stays on their own machine.

## 3. Functional requirements

### 3.1 Profiles
- **F1.1** Pick a profile, with a PIN if one is set. The first one made is the host and starts the first campaign.
- **F1.2** Players can open only their own characters. A campaign's DMs can open all characters in it. Enforced by the server, not just hidden.
- **F1.3** Roles belong to a campaign. Its DMs decide who else is one, and a campaign never loses its last DM.
- **F1.4** Each profile says whether it uses the 2014 rules, the 2024 rules or both. It is asked when the profile is made and can be changed at any time. Rules someone doesn't use are out of their sight, but nothing made for them is lost or locked.

### 3.1a Campaigns
- **F1a.1** Make, open, change, finish and delete campaigns. Everything on screen belongs to the open one, whose name is always at the top.
- **F1a.2** Joining: by the DM's QR code or link, from the list if the DM allows it, or by being added.
- **F1a.7** A campaign's page shows everyone in it with their characters, there, in no campaign and in the DM's other campaigns, and everybody else with a profile. From there a DM adds and removes people and brings in, moves, copies, hands over or takes out characters. Characters made before joining come along. The Characters page mentions somebody new in one line, which can be put aside for good.
- **F1a.3** Two groups can play in two campaigns at the same moment without noticing each other.
- **F1a.4** Nobody learns anything about a campaign they aren't in, except its name and description if it can be joined.
- **F1a.5** Data from before campaigns existed moves into one campaign by itself, after a complete copy is made.
- **F1a.6** A sample campaign with a party, a map, two encounters and notes shows the app with something in it.

### 3.2 Characters
- **F2.1** List, open, duplicate, delete, export and import characters. Each card shows edition, class, level, HP and AC.
- **F2.3** For many characters: search, filter by campaign, player, rules and tag, four orders, cards or a compact list.
- **F2.4** Tag and put away characters, move them to another campaign or player, one at a time or several together. Deleted ones can be restored in the app.
- **F2.2** Deleted characters go to a trash folder on disk, not straight to oblivion.
- **F2.5** A character can be read from a sheet made with something else: a PDF with form fields or text, or a Word, text, Markdown or HTML file. It opens at the review, which shows every number that differs from the sheet, what is missing, what the library doesn't have, what was left out, and what was guessed. Nothing is dropped silently.

### 3.3 Creation
- **F3.1** Guided steps: edition, species, abilities, background, class, spells, equipment, review. Steps can be revisited in any order. Within the class, choices stand in the order they are gained, the subclass at its own level.
- **F3.2** Ability scores by standard array, point buy, rolling or typing. Base, bonus, score and modifier are always shown side by side; increases show the score before and after.
- **F3.3** Every decision the rules require appears as a labelled choice, and the app lists what is still undecided. Unfinished characters can be saved.
- **F3.4** Start at any level from 1 to 20.
- **F3.5** Edition differences are respected: ability bonuses come from species in 2014 and background in 2024; origin feats, weapon mastery and level 3 subclasses in 2024.
- **F3.6** Starting equipment can be added once. It can be handed back and chosen again; things found since stay.
- **F3.7** Every choice shows its complete text, tables included, where it is made. Classes and subclasses show their table by level.
- **F3.8** Wherever an item can be chosen, its numbers, what they would be for this character, and the meaning of each of its words are there without leaving the page.

### 3.4 Levelling
- **F4.1** Level up one level at a time: class (or a new one, with prerequisites checked), hit points, then only the choices that level brings, then a before/after summary.
- **F4.2** Undo the latest level.

### 3.5 Calculation
- **F5.1** Calculated: ability scores and modifiers, proficiency, AC, HP, initiative, speed, saves, skills, passive perception, attacks, spell DC and attack, slots (multiclass and pact), spells known/prepared, resource uses, hit dice, senses and resistances.
- **F5.2** Every calculated value can show its breakdown (for example: AC 18 = chain mail 16 + shield 2).
- **F5.3** Calculations are one pure function of character + content, with no hidden state, and are unit tested.
- **F5.4** Equipment counts: armor, shield and weapon proficiency (with the penalties for lacking it), attunement (three at most), magic bonuses and effects, charges, ammunition, consumables, carried weight.
- **F5.5** Gear in use has a place: main hand, off hand, both hands, or a part of the body. Two things never share one. Only what is held or worn has an effect. What has to make room stays at hand, and characters from before need no changes.
- **F5.6** What a class makes, such as an artificer's infusions, is followed from the making to its end: what it was put into, the limit, the oldest one ending, hit points, charges, and who has it now. Replicate Magic Item is learned once for each item.
- **F5.7** Items go from one character to another without being lost or doubled.

### 3.6 Spellbook
- **F6.1** Per casting class: learn, prepare, search and filter, honouring each class's own method (known, prepared, wizard spellbook) and limits.
- **F6.1a** Some classes learn from certain schools only, apart from a few picks at set levels (2014 Arcane Trickster and Eldritch Knight). The picker counts those picks and, once they are used, offers only the class's own schools.
- **F6.1b** Picks that don't fit the rules (any more) are never removed. The sheet says which ones and why, with a link to choose again. The DM's exceptions can be kept, and are marked as house rules.
- **F6.2** Always-prepared spells from subclasses and feats don't count towards limits.
- **F6.3** Subclasses, species and features can add spells, or a whole class's list, to what a character may choose from. The picker names the source, and says which added spells are missing from the library.

### 3.7 Combat tracking
- **F7.1** Damage, healing, temporary HP; death saves at 0 HP.
- **F7.2** Cast from the sheet: choose the slot level, spend it, see scaled damage, set concentration (warning before replacing), and prompt for a concentration save on damage.
- **F7.3** Active effects such as Rage, Mage Armor, Shield or Bless change the calculated numbers while on.
- **F7.4** Conditions, exhaustion (by edition), class resources, action/bonus action/reaction and round tracking.
- **F7.5** Dice rolls with advantage and disadvantage, a log, and undo.
- **F7.6** Short and long rests restore the right things for the edition.
- **F7.6a** Every rest says what came back and what ended, and offers exactly the choices that this rest lets the character change. The same report waits on the sheet when the DM gave the rest. Nothing has to be changed.
- **F7.6b** Spells that summon creatures bring them: the DM is told, adds the creature beside its caster with one press, and the caster plays it. Its numbers follow the caster and the slot. It goes when the spell ends or it drops to 0 hit points.
- **F7.7** The Play page lists everything a character can do by what it costs (action, bonus action, reaction, other), with what is left of each resource beside it.

### 3.8 Importing
- **F8.1** Inputs: web address, pasted text, or a file; formats: HTML (wikidot and others), Markdown, plain text, CSV, Kammerer JSON, Loreforge JSON.
- **F8.2** Recognises classes, subclasses, species, backgrounds, feats, spells and items, and suggests mechanical effects found in the text (for example "+1 bonus to AC").
- **F8.3** Nothing is saved until reviewed, except in the bulk imports of F8.10, F8.11 and F8.12, which a DM starts knowingly. Each entry shows what was recognised, what was uncertain, and can be edited or left out.
- **F8.4** The edition is set on every import and must be confirmed.
- **F8.5** Conversions report what they could not carry over.
- **F8.6** Bulk import is supported from files and from openly licensed sources (F8.10, F8.11). Web pages are read one at a time, when a person asks: the app doesn't crawl sites, since many hold text from published books.
- **F8.8** Every import has a report: which features the app applies, which only in part, and which need a person, quoting the sentence it couldn't apply. Classes are also tested by building a character at every level from 1 to 20.
- **F8.9** Pages an import depends on (subclasses, option lists) are listed, and the ones it can't work without are marked.
- **F8.10** A complete Loreforge pack can be added whole, without going through its entries. It replaces the pack with the same id, never a DM's own edits, and offers to delete earlier uploads it fully covers. `npm run export-content` makes such a file from everything a library adds to the built-in content.
- **F8.11** Whole books sync from Open5e in the Workshop. Syncing again updates them and keeps DM edits. Entries withdrawn upstream are kept, and an incomplete download changes nothing. Only unconditional bonuses are calculated, because nobody reviews the entries. Each book's license is shown in the Library.
- **F8.12** Everything a DM prepares can be put into one file, pictures included, and added to another copy of the app. The DM ticks what goes in and what is added, sees what it would replace, and nothing is added if part of it is damaged. PINs, results and sent messages are never in it.
- **F8.13** A newer version of such a file replaces the older one as a whole, in one step: changed things are replaced, dropped ones removed, unchanged ones left alone. What was changed on the spot is pointed out and can be kept. Players' characters and whatever came from elsewhere are not touched. The last update can be undone.
- **F8.14** Content packs and game files are recognized wherever content is added. A newer version of a pack says what it changes, for which characters, before it goes in. Characters, prepared fights and other packs follow it, also when entries are renamed; what a character still has is never lost; it can be undone.

### 3.9 AI-assisted importing
- **F9.1** A small helper program runs on the visitor's computer and connects out to the server with a one-time code.
- **F9.2** The app lists models that fit that computer, and downloads and selects them on request. An existing Ollama installation is also offered.
- **F9.3** The model only sorts the text into fields. Its output goes through the same review, and text that does not appear in the source is flagged.
- **F9.4** Everything else works without it.

### 3.10 Library and Workshop
- **F10.1** The library shows subclasses under their classes and also in one list; long lists are tables with search and filters.
- **F10.2** A DM can create, copy, edit and delete every kind of entry that can be imported, with forms or as JSON. The server enforces the DM role.
- **F10.3** Rules can be read from a description someone types, using the same reader as the importer.
- **F10.4** The library can be browsed by book and by pack, and any list narrowed to one of them. DMs see which entries look incomplete, and why.
- **F10.5** Built-in and exported content has no missing tables, cut-off texts or empty descriptions. A test checks it.

### 3.11 Help
- **F11.1** Tooltips on hover, keyboard focus and long press. Settings: off, essentials or everything, and how soon. Kept per device.
- **F11.2** Each profile chooses its help when it is made and can change it at any time: suggested choices, quick view, reminders. Profiles from before are asked once.
- **F11.3** Suggested choices: good picks are marked with a reason. One tap fills in a step or the whole character, keeps what was chosen, and can be undone. Works for every class, at every level, in both editions.
- **F11.4** Quick view: a short first page of the sheet that follows the turn, conditions, hit points, what is left to spend, and distances on the map. It uses only what the player can see. Its ideas differ from each other and suit the moment.
- **F11.4a** Players can keep favorites at the top of the sheet, in their own order, with or without assisted mode, and can switch the other ideas off.
- **F11.4b** Anything that can be a favorite has its star beside it, wherever it is listed.
- **F11.4c** Ability scores and saving throws are at the top of the sheet. Resting is one press away on every page of it; levelling up is in a menu. Panels fold and stay folded.
- **F11.4d** Uses of features and items can be put back by hand, one at a time or all.
- **F11.6** A tour on every main page points at its parts one after another. It is offered once and is always behind the question mark.
- **F11.7** The whole guide can be read and searched in the app.
- **F11.8** The app says which version and build it is. One button copies that, with the browser, system and recent errors, but no names or content, for a report.
- **F11.5** Reminders: one at a time, never blocking, never twice for the same event, and each can be switched off for good.

### 3.12 DM screen
- **F12.1** Party: every character's HP, AC, passive scores, save DCs, conditions and slots, live. Damage, heal, add conditions, rest, or roll one check for everyone.
- **F12.2** Monsters are library entries like any other: both SRDs, plus created, copied, edited and imported ones (text stat blocks, and Improved Initiative exports).
- **F12.3** Encounters are prepared, filed in folders, copied, reset and reused. Each belongs to one edition and shows its difficulty by that edition's rules.
- **F12.4** Combat: rolled, typed or linked initiative; turns, rounds and timers; damage and healing for several at once; temporary HP; conditions and notes that end by themselves; concentration checks; reactions, legendary actions, limited and recharging abilities; hiding; undo.
- **F12.5** Each monster in a fight has its own copy of its stat block, which can be changed for that fight.
- **F12.6** Player view: turn order, party and own map in the app, beside the table. The DM decides how much it shows.
- **F12.7** Changes reach every open screen within about a second. Changes made at the same moment are merged; only a real contradiction asks.
- **F12.8** A fight ends by itself when the last one in it is removed. Getting up from 0 hit points, by any means, ends being unconscious and the death saves.
- **F12.9** Conditions: the fourteen of the rules first, over thirty more specific ones a tap away, grouped and searchable, and the same everywhere. Those that change someone's own numbers are worked out; being vanished, banished or ethereal takes them off other people's maps.

### 3.13 Battle map
- **F13.1** A map can stand on its own or belong to an encounter: a square grid up to 80 × 80, with an optional picture, walls, windows, doors, secret doors, terrain and lights. Players use doors beside their character, on their turn. A secret door looks like a wall to them until someone beside it taps it, or the DM opens it, and again once it is closed. It is saved, copied and undone with the encounter, and can be copied into another one.
- **F13.2** Sight is worked out per character from walls, light, darkvision, blindsight and conditions. Allies share sight and position, position only, or nothing, as the DM chooses. Explored squares stay visible but dimmed, without creatures.
- **F13.3** The DM can show or hide any square for everyone, a group or one person. Separately from that, they can see the map exactly as any of them does, with the reason a square is seen or not.
- **F13.4** The DM sets alliances during play, and sight changes at once.
- **F13.5** Players move only with the arrow pad, never by touching the map: freely while exploring; in a fight on their turn, within their speed, with the feet left always shown. A step can be undone until it reveals something. The DM can move anyone, and pause or free movement.
- **F13.5a** Besides walking, players can jump, fly up and down, teleport and pass through things. Feet are counted, a step can be undone, the log says what was done, and the DM can keep teleporting and passing through to themselves on a map.
- **F13.5b** Players can see the range and area of a spell or attack on the map before using it, and put an area there that slows or blocks sight. It ends with their concentration.
- **F13.5c** Players can put the controls away to look at the map, and tap anything they can see to read about it.
- **F13.5d** Exact hit points are shown to allies only, on every screen. A DM who plays a character has a tab in which they see and do only what a player can.
- **F13.6** What a player may not see never leaves the server, including the map's picture, names and the turn order.
- **F13.7** Players join with a QR code or a six-letter code, choosing a profile and character.
- **F13.8** The DM can show a map without a fight. Players then explore it together, without turns or counted feet, and the DM can pause movement. What players do while exploring is not taken back by the DM's undo.
- **F13.9** Starting combat on a shown map switches to turns by itself, with whoever the DM picks taking part, and keeps positions and explored squares. Ending it goes back to exploring.
- **F13.10** Only the DM decides a map's starting point, by saving it. Nothing else changes it, and the map goes back to it, or to when combat last started, only when asked and only in the parts chosen. Resetting an encounter leaves the map alone by default and says what it will do.
- **F13.11** The DM's map page shows only what is needed now: controls for a creature while one is selected, hints while they apply, rarer settings folded away. On a phone the map stays in view above the tools.
- **F13.12** Creatures can have a height, up to a limit set for the map. It counts for distances and for who is in the way. Tremorsense and blindsight work without eyes.
- **F13.13** The DM can point at a square for a few seconds, for everyone, chosen players, or characters within a distance. Nobody else is told.

### 3.13a Contests
- **F13a.1** In a free-for-all every character is on their own: rivals block the way and see each other's health only in words, on every page and the table. Who is secretly allied is not given away.
- **F13a.2** A character's turn can have a time limit. It is shown to everyone who may know whose turn it is, and warns, but only people end turns.
- **F13a.3** Someone knocked out leaves the fight and the map with at least 1 hit point, and their place is kept until the next fight. They can watch but not act; the DM decides how much they see.
- **F13a.4** An entry can always act on one initiative number. It is never rolled and loses ties.
- **F13a.5** Uses can come back once per event, when the DM begins a new one.
- **F13a.6** It works with ten players connected at once.
- **F13a.7** Maps can have named areas that move, turn, or add to a counter for whoever ends or starts a turn there, and smoke that blocks sight but not movement.
- **F13a.8** A floor of tiles can give warning and fall, by hand or as rounds begin. The DM chooses how with plain choices, paints tiles on the map, sees who stands where it will fall, and decides what happens to them.
- **F13a.9** Objects can lie on the map, glow, and be picked up, put down and dropped when knocked out. Players do this only beside them, on their turn.
- **F13a.10** Counters for each character or for everyone, seen by all, by their owner, or by the DM only.
- **F13a.11** A player can become invisible or roll Stealth from their map. Rivals' maps, turn orders and the table leave them out unless a sense or, for hiding, passive Perception finds them. The DM sees who notices whom, and can point someone out to one player.
- **F13a.12** A map can be cut into rooms. The DM drags a row or column on the map or turns a room, and everything inside moves along. Rooms can go back to where they began, and can be removed with their walls, which brings back the walls they replaced.
- **F13a.13** The DM can build a creature from an imported parts list and hand it to a player to run.
- **F13a.14** The time for a turn can be changed at any moment, for one turn, one fight or every fight.
- **F13a.15** Rivals within a distance the DM sets notice the square of someone invisible when that one's turn ends, unless they are also hiding well enough. They never learn who it is.
- **F13a.16** Those who are out can be given choices to make together once a round. The DM writes the choices and carries out the one they want with one press.
- **F13a.17** The DM can hand any creature in a fight to one or more players, without a character sheet for it. They read it, move it, use its powers and end its turn, but learn nothing else that is hidden. Creatures can wait in reserve, out of the fight.
- **F13a.18** Objects can be made to be snatched from their carrier by a contested check, or to heal whoever uses them up.
- **F13a.19** What characters use or cast on their own sheets appears in the DM's log of the fight, and nobody else is told.
- **F13a.20** Places can be counted from both ends: whoever finishes a race gets the best one left, whoever is knocked out the worst.
- **F13a.21** Changes to the library reach pages that are already open.
- **F13a.22** Nothing is written for one particular game: names, rules, prices and choices are the DM's.

### 3.13b Tournament
- **F13b.1** A program of rounds with games to vote on. Of a secret round players learn only that there is one, and games not yet put to a vote never leave the server for them.
- **F13b.2** Votes are tickets in a draw everyone can watch. Bought tickets can't break a unanimous vote, and then cost nothing. How someone voted is known only to them and the DM.
- **F13b.3** Points by place, for people or teams, with one secret pick each that doubles the points for a place. It can be renamed or left out. It locks when the first vote opens.
- **F13b.4** Tokens, named by the DM or left out, for bets, wagers, tickets and rerolls, within a time limit if the DM sets one. All prices and payouts can be changed.
- **F13b.5** Totals are always worked out from what happened, so a corrected result corrects everything after it.
- **F13b.6** Everyone sees the standings. Tokens, bets, picks and history are private to each player and the DM.

### 3.14 Table tools
- **F14.1** The DM can send votes, questions (words, a number or a pick), messages, handouts (picture or text), item offers, roll requests and timers, to everyone or to chosen players. Players can write private notes to the DM.
- **F14.2** Each tool has its own switch in the Workshop. Off takes effect at once for everyone.
- **F14.3** What is sent slides in as a card on any page, without covering the map's controls, and stays in an inbox.
- **F14.4** The DM always sees who voted for what, and chooses for each vote what players see and when. Players are told before voting.
- **F14.5** Answers, replies, notes and things kept for later never leave the server for anyone but the DM and the player concerned.
- **F14.6** Items on offer: each chosen character takes one, and it goes onto their sheet at once. Each item can be there only once, even when two players press at the same moment. The DM sees who took what, can choose for someone, and can take it back. Others see it only if the DM puts it on the table.

### 3.14b Shops and supplies
- **F14b.1** The DM fills shops and free supplies from the library or with names of their own, and sets prices, stock, limits for each character, what a shop pays, and who may use it. Nothing shows until it is opened.
- **F14b.1a** One press fills one with ordinary items. Other sets can be added and removed, nothing is added twice, and nothing magic comes in unasked.
- **F14b.2** Money and items are never made or lost, also when two players want the last one at the same moment. The DM can undo any purchase.
- **F14b.3** Items, coins and shops can stand on a map. What is in them reaches a player's device only when their character is beside them.

### 3.14a Handbook
- **F14a.1** The DM uploads Markdown or text documents with pictures, or writes them in the app, and decides for each who may read it. New ones are private.
- **F14a.2** Players can read, search and jump through what is shared with them, on a phone and in the middle of a game. A document appears as soon as it is shared.
- **F14a.3** Titles, text and pictures of documents that aren't shared never leave the server for players.

### 3.15 The table
- **F15.1** The DM decides what the table shows: the game, only the map, only the turn order, the party, the tournament, a prepared scene, or nothing.
- **F15.2** A scene is a picture, a title, text, and scores or tracks, in any combination. Scores change live, and single lines can be hidden.
- **F15.3** Weather can lie over anything on the screen. One-off effects: lightning, shaking, confetti, a big die, big words, and picking one name by chance. Devices set to reduce motion get still versions, or none.
- **F15.4** The table is the same everywhere: on a big screen by its link, on players' Table page, and in the DM's preview.
- **F15.5** Scenes that aren't being shown, their names for the DM and hidden lines never leave the server for anyone else.
- **F15.6** The DM can look at any player's device as that player sees it, without being able to change anything there.
- **F15.7** Table tools sent to everyone also appear on the table, answers and roll results excepted. What is sent to chosen players stays off it unless the DM says so.

### 3.16 Running it
- **F16.1** A download for Windows, macOS and Linux that needs nothing else. Opening it starts the server and the browser.
- **F16.2** Data is kept in the user's own folder, so a newer download can replace the old one.
- **F16.3** Opening it twice brings up the copy that is already running, and two servers never write to one folder. A port in use is not a problem.

### 3.17 Later
- **L1** DM screen extras: spell areas on the map, walls off the grid lines, custom colours or CSS for the table, changeable keyboard shortcuts.
- **L2** Reading PDF and Word files.
- **L3** 2014 to 2024 character conversion.
- **L4** Printable sheet.

## 4. Data

### 4.1 Character file
```jsonc
{
  "format": "loreforge.character", "version": 1,
  "id": "…", "rev": 12, "edition": "2014", "ownerId": "…", "name": "Brakka",
  "build": {                      // decisions only; never calculated values
    "species": "dwarf", "subspecies": "hill-dwarf", "background": "soldier",
    "abilities": { "method": "array", "base": { "str": 15 } },
    "levels": [ { "class": "fighter", "hp": "max" }, { "class": "fighter", "hp": 7 } ],
    "choices": { "fighter/fighting-style": ["defense"] }
  },
  "inventory": [ { "item": "chain-mail", "qty": 1, "equipped": true } ],
  "spells": { "wizard": { "known": ["shield"], "prepared": ["shield"] } },
  "overrides": { "ac": 19 },      // manual values, always shown as such
  "play": { "hp": 21, "slotsUsed": { "1": 1 } }   // changes at the table
}
```
Three rules keep it readable: decisions, manual overrides and table state never mix; calculated values are not stored; and references use readable names (`fighting-style`), not numbers.

### 4.2 Content pack
One JSON file holding classes, subclasses, species, backgrounds, feats, spells, items and option lists for exactly **one** edition. Mechanics are data: features carry `effects`, `choices`, `resource` and `buff` entries, with formulas written as short text such as `"10 + dex + con"` or `"step(classLevel, 1,2, 3,3, 6,4)"`. Built-in and imported content use the same format and the same engine. See [CONTENT-FORMAT.md](CONTENT-FORMAT.md).

### 4.3 Built-in sources

| Edition | Source | Covers |
| --- | --- | --- |
| 2014 | SRD 5.1 (5e-bits database) | 12 classes with full text, 9 races, 319 spells, equipment, magic items |
| 2024 | SRD 5.2 (5e-bits database) | 12 classes with one subclass each, 9 species, 4 backgrounds, 17 feats, 339 spells |

Everything else has to be imported.

## 5. Quality requirements
- **Q1** Runs comfortably on a Raspberry Pi 4 with 2 GB. Nothing is built while it runs.
- **Q2** Works without internet, except importing from a web address and downloading a model.
- **Q3** Accessible: usable by keyboard and screen reader, WCAG AA contrast, 44 px touch targets, meaning never carried by colour alone, reduced motion respected. Links inside a line of text may be smaller.
- **Q4** No lost work: changes save automatically, writes are atomic, and two devices editing one character get a conflict message instead of silent overwriting.
- **Q5** Home network only. PINs are hashed, but traffic is plain HTTP, so do **not** expose it to the internet as is.
- **Q6** The import fetcher refuses addresses inside the home network.
- **Q7** SRD attribution is shown in the app.
- **Q8** A damaged file never costs more than itself: it is skipped, kept and named to the DM. Without its profiles the app doesn't start, so that nobody becomes DM by accident.
- **Q9** Every action in a fight, on the map and in a tournament has a test. Random play checks that no order of actions breaks a fight or shows players something hidden.

## 6. Not verified

Known gaps in testing, so that nobody takes silence for a yes: ten real phones at once (ten simulated ones are part of the tests), Safari, and downloading the AI engine or a model from inside the app.
