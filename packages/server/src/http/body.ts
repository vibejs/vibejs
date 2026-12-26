import { HttpError } from './errors.ts';

const JSON_TYPE = /^application\/(?:[\w.-]+\+)?json$/i;

/**
 * Gives up on the rest of a body. A cancelled body leaves its Node connection stuck, and the
 * client's next request on it times out. So on Node the rest is read and dropped, which is what
 * Node does with a body that nobody reads.
 */
async function abandon(
  // srvx sets `runtime` on the requests it serves.
  req: Request & { readonly runtime?: { readonly name: string } },
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<void> {
  try {
    if (req.runtime?.name === 'node') while (!(await reader.read()).done);
    else await reader.cancel();
  } catch {
    // The client is gone; the rest of its body does not matter.
  }
}

/**
 * `req` with a body that fails with `tooLarge()` past `limit` bytes, whoever reads it. A copy,
 * because the body of a request cannot be replaced; it keeps the `ip` the adapter sets.
 */
export function limitBody(
  req: Request,
  limit: number,
  tooLarge: () => HttpError = () => new HttpError(413, 'BODY_TOO_LARGE'),
): Request {
  if (req.method === 'GET' || req.method === 'HEAD') return req;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  let size = 0;
  const body = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (Number(req.headers.get('content-length')) > limit) throw tooLarge();
        reader ??= req.body?.getReader();
        if (!reader) return controller.close();
        const read = await reader.read();
        if (read.done) return controller.close();
        size += read.value.byteLength;
        if (size <= limit) return controller.enqueue(read.value);
        void abandon(req, reader);
        throw tooLarge();
      },
      cancel() {
        reader ??= req.body?.getReader();
        if (reader) void abandon(req, reader);
      },
    },
    // Reads nothing ahead: Node drops an untouched body itself, but not a started one.
    { highWaterMark: 0 },
  );
  const { method, headers, signal } = req;
  const init = { method, headers, signal, body, duplex: 'half' as const };
  return Object.assign(new Request(req.url, init), { ip: Reflect.get(req, 'ip') as unknown });
}

/**
 * The JSON body of `req`, or `undefined` when it is empty. Throws an `HttpError`: 413 past `limit`
 * bytes (the stream is cancelled), 415 for a non-JSON content type, 400 for bad UTF-8 or JSON.
 */
export async function readJson(req: Request, limit: number): Promise<unknown> {
  if (!req.body) return undefined;
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (let read = await reader.read(); !read.done; read = await reader.read()) {
    size += read.value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new HttpError(413, 'BODY_TOO_LARGE');
    }
    chunks.push(read.value);
  }
  if (size === 0) return undefined;
  const type = (req.headers.get('content-type') ?? '').split(';')[0].trim();
  if (!JSON_TYPE.test(type)) throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE');
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    const text = chunks.map((chunk) => decoder.decode(chunk, { stream: true })).join('');
    return JSON.parse(text + decoder.decode());
  } catch (error) {
    throw new HttpError(400, 'INVALID_JSON', undefined, { cause: error });
  }
}
