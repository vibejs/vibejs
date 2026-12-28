import type {
  ArrowFunction,
  CallExpression,
  Declaration,
  FunctionDeclaration,
  FunctionExpression,
  Node,
} from 'typescript/ast';
import type { RuleContext } from './engine.ts';
import { template } from './template.ts';

/** Array methods that change the array itself. */
const CHANGES_LIST = /^(?:push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)$/;

/** A function with its code. */
export type FunctionNode = ArrowFunction | FunctionDeclaration | FunctionExpression;

interface Names {
  /** The uses of the variable or function `name` in its file, also in the template. */
  usesOf: (name: Node) => Node[];
  outerFunction: (node: Node) => Node | undefined;
  /** `f` of the call `f()`, `x.f()` or `new f()`, else `''`. */
  calleeOf: (node: Node | undefined) => string;
  /** `node` without `!`, `as` and parentheses around it. */
  bare: (node: Node) => Node;
  /** Whether the code at `node` writes to it: an assignment, `++` or `--`. */
  isWritten: (node: Node) => boolean;
  /** Whether the code changes something inside of the value that `node` reads. */
  isChangedInside: (node: Node) => boolean;
  /** The declaration in this file that the identifier `node` stands for. */
  declarationOf: (node: Node) => Declaration | undefined;
  /** The call that gives the variable `node` its value: `ref()` for a `const x = ref()`. */
  callOf: (node: Node) => CallExpression | undefined;
  /** The function that `node` is, or that the name `node` stands for in this file. */
  functionOf: (node: Node | undefined) => FunctionNode | undefined;
  /** The prop that `node` reads, `props.id` or a destructured `id`, as the code writes it. */
  propOf: (node: Node) => string | undefined;
  /** Calls `visit` for each node in `node`; `false` leaves out the inside of one. */
  walk: (node: Node, visit: (child: Node) => boolean | void) => void;
}

function walk(node: Node, visit: (child: Node) => boolean | void): void {
  node.forEachChild((child) => {
    if (visit(child) !== false) walk(child, visit);
  });
}

/** Questions about the names and functions of one file that several rules ask. */
export const names = ({ ts, checker }: Pick<RuleContext, 'ts' | 'checker'>): Names => {
  const { nameInTemplate } = template({ ts });

  function usesOf(name: Node): Node[] {
    return (
      checker
        .getReferencesToSymbolInFile(
          name.getSourceFile().fileName,
          checker.getSymbolAtLocation(name)!,
        )
        .map((handle) => handle.resolve()!)
        // `typeof form` is a type, the virtual code has one for each model.
        .filter((node) => node.pos !== name.pos && !ts.isTypeQueryNode(node.parent))
        .flatMap((node) => {
          const inTemplate = nameInTemplate(node);
          return inTemplate ? usesOf(inTemplate) : node;
        })
    );
  }

  const outerFunction = (node: Node) => ts.findAncestor(node.parent, ts.isFunctionLike);

  function calleeOf(node: Node | undefined): string {
    if (!node || !(ts.isCallExpression(node) || ts.isNewExpression(node))) return '';
    const { expression: e } = node;
    return ts.isPropertyAccessExpression(e) ? e.name.text : ts.isIdentifier(e) ? e.text : '';
  }

  function bare(node: Node): Node {
    return ts.isNonNullExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isParenthesizedExpression(node)
      ? bare(node.expression)
      : node;
  }

  function isWritten(node: Node): boolean {
    const p = node.parent;
    return (
      (ts.isBinaryExpression(p) &&
        p.left === node &&
        ts.isAssignmentOperator(p.operatorToken.kind)) ||
      ts.isPostfixUnaryExpression(p) ||
      (ts.isPrefixUnaryExpression(p) && /^(?:\+\+|--)/.test(p.getText()))
    );
  }

  function isChangedInside(node: Node): boolean {
    const p = node.parent;
    if (ts.isNonNullExpression(p) || ts.isParenthesizedExpression(p)) return isChangedInside(p);
    if (!ts.isPropertyAccessExpression(p) && !ts.isElementAccessExpression(p)) return false;
    if (p.expression !== node) return false;
    if (ts.isCallExpression(p.parent) && p.parent.expression === p) {
      return CHANGES_LIST.test(calleeOf(p.parent));
    }
    return isWritten(p) || isChangedInside(p);
  }

  function declarationOf(node: Node) {
    const declaration = ts.isIdentifier(node)
      ? checker.getSymbolAtLocation(node)?.valueDeclaration?.resolve()
      : undefined;
    return declaration && declaration.getSourceFile() === node.getSourceFile()
      ? declaration
      : undefined;
  }

  function callOf(node: Node): CallExpression | undefined {
    const d = declarationOf(node);
    const value = d && ts.isVariableDeclaration(d) && d.initializer && bare(d.initializer);
    return value && ts.isCallExpression(value) ? value : undefined;
  }

  function functionOf(node: Node | undefined): FunctionNode | undefined {
    if (!node) return undefined;
    if (ts.isArrowFunction(node) || ts.isFunctionExpression(node)) return node;
    const d = declarationOf(node);
    if (d && ts.isFunctionDeclaration(d)) return d;
    return d && ts.isVariableDeclaration(d) && d.initializer !== node
      ? functionOf(d.initializer)
      : undefined;
  }

  function propOf(node: Node): string | undefined {
    if (ts.isPropertyAccessExpression(node)) {
      return calleeOf(callOf(node.expression)) === 'defineProps' ? node.getText() : undefined;
    }
    const p = node.parent;
    if (ts.isPropertyAccessExpression(p) && p.name === node) return undefined;
    const d = declarationOf(node);
    const from = d && ts.isBindingElement(d) ? d.parent.parent : undefined;
    return from && ts.isVariableDeclaration(from) && calleeOf(from.initializer) === 'defineProps'
      ? node.getText()
      : undefined;
  }

  return {
    usesOf,
    outerFunction,
    calleeOf,
    bare,
    isWritten,
    isChangedInside,
    declarationOf,
    callOf,
    functionOf,
    propOf,
    walk,
  };
};
