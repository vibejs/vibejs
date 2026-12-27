import { setActiveSub } from '../reactivity/core.ts';
import { activeEffectScope, EffectScopeImpl } from '../reactivity/effectScope.ts';
import type { EffectScope } from '../reactivity/effectScope.ts';
import { isObject } from '../shared.ts';
import {
  FAILED,
  claimHydrationNode,
  enterHydrationRange,
  exitHydrationRange,
  isHydrating,
  isMarkingRanges,
  noteHydrationMismatch,
  rangeMarkers,
} from './hydrateState.ts';
import { callHooks, ComponentInstance } from './instance.ts';
import { renderEffect } from './renderEffect.ts';
import { queuePostFlushCb } from './scheduler.ts';

/**
 * What a render function returns and `insert()` places: a node, a fragment, a component or a
 * list of blocks.
 */
export type Block = Node | Fragment | ComponentInstance | Block[];

/**
 * Dynamic content (`v-if`, `v-for`, `:key`): its current nodes, the comment that marks its end
 * and the effect scope that owns its current content.
 */
export class Fragment {
  nodes: Block = [];
  /** Hydration replaces it with the server's comment once the first content is claimed. */
  anchor: Comment = document.createComment('');
  scope?: EffectScope;
}

/**
 * While hydrating, makes the server comment after the content just claimed `frag`'s anchor. The
 * comment holds the `branch` that the server chose; another one is a mismatch.
 */
export function claimFragmentAnchor(frag: Fragment, branch = ''): void {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- claimed by its node name
  const anchor = claimHydrationNode('#comment') as Comment | undefined;
  if (!anchor) return;
  if (anchor.data !== branch) noteHydrationMismatch();
  frag.anchor = anchor;
}

/** What `value` chooses in a fragment, as comment data: a component by its name, others by truth. */
function branchOf(value: unknown): string {
  if (isObject(value) && typeof value.name === 'string') return value.name.replaceAll(/\W/g, '');
  return value ? '1' : '';
}

/**
 * Hydration: the next block is inserted into `parent` before `anchor` (at the end without one),
 * so its content is claimed from the server range there. Codegen calls it right before it
 * creates each block it inserts; it does nothing outside hydration.
 */
export function enter(parent: ParentNode, anchor: Node | null = null): void {
  if (isHydrating()) enterHydrationRange(parent, anchor);
}

/** A fragment whose content is swapped as a whole: `v-if`, `:key`, a slot or a dynamic component. */
export class SwitchFragment extends Fragment {
  /** Runs with the new content, in its scope, after each swap; fallthrough attributes use it. */
  onSwap?: (nodes: Block) => void;
}

/**
 * Inserts the nodes of `b` into `parent` before `anchor` (at the end without one); a fragment's
 * nodes go first, then its own anchor. Codegen inserts each dynamic block before the comment
 * that the template holds for it. The first insert of a component mounts it: its `beforeMount`
 * hooks run before its nodes are inserted, and its `mounted` hooks are queued after the hooks
 * of the components it holds.
 */
export function insert(b: Block, parent: ParentNode, anchor: Node | null = null): void {
  if (isHydrating()) {
    insertBlock(b, parent, anchor);
    exitHydrationRange();
  } else if (isMarkingRanges()) {
    // A server render marks where inserted content starts and ends, so hydration can find it.
    const [open, close] = rangeMarkers();
    parent.insertBefore(open, anchor);
    insertBlock(b, parent, anchor);
    parent.insertBefore(close, anchor);
  } else insertBlock(b, parent, anchor);
}

/**
 * `insert` without range markers, for the runtime's own moves. While hydrating, the nodes are
 * already in place, so only components mount.
 */
