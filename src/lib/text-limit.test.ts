import { describe, expect, it } from 'vitest';
import { checkTextLength, DocumentLimitError } from './text-limit';

describe('checkTextLength', () => {
  it('accepts text up to the limit', () => {
    expect(() => checkTextLength('a'.repeat(2_000_000))).not.toThrow();
  });

  it('rejects longer text', () => {
    expect(() => checkTextLength('a'.repeat(2_000_001))).toThrow(
      DocumentLimitError
    );
  });

  it('does not count embedded images', () => {
    const image = `![x](data:image/png;base64,${'A'.repeat(3_000_000)})`;

    expect(() => checkTextLength(`Text ${image}`)).not.toThrow();
    expect(() => checkTextLength(image + 'a'.repeat(2_000_001))).toThrow(
      DocumentLimitError
    );
  });
});
