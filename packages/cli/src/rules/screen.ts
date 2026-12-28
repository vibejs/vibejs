import type { Expression, Node } from 'typescript/ast';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { names, type FunctionNode } from './names.ts';
import { pageParams } from './page-params.ts';
import { template } from './template.ts';
import { isRefType } from './types.ts';

/** What a browser answers without telling anybody when the answer changes. */
const SILENT =
  /^(?:Date\.now\(\)|new Date\(\)|performance\.now\(\)|(?:window\.)?(?:localStorage|sessionStorage)\.(?:getItem\(.*\)|(?!setItem|removeItem|clear)\w+)|navigator\.onLine|(?:window\.)?(?:inner(?:Width|Height)|scroll[XY]|devicePixelRatio)|document\.(?:hidden|visibilityState|title|cookie|activeElement|fullscreenElement)|(?:window\.)?location\.(?:href|pathname|search|hash)|(?:window\.)?matchMedia\(.*\)\.matches)$/s;
const CLOCK = /^(?:Date|new Date|performance)/;
/** Array methods that run their callback at once. */
const RUNS_NOW =
  /^(?:forEach|map|flatMap|filter|find|findLast|findIndex|some|every|reduce|sort|toSorted)$/;
const TEXT = /^(?:textContent|innerText|innerHTML)$/;
/** An empty start value: `ref()`, `ref('')`, `ref([])`. */
const EMPTY = /^(?:|''|""|0|false|null|undefined|\[\]|\{\})$/;

const lineOf = (node: Node) => {
  const { spanMap, originalText } = node.getSourceFile();
  const { position } = spanMap?.virtualToOriginalPosition(node.getStart()) ?? {
    position: node.getStart(),
  };
  return originalText.slice(0, position).split('\n').length;
};

const text = (node: Node) => node.getText().replace(/\s+/g, ' ');

