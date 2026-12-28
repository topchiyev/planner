const { parentPort, workerData } = require('node:worker_threads');
// eslint-disable-next-line import/no-unresolved -- PDFKit resolves via package exports
const PDFDocument = require('pdfkit');
const MarkdownIt = require('markdown-it');

const regular = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans.ttf');
const bold = require.resolve('dejavu-fonts-ttf/ttf/DejaVuSans-Bold.ttf');
const limit = new Error('Rendering limit');

// Plain text only. Keep link destinations readable on paper without creating PDF actions.
const inline = (token) => {
  // Repeated Markdown reference links can expand a short input many times over.
  let expanded = 0;
  return token.children
    .map((part) => {
      switch (part.type) {
        case 'link_open': {
          const href = part.attrGet('href');
          expanded += href.length;
          if (expanded > 256 * 1024) throw limit;
          return /^(https?:\/\/|mailto:|#|\/)/i.test(href) ? `${href} — ` : '';
        }
        case 'image':
          return `[${part.content}]`;
        case 'softbreak':
          return ' ';
        case 'hardbreak':
          return '\n';
        default:
          return part.content;
      }
    })
    .join('');
};

const render = ({ text, project, title, revision, date }) => {
  const version = new Date(date);
  const doc = new PDFDocument({
    size: 'A4',
    margin: 0,
    autoFirstPage: false,
    font: regular,
    info: { Title: title, Subject: `${project} — Findings r${revision}`, CreationDate: version },
  });
  const chunks = [];
  let length = 0;
  doc.on('data', (chunk) => {
    length += chunk.length;
    if (length <= 8 * 1024 * 1024) chunks.push(chunk);
  });
  doc.once('end', () =>
    parentPort.postMessage(length > 8 * 1024 * 1024 ? null : Buffer.concat(chunks)),
  );

  const margin = 44;
  let pages = 0;
  let y;
  const page = () => {
    pages += 1;
    if (pages > 150) throw limit;
    doc.addPage();
    doc
      .font(regular)
      .fontSize(9)
      .fillColor('#455265')
      .text(
        `Findings   /   r${revision}   /   ${version.toISOString()}     •     Page ${pages}`,
        margin,
        doc.page.height - 32,
        { lineBreak: false },
      );
    y = margin;
  };
  page();
  const width = doc.page.width - margin * 2;
  const bottom = doc.page.height - 50;

  // Bound the text passed to shaping at each step, including unbroken URLs or pasted code.
  const wrap = (value, available) => {
    const lines = [];
    value
      .replace(/\t/g, '    ')
      .split('\n')
      .forEach((paragraph) => {
        let line = '';
        let used = 0;
        const append = (piece) => {
          const size = doc.widthOfString(piece);
          if (used + size > available && line) {
            lines.push(line);
            line = '';
            used = 0;
          }
          if (line || piece !== ' ') {
            line += piece;
            used += size;
          }
        };
        (paragraph.match(/\S+|\s/gu) || []).forEach((word) => {
          if (word.length > 128 || doc.widthOfString(word) > available)
            Array.from(word).forEach(append);
          else append(word);
        });
        lines.push(line);
      });
    return lines;
  };

  // Lay out one line across all columns at a time: even a single very tall row can span pages.
  const row = (cells, size, strong, table = false, indent = 0) => {
    const step = Math.ceil(size * 1.5);
    const column = (width - indent) / cells.length;
    const style = () =>
      doc
        .font(strong ? bold : regular)
        .fontSize(size)
        .fillColor('#192333');
    style();
    const lines = cells.map((cell) => wrap(cell, column - 10));
    const height = Math.max(...lines.map((cell) => cell.length));
    if (table && y + height * step > bottom && height * step <= bottom - margin) {
      page();
      style();
    }
    for (let i = 0; i < height; i += 1) {
      if (y + step > bottom) {
        page();
        style();
      }
      const top = y;
      lines.forEach((cell, index) => {
        const x = margin + indent + index * column;
        if (table) {
          doc
            .lineWidth(0.5)
            .strokeColor('#afbdce')
            .moveTo(x, top)
            .lineTo(x, top + step)
            .stroke();
        }
        if (cell[i]) doc.text(cell[i], x + 4, top, { lineBreak: false });
      });
      y += step;
    }
    if (table)
      doc
        .moveTo(margin, y)
        .lineTo(margin + width, y)
        .stroke();
    else y += 6;
  };

  row([project], 12, false);
  row([title], 21, true);
  const tokens = new MarkdownIt({ html: false, maxNesting: 24 }).parse(text, {});
  let heading = 0;
  let cells;
  let header;
  const lists = [];
  let prefix = '';
  tokens.forEach((token) => {
    switch (token.type) {
      case 'heading_open':
        heading = Number(token.tag.slice(1));
        break;
      case 'heading_close':
        heading = 0;
        break;
      case 'ordered_list_open':
        lists.push(Number(token.attrGet('start') || 1));
        break;
      case 'bullet_list_open':
        lists.push(null);
        break;
      case 'ordered_list_close':
      case 'bullet_list_close':
        lists.pop();
        break;
      case 'list_item_open': {
        const index = lists.length - 1;
        prefix = lists[index] === null ? '• ' : `${lists[index]}. `;
        if (lists[index] !== null) lists[index] += 1;
        break;
      }
      case 'tr_open':
        cells = [];
        break;
      case 'thead_open':
        header = true;
        break;
      case 'thead_close':
        header = false;
        break;
      case 'tr_close':
        if (cells.length > 10) throw limit;
        row(cells, 9, header, true);
        cells = null;
        break;
      case 'table_close':
        y += 8;
        break;
      case 'fence':
      case 'code_block':
        row([token.content], 9, false);
        break;
      case 'inline':
        if (cells) cells.push(inline(token));
        else
          row(
            [prefix + inline(token)],
            heading ? 19 - heading : 11,
            !!heading,
            false,
            lists.length * 10,
          );
        prefix = '';
        break;
      default:
        break;
    }
  });
  doc.end();
};

try {
  render(workerData);
} catch (error) {
  if (error !== limit) throw error;
  parentPort.postMessage(null);
}
