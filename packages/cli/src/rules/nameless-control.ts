import type { ElementNode, SourceLocation, TemplateChildNode } from '@usevibejs/compiler';
import { vibeError } from '../errors.gen.ts';
import {
  AUTOCOMPLETE,
  CLICKABLE,
  CONTENT_ROLES,
  ID_REFERENCES,
  INPUT_TYPES,
  ROLE_NEEDS,
  ROLES,
} from './aria.ts';
import type { Finding, Rule } from './engine.ts';
import {
  attribute,
  bound,
  directive,
  elements,
  has,
  isComponent,
  isElement,
  isNative,
  isOpen,
  listener,
  value,
} from './markup.ts';

type Report = (loc: SourceLocation, problem: string, fix: string) => void;

const error = (problem: string, fix: string) => vibeError('VIBE8724', { problem, fix });

const isFieldType = (type: string | undefined): boolean =>
  !['hidden', 'submit', 'reset', 'button', 'image'].includes(type ?? '');

/** Whether an attribute or a directive gives `el` a name or a text. */
const isNamed = (el: ElementNode): boolean =>
  ['title', 'aria-label', 'aria-labelledby'].some((name) => has(el, name)) ||
  directive(el, 'text') !== undefined ||
  directive(el, 'html') !== undefined;

/** Whether what is in `el` may have a text; a component and a slot may. */
const hasText = (nodes: TemplateChildNode[]): boolean =>
  nodes.some((node) => {
    if (node.type === 5) return true;
    if (!isElement(node)) return node.type === 2 && node.content.trim() !== '';
    if (!isNative(node)) return node.tagType !== 3 || hasText(node.children);
    if (value(node, 'aria-hidden') === 'true') return false;
    if (isNamed(node) || isOpen(node) || node.tag.includes('-')) return true;
    if (node.tag === 'img') return bound(node, 'alt') !== undefined || !!value(node, 'alt');
    return hasText(node.children);
  });

const takesFocus = (el: ElementNode): boolean =>
  isNative(el, 'button', 'select', 'textarea') ||
  (isNative(el, 'input') && value(el, 'type') !== 'hidden') ||
  (isNative(el, 'a') && has(el, 'href')) ||
  has(el, 'tabindex');

