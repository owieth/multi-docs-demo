import { marked, Token, Tokens, TokensList } from 'marked';
import { runInNewContext } from 'vm';
import { checkTextLength, DocumentLimitError } from './text-limit';

export const IMAGE_PLACEHOLDER = '[IMAGE_PLACEHOLDER]';

// Export time and memory grow with the number of paragraphs, lines of code,
// table cells and formatted words, however short they are. A technical book of
// 900 pages has about 45,000 parts.
const MAX_PARTS = 50_000;

// Relative to a token, which needs about 7 kB of memory in DOCX export
const CODE_LINE_PARTS = 2;
const IMAGE_PARTS = 4;
const TABLE_PARTS = 10;

// Deeper nesting can overflow the stack
const MAX_DEPTH = 100;

// Some short texts take minutes to parse. The book above takes about 0.1 seconds.
const PARSE_TIMEOUT_MS = 1000;

const TOO_DEEP_MESSAGE =
  'The document has too many lists, quotes or formatting nested inside each other. Please use fewer levels.';

function countOwnParts(token: Token): number {
  switch (token.type) {
    case 'space':
      return 0;
    case 'code':
      return CODE_LINE_PARTS * token.text.split('\n').length;
    case 'image':
      return IMAGE_PARTS;
    case 'text':
      return token.tokens
        ? 1
        : 1 + IMAGE_PARTS * (token.text.split(IMAGE_PLACEHOLDER).length - 1);
    case 'table':
      return TABLE_PARTS + token.header.length * (token.rows.length + 1);
    default:
      return 1;
  }
}

function getChildren(token: Token): Token[][] {
  if (token.type === 'list') return [(token as Tokens.List).items];
  if (token.type === 'table') {
    const { header, rows } = token as Tokens.Table;
    return [header, ...rows].flatMap(row => row.map(cell => cell.tokens));
  }
  return 'tokens' in token && token.tokens ? [token.tokens] : [];
}

function checkParts(tokens: Token[]): void {
  let parts = 0;

  const visit = (siblings: Token[], depth: number) => {
    if (depth > MAX_DEPTH) throw new DocumentLimitError(TOO_DEEP_MESSAGE);
    for (const token of siblings) {
      parts += countOwnParts(token);
      if (parts > MAX_PARTS) {
        throw new DocumentLimitError(
          `The document is too long to export. It can have up to ${MAX_PARTS.toLocaleString('en-US')} parts, such as paragraphs, lines of code, table cells and formatted words. Please split it into several documents.`
        );
      }
      for (const children of getChildren(token)) visit(children, depth + 1);
    }
  };

  visit(tokens, 1);
}

// The time limit of a vm context also stops a single slow regular expression
function lexWithTimeout(markdown: string): TokensList {
  try {
    return runInNewContext(
      'lex()',
      { lex: () => marked.lexer(markdown) },
      { timeout: PARSE_TIMEOUT_MS }
    );
  } catch (error) {
    if (error instanceof RangeError) {
      throw new DocumentLimitError(TOO_DEEP_MESSAGE);
    }
    if (Object(error).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') {
      throw new DocumentLimitError(
        'The document is too complex to export. Please simplify its formatting or split it into several documents.'
      );
    }
    throw error;
  }
}

// Parse markdown, or throw a DocumentLimitError when it is too much to export
export function parseDocument(markdown: string): TokensList {
  checkTextLength(markdown);
  const tokens = lexWithTimeout(markdown);
  checkParts(tokens);
  return tokens;
}
