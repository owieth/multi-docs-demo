// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';

describe('landing page', () => {
  beforeEach(() => {
    document.documentElement.innerHTML = readFileSync(
      'docs/index.html',
      'utf8'
    );
  });
  it('links to the local setup and shared product image', () => {
    expect(document.querySelector('#install')).toBeTruthy();
    expect(document.querySelector('.hero a')?.getAttribute('href')).toBe(
      '#install'
    );
    expect(document.querySelector('.product')?.getAttribute('src')).toMatch(
      /main\/public\/showcase.png$/
    );
  });
  it('keeps each setup command on its own line', () => {
    const commands = document.querySelector('pre.code-block > code');
    const lines = commands!.textContent.split('\n');
    expect(Array.from(commands!.children, line => line.textContent)).toEqual(
      lines
    );
    expect(lines).toEqual([
      'git clone https://github.com/owieth/multi-docs-demo.git',
      'cd multi-docs-demo',
      'pnpm install',
      'pnpm dev',
    ]);
  });
});
