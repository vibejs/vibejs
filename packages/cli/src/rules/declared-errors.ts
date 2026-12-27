import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type {
  CallExpression,
  ClassLikeDeclaration,
  Expression,
  NewExpression,
  Node,
} from 'typescript/ast';
import type { Symbol, Type } from 'typescript/sync';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';

/** What a piece of code does by itself, without the code it refers to. */
interface Facts {
  /** Each string and name in it, and `CODE 404` for a `new HttpError(404, 'CODE')`. */
  words: Set<string>;
  /** The declarations it refers to. */
  next: Node[];
  /** Whether it calls something that cannot be followed. */
  unknown: boolean;
}

/** The codes that the server answers by itself, for a request that never reaches the handler. */
const FRAMEWORK =
  /^(?:BAD_REQUEST|VALIDATION_FAILED|INVALID_JSON|FORBIDDEN|METHOD_NOT_ALLOWED|BODY_TOO_LARGE|UNSUPPORTED_MEDIA_TYPE|INTERNAL_ERROR|SERVICE_UNAVAILABLE|VIBE\d+)$/;
/** The methods that the server calls on a guard, an interceptor or a filter. */
const ENHANCER = /^(?:canActivate|intercept|catch)$/;
const GLOBAL = /^(?:guards|interceptors|filters|middleware)$/;

/** The file with the app module and `appOptions`. */
const APP_MODULE = /\/app\.module\.ts$/;

type Origin = 'framework' | 'library' | 'foreign' | 'unknown';
/**
 * Whose code the declaration file `file` describes. A package that knows vibe.js can throw an
 * `HttpError` with any code, so its calls are unknown. No other package can.
 */
function originOf(file: string, origins: Map<string, Origin>): Origin {
  if (/\/lib\.[\w.]+\.d\.ts$/.test(file)) return 'library';
  const dir = dirname(file);
  let origin = origins.get(dir);
  if (!origin) {
    const path = join(dir, 'package.json');
    const text = existsSync(path) ? readFileSync(path, 'utf8') : '{}';
    if (/"name":\s*"@usevibejs\/(?:contract|errors|server)"/.test(text)) origin = 'framework';
    else if (/"name":/.test(text)) {
      origin =
        text.includes('"@usevibejs/') || !dir.includes('/node_modules/') ? 'unknown' : 'foreign';
    } else origin = dirname(dir) === dir ? 'unknown' : originOf(dir, origins);
    origins.set(dir, origin);
  }
  return origin;
}

/** The values of a type that is one string literal or a union of them. */
function literals(type: Type): string[] | undefined {
  const values = (type.isUnionType() ? type.getTypes() : [type]).map((t) =>
    t.isStringLiteralType() ? t.value : undefined,
  );
  return values.every((v) => v !== undefined) ? values : undefined;
}

const nodes = (symbol: Symbol): Node[] => symbol.declarations.map((d) => d.resolve()!);

/** Whether the code of the function `node` is there to read. */
const hasBody = (node: Node) => 'body' in node && node.body !== undefined;

/**
 * VIBE8705: a route declares an error code that its handler cannot answer with. Collects the words
 * in the handler, in the enhancers around it and in all code of the project that they refer to; a
 * code that is not one of them cannot be the answer. Reports nothing when a call leaves the code
 * that it can read.
 */
