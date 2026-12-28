import type { Node, VariableDeclaration } from 'typescript/ast';
import type { Type } from 'typescript/sync';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { names } from './names.ts';
import { pageParams } from './page-params.ts';
import { template } from './template.ts';
import { isData, isPrimitive, isRefType } from './types.ts';

/** Calls whose result is a reactive object: what is read from it is the current value. */
const REACTIVE = /^(?:defineProps|withDefaults|reactive|shallowReactive|useRoute)$/;
/** Names that say that the value is meant to stay as it was. */
const FIRST = /^(?:initial|default|orig|prev|old|placeholderData$)/i;
const COMPOSABLE = /^use[A-Z]/;
/** Calls that run the function that they get again. */
const RERUNS =
  /^(?:computed|watch\w*|use[A-Z]\w*(?<!State)|on|addEventListener|setInterval|subscribe|beforeEach|afterEach)$/;

/** Whether an option of `type` takes a ref, so that it can follow its value. */
const takesRef = (type: Type | undefined) =>
  type?.isUnionType() === true && type.getTypes().some(isRefType);

/**
 * VIBE8704: a component runs its setup once, so a value that setup reads from a ref, a prop or the
 * route stays as it was. Follows each such value through expressions and constants, and reports
 * the read when the template shows the value, when a function that runs later uses it, when a
 * composable returns it, or when it is an option that takes a ref or a getter.
 */
