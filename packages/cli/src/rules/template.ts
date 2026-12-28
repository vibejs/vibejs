import type { Expression, Identifier, Node, PropertyAccessExpression } from 'typescript/ast';
import type { RuleContext } from './engine.ts';

interface Template {
  /** Whether `node` is `__vibe.text(value);` or `(value);`, which is how the virtual code of a template shows a value. */
  isShown: (node: Node) => boolean;
  /** Whether `node` is in the virtual code of a template: a block after the script. */
  isInTemplate: (node: Node) => boolean;
  /** The variable that the template reads for `node`, the name of a value in the script. */
  nameInTemplate: (node: Node) => Identifier | undefined;
  /** The opposite: the name in the script of `node`, which declares a variable of the template. */
  nameInScript: (node: Node) => Node | undefined;
  /** Each `__vibe_w.name` in the file of `node`, which is how a template writes to its variable. */
  writesInTemplate: (node: Node) => PropertyAccessExpression[];
}

/** The `value` of `__vibe.piece(value)`, which is how the virtual code of a template writes `${value}`. */
export const written = ({ ts }: Pick<RuleContext, 'ts'>, e: Expression): Expression =>
  ts.isCallExpression(e) && e.expression.getText() === '__vibe.piece' ? e.arguments[0] : e;

/** Reads the virtual code that `@usevibejs/language-tools` generates for a template. */
export const template = ({ ts }: Pick<RuleContext, 'ts'>): Template => ({
  isShown: (node) =>
    ts.isExpressionStatement(node) &&
    (ts.isParenthesizedExpression(node.expression) ||
      (ts.isCallExpression(node.expression) &&
        node.expression.expression.getText() === '__vibe.text')) &&
    node.getSourceFile().spanMap !== undefined,

  isInTemplate: (node) =>
    node.getSourceFile().spanMap !== undefined &&
    ts.isBlock(ts.findAncestor(node, (n) => ts.isSourceFile(n.parent))!),

  // `const __vibe_setup = { a }; { const { a } = __vibe.unrefs(__vibe_setup); … }`
  nameInTemplate(node) {
    if (!ts.isShorthandPropertyAssignment(node.parent)) return undefined;
    const setup = node.parent.parent.parent;
    if (!ts.isVariableDeclaration(setup) || setup.name.getText() !== '__vibe_setup') {
      return undefined;
    }
    const { statements } = node.getSourceFile();
    const block = statements[statements.findIndex((s) => s === setup.parent.parent) + 1];
    let name: Identifier | undefined;
    const visit = (child: Node): boolean | undefined => {
      if (ts.isIdentifier(child) && ts.isBindingElement(child.parent)) {
        if (child.text === node.getText()) name = child;
      }
      return name ? true : child.forEachChild(visit);
    };
    visit(block);
    return name;
  },

  nameInScript(node) {
    if (!ts.isBindingElement(node)) return undefined;
    const from = node.parent.parent;
    if (
      !ts.isVariableDeclaration(from) ||
      from.initializer?.getText() !== '__vibe.unrefs(__vibe_setup)'
    ) {
      return undefined;
    }
    const block = from.parent.parent.parent;
    const { statements } = node.getSourceFile();
    let name: Identifier | undefined;
    const visit = (child: Node): boolean | undefined => {
      if (ts.isIdentifier(child) && ts.isShorthandPropertyAssignment(child.parent)) {
        if (child.text === node.getText()) name = child;
      }
      return name ? true : child.forEachChild(visit);
    };
    visit(statements[statements.findIndex((s) => s === block) - 1]);
    return name;
  },

  writesInTemplate(node) {
    const file = node.getSourceFile();
    const text = `__vibe_w.${node.getText()}`;
    const found: PropertyAccessExpression[] = [];
    const visit = (child: Node): void => {
      if (ts.isPropertyAccessExpression(child) && child.getText() === text) found.push(child);
      else child.forEachChild(visit);
    };
    if (file.text.includes(text)) visit(file);
    return found;
  },
});