/** Whether the template of `source` writes the content of the first element with `attribute`. */
function isFilled(source: string, attribute: RegExp): boolean {
  for (const { 0: tag, 1: name, index } of source.matchAll(
    /<([\w-]+)(?:\s(?:"[^"]*"|'[^']*'|[^"'>])*)?>/g,
  )) {
    if (!attribute.test(tag) || tag.endsWith('/>')) continue;
    if (/\sv-(?:text|html)=/.test(tag)) return true;
    const rest = source.slice(index + tag.length);
    let depth = 1;
    for (const { 0: other, index: end } of rest.matchAll(new RegExp(`</?${name}\\b[^>]*>`, 'g'))) {
      depth += other.startsWith('</') ? -1 : other.endsWith('/>') ? 0 : 1;
      if (!depth) return /\{\{|<[^>]*\s(?:v-|:|@)|<[A-Z]/.test(rest.slice(0, end));
    }
  }
  return false;
}

/**
 * VIBE8719: the code changes something that the page shows, or reads something that changes, in a
 * way that vibe.js does not see: a plain `let`, the clock or the storage in a `computed()`, a read
 * after the first `await` of a loader, a changed field for a watcher without `deep`, a value that a
 * watcher fills only after the first change, and a text that the template owns.
 */
export const screen: Rule = (ctx) => {
  const { ts, checker, report } = ctx;
  const { isInTemplate, writesInTemplate } = template(ctx);
  const n = names(ctx);
  const { isFixed } = pageParams(ctx);
  const isRef = (node: Node) => isRefType(checker.getTypeAtLocation(node));
  const fail = (node: Node, what: string, fix: string) =>
    report(node, vibeError('VIBE8719', { what, fix }));

  /** `let busy = false` that the template shows and a function changes. */
  function checkLet(name: Node): void {
    const uses = n.usesOf(name);
    const write = uses.find((use) => n.isWritten(use) && n.outerFunction(use));
    const isShown = uses.some((use) =>
      isInTemplate(use)
        ? !n.outerFunction(use)
        : ts.findAncestor(use, (a) => n.calleeOf(a) === 'computed') !== undefined,
    );
    if (!write || !isShown) return;
    const it = name.getText();
    fail(
      write,
      `\`${it}\` is a plain variable, so nothing tells the page that it changes here`,
      `Hold it in a ref, \`const ${it} = ref(…)\`, and change \`${it}.value\``,
    );
  }

  /** `computed(() => Date.now() - start)`. */
  function checkSources(argument: Node): void {
    const object = ts.isObjectLiteralExpression(argument) ? argument.properties : [];
    const get = object.find((p) => 'name' in p && p.name.getText() === 'get') ?? argument;
    // `void tick.value;` is a read that makes the value new.
    const ticks: Node[] = [];
    const found: Node[] = [];
    n.walk(get, (node) => {
      if (ts.isExpressionStatement(node)) {
        const e = ts.isVoidExpression(node.expression)
          ? node.expression.expression
          : node.expression;
        if (ts.isPropertyAccessExpression(e)) ticks.push(e);
      }
      if (
        !ts.isCallExpression(node) &&
        !ts.isNewExpression(node) &&
        !ts.isPropertyAccessExpression(node)
      )
        return true;
      if (!SILENT.test(text(node))) return true;
      const p = node.parent;
      // A default for a missing value, and a year, which stays as long as the page is open.
      const isDefault = ts.findAncestor(
        node,
        (a) =>
          ts.isBinaryExpression(a) &&
          a.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
          a.right.pos <= node.pos &&
          a.pos > argument.pos,
      );
      const isYear = ts.isPropertyAccessExpression(p) && p.name.text === 'getFullYear';
      if (!isDefault && !isYear) found.push(node);
      return false;
    });
    if (ticks.length) return;
    for (const node of found) {
      const source = text(node);
      fail(
        node,
        `\`computed()\` reads \`${source}\`, which reports no change, so the value stays as it was`,
        CLOCK.test(source)
          ? 'Keep the time in a ref, `const now = ref(Date.now())`, that an interval updates, and read `now.value` here'
          : 'Keep the value in a ref, read the ref here, and write both where the value changes. For something that the browser changes, update the ref in its event',
      );
    }
  }

  /** The node that ends with a `return` or `throw` around `wait`: the code after it did not wait. */
  function reach(wait: Node, body: Node): Node {
    for (let a = wait.parent; a !== body; a = a.parent) {
      if (ts.isReturnStatement(a) || ts.isThrowStatement(a)) return a;
      const last = ts.isBlock(a) ? a.statements.at(-1) : undefined;
      if (last && (ts.isReturnStatement(last) || ts.isThrowStatement(last))) return a;
    }
    return body;
  }

  /** The state of this component that `node` reads: `q.value`, a prop or the route. */
  function stateOf(node: Node): string | undefined {
    const prop = n.propOf(node);
    if (prop !== undefined) return prop;
    if (ts.isPropertyAccessExpression(node)) {
      const call = n.calleeOf(n.callOf(node.expression));
      if (call === 'useRoute') return isFixed(node) ? undefined : text(node);
      if (node.name.text !== 'value' || !/^(?:ref|shallowRef|computed|defineModel)$/.test(call)) {
        return undefined;
      }
      return text(node);
    }
    return undefined;
  }

  /** `useAsync(async () => { await ready(); return load(q.value); })`. */
  function checkAfterAwait(f: FunctionNode, api: string): void {
    const { body } = f;
    if (!body || !/^async\b/.test(f.getText())) return;
    const waits: { from: number; region: Node }[] = [];
    const reads: { node: Node; state: string; isLate: boolean }[] = [];
    const written = new Set<string>();
    n.walk(f, (node) => {
      if (ts.isFunctionLike(node)) {
        // A callback of an array method runs at once.
        return ts.isCallExpression(node.parent) && RUNS_NOW.test(n.calleeOf(node.parent));
      }
      if (ts.isAwaitExpression(node)) waits.push({ from: node.end, region: reach(node, body) });
      const state = stateOf(node);
      if (state === undefined) return true;
      if (n.isWritten(node) || n.isChangedInside(node)) written.add(state);
      reads.push({ node, state, isLate: false });
      return false;
    });
    for (const read of reads) {
      const { pos } = read.node;
      read.isLate = waits.some(({ from, region }) => pos >= from && pos < region.end);
    }
    const tracked = new Set(reads.filter((r) => !r.isLate).map((r) => r.state));
    for (const { node, state, isLate } of reads) {
      if (!isLate || tracked.has(state) || written.has(state)) continue;
      tracked.add(state);
      fail(
        node,
        `\`${api}()\` watches only what its function reads before the first \`await\`, and \`${state}\` is read after it, so a change of it loads nothing`,
        `Read it before the first \`await\`: \`const value = ${state};\``,
      );
    }
  }

  /** The ref `x` in `watch(x, …)` and `watch(() => x.value, …)`. */
  function watched(source: Node): Node | undefined {
    if (ts.isIdentifier(source)) return isRef(source) ? source : undefined;
    const body = ts.isArrowFunction(source) ? n.bare(source.body) : undefined;
    return body &&
      ts.isPropertyAccessExpression(body) &&
      body.name.text === 'value' &&
      ts.isIdentifier(body.expression)
      ? body.expression
      : undefined;
  }

  /** `watch(form, save)` while the file only ever changes `form.value.name`. */
  function checkFields(call: Node, source: Node): void {
    const x = watched(source);
    if (!x || !/^(?:ref|defineModel)$/.test(n.calleeOf(n.callOf(x)))) return;
    const name = ts.getNameOfDeclaration(n.declarationOf(x))!;
    const uses = n.usesOf(name);
    const writes = writesInTemplate(name);
    // Something else gives the ref a new object, or can do it: then the watcher waits for that.
    const isReplaced =
      writes.some(n.isWritten) ||
      uses.some((use) => {
        const p = use.parent;
        if (isInTemplate(use)) return false;
        if (!ts.isPropertyAccessExpression(p)) return n.calleeOf(p) !== 'watch';
        // `form.value = { ...form.value, name }` changes a field too.
        const next = n.isWritten(p) && ts.isBinaryExpression(p.parent) ? text(p.parent.right) : '';
        return n.isWritten(p) && !next.startsWith(`{ ...${text(p)}`);
      });
    if (isReplaced) return;
    const isOutside = (use: Node) => use.pos < call.pos || use.end > call.end;
    const change = [
      ...uses.filter(isOutside).map((use) => (isInTemplate(use) ? use : use.parent)),
      ...writes,
    ].find(n.isChangedInside);
    if (!change) return;
    const it = name.getText();
    // `__vibe_w.form` has no place of its own, its name has one.
    const line = lineOf(ts.isPropertyAccessExpression(change) ? change.name : change);
    fail(
      call,
      `\`watch()\` sees only a new object in \`${it}\`, and line ${line} changes something inside of it, so the watcher does not run`,
      `Add \`{ deep: true }\` as the third argument, or watch the field, \`() => ${it}.value.field\``,
    );
  }

  /** `watch(() => project.budget, (value) => { label.value = format(value); })`. */
  function checkDerived(call: Node, f: FunctionNode): void {
    let e: Node | undefined = f.body && n.bare(f.body);
    if (e && ts.isBlock(e)) {
      const [only] = e.statements;
      e = e.statements.length === 1 && ts.isExpressionStatement(only) ? only.expression : undefined;
    }
    if (!e || !ts.isBinaryExpression(e) || !n.isWritten(e.left)) return;
    const { left, right } = e;
    if (!ts.isPropertyAccessExpression(left) || left.name.text !== 'value') return;
    const init = n.callOf(left.expression);
    if (!init || !/^(?:ref|shallowRef)$/.test(n.calleeOf(init))) return;
    if (!EMPTY.test(init.arguments.map(text).join())) return;
    const parameters = f.parameters.map((p) => p.name.getText());
    const uses = (name: string) =>
      new RegExp(`(?<![.\\w$])${name}(?![\\w$])`).test(right.getText());
    if (parameters.length !== 1 || !/^\w+$/.test(parameters[0]) || !uses(parameters[0])) return;
    const name = ts.getNameOfDeclaration(n.declarationOf(left.expression))!;
    const others = n.usesOf(name).filter((use) => use.pos !== left.expression.pos);
    const isOnlyRead = others.every(
      (use) =>
        isInTemplate(use) ||
        (ts.isPropertyAccessExpression(use.parent) &&
          !n.isWritten(use.parent) &&
          !n.isChangedInside(use.parent)),
    );
    if (!isOnlyRead || writesInTemplate(name).length) return;
    const it = name.getText();
    fail(
      call,
      `\`watch()\` runs only after a change, so \`${it}\` is empty until then`,
      `Compute it: \`const ${it} = computed(() => …)\``,
    );
  }

  /** The template refs and selectors that name the element `e` of this component. */
  function elementOf(e: Node): RegExp | undefined {
    const node = n.bare(e);
    const at = ts.isPropertyAccessExpression(node) ? node.expression : node;
    const call = ts.isCallExpression(node) ? node : n.callOf(at);
    const first = call?.arguments.at(0);
    if (!first || !ts.isStringLiteral(first)) return undefined;
    const callee = n.calleeOf(call);
    const word = `(?:[^"]*\\s)?${first.text.replace(/^[.#]/, '')}(?:\\s[^"]*)?`;
    if (/[^\w.#-]|.[.#]/.test(first.text)) return undefined;
    if (callee === 'useTemplateRef') return new RegExp(`\\sref="${first.text}"`);
    if (callee === 'getElementById') return new RegExp(`\\sid="${first.text}"`);
    if (callee !== 'querySelector') return undefined;
    if (first.text.startsWith('.')) return new RegExp(`\\sclass="${word}"`);
    return first.text.startsWith('#') ? new RegExp(`\\sid="${word}"`) : undefined;
  }

  /** `document.querySelector('.total').textContent = …`. */
  function checkText(left: Expression): void {
    if (!ts.isPropertyAccessExpression(left) || !TEXT.test(left.name.text)) return;
    const { spanMap, originalText } = left.getSourceFile();
    const attribute = spanMap && elementOf(left.expression);
    if (!attribute || !isFilled(originalText, attribute)) return;
    fail(
      left,
      `The template fills this element, and \`${left.name.text}\` replaces what it wrote, so the page never shows a new value there`,
      'Keep the text in a ref, and show the ref in the template',
    );
  }

  return (node) => {
    if (ts.isVariableDeclaration(node)) {
      const list = node.parent;
      if (
        ts.isIdentifier(node.name) &&
        /^let\b/.test(list.getText()) &&
        ts.isSourceFile(list.parent.parent) &&
        node.getSourceFile().spanMap
      ) {
        checkLet(node.name);
      }
    } else if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind === ts.SyntaxKind.EqualsToken) checkText(node.left);
    } else if (ts.isCallExpression(node)) {
      const api = n.calleeOf(node);
      const [first, second, options] = [0, 1, 2].map((i) => node.arguments.at(i));
      if (!first) return;
      if (api === 'computed') checkSources(first);
      else if (/^(?:useAsync|watchEffect)$/.test(api)) {
        const f = n.functionOf(first);
        if (f) checkAfterAwait(f, api);
      } else if (api === 'watch' && second) {
        const given = options?.getText() ?? '';
        if (!/\bdeep\b/.test(given)) checkFields(node, first);
        const f = /\bimmediate\b/.test(given) ? undefined : n.functionOf(second);
        if (f) checkDerived(node, f);
      }
    }
  };
};
