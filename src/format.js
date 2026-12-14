// Shared text rendering of search results for MCP and the HTTP API.
import { domainLabel } from './domains.js';

export function renderResult(a, { withAbstract = false } = {}) {
  const domainTag = a.domain ? ` [${domainLabel(a.domain)}]` : '';
  const lines = [
    `[${a.id}] ${a.title}${domainTag}`,
    `  ${a.authors ?? 'مؤلف غير معروف'} — ${a.journal_name ?? ''}${a.year ? `, ${a.year}` : ''}${a.volume ? `, vol. ${a.volume}` : ''}${a.issue ? `(${a.issue})` : ''}${a.pages ? `, pp. ${a.pages}` : ''}`,
    `  ${a.url}`,
  ];
  if (a.keywords) lines.push(`  Keywords: ${a.keywords}`);
  if (withAbstract && a.abstract) lines.push(`  Abstract: ${a.abstract}`);
  return lines.join('\n');
}
