# Loreforge

A Dungeons & Dragons 5e character creator and play tracker for your home network. Working name; change it whenever you like.

| Read | For |
| --- | --- |
| [docs/GUIDE.md](docs/GUIDE.md) | Using it: players, the DM's screens, maps, contests, adding content |
| [docs/REQUIREMENTS.md](docs/REQUIREMENTS.md) | What it should do, and why |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the code is laid out, and where to change what |
| [docs/CONTENT-FORMAT.md](docs/CONTENT-FORMAT.md) | The JSON files: content packs, characters, encounters |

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
2. **In the hub**, http://pi-node-1.local:4000, press **Launch** on Loreforge. The first launch takes a few minutes, because the Pi builds the interface.
3. **To bring your characters along**, run this **on the PC** while it is running on the Pi, then press **Restart** in the hub:

   ```
   npm run deploy:data
   ```

   It copies profiles, characters, packs and the handbook, and stops if the Pi already has any. From then on the PC and the Pi are separate copies.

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
| `PUBLIC_URL` | none | The address shown when it starts, and first suggested for the QR code. The hub sets it |

### Backups

**DM workshop > Game files** puts all you prepared into one file, adds it to another copy of the app, and replaces an older version there in one step, which can be undone ([guide](docs/GUIDE.md#moving-a-whole-game)). For everything, including profiles, results and messages:

Everything you create is in `data/`, as readable JSON. Copy that folder. On the Pi it is `/app/data` inside the container; `docker cp` copies it out. Deleted characters, encounters and packs move to `data/trash/`.

A file that can't be read is skipped, left as it is, and named at the top of the DM's pages. The exception is `profiles.json`: without it the app doesn't start, because the next person to open it would become the DM. Put back a copy.

## Development

| Command | Does |
| --- | --- |
| `npm run dev:server` and `npm run dev` | Server, and the interface with live reload at http://localhost:5173 |
| `npm test` | All tests |
| `npm run typecheck` | Type checks |
| `npm run content` | Rebuilds `content/` from `sources/` |
| `npm run check-import` | Reads the pages in `data/import-tests/` and reports what works |
| `npm run export-content` | Puts your whole library into one file ([guide](docs/GUIDE.md#moving-a-whole-library)) |
| `npm run import-kammerer -- FILE` | Converts one of Kammerer's custom data files |
| `npm run deploy`, `npm run deploy:data` | Copies the code, or the characters, to the Pi without git |

Where everything is: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Credits

Rules content comes from the System Reference Documents 5.1 and 5.2 by Wizards of the Coast LLC (CC BY 4.0), as structured by [5e-bits/5e-database](https://github.com/5e-bits/5e-database). Tables and endings missing there come from the same documents, partly by way of [Open5e](https://open5e.com). The Library page shows the full notice. Inspired by Walter Kammerer's Fifth Edition Character Sheet. Unofficial, and not endorsed by Wizards of the Coast.
