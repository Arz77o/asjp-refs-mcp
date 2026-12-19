import { hasArabic } from './normalize.js';
import { cleanVolIssue } from './parse.js';

// ASJP lists names as "Family Given" (e.g. "Bedboudi Sihem"). That is a heuristic, so every
// citation carries a note asking the student to verify against the source page.
function apaName(full) {
  const name = full.trim();
  if (hasArabic(name)) return name;
  const [family, ...given] = name.split(/\s+/);
  const initials = given.map((g) => `${g[0].toUpperCase()}.`).join(' ');
  return initials ? `${family}, ${initials}` : family;
}

function apaAuthors(list) {
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  if (list.length <= 20) return `${list.slice(0, -1).join(', ')}, & ${list[list.length - 1]}`;
  return `${list.slice(0, 19).join(', ')}, ... ${list[list.length - 1]}`;
}

const authorList = (a) => (a.authors ? a.authors.split(';').map((s) => s.trim()).filter(Boolean) : []);

function cleanPages(p) {
  if (p === undefined || p === null) return null;
  const s = String(p).trim();
  if (!s || /^0+(?:\s*[-–]\s*0+)?$/.test(s)) return null;
  return s;
}

export function formatApa(a) {
  const authors = apaAuthors(authorList(a).map(apaName));
  const year = a.year ?? 'n.d.';
  const volume = cleanVolIssue(a.volume);
  const issue = cleanVolIssue(a.issue);
  const vol = volume ? `, ${volume}${issue ? `(${issue})` : ''}` : issue ? `, (${issue})` : '';
  const pagesVal = cleanPages(a.pages);
  const pages = pagesVal ? `, ${pagesVal}` : '';
  const head = authors ? `${authors} (${year}).` : `(${year}).`;
  return `${head} ${a.title}. ${a.journal_name ?? ''}${vol}${pages}. ${a.url ?? ''}`.replace(/\s+/g, ' ').trim();
}

export function formatBibtex(a) {
  const authors = authorList(a);
  const family = (authors[0] ?? 'anon').split(/\s+/)[0].replace(/[^\p{L}\p{N}]/gu, '');
  const key = `${family || 'anon'}${a.year ?? ''}_${a.id}`;
  const esc = (s) => String(s).replace(/[{}]/g, '');
  const volume = cleanVolIssue(a.volume);
  const issue = cleanVolIssue(a.issue);
  const pagesVal = cleanPages(a.pages);
  const fields = [
    ['author', authors.map(esc).join(' and ')],
    ['title', `{${esc(a.title)}}`],
    ['journal', a.journal_name && esc(a.journal_name)],
    ['year', a.year],
    ['volume', volume],
    ['number', issue],
    ['pages', pagesVal && pagesVal.replace(/[-–]/, '--')],
    ['issn', a.issn],
    ['url', a.url],
  ].filter(([, v]) => v);
  return `@article{${key},\n${fields.map(([k, v]) => `  ${k} = {${v}}`).join(',\n')}\n}`;
}

/** Algerian / Arabic university academic citation style. */
export function formatArabic(a) {
  const authors = authorList(a);
  let authorStr = '';
  if (authors.length === 1) authorStr = authors[0];
  else if (authors.length === 2) authorStr = `${authors[0]} و${authors[1]}`;
  else if (authors.length === 3) authorStr = `${authors[0]}، ${authors[1]}، و${authors[2]}`;
  else if (authors.length > 3) authorStr = `${authors[0]} وآخرون`;

  const cleanTitle = String(a.title ?? '').replace(/[.،؛:]+$/g, '').trim();
  const volume = cleanVolIssue(a.volume);
  const issue = cleanVolIssue(a.issue);
  const pagesVal = cleanPages(a.pages);
  const parts = [];
  if (authorStr) parts.push(authorStr);
  parts.push(`«${cleanTitle}»`);
  if (a.journal_name) parts.push(a.journal_name.trim());
  if (volume) parts.push(`المجلد ${volume}`);
  if (issue) parts.push(`العدد ${issue}`);
  if (a.year) parts.push(String(a.year));
  if (pagesVal) parts.push(`ص ص ${pagesVal}`);
  const body = `${parts.join('، ')}.`;
  return a.url ? `${body} ${a.url}` : body;
}

export function formatCitation(a, style = 'apa') {
  if (style === 'bibtex') return formatBibtex(a);
  if (style === 'arabic') return formatArabic(a);
  return formatApa(a);
}

export const CITE_NOTE = 'ترتيب الاسم مستنتج تلقائياً، تحقق منه في صفحة المقال الأصلية.';
