import { parseSync, visitorKeys } from 'oxc-parser';

interface Span {
  start: number;
  end: number;
}

/** A class, or a function in `useFactory`: what the container builds. */
export interface Built extends Span {
  /** `''` for a factory and an unnamed class. */
  name: string;
  /** `@Module()` or `@Controller()`, with its place. */
  decorator?: Span & { name: string };
  methods: Map<string, Span>;
  /** The arguments of the `inject()` calls that run whenever it is built. */
  tokens: Span[];
}

export interface Source {
  text: string;
  built: Built[];
  /** The text with a call that registers each class and factory; every line stays where it is. */
  code: string;
  /** The names that the file uses, not only imports, exports or declares. */
  used: Set<string>;
  /** Whether the file loads modules that its text does not name, or cannot be read. */
  opaque: boolean;
}

/** The global function that `Source.code` calls as `(value, file, index in built, () => tokens)`. */
export const REGISTER = '__vibejs_built';

/** Any syntax node; `visitorKeys` names its children. */
interface Node extends Span {
  type: string;
  [key: string]: unknown;
}

const isNode = (value: unknown): value is Node =>
  typeof value === 'object' && value !== null && 'type' in value;
const nodes = (value: unknown): Node[] => [value].flat().filter(isNode);
const children = (node: Node): Node[] => visitorKeys[node.type].flatMap((key) => nodes(node[key]));
/** The name of an identifier, or the value of a string literal. */
const nameOf = (value: unknown): string => {
  const name = isNode(value) ? (value.name ?? value.value) : undefined;
  return typeof name === 'string' ? name : '';
};

/** Code that runs later, more than once or not at all, or whose errors are caught. */
const UNCERTAIN = /Function|^(?:Class|For|While|DoWhile|Try|ChainExpression|AssignmentPattern)/;
/** Nodes of which only the first child runs for certain. */
const CONDITIONAL = new Set([
  'ConditionalExpression',
  'LogicalExpression',
  'IfStatement',
  'SwitchStatement',
]);

const leaves = (node: Node): boolean =>
  /^(?:Return|Throw|Break|Continue)Statement$/.test(node.type) ||
  (!node.type.includes('Function') && children(node).some(leaves));

/** The variable that `Token`, `tokens.Token` or `Token as T` starts with. */
function rootName(node: Node): string | undefined {
  if (node.type === 'Identifier') return nameOf(node);
  if (node.type === 'MemberExpression') {
    return node.computed ? undefined : nodes(node.object).map(rootName)[0];
  }
  return node.type.startsWith('TS') ? nodes(node.expression).map(rootName)[0] : undefined;
}

/** The arguments of the `inject(Token)` calls that run whenever `node` does. */
function injected(node: Node, inject: ReadonlySet<string>): Node[] {
  if (UNCERTAIN.test(node.type)) return [];
  const all = children(node);
  if (CONDITIONAL.has(node.type)) return injected(all[0], inject);
  // `this.a ??= inject(A)`
  if (node.type === 'AssignmentExpression' && node.operator !== '=') return [];
  if (node.type === 'BlockStatement') {
    const end = all.findIndex(leaves);
    return all.slice(0, end < 0 ? undefined : end + 1).flatMap((child) => injected(child, inject));
  }
  const args = nodes(node.arguments);
  // With `{ optional: true }` the token may be missing.
  if (node.type === 'CallExpression' && inject.has(nameOf(node.callee)) && args.length === 1) {
    return args;
  }
  return all.flatMap((child) => injected(child, inject));
}

/** What `fn` injects in the part that runs whenever it is called, by names from outside `fn`. */
function injectedBy(fn: Node, inject: ReadonlySet<string>): Node[] {
  const local = new Set<string>();
  const declare = (node: Node) => {
    for (const child of children(node)) declare(child);
    if (node.type === 'Identifier') local.add(nameOf(node));
  };
  const visit = (node: Node) => {
    if (/^(?:VariableDeclarator|FunctionDeclaration|ClassDeclaration)$/.test(node.type)) {
      nodes(node.id).forEach(declare);
    }
    children(node).forEach(visit);
  };
  nodes(fn.params).forEach(declare);
  nodes(fn.body).forEach(visit);
  return fn.generator
    ? []
    : nodes(fn.body)
        .flatMap((body) => injected(body, inject))
        .filter((token) => !local.has(rootName(token)!));
}

