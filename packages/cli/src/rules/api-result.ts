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

/** Where a value ends up: something reads it, nothing does, or this function returns it. */
type Flow = 'read' | 'dropped' | SignatureDeclaration;

const merge = (flows: Flow[]): Flow =>
  flows.includes('read') ? 'read' : (flows.find((flow) => flow !== 'dropped') ?? 'dropped');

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

const signatureOf = (type: Type) => type.getCallSignatures().at(0);

/**
 * VIBE8701: the result of an API call must be read, because the client never throws. Follows the
 * result of each call through awaits, variables, callbacks and functions of the project; anything
 * it cannot follow counts as a read.
 */
export const apiResult: Rule = ({ ts, checker, own, report }) => {
  const held = new Map<number, boolean>();
  const sources = new Map<Node, boolean>();
  const following = new Set<number>();

  /** Whether `type` is an `ApiResult` (`ok` tells its members apart, each has `response`), or a promise or an array of it. */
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
          type.isTypeReference() &&
          (type.isTupleType() || CONTAINERS.has(type.getSymbol()!.name)) &&
          checker.getTypeArguments(type).some(holds);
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
    // `(value);` is how the virtual code of a template shows a value.
    if (ts.isExpressionStatement(p)) {
      return ts.isParenthesizedExpression(e) && p.getSourceFile().spanMap ? 'read' : 'dropped';
    }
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
    const call = p.parent;
    if (!ts.isCallExpression(call) || call.expression !== p) return 'read';
    if (name === 'push' || name === 'unshift') return 'dropped';
    if (name === 'catch' || name === 'finally') return flow(call);
    if (name !== 'then') return 'read';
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
    if (ignoresReturn(call.arguments[at])) return 'dropped';
    // `Promise.all(calls)`, `todos.map((todo) => call(todo))`: the call holds what it was given.
    const generic = 'typeParameters' in f && f.typeParameters?.length;
    return generic && holds(checker.getTypeAtLocation(call)) ? flow(call, index) : 'read';
  }

  /** The value a declaration binds to `name`; a hole in an array pattern has no name. */
  function binding(name: BindingName | undefined, index?: number): Flow {
    if (!name) return 'dropped';
    if (ts.isIdentifier(name)) return variable(name);
    if (ts.isObjectBindingPattern(name)) {
      return name.elements.some((el) => binding(el.name) !== 'dropped') ? 'read' : 'dropped';
    }
    const { elements } = name;
    const rest = elements.findIndex((el) => el.dotDotDotToken);
    const at =
      index === undefined ? elements : [elements.at(rest < 0 ? index : Math.min(rest, index))];
    return merge(at.map((el) => binding(el?.name)));
  }

  function variable(id: Identifier): Flow {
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
        const declares = 'name' in p && p.name === node && !ts.isShorthandPropertyAssignment(p);
        const writes =
          ts.isBinaryExpression(p) &&
          p.left === node &&
          ts.isAssignmentOperator(p.operatorToken.kind);
        return declares || writes ? 'dropped' : flow(node);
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

  /** Whether calling `f` gives the result of an API call that `f` did not read. */
  function isSource(f: SignatureDeclaration): boolean {
    if (!own(f)) return ts.isTypeAliasDeclaration(f.parent) && f.parent.name.text === 'CallFn';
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
      return f && isSource(f) ? flow(node) : undefined;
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
    if (origin(node) !== 'dropped') return;
    const call = ts.isCallExpression(node) ? `${node.expression.getText()}()` : node.getText();
    report(node, vibeError('VIBE8701', { call: call.replace(/\s+/g, '') }));
  };
};
