import type { IfStatement, Node } from 'typescript/ast';
import type { RuleContext } from './engine.ts';

interface Outcome {
  isLog: (node: Node) => boolean;
  acts: (node: Node | undefined) => boolean;
  isHandled: (node: IfStatement, ok: boolean) => boolean;
}

const some = (node: Node, test: (child: Node) => boolean): boolean =>
  node.forEachChild((child) => test(child) || undefined) === true;

/** What the code around the check of a result does when the call failed. */
export function outcome({ ts, checker }: Pick<RuleContext, 'ts' | 'checker'>): Outcome {
  /**
   * Whether `node` only writes to the console of the browser, which no user reads. A project
   * without DOM types, such as a server, has another `console`, and that is the place for failures.
   */
  const isLog = (node: Node): boolean =>
    ts.isCallExpression(node) &&
    ts.isPropertyAccessExpression(node.expression) &&
    node.expression.expression.getText() === 'console' &&
    checker
      .getSymbolAtLocation(node.expression.expression)
      ?.declarations.some(({ path }) => path.includes('lib.dom.')) === true;

  const isAssignment = (node: Node) =>
    ts.isBinaryExpression(node) && ts.isAssignmentOperator(node.operatorToken.kind);

  const isCount = (node: Node) =>
    (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
    (node.operator === ts.SyntaxKind.PlusPlusToken ||
      node.operator === ts.SyntaxKind.MinusMinusToken);

  /** Whether `node` does anything apart from logging and leaving: a call, a write, a value. */
  function acts(node: Node | undefined): boolean {
    if (!node || isLog(node) || ts.isFunctionLike(node)) return false;
    if (ts.isReturnStatement(node)) return node.expression !== undefined;
    if (ts.isThrowStatement(node)) return !isSwallowed(node);
    return (
      ts.isCallExpression(node) ||
      ts.isNewExpression(node) ||
      ts.isDeleteExpression(node) ||
      ts.isAwaitExpression(node) ||
      ts.isYieldExpression(node) ||
      isAssignment(node) ||
      isCount(node) ||
      some(node, acts)
    );
  }

  /** Whether a `catch` around `node` drops what it throws. */
  function isSwallowed(node: Node): boolean {
    const p = node.parent;
    if (ts.isFunctionLike(p) || ts.isSourceFile(p)) return false;
    return ts.isTryStatement(p) && p.tryBlock === node && p.catchClause
      ? !acts(p.catchClause.block)
      : isSwallowed(p);
  }

  /** The statement at the end of `node` after which the next one does not run. */
  function exit(node: Node | undefined): Node | undefined {
    if (!node) return undefined;
    if (ts.isBlock(node)) return exit(node.statements.at(-1));
    return ts.isReturnStatement(node) ||
      ts.isThrowStatement(node) ||
      ts.isBreakStatement(node) ||
      ts.isContinueStatement(node)
      ? node
      : undefined;
  }

  /** The statements of the function that come after `node`. */
  function after(node: Node): Node[] {
    const p = node.parent;
    if (ts.isFunctionLike(p) || ts.isSourceFile(p)) return [];
    const rest =
      ts.isBlock(p) || ts.isCaseClause(p) || ts.isDefaultClause(p)
        ? p.statements.slice(p.statements.findIndex((s) => s === node) + 1)
        : [];
    return [...rest, ...after(p)];
  }

  /** Whether the function around `node` gives its caller a value, which then tells the outcome. */
  function givesValue(node: Node): boolean {
    const f = ts.findAncestor(node, ts.isFunctionLike);
    if (!f) return false;
    const type = checker.getSignatureFromDeclaration(f).getReturnType();
    const id = checker.getAwaitedType(type)?.id;
    return id !== checker.getVoidType().id && id !== checker.getUndefinedType().id;
  }

  /** Whether `e` is, or is in, an object or array that the code around it made for itself. */
  function isLocal(e: Node): boolean {
    if (ts.isPropertyAccessExpression(e) || ts.isElementAccessExpression(e)) {
      return isLocal(e.expression);
    }
    const declaration = checker.getSymbolAtLocation(e)?.valueDeclaration?.resolve();
    const init =
      declaration && ts.isVariableDeclaration(declaration) ? declaration.initializer : undefined;
    return (
      init !== undefined &&
      (ts.isArrayLiteralExpression(init) ||
        ts.isObjectLiteralExpression(init) ||
        ts.isNewExpression(init))
    );
  }

  /** Whether `node` notes the success in a plain variable, which later code can test. */
  function notes(node: Node | undefined): boolean {
    if (!node || ts.isFunctionLike(node)) return false;
    if (ts.isBinaryExpression(node) && isAssignment(node)) {
      return ts.isIdentifier(node.left) || isLocal(node.left);
    }
    if (isCount(node)) return some(node, (e) => ts.isIdentifier(e) || isLocal(e));
    if (ts.isCallExpression(node) && isLocal(node.expression)) return true;
    return some(node, notes);
  }

  /** Whether the failure reaches anything after the check `node`, which holds on success (`ok`). */
  function isHandled(node: IfStatement, ok: boolean): boolean {
    const [success, failure] = ok
      ? [node.thenStatement, node.elseStatement]
      : [node.elseStatement, node.thenStatement];
    const rest = after(node);
    if (acts(failure) || notes(success)) return true;
    const left = exit(success);
    // A loop that ends on success calls again after a failure.
    if (left) return ts.isBreakStatement(left) || rest.some(acts) || givesValue(node);
    return exit(failure) !== undefined && (givesValue(node) || rest.some(notes));
  }

  return { isLog, acts, isHandled };
}
