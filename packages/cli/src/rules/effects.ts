import type { Node } from 'typescript/ast';
import type { RuleContext } from './engine.ts';

interface Effects {
  each: (node: Node, cb: (node: Node) => void) => void;
  hasEffect: (node: Node) => boolean;
}

/** Tells code that changes something from code that only computes a value. */
export const effects = ({ ts }: Pick<RuleContext, 'ts'>): Effects => {
  /** Calls `cb` for each node under `node` that the same function runs. */
  function each(node: Node, cb: (node: Node) => void) {
    cb(node);
    node.forEachChild((child) => {
      if (!ts.isFunctionLike(child)) each(child, cb);
    });
  }

  const isEffect = (n: Node): boolean =>
    ts.isCallExpression(n) ||
    ts.isNewExpression(n) ||
    ts.isAwaitExpression(n) ||
    ts.isDeleteExpression(n) ||
    ts.isTaggedTemplateExpression(n) ||
    ts.isPostfixUnaryExpression(n) ||
    (ts.isPrefixUnaryExpression(n) && /^(?:\+\+|--)/.test(n.getText())) ||
    (ts.isBinaryExpression(n) && /^(?:[^=!<>]*|<<|>>>?)=$/.test(n.operatorToken.getText())) ||
    (ts.isStatement(n) && !ts.isExpressionStatement(n) && !ts.isBlock(n));

  function hasEffect(node: Node): boolean {
    let effect = false;
    if (ts.isFunctionLike(node)) return effect;
    each(node, (n) => {
      if (isEffect(n)) effect = true;
    });
    return effect;
  }

  return { each, hasEffect };
};
