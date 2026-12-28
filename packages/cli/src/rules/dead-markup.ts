import type { ElementNode, SourceLocation, TemplateChildNode } from '@usevibejs/compiler';
import type { SourceFile } from 'typescript/ast';
import { vibeError } from '../errors.gen.ts';
import type { Rule } from './engine.ts';
import {
  bound,
  directive,
  elements,
  has,
  isComponent,
  isNative,
  isOpen,
  listener,
  value,
} from './markup.ts';

/** Attributes that are on when they are there, whatever their value is. */
const SWITCHES =
  'allowfullscreen async autofocus autoplay checked controls default defer disabled formnovalidate inert loop multiple muted nomodule novalidate open playsinline readonly required reversed selected'.split(
    ' ',
  );
const NEW_EACH_TIME =
  /\b(?:Math\.random|(?:crypto\.)?randomUUID|(?:nano|uu)id|Date\.now|performance\.now|Symbol)\s*\(/;
/** Inputs that hold no value of the user. */
const NO_FIELD = new Set('hidden submit button reset image file checkbox radio'.split(' '));
/** `SymbolFlags.Interface` */
const INTERFACE = 64;
/** Every pair that sets the ends of a range. */
const RANGES = [
  ['min', 'max'],
  ['minlength', 'maxlength'],
] as const;

/** The values of the options of `select`, or undefined when the template computes one. */
function options(select: ElementNode): string[] | undefined {
  const values: string[] = [];
  for (const [el] of elements(select.children)) {
    if (isNative(el, 'optgroup') && !directive(el, 'for')) continue;
    if (
      !isNative(el, 'option') ||
      directive(el, 'for') ||
      has(el, 'value') !== (value(el, 'value') !== undefined)
    ) {
      return undefined;
    }
    const texts = el.children.map((c) => (c.type === 2 ? c.content : undefined));
    if (isOpen(el) || (!has(el, 'value') && texts.includes(undefined))) return undefined;
    values.push(value(el, 'value') ?? texts.join('').trim());
  }
  return values;
}

/** Whether a listener of `el` runs when the user changes a field in it. */
const listensToInput = (el: ElementNode): boolean =>
  el.props.some(
    (p) =>
      p.type === 7 &&
      p.name === 'on' &&
      (!p.arg?.isStatic ||
        /^(?:input|change|click|key|beforeinput|blur|focusout|update)/.test(p.arg.content)),
  );

/** Reports a handler, a key or an attribute of a template that cannot do what it is for. */
export const deadMarkup: Rule = ({ ts, checker, sources, files, template, reportAt }) => {
  const fileOf = new Map<string, SourceFile | undefined>();
  let quoted: string | undefined;

  const report = (loc: SourceLocation, problem: string, fix: string) =>
    reportAt(loc, vibeError('VIBE8723', { problem, fix }));

  /** The component that the script of `file` imports as `name`. */
  function imported(file: SourceFile, name: string): SourceFile | undefined {
    const found = file.statements.find(
      (s) => ts.isImportDeclaration(s) && s.importClause?.name?.text === name,
    );
    if (!found || !ts.isImportDeclaration(found)) return undefined;
    const target = checker.getSymbolAtLocation(found.moduleSpecifier)?.valueDeclaration?.resolve();
    const at = target?.getSourceFile().fileName;
    if (!at) return undefined;
    if (!fileOf.has(at))
      fileOf.set(
        at,
        files().find((f) => f.fileName === at),
      );
    return fileOf.get(at);
  }

  /** The first static id that `file` or a component in it renders. */
  function idIn(file: SourceFile, seen: Set<SourceFile>): string | undefined {
    if (seen.has(file)) return undefined;
    seen.add(file);
    for (const [el] of elements(template(file)?.children ?? [])) {
      const id = isNative(el) && el.ns === 0 ? value(el, 'id') : undefined;
      const part = id || !isComponent(el) ? undefined : imported(file, el.tag);
      const found = id || (part && idIn(part, seen));
      if (found) return found;
    }
    return undefined;
  }

  /** Whether `tag` is an element that the project or a package it uses defines. */
  function isDefined(tag: string, file: SourceFile): boolean {
    quoted ??= sources
      .names()
      .map((name) => sources.read(name))
      .join('\n');
    if (quoted.includes(`'${tag}'`) || quoted.includes(`"${tag}"`)) return true;
    // oxlint-disable-next-line typescript/no-unsafe-enum-assignment -- the enum is in a module that only the project has
    const map = checker.resolveName('HTMLElementTagNameMap', INTERFACE, file);
    const type = map && checker.getDeclaredTypeOfSymbol(map);
    return type?.getProperty(tag) !== undefined;
  }

  /** The text that `const name = ref('text')` in the script of `file` starts with. */
  function start(file: SourceFile, name: string): string | undefined {
    for (const s of file.statements) {
      if (!ts.isVariableStatement(s)) continue;
      for (const { name: id, initializer } of s.declarationList.declarations) {
        if (id.getText() !== name || !initializer || !ts.isCallExpression(initializer)) continue;
        const first = initializer.arguments.at(0);
        if (initializer.expression.getText() === 'ref' && first && ts.isStringLiteral(first)) {
          return first.text;
        }
      }
    }
    return undefined;
  }

  function check(el: ElementNode, ancestors: ElementNode[], file: SourceFile) {
    const { tag, loc } = el;
    const opening = { ...loc, end: { ...loc.start, offset: loc.start.offset + tag.length + 1 } };

    const key = bound(el, 'key');
    if (NEW_EACH_TIME.test(key?.exp?.content ?? '')) {
      report(
        key!.loc,
        'This key is new each time the page updates, so the element is created again and loses its input and focus',
        'Use a value that stays with the item, as in `:key="todo.id"`',
      );
    }

    const row = [...ancestors, el].some((e) => directive(e, 'for'));
    if (row) {
      const part = isComponent(el) ? imported(file, el.tag) : undefined;
      const id = part ? idIn(part, new Set()) : isNative(el) && el.ns === 0 && value(el, 'id');
      if (id) {
        report(
          part ? opening : el.props.find((p) => p.type === 6 && p.name === 'id')!.loc,
          `Every row has an element with the id \`${id}\`, so a label or a link finds only the first one`,
          'Make the id with `useId()` in the component, or from the item, as in `:id="`todo-${todo.id}`"`',
        );
      }
    }
    if (!isNative(el)) return;

    if (tag.includes('-') && el.ns === 0 && !isDefined(tag, file)) {
      const name = tag.replace(/(?:^|-)(\w)/g, (_, c: string) => c.toUpperCase());
      report(
        opening,
        `Nothing defines the element \`<${tag}>\`, so the page shows an empty element`,
        `Import the component and write \`<${name}>\`, or define the element with \`customElements.define()\``,
      );
    }

    for (const p of el.props) {
      if (p.type === 6 && p.value?.content === 'false' && SWITCHES.includes(p.name)) {
        report(
          p.loc,
          `\`${p.name}\` is on when the attribute is there, also with the value "false"`,
          `Remove it, or bind it: \`:${p.name}="…"\``,
        );
      }
    }

    for (const [low, high] of RANGES) {
      const from = value(el, low) ?? bound(el, low)?.exp?.content;
      const to = value(el, high) ?? bound(el, high)?.exp?.content;
      if (from && to && Number(from) > Number(to)) {
        report(
          (bound(el, low) ?? el.props.find((p) => p.type === 6 && p.name === low)!).loc,
          `\`${low}\` is above \`${high}\`, so no value is valid`,
          'Swap the two values',
        );
      }
    }

    const type = value(el, 'type') ?? 'text';
    const model = directive(el, 'model');
    const mustache = el.children.find((c: TemplateChildNode) => c.type === 5);
    if (tag === 'textarea' && mustache) {
      report(
        mustache.loc,
        'The text between the tags is only the first value of the field: it does not follow the state after an input',
        'Write `v-model`, or `:value` with `@input`',
      );
    }

    const state = bound(
      el,
      /^(?:checkbox|radio)$/.test(type) && tag === 'input' ? 'checked' : 'value',
    );
    const isField =
      isNative(el, 'select', 'textarea') ||
      (tag === 'input' && !has(el, 'type')) ||
      (tag === 'input' &&
        value(el, 'type') !== undefined &&
        (state?.arg?.content === 'checked' || !NO_FIELD.has(type)));
    const isHeard =
      model !== undefined ||
      isOpen(el) ||
      ['readonly', 'disabled', 'name', 'ref', 'form'].some((name) => has(el, name)) ||
      [el, ...ancestors].some((e) => directive(e, 'on') && listensToInput(e));
    if (state && isField && !isHeard) {
      const name = state.arg!.content;
      report(
        state.loc,
        `The user can change this field, but nothing reads it: \`:${name}\` only shows the state`,
        `Write \`v-model\`, or a listener with \`@${tag === 'select' || name === 'checked' ? 'change' : 'input'}\`. A field that only shows a value takes \`${tag === 'select' || name === 'checked' ? 'disabled' : 'readonly'}\``,
      );
    }

    if (tag === 'select' && model?.exp && !has(el, 'multiple')) {
      const first = start(file, model.exp.content);
      // With `required` an empty start makes the user choose.
      const all = first || (first === '' && !has(el, 'required')) ? options(el) : undefined;
      if (all?.length && !all.includes(first!)) {
        report(
          model.loc,
          `\`${model.exp.content}\` starts with "${first}", and no option has this value, so the field is empty`,
          `Start with the value of an option: ${all.map((o) => `"${o}"`).join(', ')}`,
        );
      }
    }

    const form = ancestors.find((e) => isNative(e, 'form'));
    const click = listener(el, 'click');
    if (
      isNative(el, 'button') &&
      form &&
      listener(form, 'submit') &&
      click?.exp &&
      !has(el, 'type') &&
      !has(el, 'form') &&
      !isOpen(el) &&
      !click.modifiers.some((m) => m.content === 'prevent') &&
      !/\$?event\b|^\s*[\w$.]+\s*$/i.test(click.exp.content)
    ) {
      report(
        opening,
        'This button has its own handler and also submits the form, because a button without `type` is a submit button',
        'Add `type="button"`',
      );
    }
  }

  return (file) => {
    if (!ts.isSourceFile(file)) return;
    for (const [el, ancestors] of elements(template(file)?.children ?? []))
      check(el, ancestors, file);
  };
};
