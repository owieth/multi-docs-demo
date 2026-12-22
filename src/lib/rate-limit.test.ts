import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClientAddress, RateLimiter } from './rate-limit';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('RateLimiter', () => {
  it('allows a burst up to the capacity and then reports the wait', () => {
    const limiter = new RateLimiter({ capacity: 2, refillIntervalMs: 3000 });

    expect([limiter.take('a'), limiter.take('a')]).toEqual([0, 0]);
    expect(limiter.take('a')).toBe(3);
    vi.advanceTimersByTime(1000);
    expect(limiter.take('a')).toBe(2);
  });

  it('refills over time but not beyond the capacity', () => {
    const limiter = new RateLimiter({ capacity: 2, refillIntervalMs: 3000 });
    limiter.take('a');
    limiter.take('a');

    vi.advanceTimersByTime(3000);
    expect(limiter.take('a')).toBe(0);
    expect(limiter.take('a')).toBeGreaterThan(0);

    vi.advanceTimersByTime(60_000);
    expect([limiter.take('a'), limiter.take('a')]).toEqual([0, 0]);
    expect(limiter.take('a')).toBeGreaterThan(0);
  });

  it('counts each key separately', () => {
    const limiter = new RateLimiter({ capacity: 1, refillIntervalMs: 1000 });

    expect(limiter.take('a')).toBe(0);
    expect(limiter.take('b')).toBe(0);
    expect(limiter.take('a')).toBeGreaterThan(0);
  });

  it('forgets the least recently used key when full', () => {
    const limiter = new RateLimiter({
      capacity: 1,
      refillIntervalMs: 1000,
      maxKeys: 2,
    });
    limiter.take('a');
    limiter.take('b');
    limiter.take('a');
    limiter.take('c');

    expect(limiter.take('a')).toBeGreaterThan(0);
    expect(limiter.take('b')).toBe(0);
  });
});

describe('getClientAddress', () => {
  it.each([
    [undefined, undefined],
    ['', undefined],
    ['10.0.0.1', '10.0.0.1'],
    ['1.2.3.4, 10.0.0.1', '10.0.0.1'],
  ])('reads %j as %j', (header, address) => {
    const headers = new Headers();
    if (header !== undefined) headers.set('x-forwarded-for', header);

    expect(getClientAddress(headers)).toBe(address);
  });
});
