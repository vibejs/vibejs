import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isVibeError } from '@usevibejs/errors';
import type { CommandDef } from '../command.ts';
import { vibeError } from '../errors.gen.ts';
import { fixName, KINDS, names, plan, type FileOp, type Names } from '../generate/plan.ts';
import { files } from '../generate/templates.ts';
import { envelopeError, type JsonEnvelope } from '../output.ts';
import { findRoot } from '../project.ts';

export interface GenerateResult extends JsonEnvelope {
  /** As given; one of the generator kinds unless the error is VIBE8004. */
  kind: string;
  name: string;
  dryRun: boolean;
  ops: FileOp[];
  consent?: string;
}

function readOrUndefined(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return undefined;
  }
}

export const generate: CommandDef<GenerateResult> = {
  name: 'generate',
  aliases: ['g'],
  summary:
    'Add a resource with a page that lists it, a component or a page, with tests, and register it, or render the UI on the server (ssr).',
  usage:
    'vibejs generate resource <name> --access <public|name> [--singular <word>] [--dry-run] [--force] | vibejs generate <component|page> <name> [--dry-run] [--force] | vibejs generate ssr [--dry-run] [--force]',
  examples: [
    'vibejs generate resource users --access user --dry-run',
    'vibejs g resource people --access public --singular person --dry-run',
    'vibejs g component UserCard --dry-run',
    'vibejs g page About --dry-run',
    'vibejs g ssr --dry-run',
  ],
  options: {
    access: {
      type: 'string',
      description:
        'Who may call the routes of a resource, which needs it: `public`, or a name such as `user` that a guard grants.',
    },
    'dry-run': {
      type: 'boolean',
      description: 'Write nothing; list every change with its content.',
    },
    force: {
      type: 'boolean',
      description: 'Overwrite files that differ; in agent mode it needs VIBEJS_USER_CONSENT.',
    },
    singular: {
      type: 'string',
      description: 'The singular of a resource name, such as `person` for `people`.',
    },
  },
  positionals: [
    {
      name: 'kind',
      required: true,
      values: [...KINDS],
      example: 'vibejs generate resource users --access user',
    },
    // Every kind but ssr needs it; run() checks.
    { name: 'name', required: false, example: 'vibejs generate resource users --access user' },
  ],
  async run({ values, positionals: [kind, name = ''] }, ctx) {
    const dryRun = values['dry-run'] === true;
    const result: GenerateResult = {
      ok: true,
      command: 'generate',
      version: ctx.version,
      next: undefined,
      error: undefined,
      kind,
      name,
      dryRun,
      ops: [],
    };
    const failed = (e: ReturnType<typeof vibeError>, next?: string[]): GenerateResult => ({
      ...result,
      ok: false,
      next,
      error: envelopeError(e),
    });
    const k = KINDS.find((known) => known === kind);
    if (!k) return failed(vibeError('VIBE8004', { name: kind }), ['vibejs generate --help']);
    const root = findRoot(ctx.cwd);
    if (!root) return failed(vibeError('VIBE8001', { cwd: ctx.cwd }));
    const singular = typeof values.singular === 'string' ? values.singular : undefined;
    const access = k === 'resource' ? values.access : undefined;
    // A suggested command never makes a resource public by itself.
    const suggested = typeof access === 'string' && /^[\w:.-]+$/.test(access) ? access : 'user';
    const flags = k === 'resource' ? ` --access ${suggested}` : '';
    let n: Names = { name: 'ssr', singular: 'ssr' };
    if (k !== 'ssr') {
      const needed = [
        ...(name === '' ? [{ name: 'name' }] : []),
        ...(flags && access === undefined ? [{ name: 'access', flag: '--access' }] : []),
      ];
      const command = `vibejs generate ${k} ${fixName(k, name)}${flags}`;
      if (needed.length) {
        const e = vibeError('VIBE8003', { name: needed[0].name, command: 'generate' });
        const missing = needed.map((m) => ({ ...m, example: command }));
        return { ...failed(e, [command]), error: envelopeError(e, missing) };
      }
      try {
        n = { ...names(k, name, singular), access: suggested };
        if (flags && access !== suggested) {
          const expected = '`public` or a name such as `user`';
          throw vibeError('VIBE8403', { name: String(access), kind: 'access', expected });
        }
      } catch (error) {
        if (!isVibeError(error)) throw error;
        const word = singular && k === 'resource' ? ` --singular ${fixName(k, singular)}` : '';
        return failed(error, [command + word]);
      }
    }
    let ops = plan(k, n, (path) => readOrUndefined(join(root, path)));
    const conflicts = ops.filter((o) => o.op === 'conflict').map((o) => o.path);
    if (conflicts.length) {
      // Contents only in a dry run, as below.
      result.ops = dryRun
        ? ops
        : ops.map((o) => ('content' in o ? { ...o, content: undefined } : o));
      if (values.force !== true) {
        const args = { count: conflicts.length, kind, name, paths: conflicts.join(', ') };
        return failed(vibeError('VIBE8401', args), [
          `vibejs generate ${kind} ${name}${flags} --dry-run --json`,
        ]);
      }
      if (ctx.agent.active && !ctx.consent) {
        return failed(vibeError('VIBE8010', { count: conflicts.length }), [
          `VIBEJS_USER_CONSENT='<their words>' vibejs generate ${kind} ${name}${flags} --force`,
        ]);
      }
      const content = files(k, n);
      ops = ops.map((o) =>
        o.op === 'conflict'
          ? { op: 'update', path: o.path, reason: 'forced', content: content[o.path] }
          : o,
      );
      result.consent = ctx.agent.active ? ctx.consent : undefined;
    }
    if (!dryRun) {
      for (const o of ops) {
        if (o.op !== 'create' && o.op !== 'update') continue;
        const path = join(root, o.path);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, o.content!);
        delete o.content;
      }
    }
    const manual = ops.flatMap((o) => (o.op === 'manual' ? [o.instruction] : []));
    // New routes change the contract that the check compares.
    const accept = kind === 'resource' ? ['vibejs contract accept'] : [];
    return { ...result, next: [...accept, 'vibejs check --json', ...manual], ops };
  },
  human: (r) =>
    r.ops
      .map((o) => `${o.op.padEnd(8)} ${o.path}${o.op === 'manual' ? `  ${o.instruction}` : ''}`)
      .join('\n'),
};
