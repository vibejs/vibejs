import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CallExpression, Node } from 'typescript/ast';
import { rel } from '../check/parse.ts';
import { ROUTES, uiRoutes } from '../commands/routes.ts';
import type { RuleContext } from './engine.ts';
import { names } from './names.ts';

interface PageParams {
  /** Whether the param, or without a name all params, of `call`, a `useRoute()`, stay. */
  hasPage: (call: CallExpression, param?: string) => boolean;
  /** Whether `node` is `route.params`, alone or in `route.params.id`, and stays. */
  isFixed: (node: Node) => boolean;
  /** Whether the file of `node` is the component of a route. */
  isPage: (node: Node) => boolean;
}

/**
 * Params that keep their value as long as the component is on the screen: each path has a page of
 * its own, unless its route says `reuse`. It holds in the component of the route, and with
 * `useRoute('todo')` in one below it.
 */
export function pageParams(ctx: RuleContext): PageParams {
  const { ts, root } = ctx;
  const file = join(root, ROUTES);
  const all = existsSync(file) ? uiRoutes(readFileSync(file, 'utf8')) : [];
  const routes = all instanceof Error ? [] : all;
  const { callOf } = names(ctx);

  const routesOf = (node: Node) => {
    const path = rel(root, node.getSourceFile().fileName);
    return routes.filter((r) => r.component === path);
  };

  function hasPage(call: CallExpression, param = '\\w+'): boolean {
    const name = call.arguments.at(0);
    const own = routesOf(call);
    const shown = own.length
      ? own
      : routes.filter((r) => name && ts.isStringLiteral(name) && r.name === name.text);
    const segment = new RegExp(`/:${param}\\b`);
    return shown.length > 0 && shown.every((r) => !r.reuse && segment.test(r.path));
  }

  return {
    hasPage,
    isPage: (node) => routesOf(node).length > 0,
    isFixed(node) {
      if (!ts.isPropertyAccessExpression(node) || node.name.text !== 'params') return false;
      const call = callOf(node.expression);
      const p = node.parent;
      const param = ts.isPropertyAccessExpression(p) ? p.name.text : undefined;
      return call?.expression.getText() === 'useRoute' && hasPage(call, param);
    },
  };
}
