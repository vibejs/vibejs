import type { Expression, Node } from 'typescript/ast';
import type { Type } from 'typescript/sync';
import { vibeError } from '../errors.gen.ts';
import { effects } from './effects.ts';
import type { Rule } from './engine.ts';
import { template } from './template.ts';

/** Methods of an array that return a value and change nothing; every method of a string does so. */
const PURE = new Set(
  'at concat entries every filter find findIndex findLast findLastIndex flat flatMap includes indexOf join keys lastIndexOf map reduce reduceRight slice some toReversed toSorted toSpliced values with'.split(
    ' ',
  ),
);
/** Collections whose entries are no properties. */
const NO_PROPERTIES = new Set(
  'Map Set WeakMap WeakSet Headers FormData URLSearchParams ReadonlyMap ReadonlySet'.split(' '),
);
const ALWAYS_THERE = new Set('Array ReadonlyArray Map ReadonlyMap Set ReadonlySet'.split(' '));
/** What the parts of an address start or end with. */
const PARTS: Partial<Record<string, { test: RegExp; example: string }>> = {
  protocol: { test: /:$/, example: 'https:' },
  hash: { test: /^#/, example: '#top' },
  search: { test: /^\?/, example: '?q=a' },
  pathname: { test: /^\//, example: '/todos' },
};
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL =
  /^(?:get(?:Date|Day|Month|FullYear|Hours)|toLocaleDateString|toLocaleString|toDateString)$/;

const nameOf = (type: Type): string => type.getSymbol()?.name ?? '';

/** Reports code without an effect, and a question whose answer is always the same. */
export const noEffect: Rule = (ctx) => {
  const { ts, checker, report } = ctx;
  const { hasEffect } = effects(ctx);
  const { isShown } = template(ctx);

  const found = (node: Node, problem: string, fix: string) =>
    report(node, vibeError('VIBE8725', { problem, fix }));

  const typeName = (e: Node): string => nameOf(checker.getTypeAtLocation(e));

  /** The value that a `const` gets where it is declared, or `e` itself. */
  function origin(e: Expression): Expression {
    if (!ts.isIdentifier(e)) return e;
    const declaration = checker.getSymbolAtLocation(e)?.valueDeclaration?.resolve();
    return declaration && ts.isVariableDeclaration(declaration) && declaration.initializer
      ? declaration.initializer
      : e;
  }

  /** `list.filter(…);` as a statement. */
  function droppedResult(node: Node) {
    if (!ts.isExpressionStatement(node) || isShown(node)) return;
    const call = node.expression;
    if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) return;
    const { name, expression } = call.expression;
    const type = checker.getTypeAtLocation(expression);
    const isText = checker.getBaseTypeOfLiteralType(type) === checker.getStringType();
    if (!isText && !(PURE.has(name.text) && /^(?:Readonly)?Array$/.test(nameOf(type)))) return;
    // A function that does something makes the call a loop.
    const isLoop = call.arguments.some((a) =>
      ts.isArrowFunction(a) || ts.isFunctionExpression(a)
        ? hasEffect(a.body)
        : checker.getTypeAtLocation(a).getCallSignatures().length > 0,
    );
    if (isLoop) return;
    found(
      call,
      `\`${name.text}()\` changes nothing and returns the result, which this line throws away`,
      `Use the result, as in \`${expression.getText()} = ${expression.getText()}.${name.text}(…)\``,
    );
  }

  /** The names in `node` with their types, which tell two equal texts apart. */
  function meaning(node: Node): string {
    const types: string[] = [];
    const visit = (n: Node) => {
      if (ts.isIdentifier(n)) types.push(checker.typeToString(checker.getTypeAtLocation(n)));
      n.forEachChild(visit);
    };
    visit(node);
    return `${node.getText().replaceAll(/\s+/g, ' ')} ${types.join()}`;
  }

  function sameBranches(node: Node) {
    const [yes, no] = ts.isIfStatement(node)
      ? [node.thenStatement, node.elseStatement]
      : ts.isConditionalExpression(node)
        ? [node.whenTrue, node.whenFalse]
        : [];
    if (!yes || !no) return;
    // The virtual code of a `v-if` chain leaves out the texts, so its branches may differ.
    if (/^\{\s*\}$|__vibe\./.test(yes.getText()) || meaning(yes) !== meaning(no)) return;
    found(
      no,
      'Both branches do the same, so the condition decides nothing',
      'Write what this branch is for, or remove the condition',
    );
  }

  /** The values that `e` can have, one for each branch. */
  const leaves = (e: Expression): Expression[] =>
    ts.isParenthesizedExpression(e)
      ? leaves(e.expression)
      : ts.isConditionalExpression(e)
        ? [...leaves(e.whenTrue), ...leaves(e.whenFalse)]
        : [e];

  function comparator(node: Node) {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    if (!/^(?:sort|toSorted)$/.test(node.expression.name.text)) return;
    const compare = node.arguments.at(0);
    if (!compare || !ts.isArrowFunction(compare) || ts.isBlock(compare.body)) return;
    const values = leaves(compare.body);
    if (values.length < 2 || !values.every((v) => ts.isNumericLiteral(v))) return;
    found(
      compare.body,
      'This never returns a negative number, so the order depends on the browser',
      'Return the difference, as in `(a, b) => a.budget - b.budget`, or `a.name.localeCompare(b.name)` for texts',
    );
  }

  function comparison(node: Node) {
    if (!ts.isBinaryExpression(node)) return;
    const operator = node.operatorToken.getText();
    const { left, right } = node;
    if (
      operator === '>' &&
      right.getText() === '0' &&
      ts.isCallExpression(left) &&
      ts.isPropertyAccessExpression(left.expression) &&
      /^(?:indexOf|lastIndexOf|findIndex|findLastIndex)$/.test(left.expression.name.text) &&
      /^(?:Readonly)?Array$/.test(typeName(left.expression.expression))
    ) {
      found(
        node,
        'The first item has the index 0, so this misses it',
        'Write `includes()` or `some()`, or compare with `>= 0`',
      );
    }
    if (!/^[!=]==?$/.test(operator)) return;
    for (const [access, text] of [
      [left, right],
      [right, left],
    ]) {
      if (!ts.isPropertyAccessExpression(access) || !ts.isStringLiteral(text) || !text.text)
        continue;
      const part = PARTS[access.name.text];
      if (!part || part.test.test(text.text)) continue;
      if (!/^(?:URL|Location|WorkerLocation|HTMLAnchorElement)$/.test(typeName(access.expression)))
        continue;
      found(
        node,
        `\`${access.name.text}\` is written as \`${part.example}\`, so it is never "${text.text}"`,
        `Compare with a text of that form, such as '${part.example}'`,
      );
    }
  }

  /** `if (list)` for a list that is always there. */
  function alwaysThere(node: Node) {
    const condition =
      ts.isIfStatement(node) || ts.isWhileStatement(node)
        ? node.expression
        : ts.isConditionalExpression(node)
          ? node.condition
          : ts.isPrefixUnaryExpression(node) && node.getText().startsWith('!')
            ? node.operand
            : undefined;
    if (!condition || !ALWAYS_THERE.has(typeName(condition))) return;
    // The type of `lists[key]` does not say that the key may be missing.
    if (ts.isElementAccessExpression(origin(condition))) return;
    if (ts.isPropertyAccessExpression(condition) && !checker.getSymbolAtLocation(condition.name))
      return;
    const text = condition.getText();
    const isList = typeName(condition).endsWith('Array');
    found(
      condition,
      `\`${text}\` is always there, also when it is empty, so this condition never changes`,
      `Ask for its content: \`${text}.${isList ? 'length' : 'size'} > 0\``,
    );
  }

  function construction(node: Node) {
    if (!ts.isNewExpression(node)) return;
    const name = node.expression.getText();
    const first = node.arguments?.at(0);
    if (!first || node.arguments!.length > 1) return;
    if (
      /^(?:Uint8|Int8|Uint8Clamped)Array$|^DataView$/.test(name) &&
      ts.isPropertyAccessExpression(first)
    ) {
      if (first.name.text !== 'buffer' || typeName(first.expression) !== 'Buffer') return;
      const buffer = first.expression.getText();
      found(
        node,
        'Node.js keeps small buffers in one shared memory, so this holds the bytes of others too',
        `Write \`new ${name}(${buffer}.buffer, ${buffer}.byteOffset, ${buffer}.byteLength)\``,
      );
    }
    if (name === 'URLSearchParams') {
      const isAddress = ts.isStringLiteral(first)
        ? first.text.includes('://')
        : ts.isPropertyAccessExpression(first) && /^(?:href|fullPath|url)$/.test(first.name.text);
      if (!isAddress) return;
      const isText =
        checker.getTypeAtLocation(first) === checker.getStringType() || ts.isStringLiteral(first);
      if (!isText) return;
      found(
        node,
        '`URLSearchParams` takes only the part after the `?`, so the first name holds the whole address',
        'Write `new URL(address).searchParams`, or read `route.query`',
      );
    }
  }

  function wrongMethod(node: Node) {
    if (!ts.isCallExpression(node) || !ts.isPropertyAccessExpression(node.expression)) return;
    const { expression, name } = node.expression;
    const text = node.expression.getText();
    const first = node.arguments.at(0);
    if (first && /^(?:Object\.(?:keys|values|entries)|JSON\.stringify)$/.test(text)) {
      const type = typeName(first);
      if (NO_PROPERTIES.has(type)) {
        const value = first.getText();
        found(
          node,
          `The entries of a \`${type}\` are no properties, so this is always empty`,
          text === 'JSON.stringify'
            ? `Write \`JSON.stringify([...${value}])\``
            : `Write \`[...${value}.${name.text}()]\``,
        );
      }
      return;
    }
    if (!LOCAL.test(name.text) || node.getText().includes('timeZone')) return;
    const date = origin(expression);
    if (!ts.isNewExpression(date) || date.expression.getText() !== 'Date') return;
    const day = date.arguments?.at(0);
    if (!day || !ts.isStringLiteral(day) || !DAY.test(day.text)) return;
    found(
      node,
      `'${day.text}' is midnight in UTC, so west of it this gives the day before`,
      `Write the time too, as in \`new Date('${day.text}T00:00')\`, or read the date in UTC`,
    );
  }

  function member(node: Node) {
    if (ts.isMethodDeclaration(node)) {
      const isAsync = node.modifiers?.some((m) => m.getText() === 'async');
      if (node.name.getText() !== '[Symbol.dispose]' || !isAsync) return;
      found(
        node.name,
        '`using` does not wait for this method, so the resource is still open when the block ends',
        'Name it `[Symbol.asyncDispose]`, and write `await using` where it is used',
      );
    }
    if (!ts.isSetAccessorDeclaration(node)) return;
    const { parent } = node;
    if (!ts.isClassDeclaration(parent) && !ts.isClassExpression(parent)) return;
    const name = node.name.getText();
    const { members, heritageClauses } = parent;
    if (members.some((m) => ts.isGetAccessorDeclaration(m) && m.name.getText() === name)) return;
    const base = heritageClauses?.find((c) => c.getText().startsWith('extends'))?.types.at(0);
    const inherited = base && checker.getTypeAtLocation(base).getProperty(name);
    if (!inherited) return;
    found(
      node.name,
      `This setter hides the getter \`${name}\` of the class above, so reading it gives undefined`,
      `Add \`get ${name}() { return super.${name}; }\``,
    );
  }

  return (node) => {
    droppedResult(node);
    sameBranches(node);
    comparator(node);
    comparison(node);
    alwaysThere(node);
    construction(node);
    wrongMethod(node);
    member(node);
  };
};
