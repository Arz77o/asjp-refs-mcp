import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { getDomainInfo, resolveDomain } from './domains.js';
import { searchText } from './normalize.js';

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
  const cols = db.prepare('PRAGMA table_info(journals)').all().map((c) => c.name);
  if (!cols.includes('domain')) {
    db.exec('ALTER TABLE journals ADD COLUMN domain TEXT;');
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_journals_domain ON journals(domain);');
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
  db.prepare(
    `INSERT INTO articles (id, journal_id, journal_name, title, authors, volume, issue, year,
                           pub_date, pages, lang, keywords, abstract, issn, url, pdf_url, detail_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       journal_id = COALESCE(excluded.journal_id, journal_id),
       journal_name = COALESCE(excluded.journal_name, journal_name),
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
    a.id, n(a.journal_id), n(a.journal_name), a.title, n(a.authors), n(a.volume), n(a.issue),
    n(a.year), n(a.pub_date), n(a.pages), n(a.lang), n(a.keywords), n(a.abstract), n(a.issn),
    n(a.url), n(a.pdf_url), n(a.detail_at),
  );
  refreshFts(db, a.id);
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
        `SELECT a.*, j.domain AS domain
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
      `SELECT a.*, j.domain AS domain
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
    domains: db.prepare('SELECT COUNT(DISTINCT domain) c FROM journals WHERE domain IS NOT NULL').get().c,
  };
}

export function listDomains(db) {
  const rows = db
    .prepare(
      `SELECT COALESCE(j.domain, 'unclassified') AS slug,
              COUNT(DISTINCT j.id) AS journals,
              COUNT(a.id) AS articles
       FROM journals j
       LEFT JOIN articles a ON a.journal_id = j.id
       GROUP BY COALESCE(j.domain, 'unclassified')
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
       WHERE (? IS NULL OR j.domain = ?)
       GROUP BY j.id
       ORDER BY articles DESC, j.id ASC
       LIMIT ?`,
    )
    .all(resolved, resolved, limit);
}

function runSearch(db, ftsQuery, { yearFrom, yearTo, domain, journalId, lang, limit }) {
  const resolvedDomain = domain ? resolveDomain(domain) : null;
  const normalizedLang = lang ? String(lang).trim().toLowerCase().slice(0, 2) : null;
  return db
    .prepare(
      `SELECT a.*, j.domain AS domain, bm25(articles_fts, 10.0, 3.0, 5.0, 1.0) AS score
       FROM articles_fts
       JOIN articles a ON a.id = articles_fts.rowid
       LEFT JOIN journals j ON j.id = a.journal_id
       WHERE articles_fts MATCH ?
         AND (? IS NULL OR a.year >= ?)
         AND (? IS NULL OR a.year <= ?)
         AND (? IS NULL OR j.domain = ?)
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

function runSearchFallback(db, tokens, { yearFrom, yearTo, domain, journalId, lang, limit }) {
  const resolvedDomain = domain ? resolveDomain(domain) : null;
  const normalizedLang = lang ? String(lang).trim().toLowerCase().slice(0, 2) : null;
  const rows = db
    .prepare(
      `SELECT a.*, j.domain AS domain
       FROM articles a
       LEFT JOIN journals j ON j.id = a.journal_id
       WHERE (? IS NULL OR a.year >= ?)
         AND (? IS NULL OR a.year <= ?)
         AND (? IS NULL OR j.domain = ?)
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

  const hasPrefix = (words, tok) => words.some((w) => w.startsWith(tok));
  const scoreRows = (requireAll) => {
    const scored = [];
    for (const r of rows) {
      const tWords = searchText(r.title).split(' ').filter(Boolean);
      const kWords = searchText(r.keywords).split(' ').filter(Boolean);
      const aWords = searchText(r.authors).split(' ').filter(Boolean);
      const bWords = searchText(r.abstract).split(' ').filter(Boolean);
      let matched = 0;
      let score = 0;
      for (const tok of tokens) {
        let hit = false;
        if (hasPrefix(tWords, tok)) { score += 10; hit = true; }
        if (hasPrefix(kWords, tok)) { score += 5; hit = true; }
        if (hasPrefix(aWords, tok)) { score += 3; hit = true; }
        if (hasPrefix(bWords, tok)) { score += 1; hit = true; }
        if (hit) matched++;
      }
      if ((requireAll && matched === tokens.length) || (!requireAll && matched > 0)) {
        scored.push({ ...r, score: -score });
      }
    }
    scored.sort((a, b) => a.score - b.score || (b.year ?? 0) - (a.year ?? 0));
    return scored.slice(0, limit);
  };

  let out = scoreRows(true);
  if (!out.length && tokens.length > 1) out = scoreRows(false);
  return out;
}

/** Search titles/authors/keywords/abstracts. Uses FTS5 when compiled into SQLite, else falls back cleanly. */
export function search(db, { query, yearFrom, yearTo, domain, journalId, lang, limit = 8 }) {
  const tokens = searchText(query).split(' ').filter(Boolean).map((t) => t.replace(/"/g, ''));
  if (!tokens.length) return [];
  const opts = { yearFrom, yearTo, domain, journalId, lang, limit };
  if (db._hasFts5) {
    try {
      let rows = runSearch(db, tokens.map((t) => `"${t}"*`).join(' AND '), opts);
      if (!rows.length && tokens.length > 1) {
        rows = runSearch(db, tokens.map((t) => `"${t}"*`).join(' OR '), opts);
      }
      return rows;
    } catch (e) {
      if (!/fts5|no such module|no such table/i.test(e.message)) throw e;
      db._hasFts5 = false;
    }
  }
  return runSearchFallback(db, tokens, opts);
}
