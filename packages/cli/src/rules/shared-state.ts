import { basename } from 'node:path';
import type { Expression, Identifier, Node, SourceFile } from 'typescript/ast';
import type { Symbol } from 'typescript/sync';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { template } from './template.ts';
import { isData } from './types.ts';

const STATE = /^(?:ref|shallowRef|reactive|shallowReactive)$/;
/** What a server render must create for each request, because it holds the page or its data. */
const PER_REQUEST = /^(?:createApp|createRouter|createMemoryHistory|createHead|QueryClient)$/;
/** Methods that put a value into an array, a `Map` or a `Set`. */
const ADDS = /^(?:set|add|push|unshift|splice)$/;
const READS = /^(?:get|at|find)$/;
/** Calls whose callback runs in the browser only. */
const IN_BROWSER =
  /^(?:on(?:BeforeMount|Mounted|BeforeUpdate|Updated|BeforeUnmount|Unmounted|Activated|Deactivated)|(?:.*\.)?(?:addEventListener|removeEventListener|setTimeout|setInterval|requestAnimationFrame))$/;
/** Calls that run their callback at once. */
const AT_ONCE = /\.(?:forEach|map|flatMap|filter|reduce|sort|some|every|replace|from)$/;
const BROWSER_TEST = /\btypeof (?:window|document)\b|\bimport\.meta\.env\.SSR\b/;

/** The start of `code`, on one line. */
const shorten = (code: string) => {
  const line = code.replace(/\s+/g, ' ');
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
};

/** A change of a value, with what is written into it. */
interface Write {
  node: Node;
  value?: Expression;
}

/**
 * VIBE8710: a value at the top level of a module that a server render loads, and that a function
 * changes. The server loads the module once, so all visitors share the value. Follows the imports
 * from `entry-server.ts`, and each function that writes to where it is called: code that runs only
 * in the browser, or once while the module loads, changes nothing for another visitor.
 */
