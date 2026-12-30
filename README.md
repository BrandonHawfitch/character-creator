<p align="center"><img src="web/public/icon.svg" width="72" alt=""></p>

# Loreforge

**Characters, fights and maps for Dungeons & Dragons, on everyone's own device.** One person starts it at home; the others open it on their phones by scanning a code. The Dungeon Master runs the game from a laptop, and every player's sheet, map and turn follow live.

![The DM's map: tokens, walls, fog and the turn order](docs/images/dm-map.png)

| | |
| --- | --- |
| **Characters** | Led through step by step, levels 1 to 20, for the 2014 and the 2024 rules. Every number shows how it came about. Reads sheets filled in elsewhere |
| **Play** | What you can do right now, sorted by action, with what you have left. Optional help for people who play once a year |
| **Fights** | Initiative, conditions, concentration and stat blocks. Damage lands on the player's own sheet |
| **Maps** | Walls, doors, light and fog of war. Each player sees only what their character sees |
| **The table** | A shared screen for scenes, votes, handouts, dice and timers |
| **Your own content** | Import a class from a web page, a stat block from a text, or whole openly licensed books |
| **Campaigns** | Several side by side, each with its own people, with one library for all |

<p>
<img src="docs/images/sheet.png" width="66%" alt="A character sheet on a laptop">
<img src="docs/images/phone.png" width="31%" alt="A player's map on a phone">
</p>

- [Start it](#start-it)
- [How it works inside](#how-it-works-inside), for people who read code
- [Develop](#develop)
- [Guide](docs/GUIDE.md) to every page and button, also inside the app under the question mark

## Start it

### The download

Nothing needs installing. Get the file for your computer from the repository's **Releases**, unpack it, and open:

| | Open | The first time |
| --- | --- | --- |
| Windows | `Loreforge.exe` | Windows may say it protected your PC, because the program isn't signed by a company it knows. Choose **More info**, then **Run anyway** |
| macOS | `Loreforge.command` | macOS says it couldn't verify the file. Press **Done**, then choose **Open Anyway** in System Settings > Privacy & Security |
| Linux | `loreforge.sh`, in a terminal | |

Your browser opens by itself. Press **Try a sample campaign** to look around with something in it. When your firewall asks, allow private networks, so that phones on your Wi-Fi can join.

What you make is kept in your own folder, not beside the program, so a newer version can simply replace it. The window that opens says where.

### From source

With [Node.js](https://nodejs.org) 22.18 or newer:

```
npm install
npm run build
npm start
```

Then open http://localhost:8080. The first profile is the host, who looks after this copy and starts the first campaign.

### On a home server

The image is small enough for a Raspberry Pi 4:

```
docker build -t loreforge .
docker run -d --name loreforge -p 8080:8080 -v loreforge:/app/data --restart unless-stopped loreforge
```

**Keep it at home.** It uses plain HTTP and short PINs, which suit a home network. Don't forward a port to it from the internet.

### Settings

Environment variables, all optional:

| Name | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8080` | Port to listen on. The download tries the next ones if it is taken |
| `HOST` | `0.0.0.0` | `127.0.0.1` allows this computer only |
| `LOREFORGE_DATA` | `data`, or the user's own folder in the download | Where everything people make is kept |
| `LOREFORGE_HOSTS` | none | Extra host names to answer to, separated by commas. IP addresses, plain names and `.local`, `.lan` or `.home` names already work |
| `LOREFORGE_OPEN` | `1` | `0` stops the download from opening the browser |
| `PUBLIC_URL` | none | The address shown when it starts, and first suggested for the QR code |

### Backups

Everything is readable JSON in one folder: copy it. **Workshop > Game files** also puts what a DM prepared into a single file, for another copy of Loreforge ([guide](docs/GUIDE.md#moving-a-whole-game)). Deleted things go to a `trash` folder first.

A damaged file is skipped, left as it is, and named at the top of the DM's pages. The exception is `profiles.json`: without it the app doesn't start, because the next person to open it would become the host. Put back a copy.

## How it works inside

TypeScript from end to end: a Node.js server without a framework, a [Preact](https://preactjs.com) interface, and the rules of the game as a library both of them use. There are two runtime dependencies, one to check data and one to read web pages.

```mermaid
flowchart LR
  D["Phones, the DM's laptop, a shared screen"]
  subgraph server ["server/"]
    H["Hub: who may do what, in which campaign"]
    F[("JSON files")]
    V["A view made for each person"]
  end
  R["shared/: the rules, as pure functions"]
  D -- actions --> H
  H --> F
  H --> V
  V -- "what you may see" --> D
  R -. "used by both" .-> server
  R -.-> D
```

Four decisions shape the code:

1. **Store decisions, work out the rest.** A character file says "took the Tough feat at level 4", never "38 hit points". [`compute()`](shared/engine.ts) turns choices and content into a sheet, so correcting a rule corrects every character, and any number can explain itself.
2. **Every change is a small action.** Fights and maps change only through functions like [`act(encounter, action, world)`](shared/fight/act.ts), which return a new state. Undo, saving, merging and random testing all come from that.
3. **What you may not see never reaches you.** The server builds a view for each person. Hidden monsters, unexplored rooms, even the unseen parts of a map's picture aren't in the answer, so there is nothing to find with the browser's tools. Tests play thousands of random fights and look for leaks.
4. **Rules are data.** Classes, spells and items are JSON with a small set of effects and formulas such as `10 + dex + con` ([format](docs/CONTENT-FORMAT.md)). Built-in, imported and homemade content go through the same engine.

Places worth opening first:

| Look at | For |
| --- | --- |
| [`shared/engine.ts`](shared/engine.ts) | From choices to a sheet, for two editions, with an origin for every number |
| [`shared/map/sight.ts`](shared/map/sight.ts) | Line of sight, light and darkvision on a grid |
| [`shared/import/`](shared/import/index.ts) | Turning a web page into a playable class: from HTML to blocks, entries and rules, with a report of what it couldn't read |
| [`shared/picked.ts`](shared/picked.ts) | Which spells each class may pick, and what happens to old picks when a rule is corrected |
| [`shared/sheetfile/`](shared/sheetfile/make.ts) | Turning somebody's PDF character sheet into choices, and saying what doesn't add up |
| [`shared/merge.ts`](shared/merge.ts) | Two people changing one character at the same moment |
| [`server/hub.ts`](server/hub.ts) | Several campaigns in one process, kept apart |
| [`scripts/package/index.ts`](scripts/package/index.ts) | One file that runs without installing anything |
| [`tests/random-play.test.ts`](tests/random-play.test.ts) | Finding what nobody thought to test |

[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) goes through every folder and says where to change what. [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) lists what Loreforge does and the decisions behind it.

## Develop

| Command | Does |
| --- | --- |
| `npm run dev:server` and `npm run dev` | Server, and the interface with live reload at http://localhost:5173 |
| `npm test` | All tests |
| `npm run typecheck` | Type checks |
| `npm run build` | Builds the interface into `dist/` |
| `npm run content` | Rebuilds `content/` from `sources/` |
| `npm run package` | Makes the downloads in `release/`. Add `-- windows`, for example, to make only one |
| `npm run package:check` | Unpacks the download for this computer, starts it and tries it |
| `npm run check-import` | Reads the pages in `data/import-tests/` and reports what works |
| `npm run export-content` | Puts a whole library into one file ([guide](docs/GUIDE.md#moving-a-whole-library)) |
| `npm run import-kammerer -- FILE` | Converts a custom data file of the Fifth Edition Character Sheet app |

Pushing a tag such as `v1.0.0` builds the downloads, starts each on its own system, and drafts a release with them.

Found a problem? **Settings > About Loreforge > Copy details** collects the version, browser, system and recent errors, without names or content.

## License

[MIT](LICENSE). It contains rules content from the System Reference Documents 5.1 and 5.2.1 by Wizards of the Coast LLC, under CC BY 4.0, and work by others: see [NOTICE.md](NOTICE.md). Inspired by Walter Kammerer's Fifth Edition Character Sheet. Unofficial, and not endorsed by Wizards of the Coast.
