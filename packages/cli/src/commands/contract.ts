import type { CommandDef } from '../command.ts';
import { unknownParts } from '../contract/describe.ts';
import { newlyPublic } from '../contract/diff.ts';
import { changeLines, contractOf, LOCK, readLock, writeLock } from '../contract/lock.ts';
import { loadAppModule, loadError, withServerRunner } from '../dev/app-module.ts';
import { vibeError } from '../errors.gen.ts';
import { envelopeError, type JsonEnvelope } from '../output.ts';
import { fullstackRoot } from '../project.ts';

export interface ContractResult extends JsonEnvelope {
  file: string;
  op?: 'create' | 'update' | 'skip';
  /** What became looser or stricter for the callers of the API, one sentence each. */
  changes: string[];
  /** The parts of routes that have no JSON Schema, so `vibejs check` cannot see a change in them. */
  unknown: string[];
}

export const contract: CommandDef<ContractResult> = {
  name: 'contract',
  summary: `Accept the API contract of the app: write it to ${LOCK}, which \`vibejs check\` compares with the code.`,
  usage: 'vibejs contract accept [--public <route>]',
  examples: ['vibejs contract accept', 'vibejs contract accept --public "GET /api/projects/:id"'],
  options: {
    public: {
      type: 'string',
      multiple: true,
      description:
        'A route that needed a login and is meant to be open to everyone now, such as "GET /api/projects/:id". Name each one.',
    },
  },
  positionals: [
    { name: 'action', required: true, values: ['accept'], example: 'vibejs contract accept' },
  ],
  async run({ values, positionals: [action] }, ctx) {
    const base = {
      command: 'contract',
      version: ctx.version,
      file: LOCK,
      changes: [],
      unknown: [],
    };
    const failed = (e: ReturnType<typeof vibeError>, next?: string[]): ContractResult => ({
      ok: false,
      ...base,
      next,
      error: envelopeError(e),
    });
    if (action !== 'accept') {
      return failed(vibeError('VIBE8004', { name: action }), ['vibejs contract accept']);
    }
    const root = fullstackRoot(ctx.cwd, 'contract');
    if (typeof root !== 'string') return failed(root);
    try {
      const after = await withServerRunner(root, async (runner) =>
        contractOf(await loadAppModule(runner, root)),
      );
      const before = readLock(root);
      const changes = before ? changeLines(before, after) : [];
      const named = [values.public].flat();
      const open = before ? newlyPublic(before, after).filter((r) => !named.includes(r)) : [];
      if (open.length) {
        const result = failed(vibeError('VIBE8506'), [
          `vibejs contract accept ${open.map((route) => `--public "${route}"`).join(' ')}`,
        ]);
        const message = `Nothing is accepted yet. These routes needed a login and are open to everyone now: ${open.map((r) => `\`${r}\``).join(', ')}. When each of them is meant to be public, name it with \`--public\`; otherwise give it its \`access\` back.`;
        return { ...result, changes, error: { ...result.error!, message } };
      }
      const op = before === undefined ? 'create' : before && !changes.length ? 'skip' : 'update';
      if (op !== 'skip') writeLock(root, after);
      const unknown = unknownParts(after).map(({ part, reason }) => `the ${part}: ${reason}`);
      return { ok: true, ...base, op, changes, unknown };
    } catch (error) {
      return failed(loadError(error));
    }
  },
  human: (r) =>
    [`${r.file}: ${r.op}`, ...r.changes, ...r.unknown.map((part) => `Not compared: ${part}`)].join(
      '\n',
    ),
};
