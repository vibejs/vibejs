import type { ElementNode } from '@usevibejs/compiler';
import type { Expression, Node } from 'typescript/ast';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { directive, elements, value } from './markup.ts';

/** What a handler does with its event, which is over when the handler waits. */
const LATE = new Set(['preventDefault', 'stopPropagation', 'stopImmediatePropagation']);

/** Reports a handler that does nothing, and an event or a template ref that is read too late or too early. */
export const deadHandler: Rule = ({ ts, checker, template, report }) => {
  const dead = (node: Node, problem: string, fix: string) =>
    report(node, vibeError('VIBE8723', { problem, fix }));

  /** The body of the function that runs `node`, or undefined at the top of a file. */
  function bodyOf(node: Node) {
    let at = node.parent;
    while (!ts.isSourceFile(at)) {
      if (ts.isFunctionLikeDeclaration(at)) return at.body;
      at = at.parent;
    }
    return undefined;
  }

  /** Calls `cb` for each node under `node` that the same function runs. */
  function each(node: Node, cb: (node: Node) => void) {
    cb(node);
    node.forEachChild((child) => {
      if (!ts.isFunctionLike(child)) each(child, cb);
    });
  }

  const isEffect = (n: Node): boolean =>
    ts.isCallExpression(n) ||
    ts.isNewExpression(n) ||
    ts.isAwaitExpression(n) ||
    ts.isDeleteExpression(n) ||
    ts.isTaggedTemplateExpression(n) ||
    ts.isPostfixUnaryExpression(n) ||
    (ts.isPrefixUnaryExpression(n) && /^(?:\+\+|--)/.test(n.getText())) ||
    (ts.isBinaryExpression(n) && /^(?:[^=!<>]*|<<|>>>?)=$/.test(n.operatorToken.getText())) ||
    (ts.isStatement(n) && !ts.isExpressionStatement(n) && !ts.isBlock(n));

  function hasEffect(node: Node): boolean {
    let effect = false;
    if (ts.isFunctionLike(node)) return effect;
    each(node, (n) => {
      if (isEffect(n)) effect = true;
    });
    return effect;
  }

  /** `@click="() => save"`, `@click="open"` as `() => { open === true }`. */
  function handler(node: Node) {
    if (!ts.isPropertyAssignment(node) || !/^on[A-Z]/.test(node.name.getText())) return;
    if (node.getSourceFile().spanMap === undefined) return;
    let top: Node = node;
    while (!ts.isSourceFile(top.parent)) top = top.parent;
    const { initializer } = node;
    if (!ts.isBlock(top) || !ts.isArrowFunction(initializer)) return;
    const { body } = initializer;
    if (ts.isBlock(body) ? body.statements.length === 0 : ts.isVoidExpression(body)) return;
    if (hasEffect(body)) return;
    const shown = body.getText().replace(/^\{\s*|\s*\}$/g, '');
    const callable = checker.getTypeAtLocation(ts.isBlock(body) ? initializer : body);
    const calls = !ts.isBlock(body) && callable.getCallSignatures().length > 0;
    dead(
      ts.isBlock(body) ? body.statements[0] : body,
      calls
        ? `This handler returns the function \`${shown}\` and never calls it`
        : `This handler computes \`${shown}\` and does nothing with it`,
      calls ? `Call it, as in \`${shown}()\`` : 'Call a function or change the state in it',
    );
  }

  /** Whether `wait`, an `await` before `node`, can have run when `node` runs. */
  function follows(wait: Node, node: Node): boolean {
    let from = wait;
    while (!(from.parent.getStart() <= node.getStart() && from.parent.getEnd() >= node.getEnd())) {
      from = from.parent;
      if (ts.isBlock(from) && from.statements.length > 0) {
        const last = from.statements.at(-1)!;
        if (ts.isReturnStatement(last) || ts.isThrowStatement(last)) return false;
      }
      if (ts.isReturnStatement(from) || ts.isThrowStatement(from)) return false;
    }
    const { parent } = from;
    if (ts.isIfStatement(parent)) return from === parent.expression;
    if (ts.isConditionalExpression(parent)) return from === parent.condition;
    // One case of a `switch` does not run after another one.
    return !ts.isCaseBlock(parent) && from !== node;
  }

  const isDomEvent = (e: Expression): boolean => {
    const type = checker.getNonNullableType(checker.getTypeAtLocation(e));
    const declared = type.getProperty('currentTarget')?.valueDeclaration?.resolve();
    return declared !== undefined && /\/lib\.dom\b[^/]*$/.test(declared.getSourceFile().fileName);
  };

  function lateEvent(node: Node) {
    if (!ts.isPropertyAccessExpression(node)) return;
    const name = node.name.text;
    if (name === 'currentTarget' ? false : !LATE.has(name) || !ts.isCallExpression(node.parent))
      return;
    const body = bodyOf(node);
    if (!body) return;
    const waits: Node[] = [];
    each(body, (n) => {
      if (ts.isAwaitExpression(n) && n.getEnd() <= node.getStart()) waits.push(n);
    });
    if (!waits.some((wait) => follows(wait, node)) || !isDomEvent(node.expression)) return;
    const event = node.expression.getText();
    dead(
      node,
      name === 'currentTarget'
        ? `\`${name}\` is null after an \`await\`, because the event is over`
        : `\`${name}()\` does nothing after an \`await\`, because the browser has already handled the event`,
      name === 'currentTarget'
        ? `Read it before the first \`await\`: \`const element = ${event}.currentTarget\``
        : `Call it before the first \`await\`${name === 'preventDefault' ? ', or write `.prevent` in the template' : ''}`,
    );
  }

  /** The name of the template ref that `node` reads, as in `box.value`. */
  function refRead(node: Node): { name: string; variable: string } | undefined {
    if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'value') return undefined;
    if (!ts.isIdentifier(node.expression)) return undefined;
    const variable = node.expression.text;
    for (const s of node.getSourceFile().statements) {
      if (!ts.isVariableStatement(s)) continue;
      for (const { name, initializer: init } of s.declarationList.declarations) {
        if (name.getText() !== variable || !init || !ts.isCallExpression(init)) continue;
        const key = init.arguments.at(0);
        if (init.expression.getText() === 'useTemplateRef' && key && ts.isStringLiteral(key)) {
          return { name: key.text, variable };
        }
      }
    }
    return undefined;
  }

  /** The state whose change makes the element with the ref `name` appear, as in `v-if="open"`. */
  function conditions(node: Node, name: string): string[] {
    const found: string[] = [];
    for (const [el, ancestors] of elements(template(node.getSourceFile())?.children ?? [])) {
      if (value(el, 'ref') !== name) continue;
      for (const e of [el, ...ancestors] satisfies ElementNode[]) {
        const condition = directive(e, 'if')?.exp?.content.trim();
        if (condition && /^[\w$]+$/.test(condition)) found.push(condition);
      }
    }
    return found;
  }

  function earlyRef(node: Node) {
    const read = refRead(node);
    if (!read) return;
    const body = bodyOf(node);
    if (!body) {
      dead(
        node,
        `\`${read.variable}.value\` is null while the setup runs, because the elements do not exist yet`,
        `Read it in \`onMounted(() => …)\``,
      );
      return;
    }
    const shows = conditions(node, read.name);
    if (shows.length === 0) return;
    let set: string | undefined;
    each(body, (n) => {
      if (n.getEnd() > node.getStart()) return;
      if (ts.isAwaitExpression(n)) set = undefined;
      if (!ts.isBinaryExpression(n) || n.operatorToken.getText() !== '=') return;
      const state = shows.find((s) => n.left.getText() === `${s}.value`);
      if (
        state &&
        !/^(?:false|null|undefined|0|''|"")$/.test(n.right.getText()) &&
        follows(n, node)
      )
        set = state;
    });
    if (set) {
      dead(
        node,
        `The element of \`${read.variable}\` is not on the page yet: it appears after the update that \`${set}.value\` starts`,
        'Write `await nextTick()` before this line',
      );
    }
  }

  /** `<input type="checkbox" :value="done">` with a boolean. */
  function checkbox(node: Node) {
    if (!ts.isObjectLiteralExpression(node) || !ts.isCallExpression(node.parent)) return;
    if (node.parent.expression.getText() !== '__vibe.el(__vibe.tags.input)') return;
    const props = new Map(
      node.properties
        .filter((p) => ts.isPropertyAssignment(p))
        .map((p) => [p.name.getText(), p.initializer]),
    );
    const state = props.get('value');
    if (
      !state ||
      props.has('checked') ||
      !/^'(?:checkbox|radio)'$/.test(props.get('type')?.getText() ?? '')
    )
      return;
    if (checker.typeToString(checker.getTypeAtLocation(state)) !== 'boolean') return;
    dead(
      state,
      'The `value` of a checkbox is the text that a form sends, so the box does not show this state',
      'Write `:checked`, or `v-model`',
    );
  }

  return (node) => {
    handler(node);
    lateEvent(node);
    earlyRef(node);
    checkbox(node);
  };
};
