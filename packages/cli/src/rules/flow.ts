import type {
  CallExpression,
  ClassLikeDeclaration,
  Expression,
  NewExpression,
  Node,
  ObjectLiteralExpression,
  ParameterDeclaration,
  PropertyAccessExpression,
  SignatureDeclaration,
} from 'typescript/ast';
import type { Type } from 'typescript/sync';
import type { RuleContext } from './engine.ts';
import { written } from './template.ts';

/** Where a value comes from. A text of the user is data of the request too. */
const REQUEST = 1;
const TEXT = 2;
/** A text of the user that the caller tested before it passed it on. */
const TESTED = 4;

/** The parts of the request context that hold what the client sent. */
const SENT = new Set([
  'body',
  'query',
  'params',
  'headers',
  'files',
  'cookies',
  'url',
  'req',
  'json',
  'formData',
]);
/** The parts that are the same for every request. */
const SHARED = new Set(['log', 'route', 'getMetadata', 'fail']);
/** Names and types of parameters that can be a request or its context. */
const CONTEXT_NAME = /^_?(?:ctx|context|c|req|request)$/;
const CONTEXT_TYPE = /\b(?:Ctx|RequestContext|Request)\b/;
/** Methods that give the text on which they are called, or a part of it. */
const SAME_TEXT =
  /^(?:toString|trim|trimStart|trimEnd|toLowerCase|toUpperCase|normalize|slice|substring|at|concat|get|getAll|json|text|formData|join|split)$/;
