import type { CallExpression, Expression, Node, PropertyAssignment } from 'typescript/ast';
import type { Type } from 'typescript/sync';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { flowOf } from './flow.ts';

/** Names of values that nobody else may know. */
const SECRET =
  /pass(?:word|wd|phrase)|secret|(?:^|[a-z_])token$|^token|private_?key|api_?key|credential/i;
/** Names of values that nobody may guess. */
const UNGUESSABLE =
  /pass|secret|token|nonce|salt|session|otp|(?:^|[a-z])(?:id|code|key|uuid)$|^(?:ID|CODE|KEY)$/i;
const LOG_METHOD = /^(?:debug|info|log|warn|error|trace)$/;
/** Service methods that remove a record. */
const REMOVES = /^(?:remove|delete|destroy|drop|purge)(?:[A-Z]|$)/;
const SHUTDOWN = 'enableShutdownHooks';
const FORWARDED = /^(?:x-forwarded-for|x-real-ip|forwarded)$/i;

const SETTINGS = {
  validateResponses: {
    problem: '`validateResponses: false` sends what a handler returns as it is.',
    harm: 'Fields that the contract does not name, such as the hash of a password, then reach the client',
    fix: 'Remove the option, or turn it off for the time of a measurement only',
  },
  httpOnly: {
    problem: '`httpOnly: false` lets every script of the page read this cookie.',
    harm: 'One foreign script is enough to take over the session of a user',
    fix: 'Remove the option: `true` is the default. What the page needs to know can come from a route such as `GET /api/session`',
  },
  secure: {
    problem: '`secure: false` sends this cookie without encryption too.',
    harm: 'Anyone in the same network can read it and act as the user',
    fix: 'Remove the option: `true` is the default, and browsers accept such a cookie on `http://localhost`',
  },
  maxAge: {
    problem: '`maxAge` of a cookie counts seconds, and this value is in milliseconds.',
    harm: 'A cookie for one day then lives for almost three years, and so does the session',
    fix: 'Remove the factor 1000: `maxAge: 24 * 60 * 60` is one day',
  },
  secretDefault: {
    problem: 'This secret has a value in the code.',
    harm: 'When the setting is missing in production, the app starts with a secret that everyone who has the code knows',
    fix: 'Remove the default, so that the app does not start without the setting, and write a value for development into `.env`',
  },
  random: {
    problem: '`Math.random()` can be predicted.',
    harm: 'Whoever sees a few of these values can work out the next ones, and take over a session or guess a code',
    fix: 'Use `crypto.randomUUID()` for an id or a token, and `randomInt()` from `node:crypto` for a number',
  },
  log: {
    problem: 'This log entry contains a password or another secret.',
    harm: 'Everyone who can read the logs, also at the service that keeps them, can use it',
    fix: 'Log only what you need to find the request again, such as `{ userId: user.id }`',
  },
  trustProxy: {
    problem: '`trustProxy: true` believes everyone who sends `X-Forwarded-For`.',
    harm: 'A client can then choose its own `ctx.ip`, and so get around a limit of requests or a list of addresses',
    fix: 'Name the proxy: `trustProxy: "loopback"` for one on the same machine, or a list of its addresses',
  },
  forwarded: {
    problem:
      'This code reads the address of the client from a header that the client can write itself.',
    harm: 'A limit of requests, a list of addresses or a log then holds what the client wants',
    fix: 'Use `ctx.ip`, and name your proxy in `trustProxy` of `appOptions`',
  },
  cors: {
    problem: 'This CORS setting lets every site read answers with the cookies of the user.',
    harm: 'Any page that a signed-in user opens can read their data',
    fix: 'List the sites: `cors({ origin: ["https://app.example.com"], credentials: true })`',
  },
  get: {
    problem: 'This handler answers a GET request and removes data.',
    harm: 'Browsers, previews of links and search engines call GET addresses on their own, and a link on a foreign page is enough to delete a record of the user',
    fix: 'Declare the route with `del()` or `post()` in the contract. For a link in a mail, open a page that asks and then sends the `post()`',
  },
  guard: {
    problem: 'This guard grants `access`, but it never refuses a request.',
    harm: 'Every visitor reaches the routes that it protects',
    fix: 'Return `false` or throw `new HttpError(401, "UNAUTHORIZED")` when the caller is not allowed',
  },
  detail: {
    problem: 'The client gets the text of an internal error.',
    harm: 'It can hold parts of a statement, paths of files or addresses of other servers, which help an attacker and nobody else',
    fix: 'Write a sentence for the user, and pass the error on for the log: `new HttpError(500, "FAILED", "Try again later", { cause: error })`',
  },
  html: {
    problem:
      '`trustHtml()` promises that this text is safe as HTML, and nothing here makes it safe.',
    harm: 'When a user wrote the text, its scripts run in the browser of everyone who sees the page',
    fix: 'Show it as text with `{{ text }}`, or clean it first: `trustHtml(DOMPurify.sanitize(text))`',
  },
  shutdown: {
    problem: 'This app listens without `app.enableShutdownHooks()`.',
    harm: 'At each new release the process ends at once: requests that still run get no answer, and `onModuleDestroy()` does not run',
    fix: 'Call `app.enableShutdownHooks()` before `app.listen()`',
  },
};

