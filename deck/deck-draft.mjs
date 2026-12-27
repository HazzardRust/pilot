/**
 * The draft (deck-in-memory L3, A5): the editable view `readDeck()` gives over the shared tree. It reads as the tree,
 * copies a part, and the parts above it, on the first edit there, and never changes the tree. `settle` makes the next
 * tree of it, in which every part no edit changed is the same object. The draft stays usable: a later edit and a
 * second `settle` keep both.
 */

/** Every object of a tree: frozen all the way down, so it is shared and never copied. */
const trees = new WeakSet();
/** Each draft's state: `base` as read, `copy` once edited, `kids` read before that, `up` the draft it was read from. */
const states = new WeakMap();
/** The tree part each object the caller made last settled to, so a second save shares it. */
const outs = new WeakMap();

const isObject = (value) => value !== null && typeof value === 'object';

/** Gives `state` its own copy, and every state above it; one that has a copy has them all the way up. */
function touch(state) {
  for (let at = state; at && !at.copy; at = at.up) {
    at.copy = Array.isArray(at.base) ? at.base.slice() : { ...at.base };
    for (const [key, kid] of at.kids) at.copy[key] = kid;
  }
}

function read(state, key) {
  const value = (state.copy ?? state.base)[key];
  if (!isObject(value) || !trees.has(value)) return value;
  if (!state.copy && state.kids.has(key)) return state.kids.get(key);
  const kid = draft(value, state);
  if (state.copy) state.copy[key] = kid;
  else state.kids.set(key, kid);
  return kid;
}

function draft(base, up) {
  const state = { base, copy: null, kids: new Map(), up };
  const now = () => state.copy ?? state.base;
  const refuse = () => false;
  // The target is only a shape: an empty list or object, so `Array.isArray` answers as for the tree.
  const proxy = new Proxy(Array.isArray(base) ? [] : {}, {
    get: (_, key) => read(state, key),
    has: (_, key) => key in now(),
    ownKeys: () => Reflect.ownKeys(now()),
    getOwnPropertyDescriptor(target, key) {
      if (!Object.hasOwn(now(), key)) return undefined;
      const fixed = Array.isArray(target) && key === 'length'; // as the target's own `length` is
      return { value: read(state, key), writable: true, enumerable: !fixed, configurable: !fixed };
    },
    set(_, key, value) {
      if (Object.hasOwn(now(), key) && Object.is(read(state, key), value)) return true;
      touch(state);
      state.copy[key] = value;
      return true;
    },
    deleteProperty(_, key) {
      if (!Object.hasOwn(now(), key)) return true;
      touch(state);
      return delete state.copy[key];
    },
    // Left to the target these would be lost without a word.
    defineProperty: refuse,
    preventExtensions: refuse,
    setPrototypeOf: refuse,
  });
  states.set(proxy, state);
  return proxy;
}

/** Whether `next` holds exactly what `last` does. */
function same(last, next) {
  const keys = Object.keys(next);
  return isObject(last) && Object.keys(last).length === keys.length && keys.every((key) => Object.hasOwn(last, key) && last[key] === next[key]);
}

/** `value` as a tree part: itself when it is one, else a frozen copy, or the part it last settled to if it holds the same. */
function frozen(value) {
  if (!isObject(value) || trees.has(value)) return value;
  const state = states.get(value);
  if (state && !state.copy) return state.base;
  const from = state?.copy ?? value;
  const next = Array.isArray(from) ? from.map(frozen) : Object.fromEntries(Object.entries(from).map(([key, inner]) => [key, frozen(inner)]));
  const last = outs.get(value) ?? state?.base;
  if (same(last, next)) return last;
  trees.add(Object.freeze(next));
  outs.set(value, next);
  return next;
}

/** An editable view over `tree`, which no edit reaches. */
export function draftOf(tree) {
  return draft(frozen(tree), null);
}

/** The state of `whole`, refused when it is no draft `draftOf` gave. */
function wholeState(whole) {
  const state = states.get(whole);
  if (!state || state.up) throw new TypeError('only a deck that readDeck() gave can be saved');
  return state;
}

/** The tree `whole` was read from, or the one it last settled to: what its next save is made over. */
export function baseOf(whole) {
  const { base } = wholeState(whole);
  return outs.get(whole) ?? base;
}

/** The tree `whole`, a draft `draftOf` gave, now stands for. */
export function settle(whole) {
  wholeState(whole);
  return frozen(whole);
}
