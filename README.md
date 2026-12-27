# Loreforge

A Dungeons & Dragons 5e character creator and play tracker for your home network. Working name; change it whenever you like.

- What it should do, and why: [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md)
- The two JSON formats: [docs/CONTENT-FORMAT.md](docs/CONTENT-FORMAT.md)

## Run it on this PC

Needs Node.js 22.18 or newer.

```
npm install
npm run build
npm start
```

Open http://localhost:8080. The first profile you create is the DM, who can see every character.

## Put it on the Raspberry Pi

It runs in the Prototype Hub on `pi-node-1`, in its own folder: `projects/loreforge`. The hub builds the `Dockerfile` and runs it on port 4008 (`hub.json`). Nothing else needs installing on the Pi.

1. **On the Pi**, clone the repository into the hub's `projects` folder. The repository is private, so the Pi needs its own read-only deploy key (GitHub: repository **Settings > Deploy keys**):

   ```
   ssh-keygen -t ed25519 -N "" -C pi-node-1-loreforge -f ~/.ssh/loreforge_deploy
   cat ~/.ssh/loreforge_deploy.pub
   cd /path/to/projects
   git clone -c core.sshCommand="ssh -i ~/.ssh/loreforge_deploy -o IdentitiesOnly=yes" git@github.com:BrandonHawfitch/character-creator.git loreforge
   ```
2. **In the hub**, http://pi-node-1.local:4000, press **Launch** on Loreforge. The first launch takes a few minutes.
3. **To bring your characters along**, run this **on the PC** while it is running on the Pi, then press **Restart** in the hub:

   ```
   npm run deploy:data
   ```

   It copies profiles, characters and packs, and stops if the Pi already has any. From then on the PC and the Pi are separate copies.

**To update later**, push from the PC, run `git pull` in `projects/loreforge` on the Pi, and press **Rebuild** in the hub (log in with **Admin** first). Characters stay: they are in a Docker volume, not in the project folder. **Reset data** deletes them.

The hub's **Files** tab shows the project folder to anyone on your network, so `data/` is never copied there.

Without git, `npm run deploy` copies the code from the PC instead. For another host or folder: `node scripts/deploy-pi.ts --host NAME --dir /path/to/projects`.

**Keep it at home.** It uses plain HTTP and short PINs, which suit a home network. Don't forward a port to it from the internet.

### Settings

Environment variables, all optional:

