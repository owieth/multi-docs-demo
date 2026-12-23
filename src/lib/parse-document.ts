import { Marked, Token, Tokens, TokensList } from 'marked';
import { runInNewContext } from 'vm';
import { checkTextLength, DocumentLimitError } from './text-limit';

export const IMAGE_PLACEHOLDER = '[IMAGE_PLACEHOLDER]';

// Export time and memory grow with the number of paragraphs, lines of code,
// table cells and formatted words, however short they are. One part stands for
// up to 6 kB of memory in DOCX export. Technical books have 35,000 to 75,000.
const MAX_PARTS = 100_000;

const PARTS: Record<string, number> = {
  space: 0,
  heading: 2,
  hr: 2,
  list_item: 2,
  codespan: 2,
  escape: 2,
};
const CODE_LINE_PARTS = 2;
const IMAGE_PARTS = 5;
const ORDERED_LIST_PARTS = 4; // Each one gets its own numbering definition
const TABLE_PARTS = 30; // The docx library searches all blocks for each one
const TABLE_CELL_PARTS = 2;

// Deeper nesting can overflow the stack
const MAX_DEPTH = 100;

// Some short texts take minutes to parse. The largest books take up to 0.25
// seconds. This is processor time, so that a busy or slow server does not reject
// more documents than others.
const MAX_PARSE_CPU_MS = 2000;
const MAX_PARSE_WALL_MS = 20_000;

const TOO_LONG_MESSAGE = `The document is too long to export. It can have up to ${MAX_PARTS.toLocaleString('en-US')} parts, such as paragraphs, lines of code, table cells and formatted words. Please split it into several documents.`;
const TOO_DEEP_MESSAGE =
  'The document has too many lists, quotes or formatting nested inside each other. Please use fewer levels.';
const TOO_COMPLEX_MESSAGE =
  'The document is too complex to export. Please simplify its formatting or split it into several documents.';

// Short table rows are filled up to the width of the header, so a small text can
// turn into millions of cells while it is parsed. This limit only protects the
// memory. It is higher than MAX_PARTS allows, because the parser reads some
// tables inside quotes more than once.
const MAX_PARSED_CELLS = 250_000;
let parsedCells = 0;

function countColumns(row: string): number {
  const cells = row.replace(/\\[\\|]/g, 'x').split('|');
  const outerCells = [cells.shift(), cells.pop()];
  const isUsed = (cell?: string) => cell && /[^ \t\r]/.test(cell);
  return cells.length + outerCells.filter(isUsed).length;
}

const parser = new Marked({
  tokenizer: {
    // Finds the same tables as the default tokenizer, without creating cells
    table(src) {
      const { block, other } = this.rules;
      const [, header, delimiters] = other.tableHeader.exec(src) ?? [];
      if (!header || !other.tableDelimiter.test(delimiters)) return false;

      const columns = countColumns(delimiters);
      if (columns !== countColumns(header)) return false;

      const body = block.table.exec(src)?.[3] ?? '';
      const rows = other.tableContent.test(body)
        ? body.replace(other.tableRowBlankLine, '').split('\n').length
        : 0;
      parsedCells += columns * (rows + 1);
      if (parsedCells > MAX_PARSED_CELLS) {
        throw new DocumentLimitError(TOO_LONG_MESSAGE);
      }
      return false; // Continue with the default tokenizer
    },
  },
});

function countOwnParts(token: Token): number {
  switch (token.type) {
    case 'code':
      return CODE_LINE_PARTS * token.text.split('\n').length;
    case 'image':
      return IMAGE_PARTS;
    case 'text':
      return token.tokens
        ? 1
        : 1 + IMAGE_PARTS * (token.text.split(IMAGE_PLACEHOLDER).length - 1);
    case 'list':
      return token.ordered ? ORDERED_LIST_PARTS : 1;
    case 'table': {
      const rowParts = 1 + TABLE_CELL_PARTS * token.header.length;
      return TABLE_PARTS + rowParts * (token.rows.length + 1);
    }
    default:
      return PARTS[token.type] ?? 1;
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
      if (parts > MAX_PARTS) throw new DocumentLimitError(TOO_LONG_MESSAGE);
      for (const children of getChildren(token)) visit(children, depth + 1);
    }
  };

  visit(tokens, 1);
}

// The time limit of a vm context also stops a single slow regular expression,
// but it counts the time that the process waits for the processor. When most of
// the limit was waiting, the text gets a second and longer attempt.
function lexWithTimeLimit(
  markdown: string,
  timeout = MAX_PARSE_CPU_MS
): TokensList {
  const start = process.threadCpuUsage();
  parsedCells = 0;
  try {
    return runInNewContext(
      'lex()',
      { lex: () => parser.lexer(markdown) },
      { timeout }
    );
  } catch (error) {
    if (error instanceof RangeError) {
      throw new DocumentLimitError(TOO_DEEP_MESSAGE);
    }
    if (Object(error).code !== 'ERR_SCRIPT_EXECUTION_TIMEOUT') throw error;
  }

  const { user, system } = process.threadCpuUsage(start);
  const cpuShare = (user + system) / 1000 / timeout;
  if (timeout > MAX_PARSE_CPU_MS || cpuShare > 0.8) {
    throw new DocumentLimitError(TOO_COMPLEX_MESSAGE);
  }
  return lexWithTimeLimit(
    markdown,
    Math.min(MAX_PARSE_WALL_MS, Math.ceil(MAX_PARSE_CPU_MS / cpuShare))
  );
}

// Parse markdown, or throw a DocumentLimitError when it is too much to export
export function parseDocument(markdown: string): TokensList {
  checkTextLength(markdown);
  const tokens = lexWithTimeLimit(markdown);
  checkParts(tokens);
  return tokens;
}
