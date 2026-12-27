// Usage: node node_modules/@usevibejs/cli/dist/codemods/route-access.js <access> <file...>
// Adds `access` to every route definition that lacks it, and an empty `invalidates` with a comment
// to every one that is not a GET route, for the update to 0.2.
import { readFileSync, writeFileSync } from 'node:fs';

import { parseSync, Visitor } from 'oxc-parser';

const BUILDERS = new Set(['get', 'post', 'put', 'patch', 'del']);

const INVALIDATES = 'invalidates: [/* TODO: name the GET routes that this change makes stale */]';

/** `text` with the missing fields in each route definition, and the number of changed routes. */
function addFields(text: string, access: string): { text: string; added: number } {
  const { program } = parseSync('contract.ts', text);
  const builders = new Map<string, string>();
  const inserts: [at: number, code: string][] = [];
  new Visitor({
    ImportDeclaration({ source, specifiers }) {
      if (source.value !== '@usevibejs/contract') return;
      for (const s of specifiers) {
        if (s.type !== 'ImportSpecifier' || s.imported.type !== 'Identifier') continue;
        if (BUILDERS.has(s.imported.name)) builders.set(s.local.name, s.imported.name);
      }
    },
    CallExpression({ callee, arguments: args }) {
      const path = args.at(0);
      const def = args.at(1);
      if (callee.type !== 'Identifier' || !builders.has(callee.name) || !path) return;
      if (def && def.type !== 'ObjectExpression') return;
      const field = (name: string) =>
        def?.properties.find(
          (p) => p.type === 'Property' && p.key.type === 'Identifier' && p.key.name === name,
        );
      const known = field('access');
      const code = [
        ...(known ? [] : [`access: '${access}'`]),
        ...(builders.get(callee.name) === 'get' || field('invalidates') ? [] : [INVALIDATES]),
      ].join(', ');
      if (!code) return;
      if (!def) inserts.push([path.end, `, { ${code} }`]);
      else if (known) inserts.push([known.end, `, ${code}`]);
      else {
        const space = /^\s*/.exec(text.slice(def.start + 1))![0];
        inserts.push([
          def.start + 1,
          def.properties.length ? `${space || ' '}${code},` : ` ${code} `,
        ]);
      }
    },
  }).visit(program);
  let out = text;
  for (const [at, code] of inserts.toReversed()) out = out.slice(0, at) + code + out.slice(at);
  return { text: out, added: inserts.length };
}

const [access, ...files] = process.argv.slice(2);
if (!files.length) console.log('Usage: route-access.js <public|name> <file...>');
for (const file of files) {
  const { text, added } = addFields(readFileSync(file, 'utf8'), access);
  if (added) writeFileSync(file, text);
  console.log(`${file}: ${added} routes`);
}
