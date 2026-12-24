// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('landing page', () => {
  it('keeps each setup command on its own line', () => {
    document.documentElement.innerHTML = readFileSync(
      'docs/index.html',
      'utf8'
    );

    const commands = document.querySelector('pre.code-block > code');
    expect(commands?.textContent?.split('\n')).toEqual([
      'git clone https://github.com/owieth/multi-docs-demo.git',
      'cd multi-docs-demo',
      'pnpm install',
      'pnpm dev',
    ]);
  });
});
