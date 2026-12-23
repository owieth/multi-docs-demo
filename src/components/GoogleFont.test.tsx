// @vitest-environment jsdom
import { FONTS } from '@/lib/constants';
import { act } from 'react';
import { hydrateRoot, Root } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StylePreview } from './StylePreview';

const preview = (fontFamily: string) => (
  <StylePreview
    styles={{
      fontFamily,
      primaryColor: '#112233',
      secondaryColor: '#445566',
    }}
  />
);

let container: HTMLElement;
let root: Root;

function loadedFonts() {
  return [...container.querySelectorAll('link')].map(link => {
    const url = new URL(link.href);
    expect(link.rel).toBe('stylesheet');
    expect(url.origin + url.pathname).toBe('https://fonts.googleapis.com/css2');
    return url.searchParams.get('family');
  });
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  container.innerHTML = renderToString(preview('Inter'));
});

afterEach(async () => {
  await act(async () => root?.unmount());
  vi.unstubAllGlobals();
});

describe('GoogleFont in the style preview', () => {
  it('is left out of the server HTML and added in the browser', async () => {
    expect(loadedFonts()).toEqual([]);

    await act(async () => {
      root = hydrateRoot(container, preview('Inter'));
    });
    expect(loadedFonts()).toEqual(['Inter:wght@400;500;600;700']);
  });

  it('loads only the selected font, for every font in the list', async () => {
    await act(async () => {
      root = hydrateRoot(container, preview('Inter'));
    });

    for (const font of FONTS) {
      await act(async () => root.render(preview(font)));
      expect(loadedFonts()).toEqual([`${font}:wght@400;500;600;700`]);
      expect(container.querySelector('h1')?.style.fontFamily).toContain(font);
    }
  });

  it('applies the stylesheet once it has loaded', async () => {
    await act(async () => {
      root = hydrateRoot(container, preview('Inter'));
    });
    const media = () => container.querySelector('link')?.media;
    const load = () =>
      act(async () => {
        container.querySelector('link')?.dispatchEvent(new Event('load'));
      });
    expect(media()).toBe('print');
    await load();
    expect(media()).toBe('all');

    await act(async () => root.render(preview('Lato')));
    expect(media()).toBe('print');
    await load();
    expect(media()).toBe('all');
  });
});