export function insertBlock(b: Block, parent: ParentNode, anchor: Node | null = null): void {
  if (b instanceof Node) {
    if (!isHydrating()) parent.insertBefore(b, anchor);
  } else if (Array.isArray(b)) for (const item of b) insertBlock(item, parent, anchor);
  else if (b instanceof Fragment) {
    insertBlock(b.nodes, parent, anchor);
    if (!isHydrating()) parent.insertBefore(b.anchor, anchor);
  } else if (b.isMounted) insertBlock(b.block, parent, anchor);
  else {
    callHooks(b, 'beforeMount');
    insertBlock(b.failed ? document.createComment(FAILED) : b.block, parent, anchor);
    b.isMounted = true;
    queuePostFlushCb(() => {
      if (!b.isUnmounted) callHooks(b, 'mounted');
    });
  }
}

/** Removes the nodes of `b` from the DOM. It is the only place that removes rendered nodes. */
export function removeNodes(b: Block): void {
  if (b instanceof Node) b.parentNode?.removeChild(b);
  else if (Array.isArray(b)) for (const item of b) removeNodes(item);
  else if (b instanceof Fragment) {
    removeNodes(b.nodes);
    removeNodes(b.anchor);
  } else removeNodes(b.block);
}

/** The first DOM node of `b`, if it has one. */
export function firstNode(b: Block): Node | undefined {
  if (b instanceof Node) return b;
  if (b instanceof ComponentInstance) return firstNode(b.block);
  if (!Array.isArray(b)) return firstNode(b.nodes) ?? b.anchor;
  for (const item of b) {
    const node = firstNode(item);
    if (node) return node;
  }
  return undefined;
}

/**
 * Runs `render` untracked in a new effect scope, a child of `owner` (the scope that was active
 * when the fragment was created), and returns the scope and the block. If `render` throws, the
 * new scope stops before the error propagates.
 */
export function build(
  owner: EffectScopeImpl | undefined,
  render: () => Block,
): [EffectScopeImpl, Block] {
  const prevSub = setActiveSub(undefined);
  try {
    const scope = owner ? owner.run(() => new EffectScopeImpl())! : new EffectScopeImpl();
    try {
      return [scope, scope.run(render)!];
    } catch (e) {
      scope.stop();
      throw e;
    }
  } finally {
    setActiveSub(prevSub);
  }
}

/** A fragment that rebuilds its content with `pick(value)` whenever `get()` changes (`Object.is`). */
export function createSwitch<T>(
  get: () => T,
  pick: (value: T) => (() => Block) | undefined,
): SwitchFragment {
  const frag = new SwitchFragment();
  const owner = activeEffectScope;
  let first = true;
  let current: T | undefined;
  renderEffect(() => {
    const value = get();
    if (!first && Object.is(value, current)) return;
    const initial = first;
    first = false;
    current = value;
    frag.scope?.stop();
    removeNodes(frag.nodes);
    const render = pick(value);
    [frag.scope, frag.nodes] = render
      ? build(owner, () => {
          const nodes = render();
          frag.onSwap?.(nodes);
          return nodes;
        })
      : [undefined, []];
    if (initial && isHydrating()) {
      claimFragmentAnchor(frag, branchOf(value));
      return;
    }
    if (initial && isMarkingRanges()) frag.anchor.data = branchOf(value);
    const parent = frag.anchor.parentNode;
    if (parent) insertBlock(frag.nodes, parent, frag.anchor);
  });
  return frag;
}

/**
 * `v-if`: renders `then` while `cond()` is truthy, else `otherwise`. The branch is rebuilt only
 * when the truthiness changes; the old branch's effects stop before its nodes are removed.
 * Codegen compiles `v-else-if` to a nested `createIf` in `otherwise`.
 */
export function createIf(
  cond: () => unknown,
  then: () => Block,
  otherwise?: () => Block,
): Fragment {
  return createSwitch(
    () => !!cond(),
    (ok) => (ok ? then : otherwise),
  );
}

/**
 * `:key` outside `v-for`: rebuilds `render` whenever `key()` changes (`Object.is`). Codegen
 * compiles `<el :key="k">` to `createKeyed(() => k, () => el)`.
 */
export function createKeyed(key: () => unknown, render: () => Block): Fragment {
  return createSwitch(key, () => render);
}