/** What a control needs to be found, named and used without a mouse. */
function control(
  el: ElementNode,
  ancestors: ElementNode[],
  opening: SourceLocation,
  report: Report,
) {
  const { tag } = el;
  const type = value(el, 'type');
  const role = value(el, 'role');
  const click = listener(el, 'click');
  const isHidden = value(el, 'aria-hidden') === 'true';

  if (
    tag === 'img' &&
    !has(el, 'alt') &&
    role !== 'presentation' &&
    role !== 'none' &&
    !has(el, 'aria-hidden')
  ) {
    report(
      opening,
      'This image has no `alt`, so a screen reader reads its address',
      'Say what it shows: `alt="…"`, or `alt=""` when it only decorates',
    );
  }
  if (
    isNative(el, 'a', 'button', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6') &&
    !isNamed(el) &&
    !isHidden &&
    !hasText(el.children)
  ) {
    if (tag !== 'a' || has(el, 'href')) {
      report(
        opening,
        `This \`<${tag}>\` has no text, so a screen reader cannot say what it is`,
        /^h\d/.test(tag)
          ? 'Write the text of the heading'
          : 'Add a text, or `aria-label="…"` when it shows only an icon',
      );
    }
  }
  if (tag === 'a' && !has(el, 'href') && click) {
    report(
      opening,
      'A link without `href` cannot be reached with the keyboard',
      'Write `<button type="button">`, or give the link its address',
    );
  }
  if (
    click &&
    !CLICKABLE.has(tag) &&
    !tag.includes('-') &&
    !has(el, 'role') &&
    !has(el, 'tabindex') &&
    !has(el, 'aria-hidden') &&
    !listener(el, 'keydown', 'keyup', 'keypress') &&
    !click.modifiers.some((m) => m.content === 'self') &&
    click.exp &&
    // An empty element is a backdrop, and one with controls or HTML in it takes their clicks.
    hasText(el.children) &&
    ![...elements(el.children)].some(
      ([inner]) => takesFocus(inner) || !isNative(inner) || directive(inner, 'html'),
    )
  ) {
    report(
      opening,
      `A \`<${tag}>\` takes no key, so only a mouse can start this`,
      'Write `<button type="button">`',
    );
  }
  if (isNative(el, 'input', 'select', 'textarea') && isFieldType(type)) {
    const isInLabel = ancestors.some((e) => e.tag === 'label' || isComponent(e));
    if (!isNamed(el) && !has(el, 'id') && !has(el, 'aria-hidden') && !isInLabel) {
      report(
        opening,
        'This field has no label, so a screen reader cannot say what to enter',
        'Put it in a `<label>` with a text, or add `aria-label="…"`. A `placeholder` is no label',
      );
    }
  }
  if (tag === 'label' && !has(el, 'for')) {
    const FIELDS = ['input', 'select', 'textarea', 'button', 'meter', 'output', 'progress'];
    const all = [...elements(el.children)].map(([inner]) => inner);
    if (!all.some((e) => !isNative(e) || FIELDS.includes(e.tag) || e.tag.includes('-'))) {
      report(
        opening,
        'This label belongs to no field, so a click on it does nothing',
        'Put the field into the label, or write the id of the field in `for`',
      );
    }
  }
  if (
    isHidden &&
    takesFocus(el) &&
    value(el, 'tabindex') !== '-1' &&
    !has(el, 'inert') &&
    !has(el, 'disabled')
  ) {
    report(
      attribute(el, 'aria-hidden')!.loc,
      'The keyboard reaches this element, but a screen reader says nothing about it',
      'Remove `aria-hidden`, or add `tabindex="-1"`',
    );
  }
  if (
    has(el, 'aria-activedescendant') &&
    !isNative(el, 'input', 'textarea', 'select', 'button', 'a') &&
    !has(el, 'tabindex')
  ) {
    report(
      opening,
      '`aria-activedescendant` works only on an element that has the focus',
      'Add `tabindex="0"`',
    );
  }
  for (const [mouse, keys] of [
    ['mouseover', ['focus', 'focusin']],
    ['mouseout', ['blur', 'focusout']],
  ] as const) {
    const over = listener(el, mouse);
    if (over && !listener(el, ...keys)) {
      report(
        over.loc,
        `\`@${mouse}\` runs only for a mouse`,
        `Add the same handler as \`@${keys[0]}\``,
      );
    }
  }
  if (tag === 'iframe' && !has(el, 'title')) {
    report(
      opening,
      'This frame has no title, so a screen reader cannot say what is in it',
      'Add `title="…"`',
    );
  }
  if (isNative(el, 'video', 'audio') && !has(el, 'muted') && has(el, 'src')) {
    const isPlain = el.children.every(
      (c) => !isElement(c) || (isNative(c) && !directive(c, 'for')),
    );
    if (isPlain && tag === 'video' && !el.children.some((c) => isElement(c) && c.tag === 'track')) {
      report(
        opening,
        'This film has no captions, so somebody who cannot hear it misses the words',
        'Add `<track kind="captions" src="…" />`, or `muted` when it has no sound',
      );
    }
    if (value(el, 'autoplay') !== undefined) {
      report(
        attribute(el, 'autoplay')!.loc,
        'This starts with its sound, which covers the voice of a screen reader; most browsers refuse it',
        'Add `muted`, or let the user start it with `controls`',
      );
    }
  }
}

/** Values that the standards list, and places where an attribute or an element belongs. */
function words(el: ElementNode, ancestors: ElementNode[], opening: SourceLocation, report: Report) {
  const { tag } = el;
  const role = value(el, 'role');
  const unknown = role?.split(/\s+/).find((r) => r && !ROLES.has(r));
  if (unknown) {
    report(
      attribute(el, 'role')!.loc,
      `\`${unknown}\` is no role, so the browser ignores it`,
      'Write a role of WAI-ARIA, such as `alert`, `status` or `dialog`',
    );
  }
  const isNativeControl =
    tag === 'input' && /^(?:checkbox|radio|range)$/.test(value(el, 'type') ?? '');
  const missing = (ROLE_NEEDS[role ?? ''] ?? []).filter((name) => !has(el, name));
  if (missing.length > 0 && !isNativeControl && !/^h[1-6]$/.test(tag)) {
    report(
      attribute(el, 'role')!.loc,
      `The role \`${role}\` needs \`${missing.join('` and `')}\`, or a screen reader cannot say its state`,
      `Add \`:${missing[0]}="…"\``,
    );
  }
  if (
    role &&
    CONTENT_ROLES.has(role) &&
    isNative(el, 'button', 'a', 'input', 'select', 'textarea') &&
    (tag !== 'a' || has(el, 'href'))
  ) {
    report(
      attribute(el, 'role')!.loc,
      `The role \`${role}\` hides that this \`<${tag}>\` can be used`,
      'Remove the role, or put the element into one that has it',
    );
  }
  if (isNative(el, 'input', 'select', 'textarea', 'form')) {
    const wrong = value(el, 'autocomplete')
      ?.split(/\s+/)
      .find((w) => w && !AUTOCOMPLETE.has(w.toLowerCase()) && !/^section-/i.test(w));
    if (wrong) {
      report(
        attribute(el, 'autocomplete')!.loc,
        `\`${wrong}\` is no value of \`autocomplete\`, so the browser fills in nothing`,
        'Write a value of the HTML standard, such as `email`, `username` or `new-password`',
      );
    }
  }
  const type = tag === 'input' ? value(el, 'type') : undefined;
  if (type && !INPUT_TYPES.has(type.toLowerCase())) {
    report(
      attribute(el, 'type')!.loc,
      `\`${type}\` is no type of an input, so the browser shows a text field`,
      `Write one of ${[...INPUT_TYPES].map((t) => `\`${t}\``).join(', ')}`,
    );
  }
  const tabindex = value(el, 'tabindex') ?? bound(el, 'tabindex')?.exp?.content;
  if (Number(tabindex) > 0) {
    report(
      (attribute(el, 'tabindex') ?? bound(el, 'tabindex')!).loc,
      'With a `tabindex` above 0 the keyboard goes to this element before all others of the page',
      'Write `tabindex="0"`, and put the elements in the order in which they are used',
    );
  }
  if (has(el, 'accesskey')) {
    report(
      (attribute(el, 'accesskey') ?? bound(el, 'accesskey')!).loc,
      '`accesskey` takes a key that a browser or a screen reader uses itself',
      'Remove it',
    );
  }
  if (tag !== 'th' && has(el, 'scope')) {
    report(
      (attribute(el, 'scope') ?? bound(el, 'scope')!).loc,
      `\`scope\` works only on a \`<th>\`, not on a \`<${tag}>\``,
      'Write `<th>` for the header of a row or a column',
    );
  }
  if (tag === 'figcaption') {
    const parent = ancestors.findLast((e) => e.tagType !== 3);
    const all = parent?.children.filter(isElement) ?? [];
    if (
      parent &&
      isNative(parent) &&
      (parent.tag !== 'figure' || ![all[0], all.at(-1)].includes(el)) &&
      !ancestors.at(-1)!.tag.includes('template')
    ) {
      report(
        opening,
        'A `<figcaption>` names its figure only as the first or the last element directly in it',
        'Move it to the start or the end of the `<figure>`',
      );
    }
  }
}

