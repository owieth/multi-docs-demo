import { marked } from 'marked';
import { describe, expect, it } from 'vitest';
import { parseDocument } from './parse-document';
import { DocumentLimitError } from './text-limit';

const TOO_LONG = /too long to export.*50,000 parts/;
const TOO_DEEP = /nested inside each other/;

describe('parseDocument', () => {
  it('returns the tokens of marked', () => {
    const markdown =
      '# Title\n\nSome **bold** text\n\n- a\n  - b\n\n|a|\n|-|\n|b|';

    expect(parseDocument(markdown)).toEqual(marked.lexer(markdown));
  });

  it('accepts a book with tables and code', () => {
    const page = [
      '## Section',
      'A sentence with `code`, *emphasis* and a [link](https://a.b). '.repeat(
        8
      ),
      `\`\`\`\n${'const value = compute(a, b);\n'.repeat(15)}\`\`\``,
      `|a|b|c|\n|-|-|-|\n${'|one|two|three|\n'.repeat(3)}`,
    ].join('\n\n');

    expect(() => parseDocument(`${page}\n\n`.repeat(300))).not.toThrow();
  });

  it.each([
    {
      name: 'lines of code',
      markdown: `\`\`\`\n${'x\n'.repeat(25_001)}\`\`\``,
    },
    { name: 'paragraphs', markdown: 'a\n\n'.repeat(25_001) },
    { name: 'list items', markdown: '- a\n'.repeat(25_001) },
    { name: 'formatted words', markdown: '*a* '.repeat(25_001) },
    { name: 'tables', markdown: '|a|\n|-|\n\n'.repeat(5000) },
    {
      name: 'cells that short rows leave out',
      markdown: `|${'a|'.repeat(200)}\n|${'-|'.repeat(200)}\n${'a\n'.repeat(250)}`,
    },
    {
      name: 'uses of the uploaded image',
      markdown: '[IMAGE_PLACEHOLDER]'.repeat(12_501),
    },
    {
      name: 'uses of an embedded image',
      markdown: `${'![][a]\n\n'.repeat(12_501)}[a]: data:image/png;base64,AAAA`,
    },
  ])('rejects too many $name', ({ markdown }) => {
    expect(() => parseDocument(markdown)).toThrow(TOO_LONG);
  });

  it.each([
    { name: 'quotes', markdown: `${'>'.repeat(101)} a` },
    {
      name: 'quotes that overflow the stack',
      markdown: '>'.repeat(5000) + 'a',
    },
    { name: 'lists', markdown: `${'- '.repeat(60)}a` },
  ])('rejects deeply nested $name', ({ markdown }) => {
    expect(() => parseDocument(markdown)).toThrow(TOO_DEEP);
  });

  it('accepts usual nesting', () => {
    expect(() => parseDocument(`${'> '.repeat(10)}- - - a`)).not.toThrow();
  });

  it('stops parsing text that takes too long', () => {
    const markdown = `- a\n${'  b\n'.repeat(400_000)}`;

    expect(() => parseDocument(markdown)).toThrow(/too complex/);
  });

  it('checks the text length before parsing', () => {
    expect(() => parseDocument('a'.repeat(2_000_001))).toThrow(
      /2 million characters/
    );
  });

  it('throws errors that the API reports to the user', () => {
    expect(() => parseDocument('a\n\n'.repeat(25_001))).toThrow(
      DocumentLimitError
    );
  });
});
