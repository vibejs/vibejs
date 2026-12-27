import { defineConfig } from 'tsdown';
import { base } from '../../tsdown.base.ts';

// A bin only: no JS API, so no types, no generated exports and no attw.
export default defineConfig({
  ...base,
  platform: 'node',
  entry: ['src/bin.ts', 'src/check/reporter.ts', 'src/codemods/route-access.ts'],
  dts: false,
  exports: false,
  attw: false,
});