| Name | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8080` | Port to listen on |
| `HOST` | `0.0.0.0` | `127.0.0.1` allows this computer only |
| `LOREFORGE_DATA` | `data` | Where profiles, characters and packs are kept |
| `LOREFORGE_HOSTS` | none | Extra host names to answer to, separated by commas. IP addresses, plain names and `.local`, `.lan` or `.home` names already work |

### Backups

Everything you create is in `data/`, as readable JSON. Copy that folder. On the Pi it is `/app/data` inside the container; `docker cp` copies it out. Deleted characters move to a trash folder inside it.

## Running a game

Only DMs see the **DM screen**.

- **Encounters:** prepare fights with monsters and characters, file them in folders, copy, export and reuse them. In a fight, press `?` for the keyboard shortcuts.
- **Party:** everyone's hit points, passive scores, conditions and spell slots, with damage, rests and rolls for several at once.
- **Maps:** maps that stand on their own, for exploring without a fight.
- **Table:** what everyone is shown, on a big screen and on their own devices. See below.
- **Table settings:** what players may see.

Characters in a fight are the real ones: damage shows on the player's own sheet, and the other way round. Players follow along under **Table**, where they can roll initiative, end their turn and suggest damage. A character starts concentrating by casting the spell on their own sheet.

Monsters are library entries, so you can create, copy, edit and import them in the **Workshop**. It reads pasted stat blocks and Improved Initiative's exported JSON.

Players' suggestions and the undo history are lost when the server restarts. Fights aren't.

### The battle map

Make one under **DM screen > Maps**, or open an encounter and switch from **List** to **Map**. Start from a picture (a name such as `Cave 30x20.jpg` sets the grid by itself) or an empty grid of up to 80 × 80 squares, or copy one of your maps.

**What players see** is behind one button at the top, which also says how it is now, such as **Only you see this** or **Players: exploring**. It holds showing or hiding the map, when players may move, and **Invite**.

**Exploring.** Press **Show to players** there and everyone walks around together: no turns, no counted feet. **Players may move: Not now** pauses them. **Undo** takes back your own changes, never the players' steps.

**Fighting.** Press **Start combat** on the same map. Tick who takes part, and from then on players move on their own turn; positions and explored squares stay. **Add** brings in a prepared encounter. Ending the fight goes back to exploring.

- **Move:** place everyone, then drag them or use the arrow keys. Click a door to open or close it, secret doors too, and Shift-drag to measure. Select someone to give movement back, change their size or give them a torch.
- **Build:** walls, windows, secret doors, doors, terrain and lights. Walls follow the grid lines.
- **Fog:** each character sees what they have a clear line to, within their light and darkvision. Paint **Show** or **Hide** for everyone, one group or one person; the most personal setting wins. **Fog for** chooses whose fog you change, and **Painted now** lists all of it. Point at a square to read who sees it, or why not.
- **Alliances:** who is in a group with whom. **Allies share** decides what that means: sight and position, position only, or nothing. What people saw for themselves, or through an ally, stays on their map, dimmed.
- **Setup:** the starting point (below), light, picture and size, and rules.
- **See as**, on the map at the top left, shows you exactly what one person, a group or the table sees. It changes nothing for the players. The arrow beside it hides the tools, for a larger map.

**The starting point** is the state you want to be able to go back to. Save it under **Setup** when the map is ready to play. Only you change it; starting or ending combat never does. **Put the map back…** then lets you tick what goes back: positions, doors, explored squares, painted fog, groups, or walls, terrain and lights. You can also go back to when combat last started. **More > Reset the encounter…** heals the monsters and clears initiative, and leaves the map as it is unless you choose otherwise. A copy of an encounter begins at its starting point.

Players open the **Map** tab once you show a map or start a fight on it. Dragging and pinching only moves the view; the arrow pad moves the character, and in a fight only on their own turn and within their speed. Tapping a door beside the character opens or closes it, and tapping the right piece of wall opens a secret door. Either way the character has to be standing right beside it; from farther away a secret door gives the same answer as a plain wall. The server sends a player only the squares, walls and creatures they may see, and the map picture only square by square. After an alliance breaks, the table shows only what every character can see.

**Invite players** with the QR code under **Invite**, in the players button on a map. Set the address once to the one phones use, such as `http://192.168.0.10:4008`; names ending in `.local` don't work on every phone. Players pick a profile and a finished character that uses the same rules. The code only lets players into the game: anyone on your network can still open the app itself.

Map pictures are kept in `data/maps/`. An exported encounter doesn't contain its picture.

### Contests between players

- **Free-for-all** is in the window that starts combat, under **More**, and under **Alliances** on the map. Every character is on their own, rivals block each other's way, and they see each other's health only in words. You can still put some in a group.
- **Time for a character's turn**, under **Table settings**, counts down for everyone and warns at 10 seconds. It never ends a turn by itself; **+30 s** gives more time. Monsters and the arena have no limit.
- **Knock out** takes someone out of the fight and off the map with at least 1 hit point, and notes their place. It is offered when a character drops to 0 in a free-for-all, and is otherwise under **More**. They can go on watching: everything you haven't hidden, or only what everyone still in can see (**Table settings**).
- **Always acts on this initiative**, under **Add > Quick**, is for the arena, a trap or a lair. It is never rolled and goes last in a tie. Players see its name in the turn order unless you hide it.
- **Point at a square**, on the map's **Move** tab, shows a ring for a few seconds: to everyone, to those selected, or to characters within 30 or 60 ft.
- **Height in feet** is under **On the map** once someone is selected. It counts for distances, and someone high enough passes over others and rough ground. **Setup > Rules on this map** has a limit.
- **Counters**, under **More** in a fight, count anything: one number for each character, or one for everyone. You choose who sees them. Select someone and press **Count** to change theirs.
- **New event**, on the **Party** page, brings back everything that works once per event. Hit points and conditions only if you tick them.

