export class ServerBusyError extends Error {}

// Runs at most `limit` tasks at once in this process and rejects any others.
export class ConcurrencyLimiter {
  private running = 0;

  constructor(private readonly limit: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.running >= this.limit) {
      throw new ServerBusyError();
    }

    this.running++;
    try {
      return await task();
    } finally {
      this.running--;
    }
  }
}

const MAX_LIMIT = 100;

// Accepts plain decimal digits only, so that a typing mistake cannot switch the
// limit off
export function parseLimit(value: string | undefined, fallback: number) {
  if (!value) return fallback;

  const limit = /^\d+$/.test(value) ? Number(value) : 0;
  if (limit < 1 || limit > MAX_LIMIT) {
    console.warn(
      `Invalid limit "${value}", using ${fallback} (allowed: 1 to ${MAX_LIMIT})`
    );
    return fallback;
  }
  return limit;
}
