import type { UploadedImage } from '@/types';
import DOMPurify from 'dompurify';
import { marked } from 'marked';

// Only what markdown itself produces. No class, style, id or name: raw HTML
// could use them to load files or to cover the rest of the page.
const ALLOWED_TAGS = [
  ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'p', 'br', 'hr', 'blockquote'],
  ...['strong', 'b', 'em', 'i', 'del', 's', 'u', 'sub', 'sup', 'a', 'img'],
  ...['code', 'pre', 'ul', 'ol', 'li', 'input'],
  ...['table', 'thead', 'tbody', 'tr', 'th', 'td'],
];
const ALLOWED_ATTR = [
  ...['href', 'title', 'src', 'alt', 'align', 'start'],
  ...['type', 'checked', 'disabled', 'colspan', 'rowspan'],
];

function insertImage(markdown: string, image: UploadedImage | null): string {
  if (!image) {
    return markdown.replace(
      /(?:!\[image\]\(placeholder\)|\[IMAGE_PLACEHOLDER\])\n?/gi,
      ''
    );
  }

  return markdown.replace(
    /!\[image\]\(placeholder\)|\[IMAGE_PLACEHOLDER\]/gi,
    () => `![image](data:${image.mimeType};base64,${image.base64})`
  );
}

export function renderMarkdownPreview(
  markdown: string,
  image: UploadedImage | null
): string {
  const html = marked.parse(insertImage(markdown, image), { async: false });
  // An inert document: nothing in it loads or runs while it is cleaned up
  const body = DOMPurify.sanitize(html, {
    ALLOWED_TAGS,
    ALLOWED_ATTR,
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM: true,
  });
  if (!body) return '';

  for (const img of body.querySelectorAll('img')) {
    if (!/^data:image\//i.test(img.getAttribute('src') ?? '')) {
      img.replaceWith(`[Image not shown: ${img.alt || 'no description'}]`);
    }
  }

  for (const link of body.querySelectorAll('a')) {
    if (/^(?:https?:\/\/|mailto:)/i.test(link.getAttribute('href') ?? '')) {
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
    } else {
      link.removeAttribute('href');
    }
  }

  for (const input of body.querySelectorAll('input')) {
    if (input.type === 'checkbox') {
      input.disabled = true;
    } else {
      input.remove();
    }
  }

  return body.innerHTML;
}
