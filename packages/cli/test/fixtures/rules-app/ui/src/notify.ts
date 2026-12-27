import { ref } from '@usevibejs/ui';

export const message = ref<string>();
export const notify = (text: string): void => {
  message.value = text;
};

interface Failure {
  readonly ok: boolean;
  readonly error?: { readonly code: string };
}

/** Shows the failure of a call and gives its result back. */
export async function toast<R extends Failure>(call: Promise<R>): Promise<R> {
  const r = await call;
  if (!r.ok) notify(r.error?.code ?? 'failed');
  return r;
}

/** Throws the failure, for code that has one place for errors. */
export function unwrap<T>(r: { ok: true; data: T } | { ok: false; error: { code: string } }): T {
  if (r.ok) return r.data;
  throw new Error(r.error.code);
}
