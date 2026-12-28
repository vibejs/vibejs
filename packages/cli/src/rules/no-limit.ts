import type { CallExpression, Expression, Node } from 'typescript/ast';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { flowOf } from './flow.ts';

const TO_NUMBER = /^(?:Number|(?:Number\.)?parse(?:Int|Float))$/;
/** Steps of a schema before `transform(Number)` that let a text through that is not a number. */
const ANY_TEXT =
  /^(?:string|trim|optional|nullish|nullable|minLength|maxLength|nonEmpty|min|max|nonempty)$/;

/** One part of a pattern with how often it may come. */
const ATOM = /(?:\\.|\[(?:\\.|[^\]])*\]|[^\\()[\]|*+?{}^$])([*+?]|\{\d*,?\d*\})?/g;
/** A group of such parts that may come any number of times, before more of the pattern. */
const REPEATED = new RegExp(
  `\\((?:\\?:|\\?<\\w+>)?((?:${ATOM.source.replace('([*', '(?:[*')})+)\\)(?:[*+]|\\{\\d+,\\})(?=.)`,
  'g',
);

/**
 * Whether the time for `pattern` can double with each character of a text: a repeated group in which
 * one repeated part can also be the whole group, as in `(\w+\s?)*$`.
 */
export const isSlow = (pattern: string): boolean =>
  [...pattern.matchAll(REPEATED)].some(([, group]) => {
    const counts = [...group.matchAll(ATOM)].map(([, count = '']) => count);
    const needed = counts.filter((count) => !/^[*?]/.test(count));
    return (
      counts.some((c) => /^[*+]/.test(c)) &&
      (needed.length === 0 || (needed.length === 1 && needed[0] === '+'))
    );
  });

const PROBLEMS = {
  signal: {
    problem: 'This `fetch()` waits for an answer without an end.',
    harm: 'When the other server hangs, each request that comes here hangs with it, until the server has no room for more',
    fix: 'Pass `{ signal: AbortSignal.timeout(5000) }`, or `ctx.signal` to stop when the client goes away',
  },
  number: {
    problem: 'A text from outside becomes a number, and nothing checks that it is one.',
    harm: 'Any other text, such as `ten`, gives `NaN`: a list is then empty and a sum is `NaN`, without an error',
    fix: 'Ask first, as in `Number.isInteger(size) && size > 0 ? size : 10`',
  },
  schema: {
    problem: 'This schema turns a text into a number, and nothing after it checks that it is one.',
    harm: 'Any other text, such as `ten`, gives `NaN`, which passes as a number',
    fix: 'Check the number after the conversion, as in `v.pipe(v.string(), v.transform(Number), v.number(), v.minValue(1), v.maxValue(100))`',
  },
  text: {
    problem:
      'The query and the params of an address are text, so this `+` puts two texts together.',
    harm: 'With `?page=1` in the address the result is `11`, not 2',
    fix: 'Make a number of it first and check that: `const page = Number(route.query.page); const next = page > 0 ? page + 1 : 2`',
  },
  pattern: {
    problem: 'The time for this pattern can double with each character of the text.',
    harm: 'A text of 30 characters that almost fits stops the whole server, or the page, for seconds',
    fix: 'Give each round of the repeated group a start that it cannot do without, as in `^\\w+(?:\\s\\w+)*$` in place of `^(\\w+\\s?)*$`',
  },
};

