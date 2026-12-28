import type { CallExpression, Expression, Node, TryStatement } from 'typescript/ast';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { flowOf } from './flow.ts';

const READS_BODY = /^(?:json|text|blob|arrayBuffer|bytes|formData)$/;

const isLog = (n: CallExpression) =>
  /(?:^|\.)(?:log|logger|console)\??\.\w+$/.test(n.expression.getText());

/** VIBE8718: an error, or an answer that says that something failed, which reaches nobody. */
export const lostError: Rule = (ctx) => {
  const { ts, checker, report } = ctx;
  const flow = flowOf(ctx);
  const { unwrap, declarationOf } = flow;

  const some = (node: Node, test: (n: Node) => boolean): boolean =>
    test(node) || (node.forEachChild((child) => some(child, test) || undefined) ?? false);
  const isFunction = (n: Node) =>
    ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n);
  /** Like `some()`, but only in the function itself. */
  const someHere = (node: Node, test: (n: Node) => boolean): boolean =>
    test(node) ||
    (node.forEachChild((child) => (!isFunction(child) && someHere(child, test)) || undefined) ??
      false);
  const say = (node: Node, problem: string, harm: string, fix: string) =>
    report(node, vibeError('VIBE8718', { problem, harm, fix }));

  /** The function that `e` is or names. */
  function functionOf(e: Expression) {
    e = unwrap(e);
    const d = ts.isIdentifier(e) ? declarationOf(e) : e;
    const f = d && ts.isVariableDeclaration(d) && d.initializer ? unwrap(d.initializer) : d;
    return f && (ts.isArrowFunction(f) || ts.isFunctionExpression(f) || ts.isFunctionDeclaration(f))
      ? f
      : undefined;
  }

  /** `onErrorCaptured(() => { crashed.value = true; return false; })` */
  function hook(call: CallExpression): void {
    const first = call.arguments.at(0);
    const f = first && functionOf(first);
    if (!f?.body) return;
    const { body } = f;
    const stops =
      body.kind === ts.SyntaxKind.FalseKeyword ||
      someHere(
        body,
        (n) => ts.isReturnStatement(n) && n.expression?.kind === ts.SyntaxKind.FalseKeyword,
      );
    const name = f.parameters.at(0)?.name;
    const isUsed =
      name &&
      (!ts.isIdentifier(name) || some(body, (n) => ts.isIdentifier(n) && n.text === name.text));
    if (!stops || isUsed) return;
    say(
      call.expression,
      'This hook returns `false`, which stops the error, and it does nothing with the error itself.',
      'Every bug below this component then ends here: the console, the tests and the error reporter see nothing',
      'Hand the error on before you return, as in `onErrorCaptured((error) => { reportError(error); crashed.value = true; return false; })`, or do not return `false`',
    );
  }

  const isFail = (n: Node): boolean =>
    (ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === 'fail' &&
      Boolean(checker.getTypeAtLocation(n.expression.expression).getProperty('requestId'))) ||
    (ts.isThrowStatement(n) &&
      ts.isNewExpression(n.expression) &&
      n.expression.expression.getText() === 'HttpError');

  /** `try { … ctx.fail('NOT_FOUND') … } catch { throw new HttpError(500, …) }` */
  function caught({ tryBlock, catchClause }: TryStatement): void {
    if (!catchClause || !flow.isServer(tryBlock)) return;
    let found: Node | undefined;
    someHere(tryBlock, (n) => {
      // An inner `try` has its own `catch`.
      if (!found && isFail(n) && enclosingTry(n) === tryBlock) found = n;
      return found !== undefined;
    });
    if (!found) return;
    const name = catchClause.variableDeclaration?.name.getText();
    const letsThrough =
      name !== undefined &&
      some(
        catchClause.block,
        (n) =>
          (ts.isThrowStatement(n) && n.expression.getText() === name) ||
          (ts.isReturnStatement(n) && n.expression?.getText() === name) ||
          (ts.isBinaryExpression(n) && n.operatorToken.getText() === 'instanceof') ||
          // Some other function decides.
          (ts.isCallExpression(n) && !isLog(n) && n.arguments.some((a) => a.getText() === name)),
      );
    if (letsThrough) return;
    say(
      found,
      'This answer is an error that is thrown, and the `catch` of the same `try` takes it.',
      'The client gets what the `catch` answers, such as 500, in place of the code that you chose here',
      'Move this line out of the `try`, or start the `catch` with `if (error instanceof HttpError) throw error;`',
    );
  }
  const enclosingTry = (at: Node): Node =>
    ts.isTryStatement(at.parent) && at.parent.tryBlock === at ? at : enclosingTry(at.parent);
  /** The type that the function `e` returns. */
  const returnOf = (e: Expression): string => {
    const signature = checker.getTypeAtLocation(e).getCallSignatures().at(0);
    return signature ? checker.typeToString(checker.getReturnTypeOfSignature(signature)) : '';
  };
  /** `list.forEach(async (x) => …)`. For `filter()` and similar methods the lint step says it. */
  function loop(call: CallExpression, list: string): void {
    const callback = call.arguments.at(0);
    // An API call never throws, and VIBE8701 tells about its result.
    if (!callback || !/^Promise<(?!ApiResult\b)/.test(returnOf(callback))) return;
    const f = checker.getResolvedSignature(call).declaration?.resolve();
    if (!f || !/\/lib\.[\w.]+\.d\.ts$/.test(f.getSourceFile().fileName)) return;
    say(
      call.expression,
      '`forEach()` does not wait for an `async` function.',
      'The code after it runs while the work is still going on, and an error in it reaches nobody',
      `Use \`await Promise.all(${list}.map(async (…) => { … }))\`, or \`for (const … of ${list}) await …\` to go one by one`,
    );
  }

  /** `(await fetch(url)).json()` and `const res = await fetch(url); … res.json()` */
  function bodyRead(read: CallExpression, target: Expression): void {
    const from = unwrap(target);
    let response: Node | undefined;
    if (ts.isCallExpression(from)) response = flow.isFetch(from) ? from : undefined;
    else if (ts.isIdentifier(from)) {
      const d = declarationOf(from);
      if (!d) return;
      const isResponse =
        ts.isVariableDeclaration(d) && d.initializer
          ? isFetched(d.initializer)
          : ts.isParameterDeclaration(d) && isThen(d.parent);
      if (!isResponse || isLookedAt(from.text, d)) return;
      response = from;
    }
    if (!response) return;
    say(
      read,
      'The body of this answer is read, and nothing looks at `ok` or `status`.',
      '`fetch()` does not throw for 404 or 500, so the text of an error is taken for the data',
      'Ask first: `if (!res.ok) throw new Error(`GET /path answered ${res.status}`)`. For a route of this app, use the typed client of `createClient()`',
    );
  }
  const isFetched = (e: Expression): boolean => {
    e = unwrap(e);
    if (!ts.isCallExpression(e)) return false;
    // `fetch(url).catch(…)`
    const { expression } = e;
    if (
      ts.isPropertyAccessExpression(expression) &&
      /^(?:catch|finally)$/.test(expression.name.text)
    ) {
      return isFetched(expression.expression);
    }
    return flow.isFetch(e);
  };
  /** Whether `f` is the function in `fetch(url).then(f)`. */
  const isThen = (f: Node): boolean =>
    ts.isCallExpression(f.parent) &&
    ts.isPropertyAccessExpression(f.parent.expression) &&
    f.parent.expression.name.text === 'then' &&
    isFetched(f.parent.expression.expression);
  /** Whether the code around `declaration` asks how the request went, or hands the answer on. */
  function isLookedAt(name: string, declaration: Node): boolean {
    let scope = declaration.parent;
    while (!ts.isSourceFile(scope) && !ts.isBlock(scope) && !isFunction(scope))
      scope = scope.parent;
    return some(scope, (n) => {
      if (!ts.isIdentifier(n) || n.text !== name || n.parent === declaration) return false;
      const { parent } = n;
      return ts.isPropertyAccessExpression(parent) && parent.expression === n
        ? /^(?:ok|status|statusText|headers)$/.test(parent.name.text)
        : true;
    });
  }

  return (node) => {
    if (ts.isTryStatement(node)) caught(node);
    if (!ts.isCallExpression(node)) return;
    const { expression } = node;
    if (ts.isIdentifier(expression)) {
      if (expression.text === 'onErrorCaptured') hook(node);
    } else if (ts.isPropertyAccessExpression(expression)) {
      const { text } = expression.name;
      if (text === 'forEach') loop(node, expression.expression.getText());
      else if (READS_BODY.test(text) && flow.isApp(node) && !node.arguments.length)
        bodyRead(node, expression.expression);
    }
  };
};