export const declaredErrors: Rule = ({ ts, checker, own, files, report }) => {
  const known = new Map<Node, Facts>();
  const origins = new Map<string, Origin>();
  const origin = (node: Node) => originOf(node.getSourceFile().fileName, origins);
  let project: ReturnType<typeof readProject> | undefined;

  const isClass = (node: Node): node is ClassLikeDeclaration =>
    ts.isClassDeclaration(node) || ts.isClassExpression(node);

  /** The enhancers of `AppOptions`, and the classes that a subclass or a provider can replace. */
  function readProject() {
    const globals: Node[] = [];
    const replaced = new Set<string>();
    const visit = (node: Node) => {
      if (ts.isHeritageClause(node) && node.token === ts.SyntaxKind.ExtendsKeyword) {
        for (const type of node.types) replaced.add(type.getText().split('<')[0]);
      } else if (ts.isObjectLiteralExpression(node)) {
        for (const p of node.properties) {
          if (ts.isSpreadAssignment(p)) continue;
          const name = p.name.getText();
          if (name === 'provide' && ts.isPropertyAssignment(p))
            replaced.add(p.initializer.getText());
          if (!GLOBAL.test(name)) continue;
          const type = checker.getContextualType(node);
          if (!type || type.getProperty('trustProxy')) globals.push(p);
        }
      }
      // The provider of `token<Users>('Users')` can be anything with that shape.
      if (ts.isCallExpression(node) && node.expression.getText() === 'token') {
        for (const type of node.typeArguments ?? []) replaced.add(type.getText());
      }
      node.forEachChild(visit);
    };
    const all = files();
    for (const file of all) visit(file);
    return { globals, replaced, complete: all.some((file) => APP_MODULE.test(file.fileName)) };
  }

  /** The declarations of what `name` names, with its value for `{ name }` and through imports. */
  function declarations(name: Node, at = checker.getSymbolAtLocation(name)): Node[] {
    const symbol = ts.isShorthandPropertyAssignment(name.parent)
      ? checker.getShorthandAssignmentValueSymbol(name.parent)
      : at;
    if (!symbol) return [];
    const found = nodes(symbol);
    const imported = found.some(
      (d) => ts.isImportSpecifier(d) || ts.isImportClause(d) || ts.isNamespaceImport(d),
    );
    return imported ? nodes(checker.getAliasedSymbol(symbol)) : found;
  }

  /** Whether the reached code itself gives the function that `callee` names, or has its body. */
  function given(callee: Expression): boolean {
    const name = ts.isPropertyAccessExpression(callee) ? callee.name : callee;
    return declarations(name).some((node) => {
      if (hasBody(node)) return true;
      if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) {
        return node.initializer !== undefined && hasBody(node.initializer);
      }
      while (ts.isBindingElement(node)) node = node.parent.parent;
      return ts.isParameterDeclaration(node);
    });
  }

  /** Whether `e` is, or is an instance of, a class of the project. */
  function isOwnClass(e: Expression): boolean {
    const declaration = checker.getTypeAtLocation(e).getSymbol()?.valueDeclaration?.resolve();
    return declaration !== undefined && isClass(declaration) && own(declaration);
  }

  /** Adds what a call does to `facts`; returns the arguments that are already accounted for. */
  function addCall(call: CallExpression | NewExpression, facts: Facts): readonly Node[] {
    const args = call.arguments ?? [];
    const f = checker.getResolvedSignature(call).declaration?.resolve();
    if (!f) {
      // A class without a constructor has no declaration for it.
      const { expression } = call;
      const isSuper = expression.kind === ts.SyntaxKind.SuperKeyword;
      facts.unknown ||= !isSuper && !(ts.isNewExpression(call) && isOwnClass(expression));
      return [];
    }
    if (own(f)) {
      if (hasBody(f)) facts.next.push(f);
      else facts.unknown ||= !given(call.expression);
      const owner = f.parent;
      if (ts.isMethodDeclaration(f) && isClass(owner) && owner.name) {
        facts.unknown ||= project!.replaced.has(owner.name.text);
      }
      return [];
    }
    const from = origin(f);
    // A package can call the methods of an instance that it gets.
    if (from === 'unknown' || (from === 'foreign' && args.some(isOwnClass))) facts.unknown = true;
    if (from !== 'framework') return [];
    const isError =
      ts.isConstructorDeclaration(f) &&
      isClass(f.parent) &&
      f.parent.name?.getText() === 'HttpError';
    if (!isError && !/\bfail$/.test(call.expression.getText())) return [];
    const code = args.at(isError ? 1 : 0);
    const codes = code && literals(checker.getTypeAtLocation(code));
    if (!codes) {
      facts.unknown = true;
      return [];
    }
    const status = isError ? checker.getTypeAtLocation(args[0]) : undefined;
    const suffix = status?.isNumberLiteralType() ? ` ${status.value}` : '';
    for (const value of codes) facts.words.add(value + suffix);
    return [code];
  }

  function factsOf(root: Node): Facts {
    let facts = known.get(root);
    if (facts) return facts;
    facts = { words: new Set(), next: [], unknown: false };
    known.set(root, facts);
    const { words, next } = facts;
    const names: Node[] = [];
    const visit = (node: Node) => {
      if (ts.isTypeNode(node) && !ts.isExpressionWithTypeArguments(node)) return;
      if (ts.isDecorator(node) || ts.isImportDeclaration(node)) return;
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
        words.add(node.text);
      else if (ts.isIdentifier(node)) {
        words.add(node.text);
        names.push(node);
      }
      const done =
        ts.isCallExpression(node) || ts.isNewExpression(node) ? addCall(node, facts) : [];
      node.forEachChild((child) => {
        if (!done.includes(child)) visit(child);
      });
    };
    root.forEachChild((child) => {
      // A class runs its fields and its constructor; its other methods run when they are called.
      const called = isClass(root) && ts.isMethodDeclaration(child);
      if (!called || ENHANCER.test(child.name.getText())) visit(child);
    });
    const symbols = checker.getSymbolAtLocation(names);
    names.forEach((name, i) => {
      for (const node of declarations(name, symbols[i])) {
        if (!own(node)) {
          facts.unknown ||= origin(node) === 'unknown';
          continue;
        }
        // The contract names each code, but does not answer with it.
        const isContract =
          ts.isVariableDeclaration(node) &&
          /^defineContract\b/.test(node.initializer?.getText() ?? '');
        if (!isContract && !ts.isParameterDeclaration(node)) next.push(node);
      }
    });
    return facts;
  }

  /** The words of all code that runs from `roots`; `undefined` when some of it cannot be read. */
  function reach(roots: Node[]): Set<string> | undefined {
    const seen = new Set(roots);
    const words = new Set<string>();
    for (const node of seen) {
      const facts = factsOf(node);
      if (facts.unknown) return undefined;
      for (const word of facts.words) words.add(word);
      for (const n of facts.next) seen.add(n);
    }
    return words;
  }

  /** The codes that the route declares, with their status. */
  function declared(route: Expression): [code: string, status: string][] {
    let type: Type | undefined = checker.getTypeAtLocation(route);
    for (const key of ['def', 'errors']) {
      const property: Symbol | undefined = type?.getProperty(key);
      type = property && checker.getNonNullableType(checker.getTypeOfSymbol(property));
    }
    return (type?.getProperties() ?? []).flatMap((p): [string, string][] => {
      const status = checker.getTypeOfSymbol(p);
      const value = status.isNumberLiteralType() ? String(status.value) : '';
      return FRAMEWORK.test(p.name) ? [] : [[p.name, value]];
    });
  }

  return (decorator) => {
    if (!ts.isDecorator(decorator) || !ts.isCallExpression(decorator.expression)) return;
    const { expression, arguments: args } = decorator.expression;
    const method = decorator.parent;
    if (expression.getText() !== 'Handle' || !ts.isMethodDeclaration(method) || !args.length)
      return;
    const errors = declared(args[0]);
    const controller = method.parent;
    if (!errors.length || !isClass(controller) || !controller.name) return;
    project ??= readProject();
    const name = controller.name.text;
    // Without the app module, the enhancers of the whole app are not known.
    if (!project.complete || project.replaced.has(name)) return;
    const enhancers = [...(controller.modifiers ?? []), ...method.modifiers!].filter(
      (m) => ts.isDecorator(m) && !/^@(?:Handle|Controller)\b/.test(m.getText()),
    );
    const words = reach([method, controller, ...enhancers, ...project.globals]);
    if (!words) return;
    for (const [error, status] of errors) {
      const other = [...words].find((word) => word.startsWith(`${error} `))?.split(' ')[1];
      if (words.has(error) || (other && (!status || words.has(`${error} ${status}`)))) continue;
      const problem = other
        ? `answers it with ${other} instead of ${status}`
        : 'never answers with it';
      const handler = `${name}.${method.name.getText()}`;
      report(decorator, vibeError('VIBE8705', { handler, error, problem }));
    }
  };
};
