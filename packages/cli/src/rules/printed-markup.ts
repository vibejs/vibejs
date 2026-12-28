import type { ElementNode, SourceLocation, TemplateChildNode } from '@usevibejs/compiler';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import { directive, isElement } from './markup.ts';

/** `{{ a }}` or `${a}` in an attribute that is not bound. */
const PRINTED = /\{\{.+?\}\}|\$\{[^}]+\}/;
/** `{a}`, `{a.b}` or `{a()}` in a text, as in JSX and Svelte. */
const SINGLE = /(?<![{$\w])\{\s*([a-z_$][\w$]*)(?:\??\.[\w$]+|\([^(){}]*\))*\s*\}(?!\})/i;
const COMMENT = /^[ \t]*(?:\/\/ .*|\/\*.*\*\/)/m;
/** Characters that change the order in which an editor shows the code around them. */
const DIRECTION = /[\u202A-\u202E\u2066-\u2069]/g;
/** Elements that show code. */
const CODE = new Set(['pre', 'code', 'kbd', 'samp']);

/** The part of `loc` that starts at the character `index` of its text. */
const part = (loc: SourceLocation, index: number, length: number): SourceLocation => {
  const start = loc.start.offset + index;
  const at = (offset: number) => ({ ...loc.start, offset });
  return { ...loc, start: at(start), end: at(start + length) };
};

/** Reports code that the page shows as text. */
export const printedMarkup: Rule = ({ ts, template, reportAt }) => {
  const report = (loc: SourceLocation, shown: string, fix: string) => {
    const problem = `The page shows ${shown}`;
    reportAt(loc, vibeError('VIBE8722', { problem, fix }));
  };

  function attributes(el: ElementNode) {
    for (const prop of el.props) {
      if (prop.type !== 6 || !prop.value) continue;
      const { name } = prop;
      const { content } = prop.value;
      const object = /^(?:class|style)$/.test(name) && /^\s*\{.*\}\s*$/s.test(content);
      const printed = PRINTED.exec(content);
      if (object) report(prop.loc, `\`${content.trim()}\``, `Bind it: \`:${name}="…"\``);
      else if (printed) {
        const code = content.replace(/\{\{\s*(.+?)\s*\}\}/g, '${$1}');
        report(prop.loc, `\`${printed[0]}\``, `Bind the value: \`:${name}="\`${code}\`"\``);
      }
    }
  }

  return (file) => {
    if (!ts.isSourceFile(file)) return;
    const source = file.originalText;

    function visit(nodes: TemplateChildNode[]) {
      for (const [i, node] of nodes.entries()) {
        if (isElement(node)) {
          if (directive(node, 'pre')) continue;
          attributes(node);
          if (!CODE.has(node.tag)) visit(node.children);
        } else if (node.type === 2) {
          const text = node.loc.source;
          const single = SINGLE.exec(text);
          // The name is one of the component when the file has it in another place too.
          if (
            single &&
            source.split(new RegExp(`(?<![\\w$])${single[1].replaceAll('$', '\\$')}(?![\\w$])`))
              .length > 2
          ) {
            const [code] = single;
            const fix = `Write two braces: \`{${code}}\``;
            report(part(node.loc, single.index, code.length), `\`${code}\``, fix);
          }
          const comment = COMMENT.exec(text);
          if (comment) {
            const at = comment.index + comment[0].search(/\S/);
            const shown = `the comment \`${comment[0].trim()}\``;
            const length = comment[0].trim().length;
            report(part(node.loc, at, length), shown, 'Write `<!-- … -->` in a template');
          }
          if (text.startsWith('}') && nodes[i - 1]?.type === 5) {
            report(part(node.loc, 0, 1), 'a brace after the value', 'Remove the third brace');
          }
        }
      }
    }

    const root = template(file);
    if (root) visit(root.children);
    for (const { 0: char, index } of source.matchAll(DIRECTION)) {
      const code = `U+${char.codePointAt(0)!.toString(16).toUpperCase()}`;
      const start = { offset: index, line: 0, column: 0 };
      const problem = `The invisible character ${code} shows the text after it in another order than the program reads it`;
      const fix = 'Remove it, or write it as an escape such as `\\u2066`';
      const loc = { start, end: { ...start, offset: index + 1 }, source: char };
      reportAt(loc, vibeError('VIBE8722', { problem, fix }));
    }
  };
};
