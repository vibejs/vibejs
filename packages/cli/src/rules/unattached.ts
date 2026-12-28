import { existsSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { CallExpression, NewExpression, Node } from 'typescript/ast';
import type { Type } from 'typescript/sync';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { template } from './template.ts';

/** What protects or extends the app, and how the app gets `x`. */
const ATTACH = {
  plugin: (x: string) => `\`app.use(${x})\` before \`app.mount()\``,
  middleware: (x: string) => `\`middleware: [${x}]\` in \`appOptions\``,
  'navigation guard': (x: string) => `\`router.beforeEach(${x})\`, or \`beforeEnter\` of a route`,
  guard: (x: string) =>
    `\`@UseGuards(${x})\` on a controller or a handler, or \`guards\` in \`appOptions\``,
  interceptor: (x: string) =>
    `\`@UseInterceptors(${x})\` on a controller or a handler, or \`interceptors\` in \`appOptions\``,
  'exception filter': (x: string) =>
    `\`@UseFilters(${x})\` on a controller or a handler, or \`filters\` in \`appOptions\``,
  module: (x: string) => `\`imports: [${x}]\` in the \`@Module()\` that needs it`,
  'lifecycle hook': () =>
    'give it a name that the server calls, which is `onModuleInit()`, `onApplicationBootstrap()`, `onModuleDestroy()` or `onApplicationShutdown()`',
  decorator: (x: string) => `\`@${x}\` above the controller or the handler`,
};
type Kind = keyof typeof ATTACH;

/** The enhancers of the server: their method, and the interface that declares it. */
const ENHANCERS: [method: string, type: string, kind: Kind][] = [
  ['canActivate', 'CanActivate', 'guard'],
  ['intercept', 'Interceptor', 'interceptor'],
  ['catch', 'ExceptionFilter', 'exception filter'],
];
/** A method that looks like a hook of the server, and its real hooks. */
const HOOK = /^on(?:Module|Application)(?:[A-Z]|$)/;
const HOOKS = /^on(?:Module(?:Init|Destroy)|Application(?:Bootstrap|Shutdown))$/;
/** Calls that return what already exists. `useHead()` finds a head without `app.use()`. */
const GETTER = /^(?:use[A-Z]|inject|get|find|resolve|createHead$)/;
/** Code that hands something on or keeps it, in a function that also returns it. */
const KEEPS =
  /\.(?:use|install|add|push|set|register|before\w+|afterEach)\(|(?:^|[;{}\n])\s*[\w.]+\s*=[^=>]/;
/** The lists of a module that make a class available, but do not run it. */
const PROVIDED = /\b(?:providers|exports)\s*:\s*\[[^\]{(]*\]/g;
const COMMENT = /^\s*(?:\/\/|\/\*|\*|<!--).*$/gm;
const PATH = /(?:\bfrom|\bimport\()\s*['"][^'"]+['"]/g;
const IMPORT = /^\s*import\b[^;'"]*from\s*['"][^'"]+['"];?/gm;

const has = (type: Type, ...names: string[]) => names.every((name) => type.getProperty(name));
const isApp = (type: Type) => has(type, 'use', 'mount', 'provide');
/** Whether `type` is `undefined`, `null` or `void`. */
const isEmpty = (type: Type) =>
  type.isIntrinsicType() && /^(?:undefined|null|void)$/.test(type.intrinsicName);
const isLocation = (type: Type) => has(type, 'fullPath', 'matched');

/** The ids of the types that `type` joins with `&`. */
const partsOf = (type: Type) =>
  (type.isIntersectionType() ? type.getTypes() : [type]).map((part) => part.id);

/** `x` in `await x`, `void x`, `(x)`, `x!` and `x as T`. */
function unwrap(ts: Parameters<Rule>[0]['ts'], node: Node): Node {
  const wraps =
    ts.isAwaitExpression(node) ||
    ts.isVoidExpression(node) ||
    ts.isParenthesizedExpression(node) ||
    ts.isNonNullExpression(node) ||
    ts.isAsExpression(node) ||
    ts.isSatisfiesExpression(node);
  return wraps ? unwrap(ts, node.expression) : node;
}

/**
 * VIBE8706: a plugin, a middleware, a guard, an interceptor, a filter or a module that is created
 * and that nothing uses, so the app runs without it. Knows them by their types. Looks at the
 * result of a call, and at each variable, function and class. For an exported one it looks for the
 * name in all files of the project; an export of a package can be used elsewhere.
 */
export const unattached: Rule = ({ ts, checker, root, own, sources, report }) => {
  const { isShown, nameInTemplate } = template({ ts });
  const kinds = new Map<number, Kind | undefined>();

  const typeOf = (node: Node) => checker.getTypeAtLocation(node);
  /** The kind of a function with the given types of its parameters. */
  function kindOfFunction(type: Type): Kind | undefined {
    const parameters = type.getCallSignatures().at(0)?.getParameters() ?? [];
    const types = parameters.map((p) => checker.getTypeOfSymbol(p));
    const first = types.at(0);
    const second = types.at(1);
    if (!first) return undefined;
    if (isApp(first)) return 'plugin';
    if (isLocation(first) && parameters[0].name === 'to' && (!second || isLocation(second))) {
      return 'navigation guard';
    }
    const isNext = second?.getCallSignatures().at(0)?.getReturnType().getSymbol()?.name;
    return first.getSymbol()?.name === 'Request' && isNext === 'Promise' ? 'middleware' : undefined;
  }

  /** What a value of `type` does for the app; for a list, what its items do. */
  function kindOf(type: Type): Kind | undefined {
    if (kinds.has(type.id)) return kinds.get(type.id);
    kinds.set(type.id, undefined);
    let kind: Kind | undefined;
    const isList = type.isTypeReference() && (checker.isArrayType(type) || type.isTupleType());
    if (type.isUnionType() || isList) {
      const parts = type.isUnionType() ? type.getTypes() : checker.getTypeArguments(type);
      const each = parts.filter((t) => !isEmpty(t)).map(kindOf);
      if (each.every(Boolean)) kind = each.at(0);
    } else if (type.getSymbol()?.name === 'EnhancerDecorator') {
      kind = 'decorator';
    } else if (type.isObjectType() || type.isIntersectionType()) {
      const install = type.getProperty('install');
      if (install) {
        if (kindOfFunction(checker.getTypeOfSymbol(install)) === 'plugin') kind = 'plugin';
      } else if (
        has(type, 'module') &&
        ['imports', 'providers', 'exports', 'controllers'].some((name) => has(type, name))
      ) {
        kind = 'module';
      } else {
        kind = ENHANCERS.find(([name]) => {
          const method = type.getProperty(name);
          const signature = method && checker.getTypeOfSymbol(method).getCallSignatures().at(0);
          const parameters = signature?.getParameters();
          return parameters?.length || name !== 'canActivate'
            ? parameters?.some((p) =>
                has(checker.getTypeOfSymbol(p), 'getMetadata', 'responseHeaders'),
              )
            : parameters;
        })?.[2];
        const made = type.getConstructSignatures().at(0);
        kind ??= made ? kindOf(made.getReturnType()) : kindOfFunction(type);
      }
    }
    kinds.set(type.id, kind);
    return kind;
  }

  /** The same for a function that returns one. */
  const kindOfDeclared = (type: Type) => {
    // No signature: the declared type of the variable is `any`, or has several functions.
    const made = type
      .getCallSignatures()
      .map((f) => checker.getAwaitedType(f.getReturnType()))
      .at(0);
    return kindOf(type) ?? (made && kindOf(made));
  };

  /** Whether the call `node` makes its result, and nothing else gets hold of it on the way. */
  function creates(node: CallExpression | NewExpression): boolean {
    if (ts.isNewExpression(node)) return true;
    const { expression } = node;
    const member = ts.isPropertyAccessExpression(expression);
    const name = member ? expression.name.text : expression.getText();
    if (GETTER.test(name)) return false;
    // `plugin.configure()` returns the plugin that it was called on.
    if (member && kindOf(typeOf(expression.expression))) return false;
    if (node.arguments.some((argument) => isApp(typeOf(argument)))) return false;
    const f = checker.getResolvedSignature(node).declaration?.resolve();
    return !f || !own(f) || !KEEPS.test(f.getText());
  }

  /** Whether the package that `file` is in offers its exports to others. */
  function isPublic(file: string): boolean {
    for (let dir = dirname(file); dir.length >= root.length; dir = dirname(dir)) {
      const path = join(dir, 'package.json');
      if (existsSync(path) && /"(?:exports|main|module)"\s*:/.test(sources.read(path))) return true;
    }
    return false;
  }

  /** Whether some file takes all exports of `file`, as in `import * as all from './file.ts'`. */
  function isTakenWhole(file: string, seen = new Set<string>()): boolean {
    if (seen.has(file)) return false;
    seen.add(file);
    const path = `['"][^'"]*\\b${basename(file).replace(/\.\w+$/, '')}(?:\\.\\w+)?['"]`;
    const whole = new RegExp(`\\*\\s*as\\s+\\w+\\s*from\\s*${path}|\\bimport\\(\\s*${path}`);
    const passedOn = new RegExp(`export\\s*\\*\\s*from\\s*${path}`);
    return sources
      .names()
      .some(
        (name) =>
          whole.test(sources.read(name)) ||
          (passedOn.test(sources.read(name)) && (isPublic(name) || isTakenWhole(name, seen))),
      );
  }

  /** Whether a file other than `file` can use its export `name`. */
  function isImported(name: string, file: string, kind: Kind): boolean {
    if (isPublic(file) || isTakenWhole(file)) return true;
    const word = new RegExp(`(?<![\\w$])${name.replaceAll('$', '\\$')}(?![\\w$])`);
    return sources.names().some((other) => {
      const text = sources.read(other);
      if (text.includes('import.meta.glob(')) return true;
      if (other === file || !word.test(text)) return false;
      const code = text
        .replace(COMMENT, '')
        .replace(IMPORT, (line) => (/\sas\s/.test(line) ? line : ''))
        .replace(PATH, '');
      return word.test(kind !== 'module' ? code.replace(PROVIDED, '') : code);
    });
  }

  /** The names that `node`, a use of a declaration, exports it by. */
  const exportedAs = (node: Node) =>
    ts.isExportSpecifier(node.parent) ? [node.parent.name.getText()] : [];

  /** Whether the use `node` of the variable declared in `declaration` can attach it. */
  function attaches(node: Node, declaration: Node, kind: Kind): boolean {
    const p = node.parent;
    if (ts.isExportSpecifier(p) || ts.findAncestor(node, (n) => n === declaration)) return false;
    if (
      ts.isShorthandPropertyAssignment(p) &&
      p.parent.parent.getText().startsWith('__vibe_setup')
    ) {
      return nameInTemplate(node) !== undefined;
    }
    if (ts.isTypeQueryNode(p) || ts.isTypeReferenceNode(p)) return false;
    if (ts.isExpressionStatement(p) || ts.isVoidExpression(p)) return false;
    if (ts.isCallExpression(p) && p.expression.getText().startsWith('console.')) return false;
    // `providers: [AuthGuard]` makes the class available, but does not run it.
    const list = ts.isArrayLiteralExpression(p) && ts.isPropertyAssignment(p.parent) && p.parent;
    return !(list && kind !== 'module' && /^(?:providers|exports)$/.test(list.name.getText()));
  }

  /** Reports the variable, function or class `name` when nothing uses it. */
  function check(name: Node, declaration: Node, kind: Kind): void {
    const file = name.getSourceFile();
    const uses = checker
      .getReferencesToSymbolInFile(file.fileName, checker.getSymbolAtLocation(name)!)
      .map((handle) => handle.resolve()!)
      .filter((node) => node.pos !== name.pos);
    if (uses.some((node) => attaches(node, declaration, kind))) return;
    const statement = ts.isVariableDeclaration(declaration)
      ? declaration.parent.parent
      : declaration;
    const isMarked = (keyword: Node['kind']) =>
      'modifiers' in statement &&
      Array.isArray(statement.modifiers) &&
      statement.modifiers.some((m: Node) => m.kind === keyword);
    if (isMarked(ts.SyntaxKind.DefaultKeyword)) return;
    const isExported = isMarked(ts.SyntaxKind.ExportKeyword);
    const names = [...(isExported ? [name.getText()] : []), ...uses.flatMap(exportedAs)];
    if (names.some((n) => n === 'default' || isImported(n, file.fileName, kind))) return;
    fail(name, name.getText(), kind);
  }

  const fail = (node: Node, name: string, kind: Kind) =>
    report(node, vibeError('VIBE8706', { kind, name, attach: ATTACH[kind](name) }));

  return (node) => {
    if (ts.isExpressionStatement(node)) {
      const whole = ts.isVoidExpression(node.expression)
        ? node.expression.expression
        : node.expression;
      const call = unwrap(ts, whole);
      if (isShown(node) || !(ts.isCallExpression(call) || ts.isNewExpression(call))) return;
      const type = typeOf(whole);
      // `Object.assign(window, { … })` and `provide(child)` give back what they got.
      const parts = new Set(partsOf(type));
      if (call.arguments?.some((e) => partsOf(typeOf(e)).every((id) => parts.has(id)))) return;
      const kind = kindOf(type);
      if (kind && creates(call)) fail(call, call.getText().replace(/\s+/g, ' '), kind);
    } else if (ts.isVariableDeclaration(node)) {
      if (!node.initializer || !ts.isIdentifier(node.name)) return;
      const value = unwrap(ts, node.initializer);
      const isFunction = ts.isArrowFunction(value) || ts.isFunctionExpression(value);
      const isLiteral =
        ts.isObjectLiteralExpression(value) ||
        ts.isArrayLiteralExpression(value) ||
        ts.isClassExpression(value);
      if (!isFunction && !isLiteral && !ts.isCallExpression(value) && !ts.isNewExpression(value)) {
        return;
      }
      const kind = isFunction ? kindOfDeclared(typeOf(node.name)) : kindOf(typeOf(node.name));
      if (kind && (isFunction || isLiteral || creates(value))) check(node.name, node, kind);
    } else if (ts.isFunctionDeclaration(node)) {
      const kind = node.name && node.body && kindOfDeclared(typeOf(node.name));
      if (kind) check(node.name, node, kind);
    } else if (ts.isClassDeclaration(node) && node.name) {
      const isAbstract = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.AbstractKeyword);
      const isModule = node.modifiers?.some((m) => m.getText().startsWith('@Module('));
      const types = node.heritageClauses?.flatMap((clause) => clause.types.map((t) => t.getText()));
      const kind = isModule
        ? 'module'
        : (ENHANCERS.find(([, type]) => types?.includes(type))?.[2] ??
          kindOf(checker.getDeclaredTypeOfSymbol(checker.getSymbolAtLocation(node.name)!)));
      if (kind && !isAbstract && node.name.text !== 'AppModule') check(node.name, node, kind);
    } else if (ts.isMethodDeclaration(node)) {
      const name = node.name.getText();
      if (!HOOK.test(name) || HOOKS.test(name)) return;
      const { text } = node.getSourceFile();
      const isServer = text.includes('@usevibejs/server');
      if (isServer && !text.includes(`.${name}(`)) fail(node.name, `${name}()`, 'lifecycle hook');
    }
  };
};
