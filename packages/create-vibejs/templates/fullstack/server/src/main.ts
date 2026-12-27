import { existsSync } from 'node:fs';
import { defineConfig, VibeFactory } from '@usevibejs/server';
import * as v from 'valibot';
import { AppModule, appOptions } from './app.module.ts';

/** The environment variables of the server. A wrong value stops the start with VIBE9601. */
class AppConfig extends defineConfig({
  PORT: v.optional(v.pipe(v.string(), v.digits(), v.transform(Number)), '3000'),
}) {}

// `vibejs build` writes the UI's server entry when ui/src/entry-server.ts exists.
const entry = 'ui/dist-server/entry-server.js';

const app = await VibeFactory.create(AppModule, {
  ...appOptions,
  static: { root: 'ui/dist', spa: true, ...(existsSync(entry) && { render: { entry } }) },
});
app.enableShutdownHooks();
await app.listen(new AppConfig().PORT);
