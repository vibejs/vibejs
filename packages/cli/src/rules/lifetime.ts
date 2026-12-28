import type { CallExpression, NewExpression, Node } from 'typescript/ast';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { names, type FunctionNode } from './names.ts';
import { pageParams } from './page-params.ts';

/** Objects that outlive every component. */
const GLOBAL =
  /^(?:(?:window|globalThis)(?:\.visualViewport)?|visualViewport|document(?:\.(?:body|documentElement))?|navigator\.\w+|(?:window\.)?matchMedia\(.*\))[?!]?$/s;
const CONNECTION = /^(?:WebSocket|EventSource|BroadcastChannel|Worker|SharedWorker)$/;
/** Words of code that stops an old run by itself. */
const GUARD = /cleanup|\baborted\b|\bsignal\b/i;

/** The names in a variable or a pattern. */
const wordsOf = (name: Node) => name.getText().split(/\W+/).filter(Boolean);

/**
 * VIBE8720: something that a component or a composable starts and that nothing stops, and a watcher
 * whose earlier run is not stopped: its timer still fires, or its slower answer wins. Code outside
 * of components, such as a listener in `main.ts`, lives as long as the page.
 */
export const lifetime: Rule = (ctx) => {
  const { ts, checker, report } = ctx;
  const n = names(ctx);
  const { isPage } = pageParams(ctx);
  const fail = (node: Node, what: string, fix: string) =>
    report(node, vibeError('VIBE8720', { what, fix }));

  /** Whether `node` runs for each instance of a component. */
  function isPerInstance(node: Node): boolean {
    if (node.getSourceFile().spanMap) return true;
    for (let f = n.outerFunction(node); f; f = n.outerFunction(f)) {
      const name = ts.isFunctionDeclaration(f)
        ? f.name
        : ts.isVariableDeclaration(f.parent)
          ? f.parent.name
          : undefined;
      if (/^use[A-Z]/.test(name?.getText() ?? '')) return true;
    }
    return false;
  }

  /** Whether other code gets the value of `node`, which can then stop it. */
  const isHandedOn = ({ parent: p }: Node) => ts.isReturnStatement(p) || ts.isArrowFunction(p);
  const isDropped = ({ parent: p }: Node) => ts.isExpressionStatement(p) || ts.isVoidExpression(p);

  /** Something that goes on until code of the same file stops it. */
  function checkStart(node: CallExpression | NewExpression, file: string): void {
    const api = n.calleeOf(node);
    const first = node.arguments?.at(0);
    const { expression: callee } = node;
    const target = ts.isPropertyAccessExpression(callee) ? callee.expression : undefined;
    if (api === 'setInterval') {
      if (!isDropped(node) && (isHandedOn(node) || /\bclearInterval\(/.test(file))) return;
      const owner = ts.findAncestor(node, ts.isClassDeclaration);
      const isUnref = ts.isPropertyAccessExpression(node.parent);
      if (owner?.modifiers?.some(ts.isDecorator) && !isUnref) {
        return fail(
          node,
          'Nothing stops this interval of a service, so it goes on after the app is closed, and a test or the server does not end',
          'Keep the id, `this.#timer = setInterval(…)`, and stop it in `onModuleDestroy()` with `clearInterval(this.#timer)`',
        );
      }
      if (!isPerInstance(node)) return;
      fail(
        node,
        'Nothing stops this interval, so it goes on after the component is gone, once more for each time that it was shown',
        'Keep the id, `const timer = setInterval(…)`, and stop it with `onScopeDispose(() => clearInterval(timer))`',
      );
    } else if (api === 'addEventListener' && first) {
      const on = target ? (n.callOf(target) ?? target).getText() : 'window';
      if (!GLOBAL.test(on) || /\b(?:once|signal)\b/.test(node.arguments?.at(2)?.getText() ?? ''))
        return;
      const event = ts.isStringLiteral(first) ? first.text : undefined;
      const removed = [...file.matchAll(/\bremoveEventListener\(\s*(?:['"`]([\w-]+))?/g)];
      if (removed.some(([, name]) => !event || !name || name === event)) return;
      if (!isPerInstance(node)) return;
      fail(
        node,
        `Nothing removes this listener from \`${target?.getText() ?? 'window'}\`, so it still runs after the component is gone`,
        'Remove it with the same function in `onScopeDispose(() => window.removeEventListener(…))`. Add it in `onMounted()`, because a server has no `window`',
      );
    } else if (api === 'observe' && first && /^(?:document|window)\b/.test(first.getText())) {
      if (/\.disconnect\(/.test(file) || !isPerInstance(node)) return;
      fail(
        node,
        `Nothing disconnects this observer of \`${first.getText()}\`, so it still runs after the component is gone`,
        'Call `disconnect()` in `onScopeDispose()`',
      );
    } else if (ts.isNewExpression(node) && CONNECTION.test(api)) {
      if (isHandedOn(node) || /\.(?:close|terminate)\(/.test(file) || !isPerInstance(node)) return;
      const declaration = checker.getSymbolAtLocation(callee)?.valueDeclaration?.resolve();
      // Not a class of the app or of a package with the same name.
      if (!/\/lib\.[\w.]+$/.test(declaration?.getSourceFile().fileName ?? '')) return;
      fail(
        node,
        `Nothing closes this \`${api}\`, so it stays open after the component is gone`,
        `Close it in \`onScopeDispose()\``,
      );
    }
  }

  /** The variables in `f` that hold the answer of a request, with the place where the answer is there. */
  function answers(f: FunctionNode): { names: string[]; from: number }[] {
    const found: { names: string[]; from: number }[] = [];
    n.walk(f, (node) => {
      // A module has one answer: `await import('./Docs.vibe')`.
      if (ts.isAwaitExpression(node) && !/^await import\(['"]/.test(node.getText())) {
        const d = ts.findAncestor(node, (a) => ts.isVariableDeclaration(a) || ts.isStatement(a));
        const isValue = d && ts.isVariableDeclaration(d);
        found.push({
          names: isValue ? wordsOf(d.name) : [],
          from: node.end,
        });
      }
      const callback =
        n.calleeOf(node) === 'then' && ts.isCallExpression(node) ? node.arguments.at(0) : undefined;
      if (callback && ts.isArrowFunction(callback)) {
        const all = callback.parameters.flatMap((p) => wordsOf(p.name));
        found.push({ names: all, from: callback.pos });
      }
      return !ts.isFunctionLike(node) || n.calleeOf(node.parent) === 'then';
    });
    return found;
  }

  /** The first assignment in `f` that puts an answer into a ref. */
  function lateWrite(f: FunctionNode): Node | undefined {
    const all = answers(f);
    let write: Node | undefined;
    const comparisons: Node[] = [];
    if (all.length) {
      n.walk(f, (node) => {
        if (!ts.isBinaryExpression(node)) return;
        const { left, right, operatorToken } = node;
        if (/^[!=]==?$/.test(operatorToken.getText())) {
          const isFixed = [left, right].some((e) =>
            /^(?:['"`\d]|null$|undefined$|true$|false$)/.test(e.getText()),
          );
          if (!isFixed && all.some(({ from }) => node.pos >= from)) comparisons.push(node);
        }
        if (!n.isWritten(left) || !left.getText().endsWith('.value')) return;
        const text = right.getText();
        const isAnswer = all.some(
          ({ names: list, from }) =>
            (right.pos < from && right.end >= from && /\bawait\b/.test(text)) ||
            (node.pos >= from &&
              list.some((name) => new RegExp(`(?<![.\\w])${name}\\b`).test(text))),
        );
        if (isAnswer) write ??= node;
      });
    }
    return comparisons.length ? undefined : write;
  }

  function checkWatcher(f: FunctionNode, file: string): void {
    const text = f.getText();
    if (GUARD.test(text)) return;
    n.walk(f, (node) => {
      if (ts.isFunctionLike(node)) return false;
      if (n.calleeOf(node) !== 'setTimeout' || !ts.isCallExpression(node)) return true;
      const delay = node.arguments.at(1)?.getText() ?? '0';
      if (delay === '0' || (!isDropped(node) && /\bclearTimeout\(/.test(file))) return true;
      fail(
        node,
        'A new change does not stop the timer of the change before it, so each one still runs, also after the component is gone',
        'Take `onCleanup`, the third parameter of the watcher, and write `onCleanup(() => clearTimeout(timer))`',
      );
      return true;
    });
    const write = lateWrite(f);
    if (!write) return;
    fail(
      write,
      'The watcher starts a request for each change, and the answers can come in another order: a slow old answer replaces the new one here',
      'Load with `useAsync((signal) => …)`, which follows what it reads, runs at the start and drops an old answer. Or stop the old run in `onCleanup`, the third parameter of the watcher',
    );
  }

  /** `onMounted(async () => { user.value = await load(props.id); })`. */
  function checkMounted(call: CallExpression, f: FunctionNode, file: string): void {
    if (isPage(call) || /\bwatch(?:Effect)?\(/.test(file) || GUARD.test(f.getText())) return;
    let prop: string | undefined;
    n.walk(f, (node) => {
      if (ts.isAwaitExpression(node) || n.calleeOf(node) === 'then') {
        n.walk(node, (child) => {
          prop ??= n.propOf(child);
        });
      }
      return prop === undefined;
    });
    if (prop === undefined || !lateWrite(f)) return;
    fail(
      call,
      `\`onMounted()\` loads once, so when \`${prop}\` changes the answer for the old one stays`,
      'Load with `useAsync((signal) => …)`, which runs again when a prop that it reads changes',
    );
  }

  return (node) => {
    if (!ts.isCallExpression(node) && !ts.isNewExpression(node)) return;
    const api = n.calleeOf(node);
    if (!/^(?:watch|watchEffect|onMounted|setInterval|addEventListener|observe)$/.test(api)) {
      if (!CONNECTION.test(api)) return;
    }
    const file = node.getSourceFile().text;
    if (ts.isNewExpression(node) || !/^(?:watch|onM)/.test(api)) return checkStart(node, file);
    const f = n.functionOf(node.arguments.at(api === 'watch' ? 1 : 0));
    if (!f) return;
    if (api === 'onMounted') checkMounted(node, f, file);
    else if (!/\bonce\b/.test(node.arguments.at(2)?.getText() ?? '')) checkWatcher(f, file);
  };
};