**The Areas tab** on the DM's map has three more tools:

- **Areas** have a name and a color. Drag them, move them in a random direction, or turn them. An area can add to a counter whenever someone ends their turn there, with a different number when a rival is there too. **Smoke** blocks sight but nobody's way.
- **Falling floor** splits the map into tiles that give warning, then fall. By itself that happens as each round begins: some at random, and the outer ring every so many rounds. Walkers can't enter a gap, fliers with a height can. You are told who has no floor left, and decide what happens.
- **Objects** can be picked up and put down by players beside them, on their turn. They can glow, and be worth something. Whoever is knocked out drops everything.

### A tournament

**DM screen > Tournament** runs an evening of several games. Choose who takes part, then add trials or paste a whole program. Players see nothing until you tick **Open for players**; a trial marked **Secret** isn't sent to them until you reveal it.

1. **The game.** Open the vote. Each vote is a ticket, and **Draw** picks one of them while everyone watches. If all agree, it is certain. Or choose a game yourself.
2. **Bets.** Players bet Chips on who comes 1st or in the top 3, or on a team, and can wager against each other. **Late bets at half** is for those already out.
3. **The result.** Give places by hand or fill them in from a fight. Points, Aces, bets and wagers are settled together. **Correct it** works everything out again.

Players have their own page under **Table > Tournament** with their points, Chips, secret Ace and history. Nobody else sees their Chips, votes or bets, except DMs. **Show on the table** puts the vote, the draw and the standings there. Points, prices and payouts are under **More > Rules and payouts**. Everything is kept in `data/tournament.json`.

### The table, and who sees what

- **The DM** sees and controls everything. **What players see** shows the table, or any player's own device as they see it. It is only to look at: nothing done there changes anything.
- **The table** is one shared view that the DM controls. The big screen and every player's **Table** page show the same thing.
- **A player's own device** also has what is theirs: their sheet, the turn order with their own actions, the party, their own map and their inbox.

**DM screen > Table** controls the table, with a live preview.

- **Follow the game** shows the map or turn order when there is one. **Map only**, **Turn order**, **The party**, **Tournament** and **Blank** hold it on one thing.
- **Scenes** are for everything else: a place, a riddle, a minigame. Each can have a picture, a title, text, scores, and tracks that fill up. Prepare them ahead; players know nothing of a scene until you show it. While one is on, change its scores, hide a line, or have one name picked at random.
- **Weather** lies over whatever is showing. **Effects** play once: lightning, shaking, confetti, a big die, or your own words.
- **Put the table on a big screen** has the link for a TV, monitor or tablet. Anyone on your network with the link can open it.

The table's map shows only what every character may see. A player's own **Map** shows what their character sees, and is where they move. Scenes are kept in `data/stage.json` and their pictures in `data/scenes/`.

## Table tools

The envelope at the top of every page opens the DM's tools: **votes**, **questions**, **messages**, **handouts**, **roll requests** and **timers**. What you send slides in on each player's screen, on whatever page they're on, and stays in their **Inbox**. What goes to everyone is on the table too, where players can answer it; what goes to chosen players stays private unless you tick **Also on the table**. The table never shows answers to questions or the results of rolls, only how many are in, and a message leaves it after two minutes. Players can also write **notes to the DM** there.