/** Reads the classes and factories of a server file, and what they inject. */
export function readSource(file: string, text: string): Source {
  const { program, errors } = parseSync(file, text, { lang: 'ts', sourceType: 'module' });
  const source: Source = { text, built: [], code: text, used: new Set(), opaque: false };
  if (errors.length) return { ...source, opaque: true };
  const { built, used } = source;
  const root: Node = { ...program };

  /** The local names of `inject`, `Module` and `Controller` of the server package. */
  const framework = new Map<string, string>();
  for (const { type, source: from, specifiers } of children(root)) {
    if (type !== 'ImportDeclaration' || nameOf(from) !== '@usevibejs/server') continue;
    for (const { local, imported } of nodes(specifiers)) {
      framework.set(nameOf(local), nameOf(imported));
    }
  }
  const inject = new Set([...framework].filter(([, name]) => name === 'inject').map(([l]) => l));

  const inserts: [at: number, code: string][] = [];
  const add = (entry: Omit<Built, 'tokens'>, tokens: Node[]): string => {
    const named = tokens.filter((token) => rootName(token) !== undefined);
    built.push({ ...entry, tokens: named });
    const list = named.map(({ start, end }) => text.slice(start, end)).join(',');
    return `${JSON.stringify(file)},${built.length - 1},()=>[${list}])`;
  };

  function readClass(node: Node, name: string) {
    const [body] = nodes(node.body);
    const methods = new Map<string, Span>();
    const tokens: Node[] = [];
    for (const { type, key, kind, value, static: isStatic } of children(body)) {
      if (type === 'MethodDefinition') methods.set(nameOf(key), nodes(key)[0]);
      if (kind === 'constructor')
        tokens.push(...nodes(value).flatMap((f) => injectedBy(f, inject)));
      if ((type === 'PropertyDefinition' || type === 'AccessorProperty') && !isStatic) {
        tokens.push(...nodes(value).flatMap((v) => injected(v, inject)));
      }
    }
    const decorator = nodes(node.decorators)
      .map(({ start, end, expression }) => {
        const [{ callee }] = nodes(expression);
        return { start, end, name: framework.get(nameOf(callee)) ?? '' };
      })
      .find((d) => d.name === 'Module' || d.name === 'Controller');
    const { start, end } = nodes(node.id).at(0) ?? node;
    const call = add({ name, start, end, methods, decorator }, tokens);
    inserts.push([body.end - 1, `;static{globalThis.${REGISTER}(this,${call}}`]);
  }

  const visit = (node: Node, within: readonly string[]) => {
    const { type } = node;
    if (node.declare) return;
    if (type === 'ImportDeclaration' || (type === 'ExportNamedDeclaration' && !node.declaration)) {
      // Under another name, uses of the class are not found by its name.
      for (const { local, imported = local, exported = local } of nodes(node.specifiers)) {
        const [name] = [imported, local].map(nameOf);
        if (name !== nameOf(local) || name !== nameOf(exported)) used.add(name);
      }
      return;
    }
    if (type === 'Identifier' && !within.includes(nameOf(node))) used.add(nameOf(node));
    if (type === 'ExportDefaultDeclaration') used.add(nameOf(nodes(node.declaration)[0].id));
    if (
      (type === 'ImportExpression' && nodes(node.source)[0].type !== 'Literal') ||
      (type === 'MemberExpression' && nameOf(node.property) === 'glob')
    ) {
      source.opaque = true;
    }
    if (type === 'ClassDeclaration' || type === 'ClassExpression') {
      const name = nameOf(node.id);
      readClass(node, name);
      const [id] = nodes(node.id);
      for (const child of children(node)) if (child !== id) visit(child, [...within, name]);
      return;
    }
    if (type === 'Property' && nameOf(node.key) === 'useFactory' && !node.method) {
      const [fn] = nodes(node.value);
      const tokens = /Function/.test(fn.type) ? injectedBy(fn, inject) : [];
      if (tokens.length) {
        const { start, end } = fn;
        const call = add({ name: '', start, end, methods: new Map() }, tokens);
        inserts.push([start, `globalThis.${REGISTER}(`], [end, `,${call}`]);
      }
    }
    for (const child of children(node)) visit(child, within);
  };
  visit(root, []);

  // From the end, so each insertion keeps the offsets of the ones before it.
  for (const [at, code] of inserts.toSorted((a, b) => b[0] - a[0])) {
    source.code = source.code.slice(0, at) + code + source.code.slice(at);
  }
  return source;
}
