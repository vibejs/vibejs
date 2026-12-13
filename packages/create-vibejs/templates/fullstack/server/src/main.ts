import { existsSync } from 'node:fs';
import { VibeFactory } from '@usevibejs/server';
import { AppModule, appOptions } from './app.module.ts';

// `vibejs build` writes the UI's server entry when ui/src/entry-server.ts exists.
const entry = 'ui/dist-server/entry-server.js';

const app = await VibeFactory.create(AppModule, {
  ...appOptions,
  static: { root: 'ui/dist', spa: true, ...(existsSync(entry) && { render: { entry } }) },
});
app.enableShutdownHooks();
await app.listen(Number(process.env.PORT ?? 3000));