export const frozenValue: Rule = (ctx) => {
  const { ts, checker, report } = ctx;
  const { nameInTemplate, writesInTemplate } = template({ ts });
  const { isChangedInside } = names(ctx);
  const { hasPage, isFixed } = pageParams(ctx);
  const reported = new Set<Node>();
  /** The variables that are being followed, against a cycle. */
  const following = new Set<number>();

  /** The name that a call, a function or a property has. */
  const nameOf = (e: Node | undefined): string => {
    if (!e) return '';
    return ts.isPropertyAccessExpression(e) ? e.name.text : ts.isIdentifier(e) ? e.text : '';
  };

  const typeOf = (e: Node) => checker.getTypeAtLocation(e);

  const outerFunction = (node: Node) => ts.findAncestor(node.parent, ts.isFunctionLike);

  /** Whether `f` is a composable, a function `useX` at the top level of its file. */
  function isComposable(f: Node): boolean {
    const named = ts.isFunctionDeclaration(f) ? f : f.parent;
    const isNamed = ts.isFunctionDeclaration(named) || ts.isVariableDeclaration(named);
    return isNamed && COMPOSABLE.test(nameOf(named.name)) && !outerFunction(f);
  }

  /** Whether `node` runs once per component: the code of `<script setup>` and of a composable. */
  function isSetup(node: Node): boolean {
    const f = outerFunction(node);
    if (f) return isComposable(f);
    if (!node.getSourceFile().spanMap) return false;
    // The virtual code of the template is a block after the script.
    const statement = ts.findAncestor(node, (n) => ts.isSourceFile(n.parent))!;
    return !ts.isBlock(statement);
  }

  /** Where the variable `id` is used, without its declaration. */
  function usesOf(id: Node): Node[] {
    const symbol = checker.getSymbolAtLocation(id)!;
    return checker
      .getReferencesToSymbolInFile(id.getSourceFile().fileName, symbol)
      .map((handle) => handle.resolve()!)
      .filter((node) => node.pos !== id.pos);
  }

  /** `props.user.name` for the `props` in it, without the method of a call. */
  function chain(node: Node): Node {
    const p = node.parent;
    const reads =
      ts.isNonNullExpression(p) ||
      ((ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) &&
        p.expression === node &&
        !(ts.isCallExpression(p.parent) && p.parent.expression === p));
    return reads ? chain(p) : node;
  }

  const isWritten = ({ parent: p }: Node, node: Node) =>
    (ts.isBinaryExpression(p) &&
      p.left === node &&
      ts.isAssignmentOperator(p.operatorToken.kind)) ||
    ts.isPostfixUnaryExpression(p) ||
    (ts.isPrefixUnaryExpression(p) && /^(?:\+\+|--)/.test(p.getText()));

  /** The declaration of the variable that `e` names, also of an imported one. */
  function variableOf(e: Node): VariableDeclaration | undefined {
    let symbol = ts.isIdentifier(e) ? checker.getSymbolAtLocation(e) : undefined;
    // Only the symbol of an import can be asked for what it stands for.
    if (symbol?.declarations.at(0)?.kind === ts.SyntaxKind.ImportSpecifier) {
      symbol = checker.getAliasedSymbol(symbol);
    }
    const declaration = symbol?.valueDeclaration?.resolve();
    return declaration && ts.isVariableDeclaration(declaration) ? declaration : undefined;
  }

  /** The call that makes the reactive object `e`, such as `useRoute()`. */
  function reactiveCall(e: Node): string | undefined {
    const initializer = variableOf(e)?.initializer;
    if (!initializer) return undefined;
    if (!ts.isCallExpression(initializer)) return reactiveCall(initializer);
    const name = nameOf(initializer.expression);
    return REACTIVE.test(name) ? name : undefined;
  }

  /**
   * Whether the value of `whole`, read from the variable `source`, can change. A `ref()` of the
   * same file that nothing writes and nobody else gets cannot. An object that is only changed in
   * place stays the same object.
   */
  function canChange(source: Node, whole: Node): boolean {
    const variable = variableOf(source);
    const call = variable?.initializer;
    if (
      !call ||
      !ts.isCallExpression(call) ||
      !/^(?:shallowRef|ref|reactive)$/.test(nameOf(call.expression)) ||
      /^export\b/.test(variable.parent.parent.getText())
    ) {
      return true;
    }
    const type = typeOf(whole);
    const isValue = isPrimitive(type) || isRefType(type);
    return usesOf(variable.name).some((use) => {
      if (nameInTemplate(use)) {
        return use.getSourceFile().text.includes(`__vibe_w.${source.getText()}`);
      }
      const read = chain(use);
      if (read === use) return true;
      if (isWritten(read, read)) return isValue || read.getText() === whole.getText();
      return isValue && ts.isPropertyAccessExpression(read.parent);
    });
  }

  /** Whether `node` is data only. Of an object literal, the part that `path` goes through counts. */
  function holdsData(node: Node, path: Node[]): boolean {
    const isLiteral =
      ts.isObjectLiteralExpression(node) ||
      ts.isArrayLiteralExpression(node) ||
      ts.isObjectLiteralElement(node);
    const inner = path.at(-1);
    return isLiteral && inner ? holdsData(inner, path.slice(0, -1)) : isData(checker, typeOf(node));
  }

  /** Whether the value of `node`, which setup reads once, is shown or used later. */
  function isKept(node: Node, read: string, path: Node[] = []): boolean {
    const p = node.parent;
    const up = () => isKept(p, read, [...path, node]);
    if (ts.isVariableDeclaration(p)) {
      return isAnyKept(p.name, read, holdsData(node, path));
    }
    if (ts.isReturnStatement(p) || ts.isArrowFunction(p)) return holdsData(node, path);
    if (ts.isPropertyAssignment(p) || ts.isShorthandPropertyAssignment(p)) {
      return !FIRST.test(p.name.getText()) && up();
    }
    if (ts.isCallExpression(p) && p.expression !== node) {
      const name = nameOf(p.expression);
      if (name === 'provide') return holdsData(node, path);
      if (/^(?:ref|shallowRef)$/.test(name)) return isCopy(p);
      if (COMPOSABLE.test(name)) {
        return [...path, node].some(
          (e) => ts.isExpression(e) && takesRef(checker.getContextualType(e)),
        );
      }
      return !REACTIVE.test(name) && up();
    }
    if (ts.isBinaryExpression(p) && ts.isAssignmentOperator(p.operatorToken.kind)) return false;
    return (ts.isExpression(p) || ts.isTemplateSpan(p) || ts.isSpreadAssignment(p)) && up();
  }

  /** Whether `call` makes a ref that nobody writes and that only this file has. */
  function isCopy({ parent: d }: Node): boolean {
    if (!ts.isVariableDeclaration(d) || !ts.isIdentifier(d.name) || FIRST.test(d.name.text)) {
      return false;
    }
    const uses = usesOf(d.name);
    return (
      uses.length > 0 &&
      !writesInTemplate(d.name).length &&
      uses.every((use) => {
        const inTemplate = nameInTemplate(use);
        if (inTemplate) return !usesOf(inTemplate).some(isChangedInside);
        const { parent: p } = use;
        const isRead = ts.isPropertyAccessExpression(p) && p.name.text === 'value';
        return isRead && !isWritten(p, p) && !isChangedInside(p);
      })
    );
  }

  /** The same for the variables that `name` declares, a name or a pattern. */
  function isAnyKept(name: Node, read: string, hasData = false): boolean {
    if (!ts.isIdentifier(name)) {
      return (
        (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) &&
        name.elements.some((e) => ts.isBindingElement(e) && isAnyKept(e.name!, read))
      );
    }
    const symbol = checker.getSymbolAtLocation(name)!;
    if (FIRST.test(name.text) || following.has(symbol.id)) return false;
    if (!hasData && !isData(checker, typeOf(name))) return false;
    following.add(symbol.id);
    const uses = usesOf(name);
    const kept =
      !uses.some((use) => isWritten(use, use)) && uses.some((use) => isUsedLater(use, read));
    following.delete(symbol.id);
    return kept;
  }

  function isUsedLater(use: Node, read: string): boolean {
    if (nameInTemplate(use)) return true;
    let inner: Node | undefined;
    for (let f = outerFunction(use); f && !isComposable(f); f = outerFunction(f)) inner = f;
    if (!inner) return isKept(use, read);
    // A function that also reads the current value compares the two.
    return runsLater(inner) && !inner.getText().includes(read);
  }

  /** Whether the function `f`, or the object that holds it, is kept to run after setup. */
  function runsLater(f: Node): boolean {
    const p = f.parent;
    if (ts.isFunctionDeclaration(f)) return true;
    if (ts.isVariableDeclaration(p) || ts.isReturnStatement(p) || ts.isArrowFunction(p))
      return true;
    if (ts.isCallExpression(p)) return RERUNS.test(nameOf(p.expression));
    return (ts.isObjectLiteralElement(p) || ts.isExpression(p)) && runsLater(p);
  }

  /** Checks `node`, which reads the reactive `source`. */
  function check(node: Node, source: Node, read?: string): void {
    if (!isSetup(node) || isFixed(node)) return;
    const whole = chain(node);
    if (reported.has(whole) || isWritten(whole, whole)) return;
    // A nested object of `reactive()` is reactive itself.
    const p = whole.parent;
    const isObject =
      whole !== source &&
      !ts.isPropertyAccessExpression(p) &&
      !(ts.isVariableDeclaration(p) && ts.isObjectBindingPattern(p.name)) &&
      !isPrimitive(typeOf(whole));
    if (isObject && /reactive/i.test(reactiveCall(source) ?? '')) return;
    const text = read ?? whole.getText();
    if (FIRST.test(text.split('.').at(-1)!)) return;
    if (!canChange(source, whole) || !isKept(whole, text)) return;
    reported.add(whole);
    report(whole, vibeError('VIBE8704', { read: text.replace(/\s+/g, ' ') }));
  }

  return (node) => {
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      const { expression } = node;
      const isRef = nameOf(node) === 'value' && isRefType(typeOf(expression));
      if (isRef || reactiveCall(expression)) check(node, expression);
    } else if (ts.isCallExpression(node)) {
      const source = node.arguments.at(0);
      if (source && /^(?:toValue|unref)$/.test(nameOf(node.expression))) {
        const type = typeOf(source);
        if (isRefType(type) || takesRef(type)) check(node, source);
      }
    } else if (ts.isSpreadAssignment(node)) {
      if (reactiveCall(node.expression)) check(node.expression, node.expression);
    } else if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)) {
      const from = node.initializer;
      if (!from) return;
      const parts = node.name.elements.map((e) => (e.propertyName ?? e.name)!.getText());
      const made = ts.isCallExpression(from) ? from : variableOf(from)?.initializer;
      const call = made && ts.isCallExpression(made) ? made : undefined;
      const api = nameOf(call?.expression);
      const isProps = /^(?:defineProps|withDefaults)$/.test(api);
      if (call && api === 'useRoute' && parts.every((p) => p === 'params') && hasPage(call)) return;
      if (reactiveCall(from) || (call === from && !isProps && REACTIVE.test(api))) {
        check(from, from);
      } else if (parts.includes('value') && isRefType(typeOf(from))) {
        check(from, from, `${from.getText()}.value`);
      }
      if (!isProps || call !== from) return;
      // A destructured prop reads the current value wherever it is used.
      for (const use of node.name.elements.flatMap((e) => usesOf(e.name!))) {
        if (!nameInTemplate(use)) check(use, use);
      }
    }
  };
};
