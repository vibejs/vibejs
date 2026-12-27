#!/usr/bin/env node
import { nodeCtx } from './ctx.ts';
import { main } from './main.ts';

process.exitCode = await main(process.argv.slice(2), nodeCtx());
// App code that a command loaded can hold the process open, for example with a connection pool.
process.stdout.write('', () => process.exit());