- **Workshop > Table tools** switches each tool on or off. It takes effect at once: with a tool off, nothing new can be sent and players can't answer, but they can still read what they have.
- **Keep for later** prepares something before the game. Players don't know of it until you send it.
- You always see who voted for what. For each vote you choose whether players see nothing, totals or names, and when. They're told before they vote.
- Answers, replies and notes are only ever sent to DMs. Every DM profile sees all of them.
- Rolls use the character's own bonus. Players can also enter what their own d20 shows.

Everything is kept in `data/posts.json`, and handout pictures in `data/handouts/`.

## Adding content

Only DM profiles can do this. Everything is in the **DM workshop**:

- **Create and edit** makes any kind of entry from a form. To change something that exists, open it in the Library and choose **Edit**. Your version goes in a Homebrew pack, and you can go back to the original.
- **Books** adds whole openly licensed books from [Open5e](https://open5e.com): tick them and press **Sync**. Sync again for corrections; your own edits are kept. All of them are for the 2014 rules. The server needs internet access.
- **Import** is described below.
- **Packs** exports and deletes whole content files.

**Import** reads a web page address, pasted text, or a file (HTML, Markdown, text, CSV, JSON). It shows what it understood, and saves nothing until you confirm. In a bulk import, entries the library already has start unticked.

For a class, use its main page. Subclasses and option lists on other pages are offered next, and one button reads all the ticked ones. A subclass you already have from a whole-library file is ticked, and the page's version replaces it. The built-in class itself stays unless you tick it. **What works** shows, feature by feature, what the app applies and which sentences it couldn't. **Try it** builds a sample character at any level.

The importer reads common rules phrasing: bonuses, limited uses, choices, action types, saves, damage, switches. Unusual or conditional rules are kept as text for you to add under **Edit**. The AI helper sorts messy pages but doesn't read rules, so it doesn't change this.

### Moving a whole library

`npm run export-content` puts everything in `data/packs/` except synced books into one file, `data/exports/loreforge-2014.json` (add `-- 2024` for the other rules). Elsewhere, open **DM workshop > Import**, choose the rules, pick the file, and press **Add the whole file**. Uploading a newer export replaces the older one.

Files in `data/fills/` improve entries on the way out, for example with real descriptions where a source only says "see rules". `data/` is private: exports can contain text based on published books.

To test the importer against saved pages, put them in `data/import-tests/` and run `npm run check-import`.

Kammerer custom data files can go through the same page, or be converted from the command line:

```
npm run import-kammerer -- "../DnD Scraper/CustomBuilderFull.json"
```

That file has already been converted to `data/packs/custom-builder-full.json`. It contains text from published books, so `data/` is excluded from git. Keep it private.

### The AI helper

Optional, for pages the normal reader can't follow. The model runs on the computer you're browsing from, not on the Pi.

1. In **DM workshop > Import**, choose the edition, then **AI helper**, then **Get a connection code**.
2. Run the command it shows in a terminal on your PC. It needs Node.js 20 or newer.
3. Pick a model and download it (2.5 to 12 GB), or use one you already have in Ollama.

The helper connects out to Loreforge and only sorts text. Everything it downloads is in `.loreforge-ai` in your home folder; delete that to remove it.

## Development

| Command | Does |
| --- | --- |
| `npm run dev:server` and `npm run dev` | Server, and the interface with live reload at http://localhost:5173 |
| `npm test` | Rules, combat, importer and server tests |
| `npm run typecheck` | Type checks |
| `npm run content` | Rebuilds `content/` from `sources/` |

`shared/` holds the rules engine, formats and importer; `server/` stores files and serves the API; `web/` is the interface.

## Credits

Rules content comes from the System Reference Documents 5.1 and 5.2 by Wizards of the Coast LLC (CC BY 4.0), as structured by [5e-bits/5e-database](https://github.com/5e-bits/5e-database). The Library page shows the full notice. Inspired by Walter Kammerer's Fifth Edition Character Sheet. Unofficial, and not endorsed by Wizards of the Coast.
