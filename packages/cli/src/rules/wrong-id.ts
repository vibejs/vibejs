import type { Expression, PropertyAccessExpression } from 'typescript/ast';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';

/** Not `elementId`, which `getElementById()` takes: an `id` of the page. */
const ID = /^id$|(?<!^element)Id$/;
/** Names of values that can identify a record in place of its `id`. */
const KEY = /(?:^id|Id|key|slug|uuid|code|handle|ref|value)$/i;

/**
 * VIBE8712: `todo.title` where an id is expected, although `todo` has the id. Both are strings, so
 * the types say nothing. Looks at arguments, by the name of the parameter, and at the `params` of a
 * route. Any other place can want the value on purpose, such as an object that maps names to ids.
 */
export const wrongId: Rule = ({ ts, checker, report }) => {
  const isField = (e: Expression): e is PropertyAccessExpression =>
    ts.isPropertyAccessExpression(e) && !KEY.test(e.name.text);

  function test(e: Expression, wanted: string): void {
    if (!ID.test(wanted) || !isField(e)) return;
    const owner = checker.getNonNullableType(checker.getTypeAtLocation(e.expression));
    // An element of the page has an `id` that is no id of a record.
    if (owner.getProperty('nodeType')) return;
    const own = [wanted, 'id'].find((name) => owner.getProperty(name));
    if (!own) return;
    const id = checker.getTypeOfSymbolAtLocation(owner.getProperty(own)!, e);
    // Numbers are left out: `clearTimeout(toast.timer)` takes an `id` too.
    if (![id, checker.getTypeAtLocation(e)].every((t) => checker.typeToString(t) === 'string'))
      return;
    const object = e.expression.getText();
    report(e, vibeError('VIBE8712', { expression: e.getText(), wanted, id: `${object}.${own}` }));
  }

  return (node) => {
    if (ts.isCallExpression(node) && node.arguments.some(isField)) {
      const names = checker.getResolvedSignature(node).getParameters();
      node.arguments.forEach((arg, i) => test(arg, names.at(i)?.name ?? ''));
    } else if (
      ts.isPropertyAssignment(node) &&
      ts.isPropertyAssignment(node.parent.parent) &&
      node.parent.parent.name.getText() === 'params'
    ) {
      test(node.initializer, node.name.getText());
    }
  };
};
