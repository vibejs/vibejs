import type { Expression, Node } from 'typescript/ast';
import type { Type } from 'typescript/sync';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { names } from './names.ts';
import { template } from './template.ts';
import { isData, isRefType } from './types.ts';

/** Array methods that give the callback each item. */
const EACH = /^(?:forEach|map|flatMap|filter|find|findLast|findIndex|some|every)$/;
const ITEM = /^(?:find|findLast|at|get|pop|shift)$/;
const COPY = /^(?:filter|slice|concat|toSorted|toReversed|toSpliced|values|from)$/;
const CHANGES =
  /^(?:push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin|set|add|delete|clear)$/;

/** Calls that give a new list each time. */
const MADE =
  /^(?:filter|map|flatMap|slice|concat|toSorted|toReversed|toSpliced|from|keys|values|entries)$/;
/** Methods that change a date, a query, headers or form data. */
const SETTER = /^(?:set\w*|append|delete|sort)$/;

/** Where a value comes from. */
interface Origin {
  /** The variable that holds it. */
  source: Node;
  /** How the code names the ref, `rows` or `query.data`. */
  name: string;
  /** The ref itself, its value, something inside of the value, or a copy with the same items. */
  part: 'ref' | 'whole' | 'item' | 'copy';
  isPlain: boolean;
}

/** The class of a platform object that no ref looks into. The type of a ref has its members only. */
function opaqueClass(type: Type): string | undefined {
  if (type.getSymbol()?.name === 'Date') return 'Date';
  const has = (name: string) => type.getProperty(name) !== undefined;
  if (!has('append') || !has('delete')) return undefined;
  if (has('getSetCookie')) return 'Headers';
  if (!has('getAll')) return undefined;
  return has('sort') ? 'URLSearchParams' : 'FormData';
}

/** The origin of a part of the value that comes from `o`. */
const inside = (o: Origin | undefined): Origin | undefined =>
  o && o.part !== 'ref' ? { ...o, part: 'item' } : undefined;

/**
 * VIBE8711: a change inside a value that nothing tracks, so the screen keeps what it shows: inside
 * the value of a `shallowRef()`, or inside a plain object that the template of a component shows.
 * Follows variables, loops, callbacks and the parameters of functions in the same file back to
 * the variable. A new value or `triggerRef()` in the same function, in one that it calls or in
 * one that calls it makes the change visible. Also reports a change of data that is not the
 * component's own: a prop, the source of a `computed()`, its result, and an object of a module that
 * is the start value of a ref.
 */
