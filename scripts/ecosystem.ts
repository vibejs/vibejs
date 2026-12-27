// Usage: node scripts/ecosystem.ts [<library>...] [--local <library>=<folder>]... (after `pnpm build`)
// Tests the libraries of the ecosystem (all, or the named ones) against the core of this checkout.
// Each library runs twice in a temporary folder: its `main` as it is, then with the packed core.
// A step that fails only the second time is the fault of the new core. --local takes the second
// run from a folder instead of `main`, and the other libraries get that build of it too; name a
// library after the ones it depends on. The table goes to stdout, the output of the steps that
// fail to stderr. Exits 1 when the new core breaks a library of the level "core".
// shortcut: a script of a library that runs `npm install` itself gets the released core, use a
// local registry when that hides a failure.
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, stripVTControlCharacters } from 'node:util';
import { cleanup, run, temp } from '../packages/create-vibejs/test/scaffold.ts';
import { pack, packPublic } from './pack-check.ts';

const CORE = 'vibeauth vibedb vibequery vibeform vibecn vibeshield'.split(' ');
const REPORTED =
  'vibebilling vibeflags vibetable vibevirtual vibejobs vibemail vibestorage vibesocket vibeuse vibemotion vibednd vibei18n';
export const LIBRARIES: readonly string[] = [...CORE, ...REPORTED.split(' ')];
/** The scripts of a library that run when it has them. The checks of some need the build. */
const STEPS =
  'build check examples:check examples:build build:examples build:site site:build'.split(' ');

/** The output of each step that failed. */
type Failures = Map<string, string>;

/** The first line that looks like an error, else the last line that says something. */
export function firstError(output: string): string {
  const lines = stripVTControlCharacters(output)
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !/^\$ |ELIFECYCLE/.test(line));
  const line =
    lines.find((l) => /\b(?:error|fatal|fail|VIBE\d{4})\b/i.test(l)) ?? lines.at(-1) ?? '';
  return line.replaceAll('|', '\\|').slice(0, 200);
}

/** The pnpm hooks that point every dependency on a packed package at its tarball. */
const hooks = (
  tarballs: Record<string, string>,
): string => `const files = ${JSON.stringify(tarballs)};
exports.hooks = {
  readPackage(pkg) {
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies'])
      for (const name in pkg[field])
        if (files[name] && !pkg[field][name].startsWith('workspace:'))
          pkg[field][name] = 'file:' + files[name];
    // A dependency, because pnpm takes a peer that nobody else installs from the registry.
    for (const name in pkg.peerDependencies)
      if (files[name]) {
        delete pkg.peerDependencies[name];
        delete pkg.peerDependenciesMeta?.[name];
        if (!pkg.devDependencies?.[name]) (pkg.dependencies ??= {})[name] = 'file:' + files[name];
      }
    return pkg;
  },
  afterAllResolved(lockfile) {
    const release = (id) => files[id.slice(0, id.indexOf('@', 1))] && !id.includes('@file:');
    const left = Object.keys(lockfile.packages ?? {}).filter(release);
    if (left.length) throw new Error('Not a packed file: ' + left.join(', '));
    return lockfile;
  },
};
`;

/** Installs the library in `dir`, with the packages of the pnpm hooks when given, and runs `steps`. */
function runSteps(dir: string, steps: readonly string[], pnpmfile?: string): Failures {
  const failures: Failures = new Map();
  // Through the environment, so that an install that a script of the library makes gets it too.
  const env: Record<string, string> = pnpmfile ? { pnpm_config_global_pnpmfile: pnpmfile } : {};
  const step = (name: string, args: string[]): boolean => {
    console.error(`ecosystem: ${basename(dir)}: ${name}`);
    const { status, stdout, stderr } = run('pnpm', args, dir, env);
    const output = `${stdout}\n${stderr}`.replaceAll(`${dir}/`, '');
    if (status !== 0) failures.set(name, output);
    return status === 0;
  };
  if (!step('install', ['install', pnpmfile ? '--no-frozen-lockfile' : '--frozen-lockfile']))
    return failures;
  if (process.env['CI'] && existsSync(join(dir, 'node_modules/.bin/playwright')))
    step('browser', ['exec', 'playwright', 'install', '--with-deps', 'chromium']);
  const { scripts } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  for (const name of steps) if (scripts[name]) step(name, ['run', name]);
  return failures;
}

