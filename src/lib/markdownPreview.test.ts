// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderMarkdownPreview } from './markdownPreview';

const image = {
  base64: 'iVBORw0KGgo=',
  mimeType: 'image/png',
  preview: 'data:image/png;base64,iVBORw0KGgo=',
  name: 'pixel.png',
  size: 8,
};

function render(markdown: string) {
  const root = document.createElement('div');
  root.innerHTML = renderMarkdownPreview(markdown, null);
  return root;
}

describe('renderMarkdownPreview', () => {
  it('renders markdown', () => {
    const root = render(
      '# Title\n\n**bold** `code`\n\n- [x] done\n\n| a | b |\n| - | :-: |\n| 1 | 2 |\n\n3. three'
    );

    expect(root.querySelector('h1')?.textContent).toBe('Title');
    expect(root.querySelector('strong')?.textContent).toBe('bold');
    expect(root.querySelector('input')?.checked).toBe(true);
    expect(root.querySelector('td[align=center]')?.textContent).toBe('2');
    expect(root.querySelector('ol')?.start).toBe(3);
  });

  it.each(['[IMAGE_PLACEHOLDER]', '![image](placeholder)'])(
    'replaces %s with the uploaded image or removes it',
    placeholder => {
      expect(renderMarkdownPreview(placeholder, image)).toContain(
        `src="${image.preview}"`
      );
      expect(renderMarkdownPreview(placeholder, null).trim()).toBe('');
    }
  );

  it.each([
    '<script>alert(1)</script>',
    '<img src=x onerror=alert(1)>',
    '<svg><script>alert(1)</script></svg>',
    '<svg onload=alert(1)></svg>',
    '<iframe src="https://example.com"></iframe>',
    '<object data="https://example.com"></object>',
    '<video src="https://example.com/a.mp4" autoplay></video>',
    '<style>@import "https://example.com/a.css"</style>',
    '<link rel="stylesheet" href="https://example.com/a.css">',
    '<meta http-equiv="refresh" content="0;url=https://example.com">',
    '<p style="background:url(https://example.com/a.png)">text</p>',
    '<p class="fixed inset-0" id="root" onclick="alert(1)">text</p>',
    '<form action="https://example.com"><input name="password"></form>',
    '<math><mtext><style><img src=x onerror=alert(1)></style></mtext></math>',
    '<img srcset="https://example.com/a.png 1x">',
  ])('strips %s', html => {
    const root = render(html);

    expect(
      root.querySelector(
        'script, svg, iframe, object, video, style, link, meta, form, input, math, img'
      )
    ).toBeNull();
    for (const element of root.querySelectorAll('*')) {
      expect(element.getAttributeNames()).toEqual([]);
    }
  });

  it('names images it does not load', () => {
    const root = render(
      '![Logo](https://example.com/logo.png) ![](//example.com/a.png)'
    );

    expect(root.querySelector('img')).toBeNull();
    expect(root.textContent).toContain('[Image not shown: Logo]');
    expect(root.textContent).toContain('[Image not shown: no description]');
  });

  it('opens web links in a new tab', () => {
    const link = render('[site](https://example.com)').querySelector('a');

    expect(link?.getAttribute('href')).toBe('https://example.com');
    expect(link?.target).toBe('_blank');
    expect(link?.rel).toBe('noopener noreferrer');
  });

  it.each([
    'javascript:alert(1)',
    'http:javascript:1',
    'https:example.com',
    'data:text/html,x',
    '/api/convert',
    '#top',
  ])('does not link to %s', href => {
    const link = render(`<a href="${href}">text</a>`).querySelector('a');

    expect(link?.textContent).toBe('text');
    expect(link?.hasAttribute('href')).toBe(false);
  });
});
