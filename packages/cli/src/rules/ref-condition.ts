import type { Expression, Node, SyntaxKind } from 'typescript/ast';
import type { Type } from 'typescript/sync';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';

/** Array methods whose callback decides by the truthiness of its return value. */
const PREDICATES = /^(?:filter|find|findIndex|findLast|findLastIndex|some|every)$/;

/** Whether `node` is `(value);`, which stands for a `v-show` in the virtual code. */
function isShow(node: Node): boolean {
  const { spanMap, originalText } = node.getSourceFile();
  if (!spanMap) return false;
  const { position } = spanMap.virtualToOriginalPosition(node.pos);
  return /\sv-show\s*=\s*["']?\s*$/.test(originalText.slice(0, position));
}

/**
 * VIBE8708: a ref object is always truthy and never nullish, so a condition on it always has the
 * same result. A type that can also be something else than a ref is left alone.
 */
export const refCondition: Rule = ({ ts, checker, report }) => {
  const refs = new Map<number, boolean>();

  function isRef(type: Type): boolean {
    let known = refs.get(type.id);
    if (known === undefined) {
      known = type.isUnionType()
        ? type.getTypes().every(isRef)
        : // `value` is the cheap test. The brand tells a ref from other objects, also in `Readonly<Ref>`.
          type.getProperty('value') !== undefined &&
          type.getProperties().some((p) => p.name.includes('@RefSymbol'));
      refs.set(type.id, known);
    }
    return known;
  }

  /** Reports the refs that decide the truthiness of `e`. Its own `!`, `&&` and `||` are visited too. */
  function test(e: Expression): void {
    if (ts.isParenthesizedExpression(e)) test(e.expression);
    else if (ts.isConditionalExpression(e)) {
      test(e.whenTrue);
      test(e.whenFalse);
    } else if (ts.isBinaryExpression(e) && isLogical(e.operatorToken.kind)) test(e.right);
    else if (isRef(checker.getTypeAtLocation(e))) {
      report(e, vibeError('VIBE8708', { expression: e.getText().replace(/\s+/g, ' ') }));
    }
  }

  const isLogical = (operator: SyntaxKind) =>
    operator === ts.SyntaxKind.AmpersandAmpersandToken ||
    operator === ts.SyntaxKind.BarBarToken ||
    operator === ts.SyntaxKind.QuestionQuestionToken;

  const isEquality = (operator: SyntaxKind) =>
    operator === ts.SyntaxKind.EqualsEqualsToken ||
    operator === ts.SyntaxKind.EqualsEqualsEqualsToken ||
    operator === ts.SyntaxKind.ExclamationEqualsToken ||
    operator === ts.SyntaxKind.ExclamationEqualsEqualsToken;

  const isNullish = (e: Expression) =>
    e.kind === ts.SyntaxKind.NullKeyword || (ts.isIdentifier(e) && e.text === 'undefined');

  /** Whether the object literal `node` is in a `:class` binding, where a value turns a class on. */
  function isClass(node: Node): boolean {
    const p = node.parent;
    if (ts.isPropertyAssignment(p)) {
      return p.name.getText() === 'class' && node.getSourceFile().spanMap !== undefined;
    }
    return (
      ts.isExpression(p) && !ts.isObjectLiteralExpression(p) && !ts.isFunctionLike(p) && isClass(p)
    );
  }

  return (node) => {
    if (ts.isIfStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) {
      test(node.expression);
    } else if (ts.isForStatement(node)) {
      if (node.condition) test(node.condition);
    } else if (ts.isConditionalExpression(node)) test(node.condition);
    else if (ts.isPrefixUnaryExpression(node)) {
      if (node.operator === ts.SyntaxKind.ExclamationToken) test(node.operand);
    } else if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (isLogical(operator)) test(node.left);
      else if (isEquality(operator)) {
        if (isNullish(node.right)) test(node.left);
        else if (isNullish(node.left)) test(node.right);
      }
    } else if (ts.isExpressionStatement(node)) {
      const e = node.expression;
      if (ts.isParenthesizedExpression(e) && isShow(e.expression)) test(e.expression);
    } else if (ts.isPropertyAssignment(node)) {
      if (isClass(node.parent)) test(node.initializer);
    } else if (ts.isCallExpression(node)) {
      const { expression: callee, arguments: args } = node;
      const first = args.at(0);
      if (!first) return;
      if (ts.isIdentifier(callee) && callee.text === 'Boolean') test(first);
      else if (
        ts.isPropertyAccessExpression(callee) &&
        PREDICATES.test(callee.name.text) &&
        ts.isArrowFunction(first) &&
        !ts.isBlock(first.body)
      ) {
        test(first.body);
      }
    }
  };
};
