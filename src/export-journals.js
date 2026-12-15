// Export all indexed journals (id, name, domain, article_count) to CSV for human review
// so reviewers can inspect and maintain overrides in data/journal_domains.json.
//
// Usage:
//   npm run export-journals
//   node src/export-journals.js --out data/journals.csv
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { openDb } from './db.js';

function csvCell(v) {
  let s = v === null || v === undefined ? '' : String(v);
  // Prevent spreadsheet formula injection on scraped text cells
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function exportJournalsCsv(db, outPath = 'data/journals.csv') {
  const rows = db
    .prepare(
      `SELECT j.id, j.name, j.domain, COUNT(a.id) AS article_count
       FROM journals j
       LEFT JOIN articles a ON a.journal_id = j.id
       GROUP BY j.id
       ORDER BY j.id ASC`,
    )
    .all();

  const lines = ['id,name,domain,article_count'];
  for (const r of rows) {
    lines.push([r.id, r.name ?? '', r.domain ?? '', r.article_count].map(csvCell).join(','));
  }
  const csv = `${lines.join('\n')}\n`;
  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, csv, 'utf8');
  }
  return { count: rows.length, outPath, csv };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const outPath = outIdx !== -1 && args[outIdx + 1] ? args[outIdx + 1] : 'data/journals.csv';
  const db = openDb();
  try {
    const res = exportJournalsCsv(db, outPath);
    console.log(`Exported ${res.count} journal(s) to ${res.outPath}`);
  } finally {
    db.close();
  }
}
