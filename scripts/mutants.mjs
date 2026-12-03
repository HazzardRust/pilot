/**
 * The line mutant (fundamentalist-evidence S2; spec 1, A2): an in-house, token-level operator table with no
 * dependency. `lineMutant(text)` scans one source line, skipping strings, template literals, comments and regular
 * expression literals, and returns the first table operator it meets as `{ col, from, to }`; with none, the line's
 * first `if (…)` condition negated; otherwise null. A punctuator is read whole, so `=>`, `>>=` or `&&=` never
 * yields a `>` or an `&&`.
 */

/** Each operator and the one it becomes. */
const OPERATORS = new Map([
  ['===', '!=='], ['!==', '==='], ['==', '!='], ['!=', '=='],
  ['<', '<='], ['<=', '<'], ['>', '>='], ['>=', '>'],
  ['&&', '||'], ['||', '&&'],
  ['true', 'false'], ['false', 'true'],
]);

/** Every multi-character punctuator, longest first, so the scan reads each one whole. */
const PUNCTUATORS = ['>>>=', '===', '!==', '**=', '<<=', '>>=', '>>>', '&&=', '||=', '??=', '...',
  '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=',
  '<<', '>>', '**'];

/** Words after which a `/` opens a regular expression rather than dividing. */
const BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await']);

const WORD = /[A-Za-z_$0-9]/;

/** The index just past the string or template literal opening at `i`, or the line's length when it runs on. */
function skipQuoted(text, i) {
  const quote = text[i];
  for (let j = i + 1; j < text.length; j++) {
    if (text[j] === '\\') j++;
    else if (text[j] === quote) return j + 1;
  }
  return text.length;
}

/** The index just past the regular expression literal opening at `i`, flags included. */
function skipRegex(text, i) {
  let inClass = false;
  for (let j = i + 1; j < text.length; j++) {
    const c = text[j];
    if (c === '\\') j++;
    else if (c === '[') inClass = true;
    else if (c === ']') inClass = false;
    else if (c === '/' && !inClass) {
      let k = j + 1;
      while (k < text.length && WORD.test(text[k])) k++;
      return k;
    }
  }
  return text.length;
}

/** The first operator of `text` outside strings and comments, else its negated `if (…)`, else null. */
export function lineMutant(text) {
  let last = null; // the previous token: { kind: 'word' | 'punct', value, at }
  let depth = 0;
  // The first `if`: where it starts, its `(`, the paren depth its `)` closes back to, and that `)`.
  let [ifAt, ifOpen, ifDepth, ifClose] = [-1, -1, -1, -1];
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if (text.startsWith('//', i)) break;
    if (text.startsWith('/*', i)) {
      const end = text.indexOf('*/', i + 2);
      if (end === -1) break;
      i = end + 2;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      i = skipQuoted(text, i);
      last = { kind: 'word', value: '' };
      continue;
    }
    if (c === '/' && (last === null || (last.kind === 'punct' && !')]}'.includes(last.value)) || (last.kind === 'word' && BEFORE_REGEX.has(last.value)))) {
      i = skipRegex(text, i);
      last = { kind: 'word', value: '' };
      continue;
    }
    if (WORD.test(c)) {
      let j = i;
      while (j < text.length && WORD.test(text[j])) j++;
      const word = text.slice(i, j);
      // A property or private name `true` is a name, not a literal.
      if (OPERATORS.has(word) && !(last?.kind === 'punct' && ['.', '?.', '#'].includes(last.value))) {
        return { col: i, from: word, to: OPERATORS.get(word) };
      }
      last = { kind: 'word', value: word, at: i };
      i = j;
      continue;
    }
    const punct = PUNCTUATORS.find((p) => text.startsWith(p, i)) ?? c;
    if (OPERATORS.has(punct)) return { col: i, from: punct, to: OPERATORS.get(punct) };
    if (punct === '(') {
      if (ifAt === -1 && last?.kind === 'word' && last.value === 'if') [ifAt, ifOpen, ifDepth] = [last.at, i, depth];
      depth++;
    } else if (punct === ')') {
      depth--;
      if (ifOpen !== -1 && ifClose === -1 && depth === ifDepth) ifClose = i;
    }
    last = { kind: 'punct', value: punct };
    i += punct.length;
  }
  if (ifClose === -1) return null;
  return { col: ifAt, from: text.slice(ifAt, ifClose + 1), to: `if (!(${text.slice(ifOpen + 1, ifClose)}))` };
}
