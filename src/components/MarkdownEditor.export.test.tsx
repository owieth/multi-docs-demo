// @vitest-environment jsdom
import { ExportFormat } from '@/types';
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

async function show(loading: ExportFormat | null) {
  await act(async () =>
    root.render(
      <MarkdownEditor
        markdown="# Title"
        sampleMarkdown="# Sample"
        hasUnsavedChanges={false}
        onMarkdownChange={() => {}}
        styles={styles}
        image={null}
        loading={loading}
        error={null}
        exported={null}
        onExport={() => {}}
      />
    )
  );
}

function exportButtons() {
  return [...container.querySelectorAll('button')].filter(button =>
    button.textContent?.startsWith('Export')
  );
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('MarkdownEditor export buttons', () => {
  it('lets the buttons wrap to their own row instead of shrinking', async () => {
    await show(null);

    const buttonGroup = exportButtons()[0].parentElement!;
    expect(buttonGroup.classList).toContain('flex-wrap');
    expect(buttonGroup.parentElement!.classList).toContain('flex-wrap');
  });

  it.each(['pdf', 'docx'] as const)(
    'keeps both labels during a %s export',
    async format => {
      await show(format);

      const buttons = exportButtons();
      expect(
        buttons.map(
          button => button.querySelector('span:nth-child(2)')?.textContent
        )
      ).toEqual(['Export PDF', 'Export DOCX']);
      expect(buttons.every(button => button.disabled)).toBe(true);
      expect(container.querySelectorAll('.animate-spin')).toHaveLength(1);
    }
  );
});
