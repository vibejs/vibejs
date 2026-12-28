import type { CallExpression, Expression, Identifier, NewExpression, Node } from 'typescript/ast';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { flowOf } from './flow.ts';

const SQL = /^\s*(?:select|insert|update|delete|create|drop|alter|with|pragma|replace|truncate)\b/i;
const SQL_METHOD =
  /^(?:prepare|exec|execute|query|run|all|get|raw|unsafe|\$queryRawUnsafe|\$executeRawUnsafe)$/;
const HTML = /^(?:innerHTML|outerHTML|srcdoc)$/;

/** What can go wrong and what to write, for each place that takes more than text. */
const PLACES = {
  sql: {
    place: 'an SQL statement',
    harm: 'A text with a quote in it changes the statement, and can read or delete every table',
    fix: 'Put a `?` in the statement and pass the value on its own, as in `db.prepare("… WHERE name = ?").get(name)`. The name of a table or column cannot be passed: take it from a fixed list, with a type such as `"name" | "created"`',
  },
  html: {
    place: 'HTML',
    harm: 'A text such as `<img src=x onerror=…>` runs code in the browser of whoever sees it',
    fix: 'Write the text with `{{ }}` in the template or with `textContent`. For real markup, clean it first and bind it with `v-html="trustHtml(clean)"`',
  },
  shell: {
    place: 'a shell command',
    harm: 'A text such as `; rm -rf .` runs a second command on the server',
    fix: 'Use `execFile("tool", [value])` from `node:child_process`: it starts the program without a shell and passes each value as it is',
  },
  redirect: {
    place: 'the target of a redirect',
    harm: 'A link to your app can then lead people to a foreign page that looks like yours',
    fix: 'Go only to a path of this app: `/^\\/(?!\\/)/.test(next) ? next : "/"`, or pick the target from a fixed list',
  },
  fetch: {
    place: 'the address of a request from the server',
    harm: 'The server can reach what the user cannot, such as `http://127.0.0.1` and the internal network',
    fix: 'Compare the host with a list before the call, as in `if (!HOSTS.includes(url.hostname)) ctx.fail("HOST_NOT_ALLOWED")`, and pass `redirect: "error"`',
  },
  follow: {
    place: 'the address of a request from the server',
    harm: 'The code checks this address, but the answer can redirect to another one that nobody checked, such as `http://127.0.0.1`',
    fix: 'Pass `redirect: "error"` in the options of `fetch()`',
  },
  pattern: {
    place: 'a regular expression',
    harm: 'A text such as `c++` or `(` throws an error, and some patterns take minutes',
    fix: 'Use `text.includes(value)`, or `new RegExp(RegExp.escape(value))`',
  },
};

const isRedirect = (callee: Expression, name: string) =>
  /^(?:window\.|document\.)?location\.(?:assign|replace)$/.test(callee.getText()) ||
  /^(?:window\.)?open$/.test(callee.getText()) ||
  (name === 'redirect' && callee.getText() === 'Response.redirect');

/**
 * VIBE8715: a text that somebody typed, sent or put into a link becomes a part of code, of a
 * pattern or of an address.
 */
