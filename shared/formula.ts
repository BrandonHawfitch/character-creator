/**
 * The small expression language used in content: "10 + dex + con", "armor == 'none' and not shield",
 * "step(classLevel, 1,2, 3,3, 6,4)". It can only read the values it is given; it can't run code.
 *
 * Values:    numbers, 'text', true, false, names (str, dex, …, prof, level, classLevel, armor, shield)
 * Operators: + - * /  == != < <= > >=  and or not  ( )
 * Functions: min max floor ceil  if(test, a, b)
 *            step(x, 1,2, 5,3)   the value beside the highest threshold x has reached; 0 below the first
 *            plus those given by the caller: level('fighter'), has('feature'), active('rage')
 */
export type Value = number | string | boolean;
export interface Env {
  vars: Record<string, Value>;
  fns?: Record<string, (...args: Value[]) => Value>;
}

type Node =
  | { k: 'lit'; v: Value }
  | { k: 'var'; n: string }
  | { k: 'un'; op: string; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'call'; n: string; args: Node[] };

type Formula = string;

class FormulaError extends Error {}

const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|'([^']*)'|([A-Za-z_]\w*)|(==|!=|<=|>=|[-+*/()<>,]))/y;

function tokenize(src: string) {
  const out: { t: 'num' | 'str' | 'id' | 'op' | 'end'; v: string }[] = [];
  TOKEN.lastIndex = 0;
  let pos = 0;
  while (src.slice(pos).trim()) {
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(src);
    if (!m) throw new FormulaError(`Can't read "${src}" at "${src.slice(pos, pos + 12)}"`);
    pos = TOKEN.lastIndex;
    if (m[1] !== undefined) out.push({ t: 'num', v: m[1] });
    else if (m[2] !== undefined) out.push({ t: 'str', v: m[2] });
    else if (m[3] !== undefined) out.push({ t: 'id', v: m[3] });
    else out.push({ t: 'op', v: m[4] });
  }
  out.push({ t: 'end', v: '' });
  return out;
}

const PREC: Record<string, number> = {
  or: 1,
  and: 2,
  '==': 4,
  '!=': 4,
  '<': 5,
  '<=': 5,
  '>': 5,
  '>=': 5,
  '+': 6,
  '-': 6,
  '*': 7,
  '/': 7,
};
const cache = new Map<string, Node>();

function parseFormula(src: string): Node {
  const hit = cache.get(src);
  if (hit) return hit;
  const toks = tokenize(src);
  let i = 0;
  const next = () => toks[i++];
  const peek = () => toks[i];
  const expect = (v: string) => {
    if (next().v !== v) throw new FormulaError(`Expected "${v}" in "${src}"`);
  };
  const unary = (): Node => {
    const t = next();
    if (t.t === 'num') return { k: 'lit', v: Number(t.v) };
    if (t.t === 'str') return { k: 'lit', v: t.v };
    if (t.t === 'op' && t.v === '-') return { k: 'un', op: '-', a: unary() };
    if (t.t === 'op' && t.v === '(') {
      const e = expr(0);
      expect(')');
      return e;
    }
    if (t.t === 'id') {
      if (t.v === 'not') return { k: 'un', op: 'not', a: expr(3) };
      if (t.v === 'true' || t.v === 'false') return { k: 'lit', v: t.v === 'true' };
      if (peek().t === 'op' && peek().v === '(') {
        next();
        const args: Node[] = [];
        while (peek().v !== ')' || peek().t !== 'op') {
          args.push(expr(0));
          if (peek().v === ',') next();
          else break;
        }
        expect(')');
        return { k: 'call', n: t.v, args };
      }
      return { k: 'var', n: t.v };
    }
    throw new FormulaError(`"${src}" is not a complete formula`);
  };
  const expr = (min: number): Node => {
    let a = unary();
    for (;;) {
      const t = peek();
      const p = t.t === 'op' || t.t === 'id' ? PREC[t.v] : undefined;
      if (!p || p <= min) return a;
      next();
      a = { k: 'bin', op: t.v, a, b: expr(p) };
    }
  };
  const root = expr(0);
  if (peek().t !== 'end') throw new FormulaError(`Unexpected "${peek().v}" in "${src}"`);
  cache.set(src, root);
  return root;
}

const num = (v: Value) => (typeof v === 'number' ? v : v === true ? 1 : v === false ? 0 : Number(v) || 0);

const BUILTIN: Record<string, (...a: Value[]) => Value> = {
  min: (...a) => Math.min(...a.map(num)),
  max: (...a) => Math.max(...a.map(num)),
  floor: (a) => Math.floor(num(a)),
  ceil: (a) => Math.ceil(num(a)),
  step: (x, ...pairs) => {
    let out: Value = 0;
    for (let i = 0; i + 1 < pairs.length; i += 2) if (num(x) >= num(pairs[i])) out = pairs[i + 1];
    return out;
  },
};

function run(n: Node, env: Env): Value {
  switch (n.k) {
    case 'lit':
      return n.v;
    case 'var':
      if (!(n.n in env.vars)) throw new FormulaError(`Unknown name "${n.n}"`);
      return env.vars[n.n];
    case 'un':
      return n.op === '-' ? -num(run(n.a, env)) : !run(n.a, env);
    case 'call': {
      if (n.n === 'if') return run(n.args[0], env) ? run(n.args[1], env) : run(n.args[2], env);
      const fn = env.fns?.[n.n] ?? BUILTIN[n.n];
      if (!fn) throw new FormulaError(`Unknown function "${n.n}"`);
      return fn(...n.args.map((a) => run(a, env)));
    }
    case 'bin': {
      if (n.op === 'and') return !!run(n.a, env) && !!run(n.b, env);
      if (n.op === 'or') return !!run(n.a, env) || !!run(n.b, env);
      const a = run(n.a, env);
      const b = run(n.b, env);
      switch (n.op) {
        case '==':
          return a === b;
        case '!=':
          return a !== b;
        case '<':
          return num(a) < num(b);
        case '<=':
          return num(a) <= num(b);
        case '>':
          return num(a) > num(b);
        case '>=':
          return num(a) >= num(b);
        case '+':
          return num(a) + num(b);
        case '-':
          return num(a) - num(b);
        case '*':
          return num(a) * num(b);
        default:
          return num(b) === 0 ? 0 : num(a) / num(b);
      }
    }
  }
}

export const evaluate = (src: Formula, env: Env): Value => run(parseFormula(src), env);
export const evalNumber = (src: Formula, env: Env): number => num(evaluate(src, env));
export const evalBool = (src: Formula | undefined, env: Env): boolean => (src ? !!evaluate(src, env) : true);

/** Every name and function a formula may use, for checking imported content. */
export function checkFormula(src: string): string | null {
  try {
    const n = parseFormula(src);
    const vars: Env['vars'] = Object.fromEntries(FORMULA_NAMES.map((x) => [x, 1]));
    run(n, { vars, fns: { level: () => 1, has: () => false, active: () => false } });
    return null;
  } catch (e) {
    return (e as Error).message;
  }
}
const FORMULA_NAMES = [
  'str',
  'dex',
  'con',
  'int',
  'wis',
  'cha',
  'strScore',
  'dexScore',
  'conScore',
  'intScore',
  'wisScore',
  'chaScore',
  'prof',
  'level',
  'classLevel',
  'armor',
  'shield',
  'speed',
  'spellAttack',
  'weapons',
  'attuned',
  'armorWeapon',
  'makerInt',
  'makerDc',
  'class',
];
