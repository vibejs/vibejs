import type { Node, ObjectBindingPattern, SourceFile, TypeElement, TypeNode } from 'typescript/ast';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { names } from './names.ts';

const keyOf = (name: Node) => name.getText().replace(/^['"]|['"]$/g, '');

/** The props that a pattern takes, or `undefined` when it takes the rest of them. */
function keysOf(pattern: ObjectBindingPattern): string[] | undefined {
  const { elements } = pattern;
  if (elements.some((e) => e.dotDotDotToken)) return undefined;
  return elements.map((e) => keyOf((e.propertyName ?? e.name)!));
}

/**
 * VIBE8721: a prop that the component declares and never reads, and an event that it declares and
 * never emits. A parent can pass the one and wait for the other, and nothing happens. Follows types
 * of the same file; a component that hands on all its props or its `emit` uses each of them.
 */
export const unusedDeclaration: Rule = (ctx) => {
  const { ts, report } = ctx;
  const { walk, calleeOf } = names(ctx);

  /** The members that `type` declares in this file. */
  function membersOf(type: TypeNode | undefined, file: SourceFile): TypeElement[] {
    if (!type) return [];
    if (ts.isTypeLiteralNode(type)) return [...type.members];
    if (ts.isIntersectionTypeNode(type)) return type.types.flatMap((t) => membersOf(t, file));
    if (!ts.isTypeReferenceNode(type)) return [];
    const name = type.typeName.getText();
    return file.statements.flatMap((s) => {
      if (ts.isInterfaceDeclaration(s) && s.name.text === name) return [...s.members];
      return ts.isTypeAliasDeclaration(s) && s.name.text === name ? membersOf(s.type, file) : [];
    });
  }

  /**
   * Each name that the code of `file` reads and each literal event that it emits, or `undefined`
   * when `variable`, which holds the props or `emit`, is used as a whole.
   */
  function readsOf(file: SourceFile, variable: string | undefined): Set<string> | undefined {
    const reads = new Set<string>();
    const whole: Node[] = [];
    walk(file, (node) => {
      if (ts.isTypeNode(node) || ts.isTypeAliasDeclaration(node)) return false;
      if (ts.isInterfaceDeclaration(node) || !ts.isIdentifier(node)) {
        return !ts.isInterfaceDeclaration(node);
      }
      const p = node.parent;
      const isOwn = node.text === variable || node.text === '$emit' || node.text === '$props';
      if (isOwn && !(ts.isVariableDeclaration(p) && p.name === node)) {
        const isMember = ts.isPropertyAccessExpression(p) && p.expression === node;
        const event =
          ts.isCallExpression(p) && p.expression === node ? p.arguments.at(0) : undefined;
        if (isMember) reads.add(p.name.text);
        else if (event && ts.isStringLiteral(event)) reads.add(event.text);
        else if (ts.isVariableDeclaration(p) && ts.isObjectBindingPattern(p.name)) {
          const keys = keysOf(p.name);
          if (!keys) whole.push(node);
          for (const key of keys ?? []) reads.add(key);
        } else if (!isSetupName(node)) whole.push(node);
        return true;
      }
      const isKey =
        // `__vibe_unknown.title` stands for a prop whose type the compiler does not see.
        (ts.isPropertyAccessExpression(p) &&
          p.name === node &&
          p.expression.getText() !== '__vibe_unknown') ||
        (ts.isPropertyAssignment(p) && p.name === node);
      if (!isKey) reads.add(node.text);
      return true;
    });
    return whole.length ? undefined : reads;
  }

  /** Whether `node` is only the way of `props` from the script into the virtual code. */
  const isSetupName = ({ parent: p }: Node) =>
    (ts.isShorthandPropertyAssignment(p) && calleeOfSetup(p)) || ts.isBindingElement(p);
  const calleeOfSetup = (p: Node) =>
    ts.isVariableDeclaration(p.parent.parent) && p.parent.parent.name.getText() === '__vibe_setup';

  return (node) => {
    const api = calleeOf(node);
    if ((api !== 'defineProps' && api !== 'defineEmits') || !ts.isCallExpression(node)) return;
    const file = node.getSourceFile();
    const members = membersOf(node.typeArguments?.at(0), file);
    if (!members.length) return;
    const name = ts.isVariableDeclaration(node.parent) ? node.parent.name : undefined;
    const isPattern = name !== undefined && ts.isObjectBindingPattern(name);
    const taken = isPattern ? keysOf(name) : [];
    const reads = readsOf(file, isPattern ? undefined : name?.getText());
    if (!taken || !reads) return;
    for (const member of members) {
      if (!ts.isPropertySignatureDeclaration(member)) continue;
      const key: Node = member.name;
      const text = keyOf(key);
      if (reads.has(text) || taken.includes(text)) continue;
      const args =
        api === 'defineProps'
          ? {
              what: `Nothing in this component reads the prop \`${text}\`, so a parent that passes it changes nothing`,
              fix: `Use \`${text}\` in the component, or remove it here and where a parent passes it`,
            }
          : {
              what: `Nothing in this component emits \`${text}\`, so a parent that listens to it waits for ever`,
              fix: `Call \`emit('${text}')\` where it happens, or remove it here and where a parent listens`,
            };
      report(key, vibeError('VIBE8721', args));
    }
  };
};
