// Usage: node node_modules/@usevibejs/cli/dist/codemods/route-access.js <access> <file...>
// Adds `access` to every route definition that lacks it, for the update to 0.2.
import { readFileSync, writeFileSync } from 'node:fs';

import { parseSync, Visitor } from 'oxc-parser';

const BUILDERS = new Set(['get', 'post', 'put', 'patch', 'del']);

/** `text` with `access` in each route definition without one, and the number of additions. */
function addAccess(text: string, access: string): { text: string; added: number } {
  const { program } = parseSync('contract.ts', text);
  const builders = new Set<string>();
  const inserts: [at: number, code: string][] = [];
  const field = `access: '${access}'`;
  new Visitor({
    ImportDeclaration({ source, specifiers }) {
      if (source.value !== '@usevibejs/contract') return;
      for (const s of specifiers) {
        if (s.type !== 'ImportSpecifier' || s.imported.type !== 'Identifier') continue;
        if (BUILDERS.has(s.imported.name)) builders.add(s.local.name);
      }
    },
    CallExpression({ callee, arguments: args }) {
      const path = args.at(0);
      const def = args.at(1);
      if (callee.type !== 'Identifier' || !builders.has(callee.name) || !path) return;
      if (!def) inserts.push([path.end, `, { ${field} }`]);
      else if (def.type === 'ObjectExpression') {
        const has = def.properties.some(
          (p) => p.type === 'Property' && p.key.type === 'Identifier' && p.key.name === 'access',
        );
        if (has) return;
        const space = /^\s*/.exec(text.slice(def.start + 1))![0];
        inserts.push([
          def.start + 1,
          def.properties.length ? `${space || ' '}${field},` : ` ${field} `,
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
  const { text, added } = addAccess(readFileSync(file, 'utf8'), access);
  if (added) writeFileSync(file, text);
  console.log(`${file}: ${added} routes`);
}
