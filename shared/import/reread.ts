/** "Work it out from the text": the importer's reading of one feature, option, feat or item, for the editor. */
import type { Content, Feature, Mechanics, Choice } from '../types.ts';
import { spellFinder } from '../spells.ts';
import { fromMarkdown } from './blocks.ts';
import { noTerms } from './effects.ts';
import { libraryOf } from './index.ts';
import { itemMechanics } from './items.ts';
import { interpret } from './mechanics.ts';
import { termsOf } from './recognise.ts';

export type Rules = Mechanics & {
  choices?: Choice[];
  note?: string;
  base?: string[];
  bonus?: number;
  attunement?: boolean;
  attuneText?: string;
};
export function readRules(
  kind: 'feature' | 'item',
  x: { id: string; name: string; text: string; level?: number },
  content: Content,
  classId?: string,
): Rules {
  const spellId = spellFinder(content.spells);
  if (kind === 'item') return itemMechanics(x.id, x.name, x.text, Object.values(content.items), spellId).mechanics;
  const lib = libraryOf(content);
  const cls = classId ? content.classes[classId] : undefined;
  const r = {
    terms: cls ? termsOf(cls) : noTerms(),
    spellId,
    columns: [],
    sets: lib.sets,
    known: lib.known,
    notes: [],
  };
  const {
    id: _i,
    name: _n,
    level: _l,
    text: _t,
    ...rules
  } = interpret(
    { id: x.id, name: x.name, level: x.level ?? 1 },
    fromMarkdown(x.text.replace(/^•\s*/gm, '- ')),
    r,
  ) as Feature;
  return rules;
}
export const RULE_KEYS = ['effects', 'resources', 'buffs', 'actions', 'values', 'choices'] as const;
