import { marked } from 'marked';
import { describe, expect, it, vi } from 'vitest';
import { runInNewContext } from 'vm';
import { parseDocument } from './parse-document';
import { DocumentLimitError } from './text-limit';

vi.mock('vm', async importOriginal => {
  const vm = await importOriginal<typeof import('vm')>();
  return { ...vm, runInNewContext: vi.fn(vm.runInNewContext) };
});

const TOO_LONG = /too long to export.*100,000 parts/;
const TOO_DEEP = /nested inside each other/;

describe('parseDocument', () => {
  it('returns the tokens of marked', () => {
    const markdown =
      '# Title\n\nSome **bold** text\n\n- a\n  - b\n\n|a|\n|-|\n|b|';

    expect(parseDocument(markdown)).toEqual(marked.lexer(markdown));
  });

  it('accepts a book of 500 pages with tables and code', () => {
    const page = [
      '## Section',
      'A sentence with `code`, *emphasis* and a [link](https://a.b). '.repeat(
        8
      ),
      `\`\`\`\n${'const value = compute(a, b);\n'.repeat(15)}\`\`\``,
      `|a|b|c|\n|-|-|-|\n${'|one|two|three|\n'.repeat(3)}`,
    ].join('\n\n');

    expect(() => parseDocument(`${page}\n\n`.repeat(500))).not.toThrow();
  });

  it.each([
    {
      name: 'lines of code',
      markdown: `\`\`\`\n${'x\n'.repeat(50_001)}\`\`\``,
    },
    { name: 'paragraphs', markdown: 'a\n\n'.repeat(50_001) },
    { name: 'list items', markdown: '- a\n'.repeat(25_001) },
    { name: 'formatted words', markdown: '*a* '.repeat(33_334) },
    { name: 'empty ordered lists', markdown: '1.\n1)\n'.repeat(8334) },
    { name: 'tables', markdown: '|a|\n|-|\n\n'.repeat(3000) },
    {
      name: 'cells that short rows leave out',
      markdown: `|${'a|'.repeat(200)}\n|${'-|'.repeat(200)}\n${'a\n'.repeat(300)}`,
    },
    {
      name: 'uses of the uploaded image',
      markdown: '[IMAGE_PLACEHOLDER]'.repeat(20_001),
    },
    {
      name: 'uses of an embedded image',
      markdown: `${'![][a]\n\n'.repeat(20_001)}[a]: data:image/png;base64,AAAA`,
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

  it('rejects wide tables with short rows before they fill the memory', () => {
    const table = `|${'a|'.repeat(1000)}\n|${'-|'.repeat(1000)}\n${'a\n'.repeat(900_000)}`;
    vi.mocked(runInNewContext).mockClear();

    expect(() => parseDocument(table)).toThrow(TOO_LONG);
    // Stopped by the check of the table and not by the time limit
    expect(runInNewContext).toHaveBeenCalledOnce();
    expect(vi.mocked(runInNewContext).mock.results[0].value).toMatchObject({
      message: expect.stringMatching(TOO_LONG),
    });
  });

  it.each([
    {
      name: 'headings with a table',
      section: `### name\n|a|b|c|d|e|\n|-|-|-|-|-|\n${'|a|b|c|d|e|\n'.repeat(6)}`,
      parts: 145,
    },
    {
      name: 'underlined titles with code',
      section: 'Title\n---\n```\na\nb\nc\n```\n',
      parts: 9,
    },
    { name: 'underlined titles', section: 'Quote number 1\n---\n', parts: 3 },
    {
      name: 'underlined titles with a pipe',
      section: 'a | b\n---\n',
      parts: 3,
    },
    {
      name: 'quotes with a table',
      section: '> |a|b|\n> |-|-|\n> |a|b|\n\n',
      parts: 45,
    },
  ])('counts each line of $name once', ({ section, parts }) => {
    const sections = Math.floor(100_000 / parts);

    expect(() => parseDocument(section.repeat(sections))).not.toThrow();
    expect(() => parseDocument(section.repeat(sections + 1))).toThrow(TOO_LONG);
  });

  it.each([
    { name: 'empty cells', row: '|\n' },
    { name: 'only a tab', row: '\t\n' },
  ])('rejects wide tables with rows of $name', ({ row }) => {
    const table = `|${'a|'.repeat(1000)}\n|${'-|'.repeat(1000)}\n${row.repeat(500_000)}a\n`;
    vi.mocked(runInNewContext).mockClear();

    expect(() => parseDocument(table)).toThrow(TOO_LONG);
    expect(vi.mocked(runInNewContext).mock.results[0].type).toBe('throw');
  });

  it('counts the cells of each document anew', () => {
    const table = `|a|b|\n|-|-|\n${'|a|b|\n'.repeat(10_000)}`;

    for (let i = 0; i < 5; i++) {
      expect(() => parseDocument(table)).not.toThrow();
    }
  });

  it('stops parsing text that takes too long', { timeout: 30_000 }, () => {
    const markdown = `- a\n${'  b\n'.repeat(400_000)}`;

    expect(() => parseDocument(markdown)).toThrow(/too complex/);
  });

  describe('when the time limit is reached', () => {
    const timeout = () => {
      throw Object.assign(new Error('Script execution timed out'), {
        code: 'ERR_SCRIPT_EXECUTION_TIMEOUT',
      });
    };

    it('tries again when the processor was busy with other work', () => {
      const cpuUsage = vi
        .spyOn(process, 'threadCpuUsage')
        .mockReturnValue({ user: 500_000, system: 0 });
      vi.mocked(runInNewContext).mockClear().mockImplementationOnce(timeout);

      expect(parseDocument('# Title')).toEqual(marked.lexer('# Title'));
      expect(
        vi.mocked(runInNewContext).mock.calls.map(([, , options]) => options)
      ).toEqual([{ timeout: 2000 }, { timeout: 8000 }]);
      cpuUsage.mockRestore();
    });

    it('does not try again when parsing used the time', () => {
      const cpuUsage = vi
        .spyOn(process, 'threadCpuUsage')
        .mockReturnValue({ user: 1_900_000, system: 0 });
      vi.mocked(runInNewContext).mockClear().mockImplementationOnce(timeout);

      expect(() => parseDocument('# Title')).toThrow(/too complex/);
      expect(runInNewContext).toHaveBeenCalledOnce();
      cpuUsage.mockRestore();
    });
  });

  it('checks the text length before parsing', () => {
    expect(() => parseDocument('a'.repeat(2_000_001))).toThrow(
      /2 million characters/
    );
  });

  it('throws errors that the API reports to the user', () => {
    expect(() => parseDocument('a\n\n'.repeat(50_001))).toThrow(
      DocumentLimitError
    );
  });
});
