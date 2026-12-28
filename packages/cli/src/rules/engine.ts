import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { RootNode, SourceLocation } from '@usevibejs/compiler';
import type { VibeError } from '@usevibejs/errors';
import type { Node, SourceFile } from 'typescript/ast';
import type { Checker } from 'typescript/sync';
import { rel } from '../check/parse.ts';
import type { TsConfig } from '../check/settings.ts';
import { vibeError } from '../errors.gen.ts';
import { envelopeError, type CheckDiagnostic } from '../output.ts';
import { address } from './address.ts';
import { projectCompiler } from '../project.ts';
import { apiResult } from './api-result.ts';
import { deadLink } from './dead-link.ts';
import { deadHandler } from './dead-handler.ts';
import { deadMarkup } from './dead-markup.ts';
import { declaredErrors } from './declared-errors.ts';
import { formSubmit } from './form-submit.ts';
import { emptyExpect } from './empty-expect.ts';
import { frozenValue } from './frozen-value.ts';
import { inPlace } from './in-place.ts';
import { lostError } from './lost-error.ts';
import { noLimit } from './no-limit.ts';
import { lifetime } from './lifetime.ts';
import { screen } from './screen.ts';
import { unusedDeclaration } from './unused-declaration.ts';
import { namelessControl, pageLanguage } from './nameless-control.ts';
import { noEffect } from './no-effect.ts';
import { printedMarkup } from './printed-markup.ts';
import { refCondition } from './ref-condition.ts';
import { requestState } from './request-state.ts';
import { sharedState } from './shared-state.ts';
import { unattached } from './unattached.ts';
import { userText } from './user-text.ts';
import { weakSetting } from './weak-setting.ts';
import { wrongId } from './wrong-id.ts';

export interface RuleContext {
  ts: typeof import('typescript/ast');
  checker: Checker;
  /** The directory of the project. */
  root: string;
  /** Whether `node` is in a source file of the project, not in a package or a library file. */
  own: (node: Node) => boolean;
  /** The files of the tsconfig project that the rules check. */
  files: () => SourceFile[];
  /** The files that the rules check in all tsconfig projects, and the text of a file. */
  sources: { names: () => string[]; read: (file: string) => string };
  /** The `<template>` of a `.vibe` file as the compiler reads it. */
  template: (file: SourceFile) => RootNode | undefined;
  report: (node: Node, error: VibeError) => void;
  /** Reports a range of the text that is on the disk, such as one of a template. */
  reportAt: (range: SourceLocation, error: VibeError) => void;
}

/** Called once per tsconfig project; the visitor it returns gets each node of each file once. */
export type Rule = (ctx: RuleContext) => (node: Node) => void;

const RULES: Rule[] = [
  address,
  apiResult,
  deadHandler,
  deadLink,
  deadMarkup,
  declaredErrors,
  formSubmit,
  frozenValue,
  inPlace,
  lifetime,
  screen,
  unusedDeclaration,
  namelessControl,
  noEffect,
  printedMarkup,
  wrongId,
  lostError,
  noLimit,
  refCondition,
  requestState,
  sharedState,
  unattached,
  userText,
  weakSetting,
];

/** The rules for test files. */
const TEST_RULES: Rule[] = [emptyExpect];

/** The other rules check the app: a test that ignores something fails by itself. */
const TEST_FILE = /\.(?:test|spec)(?:-d)?\.[cm]?tsx?$/;

/** A line `// vibe-allow VIBE####: reason`, or the same in an HTML comment. */
const ALLOW =
  /^[ \t]*(?:\/\/|<!--)[ \t]*vibe-allow\b[ \t]*(VIBE\d{4})?[ \t]*(?::[ \t]*(.*?))?[ \t]*(?:-->)?[ \t\r]*$/gm;
/** What an exception covers: the next line, or the whole start tag that begins there. */
const NEXT_LINE = /^\r?\n.*/;
const NEXT_TAG = /^\s*<[^\s>]+(?:"[^"]*"|'[^']*'|[^"'>])*>/;

