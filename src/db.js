import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { getDomainInfo, inferArticleDomain, resolveDomain } from './domains.js';
import { queryGroups, searchText } from './normalize.js';
import { cleanAuthors, cleanKeywords } from './parse.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS journals (
  id INTEGER PRIMARY KEY,
  name TEXT,
  domain TEXT,
  crawled_at TEXT
);
CREATE TABLE IF NOT EXISTS articles (
  id INTEGER PRIMARY KEY,
  journal_id INTEGER,
  journal_name TEXT,
  domain TEXT,
  title TEXT NOT NULL,
  authors TEXT,
  volume TEXT,
  issue TEXT,
  year INTEGER,
  pub_date TEXT,
  pages TEXT,
  lang TEXT,
  keywords TEXT,
  abstract TEXT,
  issn TEXT,
  url TEXT,
  pdf_url TEXT,
  detail_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_articles_year ON articles(year);
CREATE INDEX IF NOT EXISTS idx_articles_journal ON articles(journal_id);
CREATE INDEX IF NOT EXISTS idx_articles_lang ON articles(lang);
`;

const FTS_SCHEMA = `
CREATE VIRTUAL TABLE IF NOT EXISTS articles_fts USING fts5(
  title, authors, keywords, abstract,
  tokenize = 'unicode61 remove_diacritics 2'
);
`;

function detectFts5(db) {
  try {
    const row = db.prepare("SELECT sqlite_compileoption_used('ENABLE_FTS5') AS ok").get();
    if (row && Number(row.ok) === 1) return true;
  } catch { /* fall through */ }
  try {
    db.exec('CREATE VIRTUAL TABLE temp.__fts5_check USING fts5(x); DROP TABLE temp.__fts5_check;');
    return true;
  } catch {
    return false;
  }
}

function migrateSchema(db) {
  const jCols = db.prepare('PRAGMA table_info(journals)').all().map((c) => c.name);
  if (!jCols.includes('domain')) db.exec('ALTER TABLE journals ADD COLUMN domain TEXT;');
  db.exec('CREATE INDEX IF NOT EXISTS idx_journals_domain ON journals(domain);');

  const aCols = db.prepare('PRAGMA table_info(articles)').all().map((c) => c.name);
  if (!aCols.includes('domain')) db.exec('ALTER TABLE articles ADD COLUMN domain TEXT;');
  db.exec('CREATE INDEX IF NOT EXISTS idx_articles_domain ON articles(domain);');
}

/** Optional cloud bootstrap: if ASJP_DB_URL is configured and local DB is missing, download it once. */
export async function ensureDbReady(path = process.env.ASJP_DB || 'data/asjp.db') {
  if (path === ':memory:' || existsSync(path) || !process.env.ASJP_DB_URL) return path;
  mkdirSync(dirname(path), { recursive: true });
  const res = await fetch(process.env.ASJP_DB_URL, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`Failed to download ASJP_DB_URL (${res.status})`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(path, buf);
  return path;
}

export function openDb(path = process.env.ASJP_DB || 'data/asjp.db', { fts5 = true } = {}) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  migrateSchema(db);
  db._hasFts5 = fts5 ? detectFts5(db) : false;
  if (db._hasFts5) db.exec(FTS_SCHEMA);
  return db;
}

const n = (v) => (v === undefined || v === '' ? null : v);

export function upsertJournal(db, { id, name, domain }) {
  const resolved = domain ? resolveDomain(domain) : null;
  db.prepare(
    `INSERT INTO journals (id, name, domain, crawled_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = COALESCE(excluded.name, name),
       domain = COALESCE(excluded.domain, domain),
       crawled_at = excluded.crawled_at`,
  ).run(id, n(name), n(resolved), new Date().toISOString());
}

export function upsertArticle(db, a) {
  const authors = a.authors ? cleanAuthors(a.authors) : null;
  const keywords = a.keywords ? cleanKeywords(a.keywords) : null;
  let journalDomain = null;
  if (a.journal_id) {
    journalDomain = db.prepare('SELECT domain FROM journals WHERE id = ?').get(a.journal_id)?.domain ?? null;
  }
  const articleDomain = a.domain
    ? resolveDomain(a.domain)
    : inferArticleDomain({
        title: a.title,
        keywords: keywords ?? '',
        abstract: a.abstract ?? '',
        journalName: a.journal_name ?? '',
        journalDomain,
      });

  db.prepare(
    `INSERT INTO articles (id, journal_id, journal_name, domain, title, authors, volume, issue, year,
                           pub_date, pages, lang, keywords, abstract, issn, url, pdf_url, detail_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       journal_id = COALESCE(excluded.journal_id, journal_id),
       journal_name = COALESCE(excluded.journal_name, journal_name),
       domain = COALESCE(excluded.domain, domain),
       title = excluded.title,
       authors = COALESCE(excluded.authors, authors),
       volume = COALESCE(excluded.volume, volume),
       issue = COALESCE(excluded.issue, issue),
       year = COALESCE(excluded.year, year),
       pub_date = COALESCE(excluded.pub_date, pub_date),
       pages = COALESCE(excluded.pages, pages),
       lang = COALESCE(excluded.lang, lang),
       keywords = COALESCE(excluded.keywords, keywords),
       abstract = COALESCE(excluded.abstract, abstract),
       issn = COALESCE(excluded.issn, issn),
       url = COALESCE(excluded.url, url),
       pdf_url = COALESCE(excluded.pdf_url, pdf_url),
       detail_at = COALESCE(excluded.detail_at, detail_at)`,
  ).run(
    a.id, n(a.journal_id), n(a.journal_name), n(articleDomain), a.title, n(authors), n(a.volume), n(a.issue),
    n(a.year), n(a.pub_date), n(a.pages), n(a.lang), n(keywords), n(a.abstract), n(a.issn),
    n(a.url), n(a.pdf_url), n(a.detail_at),
  );
  refreshFts(db, a.id);
}

/** Clean existing rows in-place (dedupe authors, repair keywords, infer article-level domains). */
export function cleanAndClassifyExisting(db) {
  const rows = db
    .prepare(
      `SELECT a.id, a.title, a.authors, a.keywords, a.abstract, a.journal_name, a.domain, j.domain AS journal_domain
       FROM articles a LEFT JOIN journals j ON j.id = a.journal_id`,
    )
    .all();
  const upd = db.prepare('UPDATE articles SET authors = ?, keywords = ?, domain = ? WHERE id = ?');
  let updated = 0;
  inTransaction(db, () => {
    for (const r of rows) {
      const nextAuthors = r.authors ? cleanAuthors(r.authors) : null;
      const nextKeywords = r.keywords ? cleanKeywords(r.keywords) : null;
      const nextDomain = inferArticleDomain({
        title: r.title,
        keywords: nextKeywords ?? '',
        abstract: r.abstract ?? '',
        journalName: r.journal_name ?? '',
        journalDomain: r.journal_domain,
      });
      if (nextAuthors !== r.authors || nextKeywords !== r.keywords || nextDomain !== r.domain) {
        upd.run(n(nextAuthors), n(nextKeywords), n(nextDomain), r.id);
        refreshFts(db, r.id);
        updated++;
      }
    }
  });
  return updated;
}

function refreshFts(db, id) {
  if (!db._hasFts5) return;
  const row = db.prepare('SELECT title, authors, keywords, abstract FROM articles WHERE id = ?').get(id);
  db.prepare('DELETE FROM articles_fts WHERE rowid = ?').run(id);
  db.prepare('INSERT INTO articles_fts (rowid, title, authors, keywords, abstract) VALUES (?, ?, ?, ?, ?)').run(
    id, searchText(row.title), searchText(row.authors), searchText(row.keywords), searchText(row.abstract),
  );
}

export function inTransaction(db, fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

export function getArticle(db, id) {
  return (
    db
      .prepare(
        `SELECT a.*, COALESCE(a.domain, j.domain) AS domain
         FROM articles a LEFT JOIN journals j ON j.id = a.journal_id
         WHERE a.id = ?`,
      )
      .get(id) ?? null
  );
}

export function getArticlesByIds(db, ids) {
  const unique = [...new Set(ids.map(Number).filter(Number.isInteger))];
  if (!unique.length) return [];
  const placeholders = unique.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT a.*, COALESCE(a.domain, j.domain) AS domain
       FROM articles a LEFT JOIN journals j ON j.id = a.journal_id
       WHERE a.id IN (${placeholders})`,
    )
    .all(...unique);
  const byId = new Map(rows.map((r) => [r.id, r]));
  return unique.map((id) => byId.get(id)).filter(Boolean);
}

export function stats(db) {
  return {
    articles: db.prepare('SELECT COUNT(*) c FROM articles').get().c,
    journals: db.prepare('SELECT COUNT(*) c FROM journals').get().c,
    domains: db.prepare('SELECT COUNT(DISTINCT COALESCE(a.domain, j.domain)) c FROM articles a LEFT JOIN journals j ON j.id = a.journal_id WHERE COALESCE(a.domain, j.domain) IS NOT NULL').get().c,
  };
}

export function detailedStats(db) {
  const base = stats(db);
  const meta = db
    .prepare(
      `SELECT SUM(CASE WHEN abstract IS NOT NULL AND abstract != '' THEN 1 ELSE 0 END) AS with_abstracts,
              MIN(year) AS min_year,
              MAX(year) AS max_year
       FROM articles`,
    )
    .get();
  const langs = db
    .prepare(`SELECT COALESCE(LOWER(lang), 'unknown') AS lang, COUNT(*) AS count FROM articles GROUP BY COALESCE(LOWER(lang), 'unknown') ORDER BY count DESC`)
    .all();
  return {
    ...base,
    fts5_enabled: Boolean(db._hasFts5),
    with_abstracts: meta?.with_abstracts ?? 0,
    year_range: meta?.min_year ? { from: meta.min_year, to: meta.max_year } : null,
    languages: Object.fromEntries(langs.map((l) => [l.lang, l.count])),
    by_domain: listDomains(db),
  };
}

export function listDomains(db) {
  const rows = db
    .prepare(
      `SELECT COALESCE(a.domain, j.domain, 'unclassified') AS slug,
              COUNT(DISTINCT a.journal_id) AS journals,
              COUNT(a.id) AS articles
       FROM articles a
       LEFT JOIN journals j ON j.id = a.journal_id
       GROUP BY COALESCE(a.domain, j.domain, 'unclassified')
       ORDER BY articles DESC`,
    )
    .all();
  return rows.map((r) => {
    const info = getDomainInfo(r.slug);
    return {
      slug: r.slug,
      name_ar: info?.name_ar ?? (r.slug === 'unclassified' ? 'غير مصنّف' : r.slug),
      name_fr: info?.name_fr ?? r.slug,
      plan_style: info?.plan_style ?? 'binary',
      journals: r.journals,
      articles: r.articles,
    };
  });
}

export function listJournals(db, { domain, limit = 50 } = {}) {
  const resolved = domain ? resolveDomain(domain) : null;
  return db
    .prepare(
      `SELECT j.id, j.name, j.domain, j.crawled_at, COUNT(a.id) AS articles
       FROM journals j
       LEFT JOIN articles a ON a.journal_id = j.id
       WHERE (? IS NULL OR j.domain = ? OR EXISTS (SELECT 1 FROM articles ax WHERE ax.journal_id = j.id AND ax.domain = ?))
       GROUP BY j.id
       ORDER BY articles DESC, j.id ASC
       LIMIT ?`,
    )
    .all(resolved, resolved, resolved, limit);
}

/** Score and rank candidate rows using exact IDF + distinct concept coverage + field weights. */
function rankCandidates(rows, groups, { limit, requireAll }) {
  const prepared = rows.map((r) => ({
    row: r,
    title: searchText(r.title).split(' ').filter(Boolean),
    keywords: searchText(r.keywords).split(' ').filter(Boolean),
    authors: searchText(r.authors).split(' ').filter(Boolean),
    abstract: searchText(r.abstract).split(' ').filter(Boolean),
  }));

  const matchesTerm = (words, term) => words.some((w) => w.startsWith(term));
  const fieldMatch = (words, group) => {
    if (matchesTerm(words, group.primary)) return 1.0;
    for (let i = 1; i < group.terms.length; i++) {
      if (matchesTerm(words, group.terms[i])) return 0.85;
    }
    return 0;
  };

  // Document frequency per query group -> rare terms (e.g. "تكوين") outweigh ubiquitous terms ("موسسات")
  const N = Math.max(prepared.length, 1);
  const df = groups.map((g) => {
    let c = 0;
    for (const p of prepared) {
      if (
        fieldMatch(p.title, g) ||
        fieldMatch(p.keywords, g) ||
        fieldMatch(p.authors, g) ||
        fieldMatch(p.abstract, g)
      ) c++;
    }
    return c;
  });
  const idf = df.map((c) => Math.log(1 + N / (1 + c)) + 0.5);

  const scored = [];
  for (const p of prepared) {
    let matchedGroups = 0;
    let fieldScore = 0;
    for (let i = 0; i < groups.length; i++) {
      const g = groups[i];
      const w = idf[i];
      const t = fieldMatch(p.title, g);
      const k = fieldMatch(p.keywords, g);
      const a = fieldMatch(p.authors, g);
      const b = fieldMatch(p.abstract, g);
      if (t || k || a || b) {
        matchedGroups++;
        fieldScore += (t * 12 + k * 6 + a * 3 + b * 1.5) * w;
      }
    }
    if ((requireAll && matchedGroups === groups.length) || (!requireAll && matchedGroups > 0)) {
      // Strong coverage bonus so matching more distinct concepts always outranks matching fewer
      const total = matchedGroups * 30 + fieldScore;
      scored.push({ ...p.row, score: -total, matched_groups: matchedGroups });
    }
  }
  scored.sort((a, b) => a.score - b.score || (b.year ?? 0) - (a.year ?? 0));
  return scored.slice(0, limit);
}

function runSearchFts(db, ftsQuery, { yearFrom, yearTo, domain, journalId, lang, limit }) {
  const resolvedDomain = domain ? resolveDomain(domain) : null;
  const normalizedLang = lang ? String(lang).trim().toLowerCase().slice(0, 2) : null;
  return db
    .prepare(
      `SELECT a.*, COALESCE(a.domain, j.domain) AS domain, bm25(articles_fts, 10.0, 3.0, 5.0, 1.0) AS score
       FROM articles_fts
       JOIN articles a ON a.id = articles_fts.rowid
       LEFT JOIN journals j ON j.id = a.journal_id
       WHERE articles_fts MATCH ?
         AND (? IS NULL OR a.year >= ?)
         AND (? IS NULL OR a.year <= ?)
         AND (? IS NULL OR COALESCE(a.domain, j.domain) = ?)
         AND (? IS NULL OR a.journal_id = ?)
         AND (? IS NULL OR LOWER(a.lang) = ?)
       ORDER BY score
       LIMIT ?`,
    )
    .all(
      ftsQuery,
      yearFrom ?? null, yearFrom ?? null,
      yearTo ?? null, yearTo ?? null,
      resolvedDomain, resolvedDomain,
      journalId ?? null, journalId ?? null,
      normalizedLang, normalizedLang,
      limit,
    );
}

function runSearchFallback(db, groups, { yearFrom, yearTo, domain, journalId, lang, limit }) {
  const resolvedDomain = domain ? resolveDomain(domain) : null;
  const normalizedLang = lang ? String(lang).trim().toLowerCase().slice(0, 2) : null;
  const rows = db
    .prepare(
      `SELECT a.*, COALESCE(a.domain, j.domain) AS domain
       FROM articles a
       LEFT JOIN journals j ON j.id = a.journal_id
       WHERE (? IS NULL OR a.year >= ?)
         AND (? IS NULL OR a.year <= ?)
         AND (? IS NULL OR COALESCE(a.domain, j.domain) = ?)
         AND (? IS NULL OR a.journal_id = ?)
         AND (? IS NULL OR LOWER(a.lang) = ?)`,
    )
    .all(
      yearFrom ?? null, yearFrom ?? null,
      yearTo ?? null, yearTo ?? null,
      resolvedDomain, resolvedDomain,
      journalId ?? null, journalId ?? null,
      normalizedLang, normalizedLang,
    );

  let out = rankCandidates(rows, groups, { limit, requireAll: true });
  if (!out.length && groups.length > 1) {
    out = rankCandidates(rows, groups, { limit, requireAll: false });
  }
  return out;
}

/**
 * Search titles/authors/keywords/abstracts with stop-word removal, academic synonyms,
 * IDF + coverage-weighted ranking, and automatic fallback when SQLite lacks FTS5.
 */
export function search(db, { query, yearFrom, yearTo, domain, journalId, lang, limit = 8 }) {
  const groups = queryGroups(query);
  if (!groups.length) return [];
  const opts = { yearFrom, yearTo, domain, journalId, lang, limit };

  if (db._hasFts5) {
    try {
      const groupExpr = (g) => (g.terms.length === 1 ? `"${g.terms[0]}"*` : `(${g.terms.map((t) => `"${t}"*`).join(' OR ')})`);
      const andExpr = groups.map(groupExpr).join(' AND ');
      let rows = runSearchFts(db, andExpr, { ...opts, limit: Math.max(limit * 3, 24) });
      if (rows.length) {
        return rankCandidates(rows, groups, { limit, requireAll: true });
      }
      if (groups.length > 1) {
        const orExpr = groups.map(groupExpr).join(' OR ');
        rows = runSearchFts(db, orExpr, { ...opts, limit: Math.max(limit * 8, 60) });
        if (rows.length) return rankCandidates(rows, groups, { limit, requireAll: false });
      }
      return [];
    } catch (e) {
      if (!/fts5|no such module|no such table/i.test(e.message)) throw e;
      db._hasFts5 = false;
    }
  }
  return runSearchFallback(db, groups, opts);
}
