import { cors, Module, type AppOptions, type CanActivate } from '@usevibejs/server';

const signedIn: string[] = [];

export class SignedInGuard implements CanActivate {
  canActivate(): boolean {
    return signedIn.length > 0;
  }
}

@Module({ providers: [SignedInGuard] })
export class AccountModule {}

@Module({ imports: [AccountModule] })
export class AppModule {}

export const appOptions: AppOptions = {
  basePath: '/api',
  guards: [SignedInGuard],
  middleware: [cors({ origin: 'https://example.com' })],
};
