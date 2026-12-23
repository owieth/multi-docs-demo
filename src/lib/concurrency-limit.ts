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

export function parseLimit(value: string | undefined, fallback: number) {
  const limit = Number(value || fallback);
  if (!Number.isInteger(limit) || limit < 1) {
    console.warn(`Invalid limit "${value}", using ${fallback}`);
    return fallback;
  }
  return limit;
}
