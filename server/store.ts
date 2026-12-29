/** What one campaign keeps: its encounters, and its share of the characters and the library (see shelf.ts). */
import type { Encounter } from '../shared/fight/index.ts';
import { checkEncounter } from '../shared/schema.ts';
import type { Character, Edition, Pack } from '../shared/types.ts';
import { Files, type Shelf, writeJson } from './shelf.ts';

export class Store extends Files {
  readonly shelf: Shelf;
  /** which campaign; none for characters that aren't in one */
  readonly campaign: string | undefined;
  /** those in this campaign */
  characters = new Map<string, Character>();
  encounters = new Map<string, Encounter>();
  /** packs that are switched off in this campaign */
  off: ReadonlySet<string> = new Set();
  /** the library changed */ onPacks: () => void = () => {};
  /** told about every saved character, and about one that left */
  onCharacter: (c: Character, gone?: boolean) => void = () => {};

  constructor(dir: string, shelf: Shelf, campaign?: string) {
    super(dir, ['encounters']);
    this.shelf = shelf;
    this.campaign = campaign;
    for (const c of shelf.characters.values()) if (this.has(c)) this.characters.set(c.id, c);
    this.load('encounters', checkEncounter, this.encounters);
    shelf.libraryChanged.add(this.heardLibrary);
    shelf.characterChanged.add(this.heardCharacter);
  }
  private has = (c: Character | undefined) => !!c && c.campaign === this.campaign;
  private heardLibrary = () => this.onPacks();
  private heardCharacter = (now: Character | undefined, was: Character | undefined) => {
    if (this.has(now)) {
      this.characters.set(now!.id, now!);
      this.onCharacter(now!);
    } else if (this.has(was)) {
      this.characters.delete(was!.id);
      this.onCharacter(was!, true);
    }
  };
  /** The campaign is going: nothing here needs to hear of anything any more. */
  close() {
    this.shelf.libraryChanged.delete(this.heardLibrary);
    this.shelf.characterChanged.delete(this.heardCharacter);
  }

  // ---- shared with the other campaigns
  get packs() {
    return this.shelf.packs;
  }
  get builtin() {
    return this.shelf.builtin;
  }
  saveCharacter = (c: Character, isNew = false) => this.shelf.saveCharacter({ ...c, campaign: this.campaign }, isNew);
  changeCharacter = (id: string, f: (c: Character) => Character) =>
    this.characters.has(id) ? this.shelf.changeCharacter(id, f) : Promise.resolve(null);
  deleteCharacter = (id: string) => this.shelf.deleteCharacter(id);
  savePack = (id: string, change: (have: Pack | undefined) => Pack | null, still = false) =>
    this.shelf.savePack(id, change, still);
  arrange = (order: string[]) => this.shelf.arrange(order);
  packsFor = (edition: Edition, packs?: Iterable<Pack>) => this.shelf.packsFor(edition, packs);
  /** The library as this campaign uses it. */
  content = (edition: Edition) => this.shelf.content(edition, this.off);
  copyToTrash(sub: string, id: string) {
    return sub === 'encounters' ? super.copyToTrash(sub, id) : this.shelf.copyToTrash(sub, id);
  }

  // ---- encounters
  /** Call inside lock(`f/${id}`). */
  async putEncounter(e: Encounter, soon = false): Promise<Encounter> {
    const next = checkEncounter({ ...e, rev: e.rev + 1, updated: new Date().toISOString() });
    if (!soon) {
      await this.writeEncounter(next);
      this.encounters.set(e.id, next);
      return next;
    }
    // steps on the map come quickly, and a memory card is slow: these are written together a moment later
    this.encounters.set(e.id, next);
    if (!this.late.has(e.id))
      this.late.set(
        e.id,
        setTimeout(() => {
          void this.writeLate(e.id).catch((x) => console.error(x));
        }, 1000),
      );
    return next;
  }
  private late = new Map<string, ReturnType<typeof setTimeout>>();
  private writeEncounter(e: Encounter) {
    clearTimeout(this.late.get(e.id));
    this.late.delete(e.id);
    return this.lock(`w/${e.id}`, () => writeJson(this.file('encounters', e.id), e, false));
  }
  private async writeLate(id: string) {
    const e = this.encounters.get(id);
    if (e) await this.writeEncounter(e);
    else this.late.delete(id);
  }
  /** Before stopping: whatever is still waiting to be written. */
  async flush() {
    await Promise.all([...this.late.keys()].map((id) => this.writeLate(id)));
  }
  async dropEncounter(id: string) {
    clearTimeout(this.late.get(id));
    this.late.delete(id);
    await this.lock(`w/${id}`, async () => undefined);
    await this.trash('encounters', id);
    this.encounters.delete(id);
  }
}