/** VIBE8717: a setting that is weaker than the default or than it looks, without a reason next to it. */
export const weakSetting: Rule = (ctx) => {
  const { ts, checker, own, report } = ctx;
  const flow = flowOf(ctx);
  const { unwrap, isServer } = flow;
  const say = (kind: keyof typeof SETTINGS, node: Node) =>
    report(node, vibeError('VIBE8717', SETTINGS[kind]));

  const isFalse = (e: Node) => e.kind === ts.SyntaxKind.FalseKeyword;
  const isTrue = (e: Node) => e.kind === ts.SyntaxKind.TrueKeyword;
  const nameOf = (e: Node) =>
    ts.isPropertyAccessExpression(e) ? e.name.text : e.getText().replaceAll(/['"]/g, '');
  const some = (node: Node, test: (n: Node) => boolean): boolean =>
    test(node) || (node.forEachChild((child) => some(child, test) || undefined) ?? false);

  /** Whether the object around `p` goes to something with all the options `names`. */
  const isOption = (p: PropertyAssignment, ...names: string[]): boolean => {
    const type = ts.isObjectLiteralExpression(p.parent) && checker.getContextualType(p.parent);
    if (!type) return false;
    const found = checker.getNonNullableType(type);
    return names.every((name) => found.getProperty(name));
  };

  function property(p: PropertyAssignment): void {
    const name = nameOf(p.name);
    const value = unwrap(p.initializer);
    if (name === 'validateResponses' && isFalse(value)) {
      if (isOption(p, 'basePath')) say(name, p);
    } else if (name === 'trustProxy' && isTrue(value)) {
      if (isOption(p, 'basePath')) say(name, p);
    } else if ((name === 'httpOnly' || name === 'secure') && isFalse(value)) {
      if (isOption(p, 'httpOnly', 'sameSite')) say(name, p);
    } else if (name === 'maxAge') {
      const isMs = some(value, (n) => ts.isNumericLiteral(n) && Number(n.text) === 1000);
      if (isMs && !value.getText().includes('/') && isOption(p, 'httpOnly', 'sameSite'))
        say(name, p);
    } else if (SECRET.test(name) && isServer(p) && hasDefault(value)) {
      say('secretDefault', p);
    }
  }

  const isText = (e: Expression | undefined) =>
    e !== undefined && ts.isStringLiteral(e) && e.text !== '';
  /** `v.optional(schema, 'text')`, `z.string().default('text')`, `process.env.TOKEN ?? 'text'` */
  function hasDefault(e: Expression): boolean {
    if (ts.isCallExpression(e)) {
      const name = nameOf(e.expression);
      return (
        (/^(?:optional|nullish|fallback)$/.test(name) && isText(e.arguments[1])) ||
        (/^(?:default|prefault|catch)$/.test(name) && isText(e.arguments[0])) ||
        (ts.isPropertyAccessExpression(e.expression) &&
          ts.isCallExpression(e.expression.expression) &&
          hasDefault(e.expression.expression)) ||
        (name === 'pipe' && e.arguments.some(hasDefault))
      );
    }
    return false;
  }
  function isSecretFallback(e: Node): boolean {
    if (!ts.isBinaryExpression(e) || !/^(?:\?\?|\|\|)$/.test(e.operatorToken.getText()))
      return false;
    const left = e.left.getText();
    return isText(unwrap(e.right)) && /\benv\b/.test(left) && SECRET.test(left.replace(/\W+$/, ''));
  }

  /** Whether `Math.random()` at `call` becomes an id or something secret. */
  function isIdentity(c: Node): boolean {
    let at = c;
    for (; !ts.isStatement(at) && !ts.isBlock(at); at = at.parent) {
      const { parent } = at;
      if (
        ts.isCallExpression(parent) &&
        nameOf(parent.expression) === 'toString' &&
        parent.arguments.length
      )
        return true;
      const target =
        ts.isVariableDeclaration(parent) ||
        ts.isPropertyAssignment(parent) ||
        ts.isPropertyDeclaration(parent)
          ? parent.name
          : ts.isBinaryExpression(parent) && parent.operatorToken.getText() === '='
            ? parent.left
            : undefined;
      if (target) return UNGUESSABLE.test(nameOf(target));
    }
    return false;
  }

  /** Whether a value of `type` holds a field with the name of a secret. */
  function holdsSecret(type: Type, depth = 0): boolean {
    if (depth > 2) return false;
    if (type.isUnionType()) return type.getTypes().some((t) => holdsSecret(t, depth));
    if (!type.isObjectType() && !type.isIntersectionType()) return false;
    return type.getProperties().some((p) => {
      const declared = p.valueDeclaration?.resolve();
      if (
        declared &&
        !own(declared) &&
        /\/lib\.|\/@types\//.test(declared.getSourceFile().fileName)
      )
        return false;
      const value = checker.getTypeOfSymbol(p);
      return SECRET.test(p.name)
        ? !value.getCallSignatures().length
        : holdsSecret(value, depth + 1);
    });
  }
  function logs(c: CallExpression): boolean {
    const { expression } = c;
    if (!ts.isPropertyAccessExpression(expression) || !LOG_METHOD.test(expression.name.text))
      return false;
    const target = expression.expression;
    if (target.getText() === 'console') return true;
    const type = checker.getTypeAtLocation(target);
    return Boolean(type.getProperty('child') && type.getProperty('debug'));
  }
  function loggedSecret(e: Expression): Expression | undefined {
    e = unwrap(e);
    if (ts.isObjectLiteralExpression(e)) {
      for (const p of e.properties) {
        const value = ts.isPropertyAssignment(p)
          ? p.initializer
          : ts.isShorthandPropertyAssignment(p)
            ? // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it is always a name
              (p.name as Expression)
            : ts.isSpreadAssignment(p)
              ? p.expression
              : undefined;
        const found = value && loggedSecret(value);
        if (found) return found;
      }
      return undefined;
    }
    if (ts.isTemplateExpression(e))
      return e.templateSpans.map((s) => loggedSecret(s.expression)).find(Boolean);
    if (!ts.isIdentifier(e) && !ts.isPropertyAccessExpression(e)) return undefined;
    const type = checker.getTypeAtLocation(e);
    if (SECRET.test(nameOf(e))) return checker.typeToString(type) === 'string' ? e : undefined;
    return holdsSecret(type) ? e : undefined;
  }

  /** Whether the text for the client shows an error that the code did not make itself. */
  function showsError(e: Expression): boolean {
    return some(e, (n) => {
      if (!ts.isPropertyAccessExpression(n)) {
        return ts.isIdentifier(n) && isUnknownError(n) && isPrinted(n);
      }
      return /^(?:message|stack|cause)$/.test(n.name.text) && isUnknownError(n.expression);
    });
  }
  const isPrinted = ({ parent }: Node) =>
    ts.isTemplateSpan(parent) ||
    (ts.isCallExpression(parent) &&
      /^(?:String|JSON\.stringify)$/.test(parent.expression.getText()));
  /** Whether `e` is a caught value that no class of the project describes. */
  function isUnknownError(e: Expression): boolean {
    if (!ts.isIdentifier(e)) return false;
    const d = flow.declarationOf(e);
    if (!d) return false;
    const isCaught =
      (ts.isVariableDeclaration(d) && ts.isCatchClause(d.parent)) ||
      (ts.isParameterDeclaration(d) &&
        ts.isArrowFunction(d.parent) &&
        ts.isCallExpression(d.parent.parent) &&
        nameOf(d.parent.parent.expression) === 'catch');
    return (
      isCaught && /^(?:unknown|any|Error)$/.test(checker.typeToString(checker.getTypeAtLocation(e)))
    );
  }

  /** Whether `e` is a field of some data, such as `comment.text`, but not `post.bodyHtml`. */
  function isPlainText(e: Expression): boolean {
    const value = unwrap(e);
    if (!ts.isPropertyAccessExpression(value) || /html|svg|markup/i.test(value.getText())) {
      return false;
    }
    return checker.typeToString(checker.getTypeAtLocation(value)) === 'string';
  }

  function call(node: CallExpression): void {
    const { expression, arguments: args } = node;
    const first = args.at(0);
    const second = args.at(1);
    const name = nameOf(expression);
    if (expression.getText() === 'Math.random') {
      if (isServer(node) && isIdentity(node)) say('random', node);
    } else if (logs(node)) {
      const found = isServer(node) ? args.map(loggedSecret).find(Boolean) : undefined;
      if (found) say('log', found);
    } else if (name === 'trustHtml' && first) {
      if (isPlainText(first)) say('html', node);
    } else if (name === 'listen' && ts.isPropertyAccessExpression(expression)) {
      const file = node.getSourceFile();
      const isApp = checker.getTypeAtLocation(expression.expression).getProperty(SHUTDOWN);
      const isDone = file.text.includes(SHUTDOWN) || file.text.includes('.close(');
      if (isApp && !isDone && !/\.test\.\w+$/.test(file.fileName)) say('shutdown', node);
    } else if (name === 'cors' && isServer(node)) {
      const options = flow.objectOf(first);
      const get = (key: string) =>
        options?.properties.flatMap((p) =>
          ts.isPropertyAssignment(p) && nameOf(p.name) === key ? [p.initializer] : [],
        )[0];
      const origin = get('origin');
      const credentials = get('credentials');
      const isOpen = origin && ts.isArrowFunction(origin) && isTrue(origin.body);
      if (isOpen && credentials && isTrue(credentials)) say('cors', origin);
    } else if (name === 'get' || name === 'has') {
      const isHeader = first && ts.isStringLiteral(first) && FORWARDED.test(first.text);
      if (isHeader && isServer(node)) say('forwarded', node);
    } else if (name === 'fail' && second && ts.isPropertyAccessExpression(expression)) {
      const isContext = checker.getTypeAtLocation(expression.expression).getProperty('requestId');
      if (isContext && showsError(second)) say('detail', second);
    }
  }

  /** A handler of a GET route that calls a method of a service with the name of a removal. */
  function handler(node: Node): void {
    if (!ts.isDecorator(node) || !ts.isCallExpression(node.expression)) return;
    const { expression } = node.expression;
    const route = node.expression.arguments.at(0);
    const method = node.parent;
    if (expression.getText() !== 'Handle' || !route || !ts.isMethodDeclaration(method)) return;
    const kind = checker.getTypeAtLocation(route).getProperty('method');
    const type = kind && checker.getTypeOfSymbol(kind);
    if (!type?.isStringLiteralType() || type.value !== 'GET' || !method.body) return;
    some(method.body, (n) => {
      if (!ts.isCallExpression(n) || !ts.isPropertyAccessExpression(n.expression)) return false;
      if (!REMOVES.test(n.expression.name.text)) return false;
      const target = checker.getResolvedSignature(n).declaration?.resolve();
      if (!target || !own(target) || !ts.isMethodDeclaration(target)) return false;
      say('get', n);
      return true;
    });
  }

  /** A guard with `static access` whose every answer is `true`. */
  function guard(node: Node): void {
    if (!ts.isMethodDeclaration(node) || node.name.getText() !== 'canActivate' || !node.body)
      return;
    if (!ts.isClassDeclaration(node.parent)) return;
    const grants = node.parent.members.some(
      (m) =>
        ts.isPropertyDeclaration(m) &&
        m.name.getText() === 'access' &&
        /^\s*(?:\w+\s+)*static\b/.test(m.getText()),
    );
    // A call can throw, and then it refuses.
    const canRefuse = some(node.body, (n) => {
      if (ts.isThrowStatement(n)) return true;
      if (ts.isReturnStatement(n)) return !n.expression || !isTrue(n.expression);
      return ts.isExpressionStatement(n) && mayThrow(n.expression);
    });
    if (grants && !canRefuse) say('guard', node.name);
  }
  /** Whether `e` is a call of a function of the project that has a `throw` in it. */
  function mayThrow(e: Expression): boolean {
    e = unwrap(e);
    if (!ts.isCallExpression(e)) return false;
    const f = checker.getResolvedSignature(e).declaration?.resolve();
    return f !== undefined && own(f) && some(f, (n) => ts.isThrowStatement(n));
  }

  return (node) => {
    if (ts.isPropertyAssignment(node)) property(node);
    else if (ts.isCallExpression(node)) call(node);
    else if (ts.isBinaryExpression(node)) {
      if (isServer(node) && isSecretFallback(node)) say('secretDefault', node);
    } else if (ts.isNewExpression(node)) {
      const detail = node.arguments?.[2];
      if (detail && node.expression.getText() === 'HttpError' && showsError(detail))
        say('detail', detail);
    } else {
      handler(node);
      guard(node);
    }
  };
};
