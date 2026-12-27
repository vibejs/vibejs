import type { Expression, Node } from 'typescript/ast';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';

/** What is not markup of the template. */
const OTHER = /<(script|style)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/g;
const TAG = /<(\/?[A-Za-z][\w.-]*)((?:"[^"]*"|'[^']*'|[^"'>])*)>/g;
const ATTRIBUTE = /([^\s"'=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g;

type Attributes = Map<string, string>;

/** The start tag around `offset`, and the attributes of the form that it is in or opens. */
function tagAt(text: string, offset: number): { tag: Attributes; form?: Attributes } {
  const markup = text.replace(OTHER, (other) => ' '.repeat(other.length));
  let tag: Attributes = new Map();
  let form: Attributes | undefined;
  for (const { 1: name, 2: source, index } of markup.matchAll(TAG)) {
    if (index > offset) break;
    tag = new Map(
      [...source.matchAll(ATTRIBUTE)].map(([, key, double, single, bare]) => [
        key,
        double || single || bare || '',
      ]),
    );
    if (name === 'form') form = tag;
    if (name === '/form') form = undefined;
  }
  return { tag, form };
}

const has = (tag: Attributes, name: RegExp) => [...tag.keys()].some((key) => name.test(key));

/** Whether the browser sends the form without loading the page again, or does so on purpose. */
const isSent = (form: Attributes) =>
  has(form, /^(?::|v-bind:)?action$|^v-bind$|^(?::|v-bind:)method$/) ||
  form.get('method')?.toLowerCase() === 'dialog';

const SUBMIT = /^(?:@|v-on:)submit\b|^(?::|v-bind:)onSubmit$|^v-on$|^(?:@|v-on:)\[/;

/**
 * VIBE8707: without `.prevent`, submitting a form loads the page again. Reports a submit handler
 * that does not take the event, and a click handler on a submit button of a form without one.
 */
export const formSubmit: Rule = ({ ts, checker, report }) => {
  /** Whether the handler `e` takes the event, so it can prevent the submit, or may do so. */
  function takesEvent(e: Expression): boolean {
    const signatures = checker.getNonNullableType(checker.getTypeAtLocation(e)).getCallSignatures();
    return signatures.length === 0 || signatures.some((s) => s.parameters.length > 0);
  }

  return (node: Node) => {
    if (!ts.isPropertyAssignment(node) || !ts.isCallExpression(node.parent.parent)) return;
    const { spanMap, originalText } = node.getSourceFile();
    const element = /^__vibe\.el\(__vibe\.tags\.(form|button)\)$/.exec(
      node.parent.parent.expression.getText(),
    )?.[1];
    const event = { form: 'submit', button: 'click' }[element ?? ''];
    if (
      !spanMap ||
      !event ||
      node.name.getText() !== (element === 'form' ? 'onSubmit' : 'onClick')
    ) {
      return;
    }
    const { position } = spanMap.virtualToOriginalPosition(node.name.getStart());
    const { tag, form } = tagAt(originalText, position);
    if (!form || isSent(form) || has(tag, /\.prevent\b/)) return;
    // Another listener on the form can prevent the submit.
    if (element === 'form' && [...tag.keys()].filter((key) => SUBMIT.test(key)).length > 1) return;
    if (element === 'button') {
      const submits =
        (tag.get('type') ?? 'submit') === 'submit' &&
        !has(tag, /^(?::|v-bind:)type$|^v-bind$|^:?form$/);
      if (!submits || has(form, SUBMIT)) return;
    }
    if (!takesEvent(node.initializer)) report(node.name, vibeError('VIBE8707', { event }));
  };
};