/** Reports a control that a keyboard or a screen reader cannot use. */
export const namelessControl: Rule = ({ ts, template, sources, reportAt }) => {
  const isElsewhere = (id: string) =>
    sources
      .names()
      .some((name) =>
        [`id="${id}"`, `id='${id}'`, `id: '${id}'`].some((text) =>
          sources.read(name).includes(text),
        ),
      );
  const report: Report = (loc, problem, fix) => reportAt(loc, error(problem, fix));

  return (file) => {
    if (!ts.isSourceFile(file)) return;
    const all = [...elements(template(file)?.children ?? [])];
    const ids = new Set(all.map(([el]) => value(el, 'id')));
    // An id that the template computes may be any of those that others name.
    const isKnown = all.some(([el]) => bound(el, 'id') !== undefined || isOpen(el));
    for (const [el, ancestors] of all) {
      if (!isNative(el) || el.ns !== 0) continue;
      const end = { ...el.loc.start, offset: el.loc.start.offset + el.tag.length + 1 };
      const opening = { ...el.loc, end };
      words(el, ancestors, opening, report);
      if (!isOpen(el)) control(el, ancestors, opening, report);
      if (isKnown) continue;
      for (const name of ID_REFERENCES) {
        const missing = value(el, name)
          ?.split(/\s+/)
          // The element may be in another component of the same page.
          .find((id) => id && !ids.has(id) && !isElsewhere(id));
        if (missing) {
          report(
            attribute(el, name)!.loc,
            `\`${name}\` names the id \`${missing}\`, and no element has it`,
            'Write the id of the element, or make one for both with `useId()`',
          );
        }
      }
    }
  };
};

/** The finding of an `index.html` whose `<html>` does not say its language. */
export function pageLanguage(html: string): Finding[] {
  const tag = /<html\b[^>]*>/i.exec(html);
  if (!tag || /\slang\s*=\s*["']?\w/i.test(tag[0])) return [];
  const problem =
    'The page does not say its language, so a screen reader may read it with the wrong voice';
  return [
    { start: tag.index, end: tag.index + 5, error: error(problem, 'Write `<html lang="en">`') },
  ];
}
