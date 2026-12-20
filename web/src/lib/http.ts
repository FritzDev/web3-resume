/** The largest request body read; real bodies are a few hundred bytes. */
const MAX_BODY_BYTES = 32 * 1024;

/**
 * Reads and parses a JSON body, or `undefined` when it is too large or not
 * JSON. The size is enforced on the bytes actually read, not on the declared
 * `content-length` alone, so a request cannot lie its way past the cap.
 */
export async function readJsonBody(request: Request): Promise<unknown> {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES || request.body === null) {
    return undefined;
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return undefined;
    }
    chunks.push(value);
  }

  const text = new TextDecoder().decode(Buffer.concat(chunks));
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
