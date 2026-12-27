import type {
  BindingName,
  CallExpression,
  Expression,
  Identifier,
  Node,
  PropertyAccessExpression,
  SignatureDeclaration,
} from 'typescript/ast';
import type { Signature, Type } from 'typescript/sync';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { outcome } from './outcome.ts';
import { template } from './template.ts';

/**
 * Where a result ends up: something reads its failure, only its success is used, nothing reads it,
 * or this function returns it.
 */
type Flow = 'read' | 'success' | 'dropped' | SignatureDeclaration;

const merge = (flows: Flow[]): Flow =>
  flows.includes('read')
    ? 'read'
    : (flows.find((flow) => typeof flow === 'object') ??
      (flows.includes('success') ? 'success' : 'dropped'));

/** The types that hold a result until it is awaited or read. */
const CONTAINERS = new Set([
  'Promise',
  'PromiseLike',
  'Array',
  'ReadonlyArray',
  'PromiseFulfilledResult',
]);

/** Declares callbacks that return `any` or `unknown` and whose return value nothing uses. */
const IGNORES_RETURN = /\/(?:@usevibejs|packages)\/ui\/|\/lib\.dom\./;

const declarationOf = (signature: Signature | undefined) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a signature is declared by one
  signature?.declaration?.resolve() as SignatureDeclaration | undefined;

/** Whether `type` is what `useAsync()` returns. */
const isAsync = (type: Type) =>
  ['refresh', 'loading', 'error', 'data'].every((name) => type.getProperty(name));

const isPromise = (type: Type): boolean =>
  type.isUnionType() ? type.getTypes().some(isPromise) : type.getSymbol()?.name === 'Promise';

const signatureOf = (type: Type) => type.getCallSignatures().at(0);

/**
 * The client never throws, so the result of an API call must be read (VIBE8701), and its failure
 * must reach something (VIBE8709). `useAsync()` splits a result into `data` and `error`, so its
 * `error` must be read (VIBE8702). Follows the result of each call through awaits, variables,
 * callbacks and functions of the project; anything it cannot follow counts as a read.
 */
