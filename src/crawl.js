// Usage:
//   pnpm crawl --journals 63,523 [--domain economics]      index specific journals
//   pnpm crawl --domain starter [--per-domain 6]           index active journals across the 4 starter fields
//   pnpm crawl --domain economics,law [--per-domain 8]     index active journals for specific fields
//   pnpm crawl --domains-list                              show canonical domains (and live ASJP domains)
//   pnpm crawl --all [--from 1 --to 1000]                  index every journal id in the range
//   pnpm crawl --details --limit 200                       fetch abstracts/keywords for articles that lack them
// Options: --delay 1500 (ms between requests), --min-articles 5, --max-pages 4.
// Set ASJP_CONTACT=you@example.com so ASJP admins can reach you.
import { AsjpClient, fetchArticleDetails } from './asjp.js';
import { cleanAndClassifyExistingDetailed, inTransaction, openDb, stats, upsertArticle, upsertJournal } from './db.js';
import { DOMAINS, STARTER_DOMAINS, getDomainInfo, resolveDomain } from './domains.js';
import { parseDomainJournalsPage, parseDomainListPage, parseJournalPage } from './parse.js';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, def) => {
  const i = args.indexOf(`--${name}`);
  return i === -1 ? def : args[i + 1];
};

const db = openDb();
const client = new AsjpClient({ delayMs: Number(opt('delay', 1500)) });

async function crawlJournal(id, { domain = null, minArticles = 1 } = {}) {
  const html = await client.getHtml(`/en/Articles/${id}`);
  if (!html) {
    console.log(`journal ${id}: not found`);
    return 0;
  }
  const { journal, articles } = parseJournalPage(html, id);
  if (articles.length < minArticles) {
    console.log(`journal ${id} (${journal.name ?? 'unknown'}): skipped (${articles.length} articles < ${minArticles})`);
    return 0;
  }
  inTransaction(db, () => {
    upsertJournal(db, { ...journal, domain });
    for (const a of articles) upsertArticle(db, a);
  });
  console.log(`journal ${id} [${domain ?? '-'}] (${journal.name}): ${articles.length} articles`);
  return articles.length;
}

function pagePath(basePath, pageNum) {
  return basePath.replace(/_\d+$/, `_${pageNum}`);
}

async function crawlDomain(slug, { perDomain, minArticles, startPage, maxPages }) {
  const info = getDomainInfo(slug);
  if (!info) {
    console.error(`Unknown domain "${slug}". Available: ${DOMAINS.map((d) => d.slug).join(', ')}`);
    return;
  }
  const existingIds = new Set(db.prepare('SELECT id FROM journals').all().map((r) => r.id));
  console.log(`\n=== Discovering journals for ${info.slug} (${info.name_ar}) ===`);
  const candidates = [];
  const seen = new Set();

  for (const basePath of info.asjp_paths) {
    for (let p = startPage; p < startPage + maxPages; p++) {
      const path = pagePath(basePath, p);
      try {
        const html = await client.getHtml(path);
        if (!html) break;
        const { journals } = parseDomainJournalsPage(html);
        if (!journals.length) break;
        for (const j of journals) {
          if (!seen.has(j.id) && !existingIds.has(j.id)) {
            seen.add(j.id);
            candidates.push(j);
          }
        }
      } catch (e) {
        console.log(`domain page ${path} failed: ${e.message}`);
        break;
      }
      if (candidates.length >= perDomain * 3) break;
    }
    if (candidates.length >= perDomain * 3) break;
  }

  console.log(`Found ${candidates.length} candidate journal(s) for ${info.slug}; crawling up to ${perDomain} active journals...`);
  let indexed = 0;
  for (const j of candidates) {
    if (indexed >= perDomain) break;
    try {
      const count = await crawlJournal(j.id, { domain: info.slug, minArticles });
      if (count > 0) indexed++;
    } catch (e) {
      console.log(`journal ${j.id} failed: ${e.message}`);
    }
  }
  console.log(`Domain ${info.slug}: indexed ${indexed} active journal(s).`);
}

if (flag('clean')) {
  const m = cleanAndClassifyExistingDetailed(db);
  const j = m.journals;
  console.log(
    `cleaned/reclassified ${m.totalUpdated} row(s) (journals_updated=${m.journalsUpdated}, articles_updated=${m.articlesUpdated}, overrides_loaded=${m.overridesLoaded}) | journals_total=${j.total} with_articles=${j.with_articles} empty=${j.empty} domain_pairs_before=${j.domain_pairs_before} domain_pairs_after=${j.domain_pairs_after}`,
  );
} else if (flag('domains-list')) {
  console.log('Canonical domains:');
  for (const d of DOMAINS) {
    console.log(`  - ${d.slug}: ${d.name_ar} (${d.name_fr}) [plan: ${d.plan_style}]`);
  }
  try {
    const html = await client.getHtml('/indexdomaines/ajax');
    if (html) {
      const live = parseDomainListPage(html);
      console.log(`\nLive ASJP domains (${live.length}):`);
      for (const l of live) console.log(`  - [${l.id}] ${l.name} => ${l.path}`);
    }
  } catch (e) {
    console.log(`(Could not fetch live ASJP domain list: ${e.message})`);
  }
} else if (flag('details')) {
  const limit = Number(opt('limit', 100));
  const rows = db.prepare('SELECT id FROM articles WHERE detail_at IS NULL ORDER BY year DESC LIMIT ?').all(limit);
  for (const { id } of rows) {
    try {
      await fetchArticleDetails(db, id, client);
      console.log(`details ${id} ok`);
    } catch (e) {
      console.log(`details ${id} failed: ${e.message}`);
    }
  }
} else if (opt('domain', '') && !opt('journals', '')) {
  const raw = String(opt('domain', ''));
  const slugs = raw === 'starter'
    ? STARTER_DOMAINS
    : raw.split(',').map((s) => resolveDomain(s)).filter(Boolean);
  const perDomain = Number(opt('per-domain', 8));
  const minArticles = Number(opt('min-articles', 5));
  const startPage = Number(opt('start-page', 1));
  const maxPages = Number(opt('max-pages', 4));
  for (const slug of slugs) {
    await crawlDomain(slug, { perDomain, minArticles, startPage, maxPages });
  }
} else {
  const domainTag = opt('domain', null) ? resolveDomain(opt('domain', null)) : null;
  const ids = flag('all')
    ? Array.from({ length: Number(opt('to', 1000)) - Number(opt('from', 1)) + 1 }, (_, i) => Number(opt('from', 1)) + i)
    : String(opt('journals', '')).split(',').map(Number).filter(Boolean);
  if (!ids.length) {
    console.error('Nothing to do. Use --domain starter | --domain economics,law | --journals 63,523 | --all | --details | --domains-list');
    process.exit(1);
  }
  for (const id of ids) {
    try {
      await crawlJournal(id, { domain: domainTag, minArticles: 1 });
    } catch (e) {
      console.log(`journal ${id} failed: ${e.message}`);
    }
  }
}
console.log('done', stats(db));