/** VIBE8716: something from outside that has no limit, or a number that nobody checked. */
export const noLimit: Rule = (ctx) => {
  const { ts, checker, report } = ctx;
  const flow = flowOf(ctx);
  const say = (kind: keyof typeof PROBLEMS, node: Node) =>
    report(node, vibeError('VIBE8716', PROBLEMS[kind]));

  /** Whether nothing in the file asks about the variable that gets the number `node`. */
  function isUnchecked(node: Expression): boolean {
    let at: Node = node;
    while (
      ts.isParenthesizedExpression(at.parent) ||
      (ts.isArrowFunction(at.parent) && at.parent.body === at) ||
      (ts.isCallExpression(at.parent) &&
        /^(?:computed|ref|shallowRef)$/.test(at.parent.expression.getText()))
    ) {
      at = at.parent;
    }
    if (!ts.isVariableDeclaration(at.parent) || !ts.isIdentifier(at.parent.name)) return false;
    const name = `\\b${at.parent.name.text}(?:\\.value)?\\b`;
    return !new RegExp(
      `(?:isNaN|isFinite|isInteger|isSafeInteger|includes|has)\\(\\s*${name}|${name}\\s*(?:[<>]|\\|\\|)|[<>]=?\\s*${name}`,
    ).test(node.getSourceFile().text);
  }

  const isNumber = (e: Expression) => {
    const type = checker.getTypeAtLocation(e);
    return (
      type.isNumberLiteralType() || (type.isIntrinsicType() && type.intrinsicName === 'number')
    );
  };
  /** Whether `e` is `Number`, `parseInt` or a function that only calls one of them. */
  function convertsToNumber(e: Expression | undefined): boolean {
    if (!e) return false;
    if (!ts.isArrowFunction(e)) return TO_NUMBER.test(e.getText());
    const { body } = e;
    return (
      (ts.isCallExpression(body) && TO_NUMBER.test(body.expression.getText())) ||
      (ts.isPrefixUnaryExpression(body) && body.operator === ts.SyntaxKind.PlusToken)
    );
  }
  const stepOf = (e: Expression): string => {
    const callee = ts.isCallExpression(e) ? e.expression : e;
    return ts.isPropertyAccessExpression(callee) ? callee.name.text : callee.getText();
  };
  /** The steps of `z.string().trim()`, without the last one. */
  function chain(e: Expression): string[] {
    if (!ts.isCallExpression(e) || !ts.isPropertyAccessExpression(e.expression)) return [];
    return [...chain(e.expression.expression), e.expression.name.text];
  }

  /** `transform(Number)` in a schema of valibot or zod, with nothing around it that refuses `NaN`. */
  function transform(call: CallExpression): boolean {
    const { expression, arguments: args, parent } = call;
    if (!ts.isPropertyAccessExpression(expression) || expression.name.text !== 'transform')
      return false;
    if (!convertsToNumber(args[0])) return false;
    const steps = chain(expression.expression);
    if (steps.length) {
      return (
        steps.includes('string') &&
        steps.every((s) => ANY_TEXT.test(s)) &&
        !ts.isPropertyAccessExpression(parent)
      );
    }
    return (
      ts.isCallExpression(parent) &&
      stepOf(parent) === 'pipe' &&
      parent.arguments.at(-1) === call &&
      parent.arguments.slice(0, -1).every((a) => ANY_TEXT.test(stepOf(a)))
    );
  }

  return (node) => {
    if (ts.isRegularExpressionLiteral(node)) {
      if (isSlow(node.text.slice(1, node.text.lastIndexOf('/')))) say('pattern', node);
    } else if (ts.isPrefixUnaryExpression(node)) {
      if (
        node.operator === ts.SyntaxKind.PlusToken &&
        isUnchecked(node) &&
        flow.isFromAddress(node.operand)
      ) {
        say('number', node);
      }
    } else if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind !== ts.SyntaxKind.PlusToken) return;
      const { left, right } = node;
      const number = [left, right].find(isNumber);
      const text = number === left ? right : left;
      if (number && !ts.isStringLiteral(text) && flow.isFromAddress(text) && !isNumber(text)) {
        say('text', node);
      }
    } else if (ts.isCallExpression(node)) {
      const first = node.arguments.at(0);
      const options = node.arguments.at(1);
      const name = node.expression.getText();
      if (TO_NUMBER.test(name)) {
        if (first && isUnchecked(node) && flow.isFromAddress(first)) say('number', node);
      } else if (/\bfetch$/.test(name)) {
        if (!flow.isServer(node) || !first || !flow.isFetch(node)) return;
        const object = flow.objectOf(options);
        const isOpen = object
          ? object.properties.every(
              (p) => !ts.isSpreadAssignment(p) && p.name.getText() !== 'signal',
            )
          : !options;
        const isRequest = checker.getTypeAtLocation(first).getSymbol()?.name === 'Request';
        if (isOpen && !isRequest) say('signal', node);
      } else if (transform(node)) say('schema', node);
    }
  };
};