export function main(args: string[], root: string): number {
  const { positionals, values } = parseArgs({
    args,
    allowPositionals: true,
    options: { local: { type: 'string', multiple: true, default: [] } },
  });
  const local = new Map(
    values.local.map((spec): [string, string] => {
      const at = spec.indexOf('=');
      return [spec.slice(0, at), resolve(spec.slice(at + 1))];
    }),
  );
  const unknown = [...positionals, ...local.keys()].filter((name) => !LIBRARIES.includes(name));
  if (unknown.length) {
    console.error(`Unknown library: ${unknown.join(', ')}. Libraries: ${LIBRARIES.join(', ')}`);
    return 2;
  }
  const work = temp('vibejs-ecosystem-');
  const pnpmfile = join(work, 'pnpmfile.cjs');
  const clone = (name: string, dir: string): Failures => {
    const url = `https://github.com/vibejs/${name}`;
    const { status, stderr } = run('git', ['clone', '--quiet', '--depth=1', url, dir], work);
    return new Map(status === 0 ? [] : [['clone', stderr]]);
  };
  const copy = (name: string, dir: string): Failures => {
    const from = local.get(name);
    if (from === undefined) return clone(name, dir);
    cpSync(from, dir, { recursive: true, filter: (path) => basename(path) !== 'node_modules' });
    return new Map();
  };
  /** Runs `use` in a new folder of the library and removes the folder. */
  const inFolder = (name: string, get: typeof clone, use: (dir: string) => Failures): Failures => {
    const dir = join(work, name);
    const missing = get(name, dir);
    const failures = missing.size ? missing : use(dir);
    rmSync(dir, { recursive: true, force: true });
    return failures;
  };
  const rows: string[] = [];
  let code = 0;
  try {
    const tarballs = Object.fromEntries(
      packPublic(root, work).map(({ name, filename }) => [name, filename]),
    );
    writeFileSync(pnpmfile, hooks(tarballs));
    for (const name of local.keys()) {
      inFolder(name, copy, (dir) => {
        const failures = runSteps(dir, ['build'], pnpmfile);
        // The run below reports a build that fails; the others then use the release.
        if (failures.size === 0) {
          const packed = pack(dir, work);
          tarballs[packed.name] = packed.filename;
          writeFileSync(pnpmfile, hooks(tarballs));
        }
        return failures;
      });
    }
    for (const name of LIBRARIES.filter((l) => !positionals.length || positionals.includes(l))) {
      const own = inFolder(name, clone, (dir) => runSteps(dir, STEPS));
      const now = inFolder(name, copy, (dir) => runSteps(dir, STEPS, pnpmfile));
      const unusable = own.has('clone') || own.has('install');
      const broken = [...now].filter(([step]) => !unusable && !own.has(step));
      const level = CORE.includes(name) ? 'core' : 'reported';
      if (broken.length && level === 'core') code = 1;
      for (const [step, output] of now) console.error(`\n${name}: ${step} failed\n${output}`);
      const first = (broken.length ? broken : [...now]).at(0);
      const result = broken.length ? 'red' : now.size ? 'red, also with its own core' : 'green';
      const error = first ? `${first[0]}: ${firstError(first[1])}` : '';
      rows.push(`| ${name} | ${level} | ${result} | ${error} |`);
    }
  } finally {
    cleanup();
  }
  console.log('| Library | Level | Result | First error |\n| --- | --- | --- | --- |');
  for (const row of rows) console.log(row);
  return code;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2), process.cwd());
}
