import {
  ElementTypes,
  NodeTypes,
  type ElementNode,
  type TemplateChildNode,
} from '../template/ast.ts';
import { isValidHTMLNesting } from './nesting.ts';

const names = (list: string) => new Set(list.split(' '));

/** Elements whose content the HTML parser reads apart from the elements around them. */
const SCOPES = names('applet caption marquee object select table td th');
/** The start tags that end an open `<p>`. */
const BLOCKS = names(
  'address article aside blockquote center dd details dialog dir div dl dt fieldset figcaption ' +
    'figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li listing main menu nav ol p plaintext ' +
    'pre search section summary table ul xmp',
);
const TABLE = names('table thead tbody tfoot tr');
const TABLE_PARTS = names('caption colgroup col thead tbody tfoot tr td th');

/** The open element because of which the HTML parser puts `el` elsewhere. */
function conflict({ tag, children }: ElementNode, open: readonly string[]): string | undefined {
  const parent = open.at(-1);
  if (parent === undefined) return undefined;
  // The server render writes the `<tbody>` that the parser wants around such a row.
  if (tag === 'tr' && parent === 'table') return undefined;
  // The parser takes a hidden input and an empty form in a table.
  const taken = tag === 'input' || (tag === 'form' && !children.length);
  const part = TABLE_PARTS.has(tag) || parent === 'colgroup' || (TABLE.has(parent) && !taken);
  if (part && !isValidHTMLNesting(parent, tag)) return parent;
  if (tag === 'form') return open.find((name) => name === 'form') ?? inScope('p');
  if (tag === 'a' || tag === 'button') return inScope(tag);
  return BLOCKS.has(tag) ? inScope('p') : undefined;

  function inScope(name: string): string | undefined {
    const scope = open.slice(open.findLastIndex((o) => SCOPES.has(o)) + 1);
    // A button is a scope for a `<p>` only.
    const own = name === 'p' ? scope.slice(scope.lastIndexOf('button') + 1) : scope;
    return own.find((o) => o === name);
  }
}

/**
 * Calls `report` for each element that the HTML parser takes out of its parent. Only elements that
 * the template itself puts into each other count: what a component renders is not known here.
 */
export function checkPlacement(
  nodes: readonly TemplateChildNode[],
  report: (el: ElementNode, parent: string) => void,
  open: readonly string[] = [],
): void {
  for (const el of nodes) {
    if (el.type !== NodeTypes.ELEMENT) continue;
    let inside = open;
    if (el.tagType === ElementTypes.COMPONENT || el.ns !== 0) inside = [];
    else if (el.tagType === ElementTypes.ELEMENT && el.tag !== 'template') {
      const parent = conflict(el, open);
      if (parent) report(el, parent);
      inside = [...open, el.tag];
    }
    checkPlacement(el.children, report, inside);
  }
}
