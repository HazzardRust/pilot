/** The stand-in page of the media tests: the least of an element and of a document that `ui/js/media.mjs` touches. */

/** The least element `media.mjs` touches: attributes, children, a few selectors, `closest`, and a move. */
export class Node {
  constructor(tag, attributes = {}, children = []) {
    this.tag = tag;
    this.attributes = { ...attributes };
    this.children = [];
    this.parentNode = null;
    this.text = '';
    for (const child of children) this.append(child);
  }
  append(child) {
    if (typeof child === 'string') this.text += child;
    else {
      child.parentNode = this;
      this.children.push(child);
    }
    return this;
  }
  getAttribute(name) {
    return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null;
  }
  hasAttribute(name) {
    return Object.hasOwn(this.attributes, name);
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }
  /** A comma list of descendant chains, each part a tag, a class and an attribute at most: `[data-media] a.image`. */
  matches(selector) {
    return selector.split(',').some((one) => {
      const parts = one.trim().split(/\s+/);
      const [, tag, named, attribute, value] = /^(\w*)(?:\.([\w-]+))?(?:\[([\w-]+)(?:="([^"]*)")?\])?$/.exec(parts.pop());
      if (tag && tag !== this.tag) return false;
      if (named && !(this.className ?? this.getAttribute('class') ?? '').split(' ').includes(named)) return false;
      if (attribute && (value === undefined ? !this.hasAttribute(attribute) : this.getAttribute(attribute) !== value)) return false;
      return parts.length === 0 || Boolean(this.parentNode?.closest(parts.join(' ')));
    });
  }
  get firstChild() {
    return this.children[0] ?? null;
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child);
    this.append(child);
    return child;
  }
  removeChild(child) {
    this.children.splice(this.children.indexOf(child), 1);
    child.parentNode = null;
  }
  cloneNode() {
    const copy = new Node(this.tag, this.attributes, this.children.map((child) => child.cloneNode()));
    copy.text = this.text;
    return copy;
  }
  addEventListener(type, listener) {
    if (type === 'click') this.click = listener;
  }
  focus() {}
  showModal() {
    this.open = true;
  }
  close() {
    this.open = false;
  }
  querySelectorAll(selector) {
    const found = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  closest(selector) {
    for (let node = this; node; node = node.parentNode) if (node.matches(selector)) return node;
    return null;
  }
  contains(node) {
    return node === this || this.children.some((child) => child.contains(node));
  }
  replaceChild(fresh, old) {
    if (fresh.parentNode) fresh.parentNode.children.splice(fresh.parentNode.children.indexOf(fresh), 1);
    this.children[this.children.indexOf(old)] = fresh;
    fresh.parentNode = this;
    old.parentNode = null;
  }
  get textContent() {
    return this.text + this.children.map((child) => child.textContent).join('');
  }
  set textContent(words) {
    this.text = words;
  }
}

/** A document that hands its listeners back, so a test can fire an event the way a browser would. */
export function aDocument() {
  const heard = [];
  return {
    heard,
    addEventListener: (type, listener, capture) => heard.push({ type, listener, capture: Boolean(capture) }),
    fire(type, target, more = {}) {
      for (const one of heard) if (one.type === type) one.listener({ type, target, ...more });
    },
  };
}
