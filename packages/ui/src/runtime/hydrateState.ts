// The hydration cursor and the server's range markers. A separate module so the app and the DOM
// helpers can read it without importing each other.
//
// A server render wraps the content of each block that codegen inserts before a template anchor
// in `<!--[-->` and `<!--]-->`. Hydration claims the server nodes in creation order: the root
// block from the container, and each inserted block from its range, which `enterHydrationRange`
// finds from the block's parent and anchor before the block is created. The walkers step over a
// range, so a claimed template is walked as it was written. A component that failed on the server,
// where an ancestor handled the error, is the comment `<!--!-->`, and hydration renders it anew.

/** Where claiming continues: `next` in `parent`, up to `end` (a range's `]`, or none). */
interface Cursor {
  parent: Node;
  next: Node | null;
  end: Node | null;
}

const OPEN = '[';
const CLOSE = ']';
/** The data of the comment that a server render writes for a component whose error an ancestor handled. */
export const FAILED = '!';

let cursors: Cursor[] = [];
let failed = false;

/** A running server render. The browser bundle has no code that creates one. */
export interface ServerRender {
  /** `setProp()` for a document that is written as HTML, which holds attributes only. */
  setProp(el: Element, key: string, v: unknown): void;
  /** The first error that no component handled, in an array. */
  error?: [unknown];
}

/** The server render that is running, if one is. */
export let serverRender: ServerRender | undefined;

const isMarker = (n: Node | null, data: string): n is Comment =>
  n?.nodeType === 8 && n.nodeValue === data;

const isText = (n: Node | null): n is Text => n?.nodeType === 3;

/** Whether `hydrate()` is currently claiming server nodes. */
export function isHydrating(): boolean {
  return cursors.length > 0;
}

/** Whether the client render disagreed with the server nodes. */
export function hydrationFailed(): boolean {
  return failed;
}

/** Records a mismatch. The render keeps the server node instead of writing over it. */
export function noteHydrationMismatch(): void {
  failed = true;
}

/** Whether a server render is writing range markers (see the module comment). */
export function isMarkingRanges(): boolean {
  return !!serverRender;
}

/** Starts or stops writing range markers, around a server render. */
export function markRanges(render: ServerRender | undefined): void {
  serverRender = render;
}

/**
 * When the next server node is the comment of a failed component, stops claiming, so that the
 * browser creates that component anew. Returns the comment and what continues the claiming after it.
 */
export function claimFailed(): [mark: Comment, resume: () => void] | undefined {
  const cursor = cursors.at(-1);
  const mark = cursor?.next ?? null;
  if (!isMarker(mark, FAILED)) return undefined;
  cursor!.next = mark.nextSibling;
  const claiming = cursors;
  cursors = [];
  return [mark, () => (cursors = claiming)];
}

/** The range markers that wrap inserted content on the server. */
export function rangeMarkers(): [Comment, Comment] {
  return [document.createComment(OPEN), document.createComment(CLOSE)];
}

/** `n`, or the node after the range that starts at `n` (and after any range right behind it). */
function skipRanges(n: Node | null): Node | null {
  while (isMarker(n, OPEN)) {
    let depth = 0;
    for (n = n.nextSibling; n; n = n.nextSibling) {
      if (isMarker(n, OPEN)) depth++;
      else if (isMarker(n, CLOSE) && depth-- === 0) break;
    }
    n = n?.nextSibling ?? null;
  }
  return n;
}

/** The first child of `n` that a template has, stepping over server ranges. */
export function hydratingChild(n: Node): Node | null {
  return skipRanges(n.firstChild);
}

/** The next sibling of `n` that a template has, stepping over server ranges. */
export function hydratingNext(n: Node): Node | null {
  return skipRanges(n.nextSibling);
}

/**
 * The next server node, which must have `nodeName`; `undefined` is a mismatch. A missing text
 * node is created in place: the server writes no node for an empty text.
 */
export function claimHydrationNode(nodeName: string): Node | undefined {
  const cursor = cursors.at(-1);
  if (!cursor) {
    failed = true;
    return undefined;
  }
  const node = cursor.next;
  if (nodeName === '#text' && !isText(node)) {
    const text = document.createTextNode('');
    cursor.parent.insertBefore(text, node);
    return text;
  }
  if (!node || node === cursor.end || node.nodeName !== nodeName) {
    failed = true;
    return undefined;
  }
  cursor.next = node.nextSibling;
  return node;
}

/** The text node of an interpolation in `el`, created when the server wrote an empty text. */
export function claimText(el: Node): Text {
  const first = el.firstChild;
  if (isText(first)) return first;
  return el.insertBefore(document.createTextNode(''), first);
}

/**
 * Claims the content of the block about to be inserted into `parent` before `anchor`: the server
 * range right before `anchor` (at the end of `parent` without one). A missing range is a mismatch.
 */
export function enterHydrationRange(parent: Node, anchor: Node | null): void {
  const end = anchor ? anchor.previousSibling : parent.lastChild;
  let start: Node | null = null;
  if (isMarker(end, CLOSE)) {
    let depth = 0;
    for (let n = end.previousSibling; n; n = n.previousSibling) {
      if (isMarker(n, CLOSE)) depth++;
      else if (isMarker(n, OPEN) && depth-- === 0) {
        start = n;
        break;
      }
    }
  }
  if (!start) failed = true;
  cursors.push({ parent, next: start?.nextSibling ?? null, end: start ? end : null });
}

/** Ends the range of an inserted block; content the client did not claim is a mismatch. */
export function exitHydrationRange(): void {
  const cursor = cursors.pop()!;
  if (cursor.next !== cursor.end) failed = true;
}

/** Starts claiming the children of `parent`. */
export function startHydration(parent: Element): void {
  cursors = [{ parent, next: parent.firstChild, end: null }];
  failed = false;
}

/** Whether the root claimed every server node of the container. */
export function hydrationComplete(): boolean {
  return cursors.length === 1 && cursors[0].next === null;
}

/** Stops claiming. Later renders write to the DOM again. */
export function stopHydration(): void {
  cursors = [];
  failed = false;
}
