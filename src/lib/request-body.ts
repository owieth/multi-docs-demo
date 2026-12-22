export class BodyTooLargeError extends Error {}

export async function readJsonBody<T>(
  request: Request,
  maxBytes: number
): Promise<T> {
  if (Number(request.headers.get('content-length')) > maxBytes) {
    throw new BodyTooLargeError();
  }

  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > maxBytes) {
      throw new BodyTooLargeError();
    }
    chunks.push(chunk);
  }

  return JSON.parse(Buffer.concat(chunks).toString('utf-8'));
}
