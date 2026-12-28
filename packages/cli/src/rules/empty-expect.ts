import type { Expression, Node } from 'typescript/ast';
import type { Type } from 'typescript/sync';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { isPrimitive } from './types.ts';

const EQUAL = new Set(['toBe', 'toEqual', 'toStrictEqual']);
/** Matchers that pass for every object. */
const PRESENT = new Set(['toBeTruthy', 'toBeDefined']);
const NOT_ABSENT = new Set(['toBeNull', 'toBeUndefined', 'toBeFalsy', 'toBeNullable']);
/** The types of `mount()` and `find()` in `@usevibejs/ui/testing`. */
const WRAPPERS = new Set(['DOMWrapper', 'ComponentWrapper']);

const nameOf = (type: Type) => type.getSymbol()?.name;

/**
 * VIBE8305 in a test file: an `expect()` that passes whatever the code does. It compares a value
 * with itself, asks whether something is there that always is, or waits for a throw of a function
 * that rejects.
 */
export const emptyExpect: Rule = ({ ts, checker, report }) => {
  /** The call that gives the value: of the expression itself, or of the `const` that it names. */
  const callOf = (node: Expression) => {
    if (ts.isCallExpression(node)) return node;
    const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration?.resolve();
    if (!declaration || !ts.isVariableDeclaration(declaration)) return undefined;
    const { initializer, parent } = declaration;
    const isConst = (parent.flags & ts.NodeFlags.Const) !== 0;
    return isConst && initializer && ts.isCallExpression(initializer) ? initializer : undefined;
  };

  /** Why `value` is always an object, for example `` `find()` returns a wrapper … ``. */
  const alwaysThere = (value: Expression): string | undefined => {
    const type = checker.getTypeAtLocation(value);
    if (nameOf(type) === 'Promise') return 'a promise is always there, also one that rejects';
    const callee = callOf(value)?.expression;
    if (!callee || !ts.isPropertyAccessExpression(callee)) return undefined;
    // `get()` throws when nothing matches, so the test can fail.
    if (callee.name.text === 'get' || !type.isObjectType()) return undefined;
    const receiver = nameOf(checker.getTypeAtLocation(callee.expression));
    if (!receiver || !WRAPPERS.has(receiver)) return undefined;
    return `\`${callee.name.text}()\` returns an object also when nothing matches`;
  };

  /** Whether two evaluations of `node` always give the same value: a literal, a name or a text. */
  const isStable = (node: Expression): boolean => {
    if (ts.isIdentifier(node) || ts.isLiteralExpression(node)) return true;
    // Two reads of an object can test that a getter keeps it.
    if (ts.isPropertyAccessExpression(node)) return isPrimitive(checker.getTypeAtLocation(node));
    return [
      ts.SyntaxKind.TrueKeyword,
      ts.SyntaxKind.FalseKeyword,
      ts.SyntaxKind.NullKeyword,
    ].includes(node.kind);
  };

  return (node: Node) => {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    const matcher = node.expression.name.text;
    const on = node.expression.expression;
    const negated = ts.isPropertyAccessExpression(on) && on.name.text === 'not';
    const subject = negated ? on.expression : on;
    if (!ts.isCallExpression(subject) || subject.expression.getText() !== 'expect') return;
    const value = subject.arguments.at(0);
    if (!value) return;
    const fail = (why: string, fix: string) =>
      report(node, vibeError('VIBE8305', { what: `This \`expect()\` cannot fail: ${why}`, fix }));

    if (EQUAL.has(matcher) && !negated) {
      const expected = node.arguments.at(0);
      if (expected && expected.getText() === value.getText() && isStable(value)) {
        fail(
          `it compares \`${value.getText()}\` with itself`,
          'compare the result of the code with the value that you expect, written out',
        );
      }
    } else if ((negated ? NOT_ABSENT : PRESENT).has(matcher)) {
      const why = alwaysThere(value);
      if (why) {
        fail(
          why,
          'ask what the page shows: `expect(wrapper.find(".total").exists()).toBe(true)`, `expect(wrapper.findAll("li")).toHaveLength(2)`, or `await` the promise and look at its result',
        );
      }
    } else if (negated && matcher.startsWith('toThrow')) {
      const result = checker.getTypeAtLocation(value).getCallSignatures().at(0)?.getReturnType();
      if (result && nameOf(result) === 'Promise') {
        fail(
          'the function returns a promise, and a promise that rejects does not throw',
          'wait for it: `await expect(run()).resolves.toBeDefined()`, or `await run()` in the test',
        );
      }
    }
  };
};
