import type { Expression, Node } from 'typescript/ast';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { flowOf } from './flow.ts';

/**
 * VIBE8714: data of one request in a field of a service or in a variable of a module. One instance
 * answers all requests, so the next one finds the data of the last.
 */
export const requestState: Rule = (ctx) => {
  const { ts, report } = ctx;
  const flow = flowOf(ctx);

  /** The name of the class whose `this` is meant at `node`. */
  function classOf(node: Node): string | undefined {
    let at = node.parent as Node | undefined;
    while (at && !ts.isClassDeclaration(at) && !ts.isClassExpression(at)) {
      if (ts.isFunctionDeclaration(at) || ts.isFunctionExpression(at)) return undefined;
      at = at.parent;
    }
    return at?.name?.text;
  }

  function isShared(target: Expression): boolean {
    if (ts.isPropertyAccessExpression(target)) {
      if (target.expression.kind !== ts.SyntaxKind.ThisKeyword) return false;
      const name = classOf(target);
      return name !== undefined && flow.shared().has(name);
    }
    if (!ts.isIdentifier(target)) return false;
    const d = flow.declarationOf(target);
    return (
      d !== undefined &&
      ts.isVariableDeclaration(d) &&
      ts.isVariableStatement(d.parent.parent) &&
      ts.isSourceFile(d.parent.parent.parent)
    );
  }

  return (file) => {
    if (!ts.isSourceFile(file) || !flow.isServer(file)) return;
    const visit = (node: Node, isHandler: boolean) => {
      isHandler ||= flow.handlers().has(node);
      if (
        isHandler &&
        ts.isBinaryExpression(node) &&
        /^(?:=|\?\?=|\|\|=)$/.test(node.operatorToken.getText()) &&
        isShared(node.left) &&
        // `this.items = [...this.items, item]` adds to what all requests share on purpose.
        !node.right.getText().includes(node.left.getText()) &&
        flow.origin(node.right)
      ) {
        const isField = !ts.isIdentifier(node.left);
        report(
          node,
          vibeError('VIBE8714', {
            target: node.left.getText(),
            where: isField ? 'One instance of the class' : 'One variable of the module',
          }),
        );
      }
      node.forEachChild((child) => visit(child, isHandler));
    };
    visit(file, false);
  };
};