export const inPlace: Rule = (ctx) => {
  const { ts, checker, own, report } = ctx;
  const { isInTemplate, nameInScript, writesInTemplate } = template(ctx);
  const { bare, callOf, calleeOf, isChangedInside, outerFunction, usesOf } = names(ctx);

  const typeOf = (node: Node) => checker.getTypeAtLocation(node);
  const isShallow = (node: Node) =>
    typeOf(node)
      .getProperties()
      .some((p) => p.name.includes('@ShallowRefMarker'));

  /** The declared name that the identifier `node` stands for. */
  function nameOf(node: Node): Node | undefined {
    const p = node.parent;
    const symbol = ts.isShorthandPropertyAssignment(p)
      ? checker.getShorthandAssignmentValueSymbol(p)
      : checker.getSymbolAtLocation(node);
    const declaration = symbol?.valueDeclaration?.resolve();
    if (!declaration || declaration.getSourceFile() !== node.getSourceFile()) return undefined;
    const inScript = nameInScript(declaration);
    if (inScript) return nameOf(inScript);
    return ts.getNameOfDeclaration(declaration);
  }

  /** Where the value of `e` comes from. `seen` stops at functions that call each other. */
  function originOf(e: Node | undefined, seen = new Set<Node>()): Origin | undefined {
    if (!e || seen.has(e)) return undefined;
    seen.add(e);
    if (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e)) {
      return originOf(e.expression, seen);
    }
    if (ts.isBinaryExpression(e) && e.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) {
      return originOf(e.left, seen);
    }
    if (ts.isIdentifier(e)) return originOfName(e, seen);
    if (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) {
      // `__vibe_w.rows = …` is how the virtual code of a template writes to a variable.
      if (e.expression.getText() === '__vibe_w' && ts.isPropertyAccessExpression(e)) {
        return originOfWritable(e, seen);
      }
      if (isShallow(e)) {
        const source = ts.isIdentifier(e.expression) ? nameOf(e.expression) : undefined;
        return source && { source, name: e.getText(), part: 'ref', isPlain: false };
      }
      const from = originOf(e.expression, seen);
      if (from?.part === 'ref') return { ...from, part: 'whole' };
      return isRefType(typeOf(e)) ? undefined : inside(from);
    }
    if (ts.isCallExpression(e)) {
      const name = calleeOf(e);
      if (ts.isPropertyAccessExpression(e.expression) && name !== 'from') {
        const from = originOf(e.expression.expression, seen);
        if (ITEM.test(name)) return inside(from);
        return from && COPY.test(name) ? { ...from, part: 'copy' } : undefined;
      }
      const from = originOf(e.arguments.at(0), seen);
      if (/^(?:toValue|unref)$/.test(name)) return from && { ...from, part: 'whole' };
      return from && name === 'from' ? { ...from, part: 'copy' } : undefined;
    }
    if (ts.isArrayLiteralExpression(e)) {
      const spread = e.elements.find((item) => ts.isSpreadElement(item));
      const from = originOf(spread?.expression, seen);
      return from && { ...from, part: 'copy' };
    }
    return undefined;
  }

  const setupNames = new Map<Node, Map<string, Node>>();
  /** The variable `rows` of the script for `__vibe_w.rows` in the virtual code of the template. */
  function setupName(e: Node & { name: Node }): Node | undefined {
    const file = e.getSourceFile();
    let all = setupNames.get(file);
    if (!all) {
      all = new Map();
      const setup = file.statements
        .flatMap((s) => (ts.isVariableStatement(s) ? s.declarationList.declarations : []))
        .find((d) => d.name.getText() === '__vibe_setup');
      // Each property is `{ rows }`, so its only child is the name.
      setup?.initializer?.forEachChild((p) =>
        p.forEachChild((name) => {
          all!.set(name.getText(), name);
        }),
      );
      setupNames.set(file, all);
    }
    return all.get(e.name.getText());
  }

  /** The same for `__vibe_w.rows`. */
  function originOfWritable(e: Node & { name: Node }, seen: Set<Node>): Origin | undefined {
    const from = originOf(setupName(e), seen);
    return from?.part === 'ref' ? { ...from, part: 'whole' } : from;
  }

  function originOfName(e: Node, seen: Set<Node>): Origin | undefined {
    const name = nameOf(e);
    if (!name) return undefined;
    const d = name.parent;
    // The template reads the value of a ref.
    const symbol = checker.getSymbolAtLocation(e)?.valueDeclaration?.resolve();
    const isUnwrapped = symbol !== undefined && nameInScript(symbol) !== undefined;
    const text = name.getText();
    if (isShallow(name)) {
      return { source: name, name: text, part: isUnwrapped ? 'whole' : 'ref', isPlain: false };
    }

    const list = listOf(d);
    if (list) return inside(originOf(list, seen));
    if (ts.isVariableDeclaration(d)) {
      const value = d.initializer;
      if (!value || !/^const\b/.test(d.parent.getText())) return undefined;
      if (ts.isCallExpression(value) && calleeOf(value) === 'computed') {
        const [get] = value.arguments;
        const from = ts.isArrowFunction(get) ? originOf(get.body, seen) : undefined;
        return from && !isUnwrapped ? { ...from, part: 'ref' } : from;
      }
      if (!isPlain(name, value)) return originOf(value, seen);
      return { source: name, name: text, part: 'whole', isPlain: true };
    }
    return ts.isParameterDeclaration(d) && ts.isFunctionLike(d.parent)
      ? originOfParameter(
          d.parent,
          [...d.parent.parameters].findIndex((p) => p === d),
          seen,
        )
      : undefined;
  }

  /** What `for (const x of list)` goes through, for the declaration of `x`. */
  function loopOf(d: Node): Expression | undefined {
    const loop = d.parent.parent;
    return ts.isForOfStatement(loop) ? loop.expression : undefined;
  }

  /** The list whose items the loop variable `d` holds, also in `for (const [row, i] of __vibe.vFor(rows))`. */
  function listOf(d: Node): Node | undefined {
    if (ts.isVariableDeclaration(d)) return loopOf(d);
    if (!ts.isBindingElement(d) || !ts.isArrayBindingPattern(d.parent)) return undefined;
    const list = d.parent.elements[0] === d ? loopOf(d.parent.parent) : undefined;
    return list && ts.isCallExpression(list) && list.expression.getText() === '__vibe.vFor'
      ? list.arguments[0]
      : undefined;
  }

  /** The same for the parameter number `index` of `f`. */
  function originOfParameter(f: Node, index: number, seen: Set<Node>): Origin | undefined {
    const call = f.parent;
    if (ts.isCallExpression(call) && ts.isPropertyAccessExpression(call.expression)) {
      const isItem = index === 0 && EACH.test(calleeOf(call));
      return isItem ? inside(originOf(call.expression.expression, seen)) : undefined;
    }
    const name = nameOfFunction(f);
    const uses = name ? usesOf(name) : [];
    const origins = uses.map((use) =>
      ts.isCallExpression(use.parent) && use.parent.expression === use
        ? originOf(use.parent.arguments.at(index), seen)
        : undefined,
    );
    // Each caller must pass a part of the same value.
    const [first] = origins;
    return first && origins.every((o) => o?.source === first.source) ? first : undefined;
  }

  /** The name of a function declaration, or of the variable that holds the function. */
  function nameOfFunction(f: Node): Node | undefined {
    if (ts.isFunctionDeclaration(f)) return f.name;
    return ts.isVariableDeclaration(f.parent) ? f.parent.name : undefined;
  }

  /** Whether `name` is a literal in a component that only its script and its template use. */
  function isPlain(name: Node, value: Node): boolean {
    if (!name.getSourceFile().spanMap || outerFunction(name)) return false;
    if (!ts.isObjectLiteralExpression(value) && !ts.isArrayLiteralExpression(value)) return false;
    return (
      isData(checker, typeOf(name)) &&
      usesOf(name).every((use) => isInTemplate(use) || !isHandedOn(use))
    );
  }

  /** Whether other code gets the value of `use`, which can then make it reactive. */
  function isHandedOn(use: Node): boolean {
    const p = use.parent;
    const reads = ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p);
    return !(reads && p.expression === use) && !ts.isForOfStatement(p);
  }

  /** The object that the code at `node` changes. */
  function changedBy(node: Node): Node | undefined {
    if (ts.isCallExpression(node)) {
      const f = node.expression;
      if (f.getText() === 'Object.assign') return node.arguments.at(0);
      if (!ts.isPropertyAccessExpression(f) || !CHANGES.test(f.name.text)) return undefined;
      const type = checker.getNonNullableType(typeOf(f.expression));
      const isList =
        checker.isArrayType(type) || /^(?:Map|Set)$/.test(String(type.getSymbol()?.name));
      return isList ? f.expression : undefined;
    }
    let left: Node | undefined;
    if (ts.isBinaryExpression(node)) {
      const { kind } = node.operatorToken;
      const isAssignment =
        kind >= ts.SyntaxKind.FirstAssignment && kind <= ts.SyntaxKind.LastAssignment;
      left = isAssignment ? node.left : undefined;
    } else if (ts.isDeleteExpression(node)) {
      left = node.expression;
    } else if (ts.isPostfixUnaryExpression(node) || ts.isPrefixUnaryExpression(node)) {
      left = /^(?:\+\+|--)|(?:\+\+|--)$/.test(node.getText()) ? node.operand : undefined;
    }
    if (!left || !(ts.isPropertyAccessExpression(left) || ts.isElementAccessExpression(left))) {
      return undefined;
    }
    return isData(checker, typeOf(left.expression)) ? left.expression : undefined;
  }

  /** The functions around `node`, those that they call, and those that call them. */
  function related(node: Node): Set<Node> {
    const found = new Set<Node>();
    for (let f = outerFunction(node); f; f = outerFunction(f)) found.add(f);
    for (const f of found) {
      const name = nameOfFunction(f);
      if (name && ts.isIdentifier(name)) {
        for (const use of usesOf(name)) {
          for (let g = outerFunction(use); g; g = outerFunction(g)) found.add(g);
        }
      }
    }
    for (const f of found) {
      const visit = (child: Node): void => {
        const name =
          ts.isCallExpression(child) && ts.isIdentifier(child.expression)
            ? nameOf(child.expression)
            : undefined;
        const d = name?.parent;
        if (d && ts.isFunctionDeclaration(d)) found.add(d);
        else if (d && ts.isVariableDeclaration(d) && d.initializer) found.add(d.initializer);
        child.forEachChild(visit);
      };
      visit(f);
    }
    return found;
  }

  /** What the code around a change at `node` does afterwards to show it. */
  function shows(node: Node, { source, part }: Origin): boolean {
    const isSame = (e: Node | undefined) => originOf(e)?.source === source;
    const visit = (child: Node): boolean | undefined => {
      if (ts.isCallExpression(child)) {
        const name = calleeOf(child);
        if (name === 'triggerRef' && isSame(child.arguments.at(0))) return true;
        // `const { data, refetch } = useAsync(…)`: another function of the same call loads again.
        const from = ts.isIdentifier(child.expression) ? nameOf(child.expression) : undefined;
        if (
          from &&
          ts.isBindingElement(source.parent) &&
          from.parent.parent === source.parent.parent
        ) {
          return true;
        }
      }
      if (
        ts.isBinaryExpression(child) &&
        child.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        isSame(child.left) &&
        originOf(child.left)?.part === 'whole'
      ) {
        const next = originOf(child.right);
        if (next?.source !== source) return true;
        // A copy is a new list, but the row of an item that is the same object stays as it is.
        if (next.part === 'copy' && part === 'whole') return true;
      }
      return child.forEachChild(visit);
    };
    return [...related(node)].some((f) => visit(f) === true);
  }

  /** Whether the user can see `source`: in a template, a `computed()`, or as the result of `useX()`. */
  function isSeen(source: Node): boolean {
    return usesOf(source).some((use) => {
      if (isInTemplate(use)) return !outerFunction(use);
      return (
        ts.findAncestor(use, (n) => calleeOf(n) === 'computed' || ts.isReturnStatement(n)) !==
        undefined
      );
    });
  }

  /** The variable or prop of the state that `e` reads without a call, `rows` in `rows.value[0].tags`. */
  function stateOf(e: Node): Node | undefined {
    const node = bare(e);
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const from = node.expression.getText();
      if (ts.isPropertyAccessExpression(node)) {
        if (from === '__vibe_ctx') return node.name;
        const inScript = from === '__vibe_w' ? setupName(node) : undefined;
        if (inScript) return nameOf(inScript);
      }
      return stateOf(node.expression);
    }
    if (ts.isBinaryExpression(node)) {
      const { kind } = node.operatorToken;
      return kind === ts.SyntaxKind.QuestionQuestionToken ? stateOf(node.left) : undefined;
    }
    const name = ts.isIdentifier(node) ? nameOf(node) : undefined;
    const list = name && listOf(name.parent);
    return list ? stateOf(list) : name;
  }

  /** The function that made the state in the variable `name`: `ref`, `defineProps`. */
  function makerOf(name: Node): string {
    const { parent: d } = name;
    // A prop that only the template reads: `__vibe_ctx.user`, or `const { user } = __vibe_ctx;`
    if (ts.isPropertyAccessExpression(d)) return 'defineProps';
    if (!ts.isBindingElement(d)) return calleeOf(callOf(name));
    const from = d.parent.parent;
    const value = ts.isVariableDeclaration(from) ? from.initializer : undefined;
    return value?.getText() === '__vibe_ctx' ? 'defineProps' : calleeOf(value);
  }

  const fail = (node: Node, what: string, fix: string) =>
    report(node, vibeError('VIBE8711', { what, fix }));

  /** `computed(() => rows.value.sort())`, which changes the state that it only reads. */
  function checkComputed(node: Node, object: Node): boolean {
    const computed = ts.findAncestor(node, (n) => calleeOf(n) === 'computed');
    const name = computed && stateOf(object);
    if (
      !name ||
      !/^(?:ref|shallowRef|computed|defineModel|defineProps|reactive|useAsync)$/.test(makerOf(name))
    ) {
      return false;
    }
    const text = name.getText();
    fail(
      node,
      `\`computed()\` only has to read, but this changes \`${text}\` itself, for all code that uses it`,
      'Work on a copy: `toSorted()`, `toReversed()` or `[...list]`',
    );
    return true;
  }

  /** `project.tags.push('new')` with a prop. */
  function checkProp(node: Node, object: Node): boolean {
    const name = stateOf(object);
    if (!name || makerOf(name) !== 'defineProps') return false;
    const path = bare(object)
      .getText()
      .replace(/^__vibe_(?:ctx|w)\./, '');
    fail(
      node,
      `This changes \`${path}\`, which belongs to the parent, and the parent does not get to know it, so nothing saves or follows the change`,
      'Emit an event, and change the data where the parent holds it',
    );
    return true;
  }

  /** `open.value.push(row)` with `const open = computed(() => rows.value.filter(…))`. */
  function checkMade(node: Node, object: Node): boolean {
    const e = bare(object);
    const isValue = ts.isPropertyAccessExpression(e) && e.name.text === 'value';
    const name = ts.isIdentifier(e) ? nameOf(e) : isValue ? stateOf(e) : undefined;
    const call = name && callOf(name);
    const get = call && calleeOf(call) === 'computed' ? call.arguments.at(0) : undefined;
    if (!get || !ts.isArrowFunction(get) || !MADE.test(calleeOf(bare(get.body)))) return false;
    const text = name!.getText();
    fail(
      node,
      `This changes the list that \`computed()\` made for \`${text}\`. The page does not show it, and the next run of \`computed()\` makes a new list without it`,
      `Change the state that \`${text}\` is made from`,
    );
    return true;
  }

  /** `day.value.setDate(1)`: a date and the like change without a ref that sees it. */
  function checkOpaque(node: Node): void {
    if (!ts.isCallExpression(node) || !SETTER.test(calleeOf(node))) return;
    const f = node.expression;
    if (!ts.isPropertyAccessExpression(f) || !outerFunction(node)) return;
    const type = opaqueClass(checker.getNonNullableType(typeOf(f.expression)));
    const name = type && stateOf(f.expression);
    if (!name || !/^(?:ref|shallowRef|reactive)$/.test(makerOf(name)) || !isSeen(name)) return;
    const text = name.getText();
    const shown = new RegExp(
      `(?<![.\\w])(?:${text}\\.value|__vibe_w\\.${text})\\s*=[^=]|triggerRef\\(${text}\\b`,
    );
    if ([...related(node)].some((g) => shown.test(g.getText()))) return;
    fail(
      node,
      `A ref does not see a change inside of a \`${type}\`, so the screen keeps what it shows`,
      `Assign a changed copy: \`const next = new ${type}(…)\`, change \`next\`, and then assign it`,
    );
  }

  /** Whether the code of its file changes the state in the variable `name` in place. */
  const isChanged = (name: Node): boolean =>
    writesInTemplate(name).some(isChangedInside) ||
    usesOf(name).some((use) => {
      const { parent: p } = use;
      const isValue = ts.isPropertyAccessExpression(p) && p.name.text === 'value';
      return isChangedInside(isValue && !isInTemplate(use) ? p : use) || isPassedToChange(use);
    });

  /** Whether `use` is the `v-model` of a component that changes its model in place. */
  function isPassedToChange({ parent: p }: Node): boolean {
    if (!ts.isPropertyAssignment(p) || p.name.getText() !== 'modelValue') return false;
    const element = p.parent.parent;
    const from = ts.isCallExpression(element) ? element.expression : undefined;
    const child = from && ts.isCallExpression(from) ? from.arguments.at(0) : undefined;
    const d = child && checker.getSymbolAtLocation(child)?.valueDeclaration?.resolve();
    const inScript = d && nameInScript(d)?.parent;
    const symbol =
      inScript && ts.isShorthandPropertyAssignment(inScript)
        ? checker.getShorthandAssignmentValueSymbol(inScript)
        : undefined;
    if (symbol?.declarations.at(0)?.kind !== ts.SyntaxKind.ImportClause) return false;
    const component = checker.getAliasedSymbol(symbol).declarations.at(0)?.resolve();
    const models = component
      ?.getSourceFile()
      .statements.flatMap((s) =>
        ts.isVariableStatement(s)
          ? s.declarationList.declarations.filter((v) => calleeOf(v.initializer) === 'defineModel')
          : [],
      );
    return models?.some((model) => isChanged(model.name)) ?? false;
  }

  /** `ref(emptyForm)` with one object of a module, which each component then changes. */
  function checkShared(node: Node): void {
    if (!/^(?:ref|reactive)$/.test(calleeOf(node)) || !ts.isCallExpression(node)) return;
    const start = node.arguments.at(0);
    if (!start || !ts.isIdentifier(start) || !ts.isVariableDeclaration(node.parent)) return;
    let symbol = checker.getSymbolAtLocation(start)!;
    if (symbol.declarations.at(0)?.kind === ts.SyntaxKind.ImportSpecifier) {
      symbol = checker.getAliasedSymbol(symbol);
    }
    const d = symbol.valueDeclaration?.resolve();
    if (!d || !ts.isVariableDeclaration(d) || !d.initializer || !own(d)) return;
    const value = bare(d.initializer);
    const isLiteral = ts.isObjectLiteralExpression(value) || ts.isArrayLiteralExpression(value);
    // The script of a component runs for each instance, so its objects are new.
    if (!isLiteral || outerFunction(d) || d.getSourceFile().spanMap) return;
    if (!isChanged(node.parent.name)) return;
    const text = start.getText();
    fail(
      start,
      `This holds \`${text}\` itself, one object for the whole app, and the component changes it, so the next one starts with the changed values`,
      `Make a new object for each component: \`structuredClone(${text})\`, or a function that returns it`,
    );
  }

  return (node) => {
    checkShared(node);
    const object = changedBy(node);
    if (!object) return checkOpaque(node);
    const f = outerFunction(node);
    // Setup runs before the first render. `v-model` shows what the user types by itself.
    if (!f) return;
    if (checkComputed(node, object) || checkProp(node, object) || checkMade(node, object)) return;
    const origin = originOf(object);
    if (!origin || (origin.part !== 'whole' && origin.part !== 'item')) return;
    const { source, name, part, isPlain: plain } = origin;
    if (outerFunction(source) === f || !isSeen(source) || shows(node, origin)) return;
    const fix = plain
      ? `Make it reactive: \`const ${name} = reactive(…)\``
      : part === 'whole'
        ? `Assign a new value to \`${name}.value\`, or call \`triggerRef(${name})\` after the change`
        : `Put a changed copy of the item into a new list, \`${name}.value = ${name}.value.map(…)\`, or call \`triggerRef(${name})\` after the change. A copy of the list alone keeps the same items`;
    fail(
      node,
      `This changes \`${name}\` in place, and nothing tracks that, so the screen keeps what it shows`,
      fix,
    );
  };
};