const SAME_VALUE = /^(?:String|decodeURIComponent|decodeURI|unref|toValue|ref|shallowRef)$/;
const SERVER = /\bfrom\s*['"]@usevibejs\/server['"]/;
/** A function that ends the work unless its argument is right. */
const ASSERTS = /^(?:assert|check|ensure|validate|verify|require)/i;
/** Questions about the form of an address, not about where it leads. */
const NO_GUARD = /^(?:canParse|isURL|isString|isArray|Boolean|trim)$/i;

export interface Flow {
  /** The functions of the server that run for a request, with everything that they call. */
  handlers: () => ReadonlySet<Node>;
  /** The names of the classes of which one instance answers all requests. */
  shared: () => ReadonlySet<string>;
  /** Whether `file` is code of the server. */
  isServer: (node: Node) => boolean;
  /** Whether `file` is code of the server or of the pages, not a script for the developer. */
  isApp: (node: Node) => boolean;
  /** Whether a part of `e` is data of a request, and whether the client wrote it. */
  origin: (e: Node) => number;
  /**
   * The part of `e` that is a text of the user: of a request, of the address of the page or of a
   * field. With `head`, only the part that says where an address leads. Nothing when the function
   * tests the text first, unless `tested` asks for such a text too.
   */
  userText: (e: Expression, how?: { head?: boolean; tested?: boolean }) => Expression | undefined;
  /** Whether a part of `e` is from the query or the params of the address of the page. */
  isFromAddress: (e: Node) => boolean;
  /** Whether `call` sends a request with the `fetch()` of the platform. */
  isFetch: (call: CallExpression) => boolean;
  /** The object that `e` is, also through a variable. */
  objectOf: (e: Expression | undefined) => ObjectLiteralExpression | undefined;
  /** Whether the code itself gives all parts of the text `e`. */
  isFixed: (e: Expression) => boolean;
  declarationOf: (name: Node) => Node | undefined;
  unwrap: (e: Expression) => Expression;
}

type Fn = SignatureDeclaration & { body?: Node };

const isContext = (type: Type) =>
  Boolean(type.getProperty('requestId') && type.getProperty('responseHeaders')) ||
  type.getSymbol()?.name === 'Request';
const originOfPart = (name: string): number =>
  SHARED.has(name) ? 0 : SENT.has(name) ? REQUEST | TEXT : REQUEST;
/** Whether `type` allows only values that the code names, or numbers. */
function isKnownValue(type: Type): boolean {
  if (type.isUnionType()) return type.getTypes().every(isKnownValue);
  return (
    type.isLiteralType() ||
    (type.isIntrinsicType() &&
      /^(?:number|bigint|boolean|true|false|undefined|null)$/.test(type.intrinsicName))
  );
}

const flows = new WeakMap<object, Flow>();

/** Follows data of a request, and text of a user, through the files of one tsconfig project. */
export function flowOf(ctx: Pick<RuleContext, 'ts' | 'checker' | 'own' | 'files'>): Flow {
  let flow = flows.get(ctx.checker);
  if (!flow) flows.set(ctx.checker, (flow = createFlow(ctx)));
  return flow;
}

function createFlow({
  ts,
  checker,
  own,
  files,
}: Pick<RuleContext, 'ts' | 'checker' | 'own' | 'files'>): Flow {
  const tainted = new Map<Node, number>();
  const declared = new Map<Node, Node | undefined>();
  const origins = new Map<Node, number>();
  const fields = new Map<Node, ReadonlySet<string>>();
  const conditions = new Map<Node, Node[]>();
  const servers = new Map<Node, boolean>();
  let handlers: Set<Node> | undefined;
  let shared: Set<string> | undefined;

  const isClass = (node: Node): node is ClassLikeDeclaration =>
    ts.isClassDeclaration(node) || ts.isClassExpression(node);
  const isFunction = (node: Node): node is Fn =>
    ts.isArrowFunction(node) ||
    ts.isFunctionExpression(node) ||
    ts.isFunctionDeclaration(node) ||
    ts.isMethodDeclaration(node) ||
    ts.isConstructorDeclaration(node);

  function unwrap(wrapped: Expression): Expression {
    const e = written({ ts }, wrapped);
    return ts.isParenthesizedExpression(e) ||
      ts.isAwaitExpression(e) ||
      ts.isNonNullExpression(e) ||
      ts.isAsExpression(e) ||
      ts.isSatisfiesExpression(e)
      ? unwrap(e.expression)
      : e;
  }

  function declarationOf(name: Node): Node | undefined {
    if (declared.has(name)) return declared.get(name);
    let symbol = ts.isShorthandPropertyAssignment(name.parent)
      ? checker.getShorthandAssignmentValueSymbol(name.parent)
      : checker.getSymbolAtLocation(name);
    let found = symbol?.declarations[0]?.resolve();
    if (found && (ts.isImportSpecifier(found) || ts.isImportClause(found))) {
      symbol = checker.getAliasedSymbol(symbol!);
      found = symbol.declarations[0]?.resolve();
    }
    declared.set(name, found);
    return found;
  }

  function isServer(node: Node): boolean {
    const file = node.getSourceFile();
    let known = servers.get(file);
    if (known === undefined) {
      const { fileName, text } = file;
      known = !fileName.endsWith('.vibe') && (SERVER.test(text) || onlyServer());
      servers.set(file, known);
    }
    return known;
  }
  let components: boolean | undefined;
  const hasComponents = () => (components ??= files().some((f) => f.fileName.endsWith('.vibe')));
  let all: boolean | undefined;
  /** Whether the project has the app of a server and no component. */
  const onlyServer = () =>
    (all ??=
      !files().some((f) => f.fileName.endsWith('.vibe')) &&
      files().some((f) => SERVER.test(f.text)));

  /** The parameters of `f` that are a request or its context get their mark. */
  function markContext(f: Fn): boolean {
    let found = false;
    for (const p of f.parameters) {
      const isCandidate =
        CONTEXT_NAME.test(p.name.getText()) || CONTEXT_TYPE.test(p.type?.getText() ?? '');
      if (!isCandidate || !isContext(checker.getTypeAtLocation(p))) continue;
      found = true;
      tainted.set(p, REQUEST | TEXT);
    }
    return found;
  }

  function mark(p: ParameterDeclaration, value: number): boolean {
    const before = tainted.get(p) ?? 0;
    tainted.set(p, before | value);
    return (before | value) !== before;
  }

  /** Follows the calls from each function that gets a request into the functions of the project. */
  function readHandlers(): Set<Node> {
    handlers = new Set();
    const starts: Fn[] = [];
    const find = (node: Node) => {
      if (isFunction(node) && node.body && markContext(node)) starts.push(node);
      node.forEachChild(find);
    };
    files().filter(isServer).forEach(find);
    const queue = [...starts];
    for (let f = queue.pop(); f; f = queue.pop()) {
      handlers.add(f);
      origins.clear();
      const visit = (node: Node) => {
        if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
          for (const next of enter(node)) queue.push(next);
        }
        node.forEachChild(visit);
      };
      f.body!.forEachChild(visit);
    }
    origins.clear();
    return handlers;
  }

  /** Marks the parameters that get data of the request, and returns the functions they belong to. */
  function enter(call: CallExpression | NewExpression): Fn[] {
    const args = call.arguments ?? [];
    const found: Fn[] = [];
    const { expression } = call;
    // `ctx.body.items.map((item) => …)`
    if (ts.isPropertyAccessExpression(expression)) {
      const callbacks = args.flatMap((a: Node) => (isFunction(a) ? [a] : []));
      const from = callbacks.length ? origin(expression.expression) : 0;
      if (from) for (const f of callbacks) for (const p of f.parameters) mark(p, from);
    }
    const values = args.map((a) =>
      isFunction(a) || !origin(a)
        ? 0
        : REQUEST | (userText(a) ? TEXT : userText(a, { tested: true }) ? TESTED : 0),
    );
    if (!values.some(Boolean)) return found;
    const f = checker.getResolvedSignature(call).declaration?.resolve();
    if (!f || !own(f) || !isFunction(f) || !f.body) return found;
    let changed = !handlers!.has(f);
    values.forEach((value, i) => {
      const p = f.parameters.at(i);
      if (p && value) changed = mark(p, value) || changed;
    });
    return changed ? [f] : found;
  }

  function origin(node: Node): number {
    const known = origins.get(node);
    if (known !== undefined) return known;
    // A value that is defined by itself.
    origins.set(node, 0);
    const found = readOrigin(node);
    origins.set(node, found);
    return found;
  }

  function readOrigin(node: Node): number {
    if (isFunction(node) || ts.isTypeNode(node)) return 0;
    if (ts.isPropertyAccessExpression(node)) {
      const { expression, name } = node;
      if (ts.isIdentifier(expression) && isRequest(expression)) return originOfPart(name.text);
      return origin(expression);
    }
    if (ts.isIdentifier(node)) {
      const d = declarationOf(node);
      if (!d) return 0;
      const { root, part } = rootOf(d);
      if (part && isContextBinding(root)) return originOfPart(part);
      const value = valueOf(root);
      return value ? origin(value) : (tainted.get(root) ?? 0);
    }
    let value = 0;
    node.forEachChild((child) => {
      const isKey = ts.isPropertyAssignment(node) && child === node.name;
      if (!isKey) value |= origin(child);
    });
    return value;
  }
  const isRequest = (e: Expression): boolean => {
    const d = declarationOf(e);
    return d !== undefined && ts.isParameterDeclaration(d) && isContextBinding(d);
  };
  const isContextBinding = (d: Node): boolean =>
    ts.isParameterDeclaration(d)
      ? tainted.has(d) && isContext(checker.getTypeAtLocation(d))
      : ts.isVariableDeclaration(d) &&
        d.initializer !== undefined &&
        ts.isIdentifier(d.initializer) &&
        isRequest(d.initializer);
  /** The declaration that a name in `{ body: { title } }` takes apart, and the first part: `body`. */
  function rootOf(d: Node): { root: Node; part: string | undefined } {
    let part: string | undefined;
    while (ts.isBindingElement(d)) {
      part = (d.propertyName ?? d.name)!.getText();
      d = d.parent.parent;
    }
    return { root: d, part };
  }
  /** What the variable `d` gets: its value, or the list of a `for … of`. */
  function valueOf(d: Node): Expression | undefined {
    if (!ts.isVariableDeclaration(d)) return undefined;
    const loop = d.parent.parent;
    return ts.isForOfStatement(loop) ? loop.expression : d.initializer;
  }

  /** The names of the variables that a `v-model` of the component `file` fills with text. */
  function fieldsOf(node: Node): ReadonlySet<string> {
    const file = node.getSourceFile();
    let names = fields.get(file);
    if (!names) {
      const models = file.fileName.endsWith('.vibe')
        ? file.originalText.matchAll(/<(\w+)\b[^>]*?\sv-model(?:\.\w+)*\s*=\s*["']([\w.]+)["']/g)
        : [];
      names = new Set([...models].filter(([, tag]) => tag !== 'select').map(([, , name]) => name));
      fields.set(file, names);
    }
    return names;
  }

  /** Whether `e` is the address of the page: `route.query`, `location.search`. */
  function isAddress(e: PropertyAccessExpression): boolean {
    const name = e.name.text;
    if (/^(?:query|params|hash|fullPath)$/.test(name)) {
      const type = checker.getTypeAtLocation(e.expression);
      return Boolean(type.getProperty('fullPath') && type.getProperty('matched'));
    }
    return (
      /^(?:search|hash|href)$/.test(name) &&
      /^(?:window\.|document\.)?location$/.test(e.expression.getText())
    );
  }

  const fromAddress = new Map<Node, boolean>();
  function isFromAddress(node: Node): boolean {
    let found = fromAddress.get(node);
    if (found !== undefined) return found;
    // A value that is defined by itself.
    fromAddress.set(node, false);
    found = readFromAddress(node);
    fromAddress.set(node, found);
    return found;
  }
  function readFromAddress(node: Node): boolean {
    if (ts.isPropertyAccessExpression(node) && isAddress(node)) {
      return /^(?:query|params|search)$/.test(node.name.text);
    }
    if (ts.isIdentifier(node)) {
      const d = declarationOf(node);
      return (
        d !== undefined &&
        ts.isVariableDeclaration(d) &&
        d.initializer !== undefined &&
        isFromAddress(d.initializer)
      );
    }
    return node.forEachChild((child) => isFromAddress(child) || undefined) ?? false;
  }

  const hasKnownValue = (e: Expression) => isKnownValue(checker.getTypeAtLocation(e));

  /**
   * The component, or the outermost function around `node`: a test before a callback counts inside of
   * it too.
   */
  function functionAround(node: Node): Node {
    const file = node.getSourceFile();
    if (file.fileName.endsWith('.vibe')) return file;
    let found: Node = file;
    for (let at = node.parent; at !== file && !isClass(at); at = at.parent) {
      if (isFunction(at)) found = at;
    }
    return found;
  }

  /** The conditions of `scope`, and the calls that only ask or end. */
  function testsIn(scope: Node): Node[] {
    let found = conditions.get(scope);
    if (found) return found;
    found = [];
    const add = found;
    const visit = (node: Node) => {
      if (ts.isIfStatement(node) || ts.isWhileStatement(node)) add.push(node.expression);
      else if (ts.isConditionalExpression(node)) add.push(node.condition);
      else if (ts.isBinaryExpression(node) && /^(?:&&|\|\|)$/.test(node.operatorToken.getText())) {
        add.push(node.left);
      } else if (ts.isExpressionStatement(node)) {
        const call = unwrap(node.expression);
        if (ts.isCallExpression(call) && ASSERTS.test(nameOf(call.expression))) add.push(call);
      }
      node.forEachChild(visit);
    };
    visit(scope);
    conditions.set(scope, found);
    return found;
  }
  const nameOf = (e: Expression) => (ts.isPropertyAccessExpression(e) ? e.name.text : e.getText());

  /** Whether the function around `e` asks whether the text `e` is one that it wants. */
  function isTested(e: Expression): boolean {
    const text = e.getText();
    const isIt = (x: Expression) =>
      unwrap(x)
        .getText()
        .replace(/\??\.(?:host|hostname|origin|href|value)$/, '') === text.replace(/\.value$/, '');
    const asks = (node: Node): boolean => {
      if (ts.isCallExpression(node) && !NO_GUARD.test(nameOf(node.expression))) {
        const { expression, arguments: args } = node;
        if (args.some(isIt)) return true;
        if (ts.isPropertyAccessExpression(expression) && isIt(expression.expression)) return true;
      }
      if (ts.isBinaryExpression(node) && /^[!=]==?$/.test(node.operatorToken.getText())) {
        const sides = [node.left, node.right];
        const other = sides.find((side) => !isIt(side));
        if (
          sides.some(isIt) &&
          other &&
          !/^(?:undefined|null|''|""|true|false)$/.test(other.getText())
        )
          return true;
      }
      return node.forEachChild((child) => asks(child) || undefined) ?? false;
    };
    return testsIn(functionAround(e)).some(asks);
  }

  type How = { head?: boolean; tested?: boolean };
  const seen = new Set<Node>();
  function userText(e: Expression, how: How = {}): Expression | undefined {
    e = unwrap(e);
    if (seen.has(e)) return undefined;
    seen.add(e);
    try {
      return readText(e, how);
    } finally {
      seen.delete(e);
    }
  }
  const firstText = (list: readonly Expression[], how: How) => {
    for (const item of list) {
      const found = userText(item, how);
      if (found) return found;
    }
    return undefined;
  };

  function readText(e: Expression, how: How): Expression | undefined {
    const skips = (x: Expression) => !how.tested && isTested(x);
    const isText = (p: Node) => ((tainted.get(p) ?? 0) & (how.tested ? TEXT | TESTED : TEXT)) !== 0;
    if (ts.isTemplateExpression(e)) {
      const start = e.head.text;
      if (!how.head)
        return firstText(
          e.templateSpans.map((s) => s.expression),
          how,
        );
      // `https://${host}` and `//${host}`, but not `/users/${id}` or `https://example.com/${id}`
      return !start || /^(?:\w+:)?\/\/[^/]*$/.test(start)
        ? userText(e.templateSpans[0].expression, how)
        : undefined;
    }
    if (ts.isConditionalExpression(e)) return firstText([e.whenTrue, e.whenFalse], how);
    if (ts.isBinaryExpression(e)) {
      const operator = e.operatorToken.getText();
      if (operator === '+' && how.head) {
        const text = ts.isStringLiteral(e.left) ? e.left.text : '';
        return !text || /^(?:\w+:)?\/\/[^/]*$/.test(text)
          ? firstText(text ? [e.right] : [e.left], how)
          : undefined;
      }
      return /^(?:\+|\?\?|\|\|)$/.test(operator) ? firstText([e.left, e.right], how) : undefined;
    }
    if (ts.isCallExpression(e) || ts.isNewExpression(e)) return textOfCall(e, how);
    if (ts.isElementAccessExpression(e)) return userText(e.expression, how) && e;
    if (ts.isPropertyAccessExpression(e)) {
      // The path of the page starts with `/`, its query with `?`.
      if (isAddress(e)) return how.head && !/^(?:query|params)$/.test(e.name.text) ? undefined : e;
      const { expression, name } = e;
      if (ts.isIdentifier(expression) && isRequest(expression)) {
        return SENT.has(name.text) ? e : undefined;
      }
      if (fieldsOf(e).has(e.getText())) return skips(e) ? undefined : e;
      const from = userText(expression, how);
      return from && !hasKnownValue(e) && !skips(e) ? e : undefined;
    }
    if (!ts.isIdentifier(e)) return undefined;
    const d = declarationOf(e);
    if (!d || skips(e)) return undefined;
    const { root, part } = rootOf(d);
    const isContextRoot = isContextBinding(root);
    if (part && isContextRoot) return SENT.has(part) ? e : undefined;
    if (hasKnownValue(e)) return undefined;
    if (ts.isVariableDeclaration(d) && fieldsOf(d).has(e.text)) {
      // `ref<'all' | 'open'>('all')` holds one of some fixed texts.
      const value = checker.getTypeAtLocation(e).getProperty('value');
      return value && isKnownValue(checker.getTypeOfSymbol(value)) ? undefined : e;
    }
    const value = valueOf(root);
    return (value ? userText(value, how) : isText(root) && !isContextRoot) ? e : undefined;
  }

  /** The values that a function with this body returns. */
  function resultsOf(body: Node): Expression[] {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- an arrow function without a block has an expression
    if (!ts.isBlock(body)) return [body as Expression];
    const found: Expression[] = [];
    const visit = (node: Node) => {
      if (ts.isReturnStatement(node) && node.expression) found.push(node.expression);
      if (!isFunction(node)) node.forEachChild(visit);
    };
    body.forEachChild(visit);
    return found;
  }

  function textOfCall(e: CallExpression | NewExpression, how: How): Expression | undefined {
    const args = e.arguments ?? [];
    const { expression } = e;
    const name = nameOf(expression);
    if (ts.isNewExpression(e)) {
      return /^(?:URL|URLSearchParams|String)$/.test(name) && args.length
        ? userText(args[0], how)
        : undefined;
    }
    const first = args.at(0);
    if (name === 'computed' && first && isFunction(first)) {
      return firstText(resultsOf(first.body), how);
    }
    if (SAME_VALUE.test(name) && args.length) return userText(args[0], how);
    return ts.isPropertyAccessExpression(expression) && SAME_TEXT.test(name)
      ? userText(
          expression.expression,
          /^(?:get|getAll)$/.test(name) ? { ...how, head: false } : how,
        )
      : undefined;
  }

  const MAKES_SAFE = /quote|escape|ident|sanitize|purify|trust|encode|uuid/i;
  function isFixed(e: Expression): boolean {
    e = unwrap(e);
    if (seen.has(e)) return true;
    seen.add(e);
    try {
      return readFixed(e);
    } finally {
      seen.delete(e);
    }
  }
  function readFixed(e: Expression): boolean {
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return true;
    if (ts.isRegularExpressionLiteral(e)) return true;
    if (ts.isTemplateExpression(e)) return e.templateSpans.every((s) => isFixed(s.expression));
    if (ts.isConditionalExpression(e)) return isFixed(e.whenTrue) && isFixed(e.whenFalse);
    if (ts.isArrayLiteralExpression(e)) return e.elements.every(isFixed);
    if (ts.isBinaryExpression(e)) return isFixed(e.left) && isFixed(e.right);
    if (ts.isCallExpression(e)) {
      const { expression, arguments: args } = e;
      const name = nameOf(expression);
      if (MAKES_SAFE.test(expression.getText())) return true;
      // `ids.map(() => '?').join(', ')`, `Array(3).fill('?')`, `'?, '.repeat(n)`
      const first = args.at(0);
      if (name === 'map' && first && ts.isArrowFunction(first) && !ts.isBlock(first.body)) {
        return isFixed(first.body);
      }
      if (name === 'fill') return args.every(isFixed);
      if (/^(?:join|repeat|trim|replaceAll|replace)$/.test(name)) {
        const isMethod = ts.isPropertyAccessExpression(expression);
        return isMethod && isFixed(expression.expression) && args.every(isFixed);
      }
      return hasKnownValue(e);
    }
    if (hasKnownValue(e)) return true;
    // `TABLES[kind]` of `const TABLES = { todos: 'todos', users: 'app_users' }`
    if (ts.isElementAccessExpression(e) || ts.isPropertyAccessExpression(e)) {
      const d = declarationOf(e.expression);
      const table = d && valueOf(d);
      const rows = table && ts.isObjectLiteralExpression(table) ? table.properties : [];
      return (
        rows.length > 0 && rows.every((p) => ts.isPropertyAssignment(p) && isFixed(p.initializer))
      );
    }
    const d = declarationOf(e);
    const value = d && valueOf(d);
    return value !== undefined && isFixed(value);
  }

  function isFetch(call: CallExpression): boolean {
    if (nameOf(call.expression) !== 'fetch') return false;
    const f = checker.getResolvedSignature(call).declaration?.resolve();
    return f !== undefined && ts.isFunctionDeclaration(f) && !own(f);
  }

  function objectOf(e: Expression | undefined): ObjectLiteralExpression | undefined {
    if (!e) return undefined;
    e = unwrap(e);
    if (ts.isObjectLiteralExpression(e)) return e;
    const d = ts.isIdentifier(e) ? declarationOf(e) : undefined;
    return d && own(d) && ts.isVariableDeclaration(d) ? objectOf(d.initializer) : undefined;
  }

  /** The classes that a module, a decorator or `inject()` names, by name. */
  function readShared(): Set<string> {
    const names = new Set<string>();
    const add = (e: Node) => {
      if (ts.isIdentifier(e)) names.add(e.text);
    };
    const visit = (node: Node) => {
      if (ts.isDecorator(node) && isClass(node.parent)) {
        const name = node.parent.name?.text;
        if (name && /^@(?:Controller|Injectable)\b/.test(node.getText())) names.add(name);
      }
      if (ts.isCallExpression(node) && /^(?:inject|Use[A-Z]\w+)$/.test(node.expression.getText())) {
        node.arguments.forEach(add);
      }
      if (
        ts.isPropertyAssignment(node) &&
        /^(?:providers|guards|interceptors|filters|useClass)$/.test(node.name.getText())
      ) {
        if (ts.isArrayLiteralExpression(node.initializer)) node.initializer.elements.forEach(add);
        else add(node.initializer);
      }
      node.forEachChild(visit);
    };
    files().filter(isServer).forEach(visit);
    return names;
  }

  return {
    handlers: () => handlers ?? readHandlers(),
    shared: () => (shared ??= readShared()),
    isServer,
    isApp: (node) => isServer(node) || hasComponents(),
    origin,
    userText,
    isFixed,
    isFromAddress,
    isFetch,
    objectOf,
    declarationOf,
    unwrap,
  };
}