export const apiResult: Rule = ({ ts, checker, own, report }) => {
  const { isLog, acts, isHandled } = outcome({ ts, checker });
  const { isShown, nameInTemplate } = template({ ts });
  const held = new Map<number, boolean>();
  const sources = new Map<Node, boolean>();
  const following = new Set<number>();

  /**
   * Whether `type` is an `ApiResult` (`ok` tells its members apart, each has `response`), what
   * `useAsync()` returns, or a promise or an array of them.
   */
  function holds(type: Type): boolean {
    let known = held.get(type.id);
    if (known === undefined) {
      held.set(type.id, false);
      if (type.isUnionType()) {
        const types = type.getTypes();
        const oks = types.map((t) => {
          const ok = t.getProperty('response') && t.getProperty('ok');
          const value = ok && checker.getTypeOfSymbol(ok);
          return value?.isBooleanLiteralType() ? value.value : undefined;
        });
        known = (oks.includes(true) && oks.includes(false)) || types.some(holds);
      } else {
        known =
          (type.isTypeReference() &&
            (type.isTupleType() || CONTAINERS.has(type.getSymbol()!.name)) &&
            checker.getTypeArguments(type).some(holds)) ||
          isAsync(type);
      }
      held.set(type.id, known);
    }
    return known;
  }

  const hasBody = (f: SignatureDeclaration) => own(f) && 'body' in f && f.body !== undefined;

  /** Whether the caller of the function value `e` ignores what it returns. */
  function ignoresReturn(e: Expression): boolean {
    const type = checker.getContextualType(e);
    const signature = type && signatureOf(checker.getNonNullableType(type));
    if (!signature) {
      return (
        ts.isCallExpression(e.parent) &&
        /\bset(?:Timeout|Interval)$/.test(e.parent.expression.getText())
      );
    }
    const { id } = signature.getReturnType();
    if (id === checker.getVoidType().id) return true;
    const declaration = declarationOf(signature);
    return (
      [checker.getAnyType().id, checker.getUnknownType().id].includes(id) &&
      declaration !== undefined &&
      IGNORES_RETURN.test(declaration.getSourceFile().fileName)
    );
  }

  /** Where the value of `e` goes; `index` is its place in the array it was put in. */
  function flow(e: Node, index?: number): Flow {
    const p = e.parent;
    if (
      ts.isParenthesizedExpression(p) ||
      ts.isAwaitExpression(p) ||
      ts.isAsExpression(p) ||
      ts.isNonNullExpression(p) ||
      ts.isSatisfiesExpression(p)
    ) {
      return flow(p, index);
    }
    if (ts.isExpressionStatement(p)) return isShown(p) ? 'read' : 'dropped';
    if (ts.isVoidExpression(p) || ts.isPrefixUnaryExpression(p)) return 'dropped';
    if (
      ts.isIfStatement(p) ||
      ts.isWhileStatement(p) ||
      ts.isDoStatement(p) ||
      ts.isForStatement(p)
    ) {
      return 'dropped';
    }
    if (ts.isSpreadElement(p)) return flow(p);
    if (ts.isArrayLiteralExpression(p)) {
      return flow(p, ts.isSpreadElement(e) ? undefined : p.elements.findIndex((el) => el === e));
    }
    if (ts.isConditionalExpression(p)) return e === p.condition ? 'dropped' : flow(p, index);
    if (ts.isBinaryExpression(p)) {
      const operator = p.operatorToken.kind;
      if (ts.isAssignmentOperator(operator)) {
        return ts.isIdentifier(p.left) ? merge([variable(p.left), flow(p)]) : 'read';
      }
      if (
        operator === ts.SyntaxKind.CommaToken ||
        operator === ts.SyntaxKind.AmpersandAmpersandToken
      ) {
        return e === p.left ? 'dropped' : flow(p, index);
      }
      return operator === ts.SyntaxKind.BarBarToken ||
        operator === ts.SyntaxKind.QuestionQuestionToken
        ? flow(p, index)
        : 'read';
    }
    if (ts.isVariableDeclaration(p)) return binding(p.name, index);
    if (ts.isForOfStatement(p) && ts.isVariableDeclarationList(p.initializer)) {
      return binding(p.initializer.declarations[0].name);
    }
    if (ts.isPropertyAccessExpression(p)) return receiver(p);
    if (ts.isCallExpression(p)) {
      const at = p.arguments.findIndex((arg) => arg === e);
      return at < 0 ? flow(p) : argument(p, at, index);
    }
    if (ts.isArrowFunction(p)) return returned(p);
    if (ts.isReturnStatement(p)) return returned(ts.findAncestor(p, ts.isFunctionLikeDeclaration)!);
    return 'read';
  }

  /** The value whose member `p` is. */
  function receiver(p: PropertyAccessExpression): Flow {
    const name = p.name.text;
    if (name === 'length') return 'dropped';
    const use = uses.get(name);
    if (use) return use(p);
    const call = p.parent;
    if (!ts.isCallExpression(call) || call.expression !== p) return 'read';
    if (name === 'push' || name === 'unshift') return 'dropped';
    if (name === 'catch' || name === 'finally') return flow(call);
    if (name !== 'then' && name !== 'forEach') return 'read';
    const then = call.arguments.at(0);
    if (!then) return flow(call);
    const f = functionOf(then);
    return f ? parameter(f, 0, call) : 'read';
  }

  /** The value passed as argument `at` to `f` by `call`. */
  function parameter(f: SignatureDeclaration, at: number, call: CallExpression): Flow {
    if (f.parameters.at(-1)?.dotDotDotToken && at >= f.parameters.length - 1) return 'read';
    const param = f.parameters.at(at);
    if (!param) return 'dropped';
    if (!hasBody(f)) return 'read';
    const to = binding(param.name);
    return to === f ? flow(call) : to;
  }

  function argument(call: CallExpression, at: number, index?: number): Flow {
    if (isLog(call)) return 'success';
    const callee = call.expression;
    if (
      ts.isPropertyAccessExpression(callee) &&
      /^(?:push|unshift)$/.test(callee.name.text) &&
      ts.isIdentifier(callee.expression)
    ) {
      return variable(callee.expression);
    }
    const f = declarationOf(checker.getResolvedSignature(call));
    if (!f) return 'read';
    if (hasBody(f)) return parameter(f, at, call);
    // `useAsync(call)` has a rule of its own.
    if (isUseAsync(f)) return 'read';
    if (ignoresReturn(call.arguments[at])) return 'dropped';
    // `Promise.all(calls)`, `todos.map((todo) => call(todo))`: the call holds what it was given.
    const generic = 'typeParameters' in f && f.typeParameters?.length;
    return generic && holds(checker.getTypeAtLocation(call)) ? flow(call, index) : 'read';
  }

  /** Where `e` goes, which is truthy exactly when the call succeeded (`ok`), or when it failed. */
  function status(e: Node, ok: boolean): Flow {
    const p = e.parent;
    if (ts.isParenthesizedExpression(p)) return status(p, ok);
    if (ts.isPrefixUnaryExpression(p)) return status(p, !ok);
    if (ts.isIfStatement(p)) return isHandled(p, ok) ? 'read' : 'success';
    if (ts.isVariableDeclaration(p) && ts.isIdentifier(p.name)) {
      return variable(p.name, (node) => status(node, ok));
    }
    if (ts.isConditionalExpression(p) && e === p.condition) {
      return acts(ok ? p.whenFalse : p.whenTrue) || !isDiscarded(p) ? 'read' : 'success';
    }
    if (ts.isBinaryExpression(p)) {
      const operator = p.operatorToken.kind;
      const and = operator === ts.SyntaxKind.AmpersandAmpersandToken;
      if (and || operator === ts.SyntaxKind.BarBarToken) {
        return e === p.left && and !== ok && acts(p.right) ? 'read' : status(p, ok);
      }
      const other = e === p.left ? p.right : p.left;
      const same = other.kind === ts.SyntaxKind.TrueKeyword;
      if (same || other.kind === ts.SyntaxKind.FalseKeyword) {
        if (operator === ts.SyntaxKind.EqualsEqualsEqualsToken) return status(p, same ? ok : !ok);
        if (operator === ts.SyntaxKind.ExclamationEqualsEqualsToken) {
          return status(p, same ? !ok : ok);
        }
      }
    }
    return isDiscarded(e) ? 'success' : 'read';
  }

  /** Whether nothing gets the value of `e`. */
  function isDiscarded(e: Node): boolean {
    const p = e.parent;
    if (ts.isExpressionStatement(p)) return !isShown(p);
    if (ts.isParenthesizedExpression(p) || ts.isAwaitExpression(p) || ts.isVoidExpression(p)) {
      return isDiscarded(p);
    }
    if (ts.isConditionalExpression(p)) return isDiscarded(p);
    if (ts.isBinaryExpression(p)) {
      return !ts.isAssignmentOperator(p.operatorToken.kind) && isDiscarded(p);
    }
    if (ts.isPropertyAccessExpression(p)) {
      return /^(?:catch|finally)$/.test(p.name.text) && isDiscarded(p.parent);
    }
    if (!ts.isArrowFunction(p)) return false;
    const call = p.parent;
    return ts.isCallExpression(call) && call.expression.getText().endsWith('.then')
      ? isDiscarded(call)
      : ignoresReturn(p);
  }

  /** Where the `error` of a result goes: logging it, or testing it to do nothing, tells no user. */
  function failure(e: Node): Flow {
    if (isLog(e)) return 'success';
    if (ts.isFunctionLike(e)) return 'read';
    if (ts.isVariableDeclaration(e)) {
      return ts.isIdentifier(e.name) && !acts(e.initializer) ? variable(e.name, failure) : 'read';
    }
    if (ts.isStatement(e)) return isShown(e) || acts(e) ? 'read' : 'success';
    return failure(e.parent);
  }

  /** Where the parts of a result go. */
  const uses = new Map<string, (node: Node) => Flow>([
    ['ok', (node) => status(node, true)],
    ['error', failure],
    ...['data', 'loading', 'refresh'].map((name) => [name, () => 'success'] as const),
  ]);

  /** The value a declaration binds to `name`; a hole in an array pattern has no name. */
  function binding(name: BindingName | undefined, index?: number): Flow {
    if (!name) return 'dropped';
    if (ts.isIdentifier(name)) return variable(name);
    if (ts.isObjectBindingPattern(name)) {
      return merge(
        name.elements.map((el) => {
          const use = uses.get((el.propertyName ?? el.name)!.getText());
          if (use && ts.isIdentifier(el.name!)) return variable(el.name, use);
          return binding(el.name) === 'dropped' ? 'dropped' : 'read';
        }),
      );
    }
    const { elements } = name;
    const rest = elements.findIndex((el) => el.dotDotDotToken);
    const at =
      index === undefined ? elements : [elements.at(rest < 0 ? index : Math.min(rest, index))];
    return merge(at.map((el) => binding(el?.name)));
  }

  /** Where the values of `id` go, as far as `use` can tell for one of them. */
  function variable(id: Identifier, use: (node: Node) => Flow = flow): Flow {
    const symbol = checker.getSymbolAtLocation(id);
    if (!symbol || following.has(symbol.id)) return 'dropped';
    const statement = symbol.valueDeclaration?.resolve()?.parent.parent;
    // An exported variable can be read by another file.
    if (statement && ts.isVariableStatement(statement) && statement.modifiers?.length) {
      return 'read';
    }
    following.add(symbol.id);
    const references = checker.getReferencesToSymbolInFile(id.getSourceFile().fileName, symbol);
    const to = merge(
      references.map((handle): Flow => {
        const node = handle.resolve()!;
        const p = node.parent;
        const shown = nameInTemplate(node);
        if (shown) return variable(shown, use);
        const declares = 'name' in p && p.name === node && !ts.isShorthandPropertyAssignment(p);
        const writes =
          ts.isBinaryExpression(p) &&
          p.left === node &&
          ts.isAssignmentOperator(p.operatorToken.kind);
        return declares || writes ? 'dropped' : use(node);
      }),
    );
    following.delete(symbol.id);
    return to;
  }

  /** The function that the expression `e` is or names. */
  function functionOf(e: Expression): SignatureDeclaration | undefined {
    if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) return e;
    return declarationOf(signatureOf(checker.getTypeAtLocation(e)));
  }

  /** Where the function value `e` goes, as far as its return value is concerned. */
  function callback(e: Expression): Flow | undefined {
    const p = e.parent;
    if (ts.isCallExpression(p)) return argument(p, p.arguments.indexOf(e));
    return ignoresReturn(e) ? 'dropped' : undefined;
  }

  function returned(f: SignatureDeclaration): Flow {
    return (ts.isArrowFunction(f) || ts.isFunctionExpression(f) ? callback(f) : undefined) ?? f;
  }

  const isUseAsync = (f: SignatureDeclaration) =>
    ts.isFunctionDeclaration(f) && f.name?.text === 'useAsync';

  /**
   * Whether a run of `fn`, the argument of `useAsync()`, can end in `error`: it resolves to an API
   * result, throws, or awaits what can reject. A function that catches or reads the failure of its
   * own calls does not count.
   */
  function canFail(fn: Expression): boolean {
    const signature = signatureOf(checker.getTypeAtLocation(fn));
    if (!signature) return false;
    if (holds(signature.getReturnType())) return true;
    const seen = new Set<Node>();
    const found = { rejects: false, catches: false };
    /** Whether `node`, or an own function that it calls, throws. */
    const throws = (node: Node): boolean => {
      if (ts.isThrowStatement(node) && acts(node)) return true;
      if (ts.isCatchClause(node)) found.catches = true;
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText();
        const type = checker.getTypeAtLocation(node);
        // `load.catch(f);` handles a copy: the failure of `load` itself goes on.
        if ((callee.endsWith('.catch') && !isDiscarded(node)) || holds(type)) {
          found.catches = true;
        }
        const f = declarationOf(checker.getResolvedSignature(node));
        if (!f || !hasBody(f)) {
          found.rejects ||= !callee.startsWith('Promise.') && isPromise(type);
        } else if (!seen.has(f)) {
          seen.add(f);
          if (throws(f)) return true;
        }
      }
      return node.forEachChild((child) => throws(child) || undefined) === true;
    };
    const f = declarationOf(signature);
    return !f || !hasBody(f) || throws(f) || (found.rejects && !found.catches);
  }

  /** Whether calling `f` gives the result of an API call that `f` did not read. */
  function isSource(f: SignatureDeclaration): boolean {
    if (!own(f)) {
      return (
        isUseAsync(f) || (ts.isTypeAliasDeclaration(f.parent) && f.parent.name.text === 'CallFn')
      );
    }
    if (!hasBody(f)) return true;
    let known = sources.get(f);
    if (known === undefined) {
      sources.set(f, false);
      const visit = (node: Node): boolean =>
        origin(node) === f || node.forEachChild((child) => visit(child) || undefined) === true;
      known = visit(f);
      sources.set(f, known);
    }
    return known;
  }

  /** Where the result goes that `node` brings in: a call, or a function passed as a callback. */
  function origin(node: Node): Flow | undefined {
    if (ts.isCallExpression(node)) {
      if (!holds(checker.getTypeAtLocation(node))) return undefined;
      const f = declarationOf(checker.getResolvedSignature(node));
      if (!f || !isSource(f) || (isUseAsync(f) && !canFail(node.arguments[0]))) return undefined;
      return flow(node);
    }
    if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) return undefined;
    const p = node.parent;
    const passed = ts.isCallExpression(p)
      ? p.expression !== node
      : ts.isPropertyAssignment(p) && p.initializer === node;
    if (!passed) return undefined;
    const signature = signatureOf(checker.getTypeAtLocation(node));
    if (!signature || !holds(signature.getReturnType())) return undefined;
    const f = declarationOf(signature);
    return f && isSource(f) ? callback(node) : undefined;
  }

  return (node) => {
    const to = origin(node);
    if (to !== 'dropped' && to !== 'success') return;
    const text = ts.isCallExpression(node) ? `${node.expression.getText()}()` : node.getText();
    const call = text.replace(/\s+/g, '');
    if (ts.isCallExpression(node) && isAsync(checker.getTypeAtLocation(node))) {
      report(node, vibeError('VIBE8702', { call }));
    } else report(node, vibeError(to === 'dropped' ? 'VIBE8701' : 'VIBE8709', { call }));
  };
};