export const sharedState: Rule = ({ ts, checker, root, files, own, report }) => {
  const { nameInTemplate } = template({ ts });

  let loaded: Set<SourceFile> | undefined;
  /** The files that the server render loads. */
  function onServer(): Set<SourceFile> {
    if (loaded) return loaded;
    loaded = new Set(files().filter((f) => /^entry-server\.[jt]s$/.test(basename(f.fileName))));
    const all = new Map(files().map((f) => [f.fileName, f]));
    for (const file of loaded) {
      const visit = (node: Node): void => {
        const isImport =
          (ts.isImportDeclaration(node) &&
            node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword) ||
          ts.isExportDeclaration(node);
        const path = isImport
          ? node.moduleSpecifier
          : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
            ? node.arguments[0]
            : undefined;
        const module = path && checker.getSymbolAtLocation(path)?.declarations[0]?.resolve();
        const target = module && all.get(module.getSourceFile().fileName);
        if (target) loaded!.add(target);
        if (isLazy) node.forEachChild(visit);
      };
      const isLazy = file.text.includes('import(');
      file.statements.forEach(visit);
    }
    return loaded;
  }

  const symbolOf = (node: Node): Symbol | undefined => {
    const symbol = checker.getSymbolAtLocation(node);
    // Only the symbol of an import can be asked for what it stands for.
    return symbol?.declarations.at(0)?.kind === ts.SyntaxKind.ImportSpecifier
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  };
  /** The uses of `symbol` in `file`; in a component also those of its template. */
  function inFile(file: SourceFile, symbol: Symbol): Node[] {
    const found = checker
      .getReferencesToSymbolInFile(file.fileName, symbol)
      .map((handle) => handle.resolve()!);
    return found.flatMap((node) => {
      const inTemplate = nameInTemplate(node);
      if (!inTemplate) return node;
      return inFile(file, checker.getSymbolAtLocation(inTemplate)!).filter((n) => n !== inTemplate);
    });
  }

  const uses = new Map<string, Node[]>();
  /** All uses of the variable, function or class `name`, also in files that import it. */
  function usesOf(name: Node): Node[] {
    const home = name.getSourceFile();
    const key = `${home.fileName}:${name.pos}`;
    let found = uses.get(key);
    if (found) return found;
    const symbol = checker.getSymbolAtLocation(name);
    // `const { a } = …` has no name of its own.
    if (!symbol) return [];
    found = inFile(home, symbol).filter((node) => node.pos !== name.pos);
    for (const file of onServer()) {
      if (file === home || !file.text.includes(name.getText())) continue;
      for (const statement of file.statements) {
        const names = ts.isImportDeclaration(statement) && statement.importClause?.namedBindings;
        if (!names || !ts.isNamedImports(names)) continue;
        for (const { name: local, propertyName } of names.elements) {
          const isSame = (propertyName ?? local).text === name.getText();
          if (!isSame || symbolOf(local)?.id !== symbol.id) continue;
          const there = inFile(file, checker.getSymbolAtLocation(local)!);
          found.push(...there.filter((node) => !ts.isImportSpecifier(node.parent)));
        }
      }
    }
    uses.set(key, found);
    return found;
  }

  /** How the code around `use` changes the value that `use` names. */
  function writeAt(use: Node, isLet: boolean): Write | undefined {
    let node =
      ts.isPropertyAccessExpression(use.parent) && use.parent.name === use ? use.parent : use;
    let isInside = false;
    for (;;) {
      const p = node.parent;
      const isPart =
        (ts.isPropertyAccessExpression(p) || ts.isElementAccessExpression(p)) &&
        p.expression === node;
      const reads =
        ts.isCallExpression(p) &&
        ts.isPropertyAccessExpression(node) &&
        p.expression === node &&
        READS.test(node.name.text);
      if (!isPart && !reads && !ts.isNonNullExpression(p) && !ts.isParenthesizedExpression(p))
        break;
      isInside ||= isPart;
      node = p;
    }
    const p = node.parent;
    if (ts.isCallExpression(p)) {
      if (p.expression === node) {
        const adds = ADDS.test(node.getText().split('.').at(-1)!);
        return adds ? { node: p, value: p.arguments.at(-1) } : undefined;
      }
      const isAssign = p.expression.getText() === 'Object.assign' && p.arguments[0] === node;
      return isAssign ? { node: p, value: p.arguments[1] } : undefined;
    }
    if (!isInside && !isLet) return undefined;
    if (ts.isBinaryExpression(p) && p.left === node) {
      const isAssignment =
        p.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
        p.operatorToken.kind <= ts.SyntaxKind.LastAssignment;
      // `n += 1` counts, as `n++` does.
      const counts =
        p.operatorToken.kind !== ts.SyntaxKind.EqualsToken && /^\d+$/.test(p.right.getText());
      return isAssignment ? { node: p, value: counts ? undefined : p.right } : undefined;
    }
    const steps = ts.isPostfixUnaryExpression(p) || ts.isPrefixUnaryExpression(p);
    return steps && /\+\+|--/.test(p.getText()) ? { node: p } : undefined;
  }

  /**
   * Whether the code at `node` runs only in the browser or while the modules load. `factory` is a
   * function that is called while its module loads.
   */
  function isHarmless(node: Node, factory?: Node, seen = new Set<Node>()): boolean {
    // A function that is handed on, as in `return { add }`, can run at any time.
    const isHandedOn =
      seen.size > 0 && !(ts.isCallExpression(node.parent) && node.parent.expression === node);
    for (let at = node; ; at = at.parent) {
      const p = at.parent;
      if (isHandedOn && (ts.isStatement(at) || ts.isFunctionLike(at))) return false;
      // The script of a component is its setup, which runs for each visitor.
      if (ts.isSourceFile(at)) return !at.fileName.endsWith('.vibe');
      if (at === factory || seen.has(at)) return true;
      if (ts.isIfStatement(p) && p.expression !== at && BROWSER_TEST.test(p.expression.getText())) {
        return true;
      }
      // A listener in a template: `__vibe.el(…)({ onClick: … })`.
      if (
        ts.isPropertyAssignment(p) &&
        /^on[A-Z]/.test(p.name.getText()) &&
        p.parent.parent.getText().startsWith('__vibe.')
      ) {
        return true;
      }
      if (ts.isCallExpression(p) && p.expression !== at) {
        const callee = p.expression.getText();
        if (IN_BROWSER.test(callee)) return true;
        if (AT_ONCE.test(callee)) continue;
      }
      if (!ts.isFunctionLike(at)) continue;
      const name = ts.isFunctionDeclaration(at)
        ? at.name
        : ts.isVariableDeclaration(p)
          ? p.name
          : undefined;
      if (!name || !ts.isIdentifier(name)) return false;
      seen.add(at);
      const all = usesOf(name);
      const calls = all.filter((use) => !ts.isExportSpecifier(use.parent));
      if (calls.length) return calls.every((use) => isHarmless(use, factory, seen));
      // Nothing calls it here: `render()` in `entry-server.ts`, or code that is not in use yet.
      const statement = ts.isFunctionDeclaration(at) ? at : p.parent.parent;
      const isExported = /^export\b/.test(statement.getText());
      return !isExported && all.length === 0;
    }
  }

  /** Whether the function around `write` only keeps what it computes, to return it again. */
  function isMemo({ node, value }: Write, isLet: boolean): boolean {
    const f = ts.findAncestor(node, (n) => ts.isFunctionLike(n));
    if (!f || !value || /\bawait\b|\.then\(/.test(f.getText())) return false;
    const signature = checker.getTypeAtLocation(f).getCallSignatures().at(0);
    if (
      !signature ||
      /^(?:void|undefined)$/.test(checker.typeToString(signature.getReturnType()))
    ) {
      return false;
    }
    if (!isLet) return /\.(?:get|has)\(|\bin\b|\]\s*(?:\?\?|\|\||;|\))/.test(f.getText());
    const given = signature.getParameters().map((p) => p.name);
    return !given.some((name) => new RegExp(`\\b${name}\\b`).test(value.getText()));
  }

  /** The first change of `name` that another visitor can see. */
  function leakOf(name: Node, value: Expression | undefined, factory?: Node): Node | undefined {
    const list = name.parent.parent;
    const isLet = ts.isVariableDeclarationList(list) && !(list.flags & ts.NodeFlags.Const);
    const call = value && (ts.isCallExpression(value) || ts.isNewExpression(value)) && value;
    const callee = call ? symbolOf(call.expression) : undefined;
    const source = callee?.valueDeclaration?.resolve();
    const isOwn = source !== undefined && own(source);
    const isState = callee !== undefined && !isOwn && STATE.test(callee.name);
    if (callee && !isOwn && PER_REQUEST.test(callee.name)) return name;

    const isPlain =
      isLet ||
      (value && (ts.isObjectLiteralExpression(value) || ts.isArrayLiteralExpression(value))) ||
      /^(?:Map|Set)$/.test(callee?.name ?? '') ||
      name.parent.kind === ts.SyntaxKind.PropertyDeclaration;
    if (isState || isPlain) {
      const writes = usesOf(name).flatMap((use) => writeAt(use, isLet) ?? []);
      const leak = writes.find(
        (write) =>
          !/^(?:undefined|null)$/.test(write.value?.getText() ?? '') &&
          (isState ||
            (write.value &&
              isData(checker, checker.getTypeAtLocation(write.value)) &&
              !isMemo(write, isLet))) &&
          !isHarmless(write.node, factory),
      );
      if (leak || isState) return leak?.node;
    }
    if (!isOwn || factory) return undefined;

    // `const cart = createCart()`: what the function declares lives as long as the module.
    if (ts.isClassDeclaration(source)) {
      const constructor = source.members.find((m) => ts.isConstructorDeclaration(m));
      for (const m of source.members) {
        if (!ts.isPropertyDeclaration(m)) continue;
        const leak = leakOf(m.name, m.initializer, constructor ?? source);
        if (leak) return leak;
      }
      return undefined;
    }
    const f = ts.isVariableDeclaration(source) ? source.initializer : source;
    let leak: Node | undefined;
    const visit = (child: Node): void => {
      if (ts.isVariableDeclaration(child) && ts.isIdentifier(child.name)) {
        leak ??= leakOf(child.name, child.initializer, f);
      }
      if (!ts.isFunctionLike(child)) child.forEachChild(visit);
    };
    f?.forEachChild(visit);
    return leak;
  }

  /** The file of `node`, with the line in a file that has no virtual code. */
  function placeOf(node: Node): string {
    const { fileName, text, spanMap } = node.getSourceFile();
    const path = fileName.slice(root.length + 1);
    return spanMap ? path : `${path}:${text.slice(0, node.getStart()).split('\n').length}`;
  }

  return (node) => {
    if (!ts.isVariableDeclaration(node) || !ts.isSourceFile(node.parent.parent.parent)) return;
    const file = node.getSourceFile();
    if (file.fileName.endsWith('.vibe') || !onServer().has(file)) return;
    const name: Identifier | Node = node.name;
    const leak = leakOf(name, node.initializer);
    if (!leak) return;
    const change =
      leak === name ? 'each request' : `\`${shorten(leak.getText())}\` in ${placeOf(leak)}`;
    report(name, vibeError('VIBE8710', { name: name.getText(), change }));
  };
};
