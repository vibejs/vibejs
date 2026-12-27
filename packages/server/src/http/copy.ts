type Body = Response['body'];

/** What `fetch` decodes; with any other coding in the list it leaves the body as it is. */
const CODING = '(?:(?:x-)?gzip|deflate|br|zstd)';
const DECODED = new RegExp(`^${CODING}(?:\\s*,\\s*${CODING})*$`, 'i');

/**
 * A copy of `res` with mutable headers. A response of `fetch` has a decoded body and still the
 * headers of the encoded one, so the copy leaves these out.
 */
export function copyResponse(res: Response, body: Body = res.body): Response {
  const copy = new Response(body, res);
  // Only a response of `fetch` has a URL. An answer without a body describes the encoded one.
  if (res.url && res.body && DECODED.test(res.headers.get('content-encoding') ?? '')) {
    copy.headers.delete('content-encoding');
    copy.headers.delete('content-length');
  }
  return copy;
}
