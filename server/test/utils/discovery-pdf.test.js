const assert = require('node:assert/strict');
// eslint-disable-next-line import/no-unresolved -- unpdf resolves via package exports
const { extractText, getDocumentProxy } = require('unpdf');
const { renderPdf, maxBytes } = require('../../discovery/findings-pdf');

const report = {
  title: 'Проверка цены',
  project: 'Registration / Проект',
  revision: 17,
  date: '2026-01-02T03:04:05.000Z',
  text: 'Result',
};

describe('Offline Findings PDF', function tests() {
  this.timeout(20000);

  it('embeds searchable Latin/Cyrillic, metadata, lists and long tables, without active content', async () => {
    const text = [
      '# Решение',
      '- [Evidence](https://example.invalid/reference)',
      '- ![Схема](https://example.invalid/blocked.png)',
      '',
      '<script>alert(1)</script>',
      '',
      '| Number | Вывод |',
      '| --- | --- |',
      ...Array.from({ length: 175 }, (v, index) => `| ${index} | Строка ${index} |`),
      `| Final | ${'Д'.repeat(3200)} Конец |`,
    ].join('\n');
    const bytes = await renderPdf({ ...report, text });
    assert(Buffer.isBuffer(bytes));
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    try {
      const { info } = await pdf.getMetadata();
      assert.equal(info.Title, report.title);
      assert.equal(info.Subject, `${report.project} — Findings r17`);
      assert.equal(info.CreationDate, 'D:20260102030405Z');
      const { totalPages, text: pages } = await extractText(pdf);
      assert(totalPages >= 4);
      pages.forEach((page, index) => {
        assert(page.includes(`Page ${index + 1}`));
        assert(page.includes(report.date));
      });
      const content = pages.join('\n');
      assert.match(content, /Решение/);
      assert.match(content, /https:\/\/example.invalid\/reference/);
      assert.match(content, /Схема/);
      assert.doesNotMatch(content, /blocked.png/);
      assert.match(content, /Number\s+Вывод/);
      assert.equal(content.match(/Строка/g).length, 175);
      assert.equal(content.match(/Д/g).length, 3200);
      assert.match(pages.at(-1), /Конец/);
      assert.equal(await pdf.getJSActions(), null);
      assert.deepEqual(await (await pdf.getPage(1)).getAnnotations(), []);
    } finally {
      await pdf.cleanup();
    }
  });

  it('rejects oversize input, limits concurrent work and releases workers after failed renders', async () => {
    await assert.rejects(renderPdf({ ...report, text: 'Я'.repeat(maxBytes) }), { status: 413 });
    const tooWide = `${'| col '.repeat(11)}|\n${'| --- '.repeat(11)}|`;
    const failures = [1, 2].map(() =>
      assert.rejects(renderPdf({ ...report, text: tooWide }), { status: 413 }),
    );
    await assert.rejects(renderPdf(report), { status: 429 });
    await Promise.all(failures);
    assert((await renderPdf(report)).length > 0);
  });
});