export const userText: Rule = (ctx) => {
  const { ts, checker, own, report } = ctx;
  const flow = flowOf(ctx);
  const { unwrap, declarationOf } = flow;

  function say(kind: keyof typeof PLACES, node: Expression): void {
    report(node, vibeError('VIBE8715', { expression: node.getText(), ...PLACES[kind] }));
  }
  /** The first part of the text `e` that the code does not give itself. */
  function openPart(e: Expression): Expression | undefined {
    e = unwrap(e);
    if (flow.isFixed(e)) return undefined;
    const parts = ts.isTemplateExpression(e)
      ? e.templateSpans.map((s) => s.expression)
      : ts.isBinaryExpression(e)
        ? [e.left, e.right]
        : ts.isIdentifier(e)
          ? initializer(e)
          : [];
    for (const part of parts) {
      const found = flow.isFixed(part) ? undefined : (openPart(part) ?? part);
      if (found) return found;
    }
    return undefined;
  }
  const initializer = (e: Expression): Expression[] => {
    const d = declarationOf(e);
    return d && own(d) && ts.isVariableDeclaration(d) && d.initializer ? [d.initializer] : [];
  };
  /** The text with which a statement starts, through a variable. */
  function startOf(e: Expression): string {
    e = unwrap(e);
    if (ts.isTemplateExpression(e)) return e.head.text;
    if (ts.isBinaryExpression(e)) return startOf(e.left);
    if (ts.isStringLiteral(e)) return e.text;
    return ts.isIdentifier(e) ? initializer(e).map(startOf).join('') : '';
  }

  /** Whether `callee` is a function of `node:child_process` in code of the server. */
  function isShell(callee: Expression): boolean {
    const id = ts.isPropertyAccessExpression(callee) ? callee.expression : callee;
    if (!ts.isIdentifier(id) || !flow.isServer(callee)) return false;
    let at: Node | undefined = checker.getSymbolAtLocation(id)?.declarations[0]?.resolve();
    while (at && !ts.isImportDeclaration(at)) at = at.parent;
    return at !== undefined && /child_process/.test(at.moduleSpecifier.getText());
  }

  const properties = (e: Expression | undefined): [string, Expression][] => {
    const object = flow.objectOf(e);
    return object
      ? object.properties.flatMap((p): [string, Expression][] =>
          ts.isPropertyAssignment(p)
            ? [[p.name.getText().replaceAll(/['"]/g, ''), p.initializer]]
            : ts.isShorthandPropertyAssignment(p)
              ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it is always a name
                [[p.name.getText(), p.name as Identifier]]
              : [],
        )
      : [];
  };

  function html(e: Expression, isOwnText: (e: Expression) => boolean): void {
    if (
      flow.isFixed(e) ||
      /\bTrustedHtml\b/i.test(checker.typeToString(checker.getTypeAtLocation(e)))
    )
      return;
    const text = flow.userText(e) ?? (isOwnText(unwrap(e)) ? e : undefined);
    if (text) say('html', text);
  }
  /** Whether `e` is plain data, such as `comment.text`, not the result of a function. */
  const isData = (e: Expression) =>
    ts.isPropertyAccessExpression(e) &&
    !HTML.test(e.name.text) &&
    e.getSourceFile().fileName.endsWith('.vibe');

  function call(node: CallExpression | NewExpression): void {
    const { expression } = node;
    const args = node.arguments ?? [];
    if (!args.length) return;
    const isMethod = ts.isPropertyAccessExpression(expression);
    const name = isMethod ? expression.name.text : expression.getText();
    const [first] = args;

    if (name === 'RegExp') {
      const text = flow.userText(first);
      if (text && !(isInTry(node) && !flow.isServer(node))) say('pattern', text);
    } else if (isMethod && SQL_METHOD.test(name) && SQL.test(startOf(first))) {
      const part = openPart(first);
      if (part) say('sql', part);
    } else if (name === 'insertAdjacentHTML' && args.length > 1) html(args[1], isData);
    else if (/^(?:exec|execSync)$/.test(name) && isShell(expression)) {
      const part = openPart(first) ?? flow.userText(first);
      if (part) say('shell', part);
    } else if (/^(?:spawn|spawnSync|execFile|execFileSync)$/.test(name)) {
      const hasShell = properties(args.at(-1)).some(
        ([key, value]) => key === 'shell' && value.kind !== ts.SyntaxKind.FalseKeyword,
      );
      if (!hasShell || !isShell(expression)) return;
      const list = args.length > 2 ? unwrap(args[1]) : undefined;
      const parts = [first, ...(list && ts.isArrayLiteralExpression(list) ? list.elements : [])];
      const part = parts.map((p) => openPart(p) ?? flow.userText(p)).find(Boolean);
      if (part) say('shell', part);
    } else if (name === 'fetch' && ts.isCallExpression(node) && flow.isServer(node)) {
      const text = flow.userText(first, { head: true });
      const tested = text ?? flow.userText(first, { head: true, tested: true });
      if (!tested || !flow.isFetch(node)) return;
      const follows =
        !args[1] ||
        (flow.objectOf(args[1]) && !properties(args[1]).some(([key]) => key === 'redirect'));
      if (text) say('fetch', text);
      else if (follows) say('follow', tested);
    } else if (isRedirect(expression, name)) {
      const text = flow.userText(first, { head: true });
      if (text) say('redirect', text);
    }
  }

  function isInTry(node: Node): boolean {
    for (let at = node; !ts.isSourceFile(at); at = at.parent) {
      if (ts.isTryStatement(at.parent) && at.parent.tryBlock === at) return true;
    }
    return false;
  }

  return (node) => {
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) call(node);
    else if (ts.isBinaryExpression(node) && node.operatorToken.getText() === '+=') {
      // `sql += ` AND name = '${name}'``
      const part = SQL.test(startOf(node.left)) && !flow.isFixed(node.right);
      if (part) say('sql', openPart(node.right) ?? node.right);
    } else if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken
    ) {
      const { left, right } = node;
      if (!ts.isPropertyAccessExpression(left)) {
        if (/^location$/.test(left.getText())) address(right);
      } else if (HTML.test(left.name.text)) html(right, isData);
      else if (/^(?:window\.|document\.)?location(?:\.href)?$/.test(left.getText())) address(right);
    } else if (
      ts.isPropertyAssignment(node) &&
      /^['"]?location['"]?$/i.test(node.name.getText()) &&
      flow.isServer(node)
    ) {
      const text = isHeaders(node.parent) && flow.userText(node.initializer, { head: true });
      if (text) say('redirect', text);
    }
  };
  function address(e: Expression): void {
    const text = flow.userText(e, { head: true });
    if (text) say('redirect', text);
  }
  function isHeaders(object: Node): boolean {
    const { parent } = object;
    return (
      (ts.isPropertyAssignment(parent) && parent.name.getText() === 'headers') ||
      (ts.isNewExpression(parent) && parent.expression.getText() === 'Headers')
    );
  }
};
