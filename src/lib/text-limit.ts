// A book of 1,000 pages has about 2 million characters
const MAX_CHARACTERS = 2_000_000;

// Embedded images have their own limits. The bound keeps the search fast.
const IMAGE_DATA = /data:image\/[^,\s]{0,100};base64,[a-z0-9+/=%]*/gi;

export class DocumentLimitError extends Error {}

// Cheap enough to run in the browser before an export is sent
export function checkTextLength(markdown: string): void {
  if (markdown.length <= MAX_CHARACTERS) return;
  if (markdown.replace(IMAGE_DATA, '').length > MAX_CHARACTERS) {
    throw new DocumentLimitError(
      `The document is too long to export. It can have up to ${MAX_CHARACTERS / 1_000_000} million characters. Please split it into several documents.`
    );
  }
}
