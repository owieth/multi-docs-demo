// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const styles = {
  fontFamily: 'Inter',
  primaryColor: '#112233',
  secondaryColor: '#445566',
};
const NESTED_QUOTES = '>'.repeat(20_000);
const ERROR_TEXT = 'The preview could not be shown';

let container: HTMLElement;
let root: Root;

async function show(markdown: string) {
  const { PreviewPane } = await import('./PreviewPane');
  await act(async () =>
    root.render(
      <PreviewPane markdown={markdown} styles={styles} image={null} />
    )
  );
}

async function waitForText(text: string) {
  await vi.waitFor(async () => {
    await act(async () => {});
    expect(container.textContent).toContain(text);
  });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.doUnmock('./MarkdownPreview');
  vi.resetModules();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PreviewPane', () => {
  it('shows a message for deeply nested quotes and recovers', async () => {
    await show('# Before');
    await waitForText('Before');

    await show(NESTED_QUOTES);
    await waitForText(ERROR_TEXT);
    expect(container.querySelector('[role=alert]')).not.toBeNull();

    await show('# After');
    await waitForText('After');
    expect(container.textContent).not.toContain(ERROR_TEXT);
  });

  it('loads the preview code again on retry after a failure', async () => {
    let online = false;
    vi.doMock('./MarkdownPreview', async importOriginal => {
      if (!online) throw new Error('Failed to load chunk');
      return importOriginal();
    });

    await show('# Title');
    await waitForText(ERROR_TEXT);

    online = true;
    const retry = container.querySelector('button')!;
    expect(retry.tabIndex).toBe(0);
    await act(async () => retry.click());
    await waitForText('Title');
    expect(container.textContent).not.toContain(ERROR_TEXT);
  });

  it('keeps editing and exports available during an import failure', async () => {
    vi.doMock('./MarkdownPreview', () => {
      throw new Error('Offline');
    });
    const { MarkdownEditor } = await import('./MarkdownEditor');
    const onExport = vi.fn();
    await act(async () =>
      root.render(
        <MarkdownEditor
          markdown="# Draft"
          sampleMarkdown=""
          hasUnsavedChanges
          onMarkdownChange={() => {}}
          styles={styles}
          image={null}
          loading={null}
          error={null}
          exported={null}
          onExport={onExport}
        />
      )
    );
    await waitForText(ERROR_TEXT);
    expect(container.querySelector('textarea')?.value).toBe('# Draft');
    for (const button of container.querySelectorAll('header button')) {
      await act(async () => (button as HTMLButtonElement).click());
    }
    expect(onExport.mock.calls).toEqual([['pdf'], ['docx']]);
  });

  it('waits for a pause in typing before it renders a long text', async () => {
    await show('# Short');
    await waitForText('Short');

    vi.useFakeTimers();
    const filler = '\n\ntext'.repeat(5000);
    await show(`# First${filler}`);
    await act(async () => vi.advanceTimersByTime(200));
    await show(`# Second${filler}`);
    await act(async () => vi.advanceTimersByTime(200));
    expect(container.querySelector('h1')?.textContent).toBe('Short');

    await act(async () => vi.advanceTimersByTime(100));
    expect(container.querySelector('h1')?.textContent).toBe('Second');
  });
});
