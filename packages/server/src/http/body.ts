import { HttpError } from './errors.ts';

const JSON_TYPE = /^application\/(?:[\w.-]+\+)?json$/i;

/** How many bytes of a request body may be read, and the error past that. */
export interface BodyCap {
  limit: number;
  tooLarge: () => HttpError;
}

/** What srvx adds to the requests it serves. */
interface Served {
  readonly runtime?: { readonly name: string };
  readonly ip?: string;
}

/**
 * Gives up on the rest of a body. A cancelled body leaves its Node connection stuck, and the
 * client's next request on it times out. So on Node the rest is read and dropped, which is what
 * Node does with a body that nobody reads.
 */
async function abandon(
  req: Request & Served,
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
 * Keeps a copy alive as long as its signal: once a Request is garbage collected, its signal stops
 * working, even for a handler that still listens to it.
 */
const copies = new WeakMap<AbortSignal, Request>();

/** Keeps a copy alive as long as the signal it follows, for a handler that only added a listener. */
const followers = new WeakMap<AbortSignal, Request>();

/** An address with the port of the client, as Azure Application Gateway forwards it. */
const WITH_PORT = /^(?:\[(.+)\]|(\d+(?:\.\d+){3})):\d+$/;

/** `copy` in place of `from`: it keeps the client address, unless it has one, and its signal works. */
export function replace(from: Request & Served, copy: Request): Request {
  copies.set(copy.signal, copy);
  followers.set(from.signal, copy);
  return 'ip' in copy ? copy : Object.assign(copy, { ip: from.ip?.replace(WITH_PORT, '$1$2') });
}

/**
 * `req` with a body that fails past `cap.limit` bytes, whoever reads it. `cap` is looked up on each
 * read, so it can change until the body is read. The result is a copy, because the body of a
 * request cannot be replaced. On Node a request without a body is copied too: `new Request()` and
 * `fetch()` throw for the one srvx makes.
 */
export function limitBody(req: Request & Served, cap: BodyCap): Request {
  const bodyless = req.method === 'GET' || req.method === 'HEAD';
  // On Node, only looking at `req.body` already starts it; see `highWaterMark`.
  if (req.runtime?.name !== 'node' && (bodyless || !req.body)) return req;
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  // oxlint-disable-next-line typescript/no-non-null-assertion -- checked above, or set by srvx
  const open = () => (reader ??= req.body!.getReader());
  let size = 0;
  const body = bodyless
    ? null
    : new ReadableStream<Uint8Array>(
        {
          async pull(controller) {
            if (Number(req.headers.get('content-length')) > cap.limit) throw cap.tooLarge();
            const read = await open().read();
            if (read.done) return controller.close();
            size += read.value.byteLength;
            if (size <= cap.limit) return controller.enqueue(read.value);
            void abandon(req, open());
            throw cap.tooLarge();
          },
          cancel() {
            void abandon(req, open());
          },
        },
        // Reads nothing ahead: Node drops an untouched body itself, but not a started one.
        { highWaterMark: 0 },
      );
  const { method, headers, signal } = req;
  const copy = new Request(req.url, { method, headers, signal, body, duplex: 'half' });
  // What an adapter added stays.
  return replace(req, Object.assign(copy, Object.fromEntries(Object.entries(req))));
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
