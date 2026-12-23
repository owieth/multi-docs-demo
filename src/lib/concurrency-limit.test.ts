import { describe, expect, it, vi } from 'vitest';
import {
  ConcurrencyLimiter,
  parseLimit,
  ServerBusyError,
} from './concurrency-limit';

describe('ConcurrencyLimiter', () => {
  it('rejects tasks over the limit without starting them', async () => {
    const limiter = new ConcurrencyLimiter(2);
    const first = Promise.withResolvers<string>();
    const second = Promise.withResolvers<string>();
    const running = [
      limiter.run(() => first.promise),
      limiter.run(() => second.promise),
    ];
    const task = vi.fn(async () => 'third');

    await expect(limiter.run(task)).rejects.toThrow(ServerBusyError);
    expect(task).not.toHaveBeenCalled();

    first.resolve('first');
    expect(await running[0]).toBe('first');
    expect(await limiter.run(task)).toBe('third');

    second.resolve('second');
    expect(await running[1]).toBe('second');
  });

  it('frees the slot when a task fails', async () => {
    const limiter = new ConcurrencyLimiter(1);

    await expect(
      limiter.run(async () => {
        throw new Error('broken');
      })
    ).rejects.toThrow('broken');
    await expect(
      limiter.run(() => {
        throw new Error('broken');
      })
    ).rejects.toThrow('broken');

    expect(await limiter.run(async () => 'next')).toBe('next');
  });
});

describe('parseLimit', () => {
  it.each([undefined, ''])('uses the fallback for %j', value => {
    expect(parseLimit(value, 2)).toBe(2);
  });

  it.each([
    ['1', 1],
    ['5', 5],
    ['100', 100],
  ])('reads %j', (value, limit) => {
    expect(parseLimit(value, 2)).toBe(limit);
  });

  it.each([
    '0',
    '-1',
    '1.5',
    '1e3',
    '0x10',
    ' 5',
    '101',
    '9'.repeat(20),
    'many',
    'Infinity',
  ])('warns and uses the fallback for %j', value => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseLimit(value, 2)).toBe(2);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
});
