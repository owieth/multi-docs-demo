// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MarkdownEditor } from './MarkdownEditor';

const styles = {
  fontFamily: 'Inter',
  primaryColor: '#112233',
  secondaryColor: '#445566',
};

let container: HTMLElement;
let root: Root;

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  root = createRoot(container);
  await act(async () =>
    root.render(
      <MarkdownEditor
        markdown="# Title"
        sampleMarkdown="# Sample"
        hasUnsavedChanges={false}
        onMarkdownChange={() => {}}
        styles={styles}
        image={null}
        loading={null}
        error={null}
        exported={null}
        onExport={() => {}}
      />
    )
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('MarkdownEditor layout', () => {
  it('keeps the editor mounted while switching tools', async () => {
    const textarea = container.querySelector('textarea')!;
    const tabs = container.querySelectorAll<HTMLButtonElement>('[role=tab]');
    expect([...tabs].map(tab => tab.textContent)).toEqual([
      'Markdown',
      'Style',
      'Image',
    ]);
    textarea.setSelectionRange(2, 4);
    for (const tab of [tabs[1], tabs[2], tabs[0]]) {
      await act(async () => tab.click());
      expect(tab.getAttribute('aria-selected')).toBe('true');
      expect(container.querySelector('textarea')).toBe(textarea);
      expect(textarea.selectionStart).toBe(2);
      expect(textarea.selectionEnd).toBe(4);
      expect(
        container.querySelector('section[aria-label=Preview]')
      ).toBeTruthy();
    }
  });
  it('reserves the second row for preview content as it loads', async () => {
    const textarea = container.querySelector('textarea')!;
    const preview = container.querySelector('section[aria-label=Preview]')!;
    const row = preview.parentElement!;
    const grid = row.parentElement!;
    // jsdom has no layout engine. Check the row sizing and which content
    // actually occupies each track, both before and after the lazy import.
    function checkRows() {
      expect(grid.classList).toContain('grid-rows-[auto_1fr]');
      expect(grid.children).toHaveLength(2);
      expect(grid.firstElementChild?.contains(textarea)).toBe(true);
      expect(grid.lastElementChild).toBe(row);
      expect(row.contains(container.querySelector('h2'))).toBe(true);
    }
    checkRows();
    await vi.waitFor(async () => {
      await act(async () => {});
      expect(preview.querySelector('h1')?.textContent).toBe('Title');
    });
    checkRows();
  });

  it('fills available height and keeps zoom local to the preview', async () => {
    const preview = container.querySelector('section[aria-label=Preview]')!;
    expect(preview.classList).toContain('flex-1');
    expect(container.querySelector('textarea')!.classList).toContain(
      'lg:flex-1'
    );
    expect(
      container.querySelector<HTMLInputElement>('[aria-label="Editor split"]')!
        .value
    ).toBe('44');
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>('[aria-label="Zoom in"]')!
        .click()
    );
    expect(container.querySelector('output')!.textContent).toBe('110%');
    expect(container.querySelector('textarea')!.value).toBe('# Title');
  });
});