/** The code that the `app` step reports in contracts, and the rules everywhere. */
export const NO_LIMIT = 'VIBE8716';
/** A file that can hold a part of a contract. */
const HAS_SCHEMA = /\bfrom\s*['"](?:@usevibejs\/contract|valibot|zod|arktype)\b/;

/** The code of the `app` step's own finding, whose exceptions that step reads. */
export const UNREACHED = 'VIBE8505';

export interface Finding {
  start: number;
  end: number;
  error: VibeError;
}

/**
 * The findings that no exception covers, with an error for each unusable exception. An exception
 * for a code that is not `mine` belongs to another step, and one for the code that `both` steps
 * report is not unused here only because it covers nothing.
 */
export function applyExceptions(
  text: string,
  findings: Finding[],
  mine: (code: string | undefined) => boolean,
  both?: string,
): { findings: Finding[]; exceptions: number } {
  let exceptions = 0;
  for (const { 0: line, 1: code, 2: reason, index } of text.matchAll(ALLOW)) {
    if (!mine(code)) continue;
    const end = index + line.length;
    const start = end - line.trimStart().length;
    if (!code || !reason) {
      findings.push({ start, end, error: vibeError('VIBE8790') });
      continue;
    }
    const rest = text.slice(line.endsWith('\r') ? end - 1 : end);
    const until =
      end + Math.max(...[NEXT_LINE, NEXT_TAG].map((next) => next.exec(rest)?.[0].length ?? 0));
    const left = findings.filter((f) => f.error.code !== code || f.start < end || f.start > until);
    if (left.length === findings.length) {
      if (code !== both) findings.push({ start, end, error: vibeError('VIBE8791', { code }) });
    } else {
      findings = left;
      exceptions++;
    }
  }
  return { findings, exceptions };
}

/**
 * The findings in a test file that no `// vibe-allow VIBE8305: reason` covers. The comment can be
 * for another step, or for a test with `skipIf()` that runs on this machine, so it is never unused.
 */
function applyTestExceptions(
  text: string,
  findings: Finding[],
): ReturnType<typeof applyExceptions> {
  const result = applyExceptions(text, findings, (code) => code === 'VIBE8305');
  return {
    ...result,
    findings: result.findings.filter(({ error }) => !/^VIBE879[01]$/.test(error.code)),
  };
}

function position(text: string, offset: number) {
  const before = text.slice(0, offset).split('\n');
  return { line: before.length - 1, character: before.at(-1)!.length };
}

/** The diagnostic of a finding in the file `path` (relative to the project) with the source `text`. */
export function diagnose(
  path: string,
  text: string,
  { start, end, error }: Finding,
): CheckDiagnostic {
  const { code, message, docs, fixes } = envelopeError(error);
  const at = position(text, start);
  return {
    source: 'vibejs',
    code,
    severity: 'error',
    file: path,
    loc: `${path}:${at.line + 1}:${at.character + 1}`,
    range: { start: at, end: position(text, end) },
    message,
    docs,
    fixes,
  };
}

/**
 * Runs the rules on the files of the project's tsconfig files, with the types of the project's own
 * TypeScript. Its content mapper gives the types inside `.vibe` files and the original positions.
 */
export async function runRules(
  root: string,
): Promise<{ diagnostics: CheckDiagnostic[]; exceptions: number; tsconfigs: TsConfig[] }> {
  const { resolve } = createRequire(join(root, 'package.json'));
  const { API }: typeof import('typescript/sync') = await import(
    pathToFileURL(resolve('typescript/sync')).href
  );
  const ts: RuleContext['ts'] = await import(pathToFileURL(resolve('typescript/ast')).href);

  const dir = `${root.replaceAll('\\', '/')}/`;
  const own = (file: string) => file.startsWith(dir) && !file.includes('/node_modules/');
  const diagnostics: CheckDiagnostic[] = [];
  const tsconfigs: TsConfig[] = [];
  let exceptions = 0;
  // Another step reports a compiler that is not installed.
  const compiler = await projectCompiler(root);
  const templates = new Map<string, RootNode | undefined>();
  const template = ({ fileName, originalText }: SourceFile) => {
    if ('code' in compiler || !fileName.endsWith('.vibe')) return undefined;
    if (!templates.has(fileName)) {
      const { descriptor } = compiler.parse(originalText, { filename: fileName });
      templates.set(fileName, descriptor.template?.ast);
    }
    return templates.get(fileName);
  };

  const api = new API({ cwd: root, runExternalCode: true });
  try {
    const configs = [`${dir}tsconfig.json`];
    for (const config of configs) {
      const { projectReferences, errors, fileNames, options } = api.parseConfigFile(config);
      if (errors.length) throw new Error(`${rel(root, config)}: ${errors[0].text}`);
      if (fileNames.length) tsconfigs.push({ file: rel(root, config), options });
      for (const { path } of projectReferences ?? []) {
        const file = path.endsWith('.json') ? path : `${path}/tsconfig.json`;
        if (!configs.includes(file)) configs.push(file);
      }
    }
    const add = (result: ReturnType<typeof applyExceptions>, text: string, path: string) => {
      exceptions += result.exceptions;
      diagnostics.push(...result.findings.map((finding) => diagnose(path, text, finding)));
    };
    for (const config of configs) {
      const file = join(dirname(config), 'index.html');
      if (!existsSync(file)) continue;
      const text = readFileSync(file, 'utf8');
      const found = applyExceptions(text, pageLanguage(text), (code) => code !== UNREACHED);
      add(found, text, rel(root, file));
    }
    const snapshot = api.createSnapshot({ openProjects: configs });
    const seen = new Set<string>();
    const isChecked = (name: string) => own(name) && !TEST_FILE.test(name);
    let all: string[] | undefined;
    const texts = new Map<string, string>();
    const sources: RuleContext['sources'] = {
      names: () =>
        (all ??= [
          ...new Set(snapshot.getProjects().flatMap((p) => p.program.getRootFileNames())),
        ].filter(isChecked)),
      read(file) {
        let text = texts.get(file);
        if (text === undefined) texts.set(file, (text = readFileSync(file, 'utf8')));
        return text;
      },
    };
    for (const { program, checker } of snapshot.getProjects()) {
      let findings: Finding[] = [];
      const roots = program.getRootFileNames().filter(own);
      const names = roots.filter(isChecked);
      const start = (rule: Rule) =>
        rule({
          ts,
          checker,
          root,
          own: (node) => own(node.getSourceFile().fileName),
          sources,
          files: () => names.map((name) => program.getSourceFile(name)!),
          report(node, error) {
            const file = node.getSourceFile();
            const range = { pos: node.getStart(), end: node.getEnd() };
            const { pos, end } = file.spanMap?.virtualToOriginalSpan(range).range ?? range;
            findings.push({ start: pos, end, error });
          },
          template,
          reportAt({ start, end }, error) {
            findings.push({ start: start.offset, end: end.offset, error });
          },
        });
      const visitors = RULES.map(start);
      const testVisitors = TEST_RULES.map(start);
      const walk = (rules: typeof visitors, node: Node) => {
        for (const visitor of rules) visitor(node);
        node.forEachChild((child) => walk(rules, child));
      };
      for (const name of roots) {
        if (seen.has(name)) continue;
        seen.add(name);
        const file = program.getSourceFile(name)!;
        const isTest = TEST_FILE.test(name);
        findings = [];
        walk(isTest ? testVisitors : visitors, file);
        const text = file.originalText;
        const result = isTest
          ? applyTestExceptions(text, findings)
          : applyExceptions(
              text,
              findings,
              (code) => code !== UNREACHED,
              HAS_SCHEMA.test(text) ? NO_LIMIT : undefined,
            );
        add(result, text, rel(root, name));
      }
    }
  } finally {
    api.close();
  }
  return { diagnostics, exceptions, tsconfigs };
}
