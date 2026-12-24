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
  it('lets the text field take the free height of the card', () => {
    const textarea = container.querySelector('textarea')!;
    const pane = textarea.parentElement!;
    const card = pane.parentElement!;

    expect([...card.classList]).toEqual(
      expect.arrayContaining(['flex', 'flex-col'])
    );
    expect([...pane.classList]).toEqual(
      expect.arrayContaining(['grid', 'grow'])
    );
    expect([...textarea.classList]).toEqual(
      expect.arrayContaining(['lg:h-full', 'lg:min-h-[500px]'])
    );
  });

  it('keeps the preview in the same row as the text field', async () => {
    const previewButton = [...container.querySelectorAll('button')].find(
      button => button.textContent === 'Preview'
    )!;
    await act(async () => previewButton.click());

    const textarea = container.querySelector('textarea')!;
    const preview = container.querySelector('section[aria-label=Preview]')!;
    expect(preview.parentElement).toBe(textarea.parentElement);
    expect(preview.classList).toContain('md:min-h-full');
  });
});
