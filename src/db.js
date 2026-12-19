import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { DEFAULT_OVERRIDES_PATH, classifyJournalDomain, getDomainInfo, inferArticleDomain, loadJournalDomainOverrides, resolveDomain } from './domains.js';
import { queryGroups, searchText } from './normalize.js';
import { cleanAuthorsDetailed, cleanKeywords, cleanText, cleanVolIssue } from './parse.js';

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
  authors_raw TEXT,
  authors_alt TEXT,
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
  if (!aCols.includes('authors_raw')) db.exec('ALTER TABLE articles ADD COLUMN authors_raw TEXT;');
  if (!aCols.includes('authors_alt')) db.exec('ALTER TABLE articles ADD COLUMN authors_alt TEXT;');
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

export function upsertJournal(db, { id, name, domain, overrides } = {}) {
  const cleanedName = name ? cleanText(name) : null;
  const resolved = classifyJournalDomain({
    id,
    name: cleanedName ?? '',
    fallbackDomain: domain,
    overrides,
  });
  db.prepare(
    `INSERT INTO journals (id, name, domain, crawled_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       name = COALESCE(excluded.name, name),
       domain = COALESCE(excluded.domain, domain),
       crawled_at = excluded.crawled_at`,
  ).run(id, n(cleanedName), n(resolved), new Date().toISOString());
}

export function upsertArticle(db, a) {
  const cleanedTitle = cleanText(a.title);
  const rawAuthorSource = a.authors_raw ?? a.authors;
  const cleanedAuthors = rawAuthorSource ? cleanAuthorsDetailed(rawAuthorSource) : { authors: null, authorsAlt: null, authorsRaw: null };
  const authors = cleanedAuthors.authors;
  const authorsRaw = a.authors_raw ?? cleanedAuthors.authorsRaw;
  const authorsAlt = a.authors_alt ?? cleanedAuthors.authorsAlt;
  const keywords = a.keywords ? cleanKeywords(a.keywords) : null;
  const volume = cleanVolIssue(a.volume);
  const issue = cleanVolIssue(a.issue);

  let journalRow = null;
  if (a.journal_id) {
    journalRow = db.prepare('SELECT name, domain FROM journals WHERE id = ?').get(a.journal_id) ?? null;
  }
  const journalName = journalRow?.name ?? (a.journal_name ? cleanText(a.journal_name) : null);
  const journalDomain = journalRow?.domain ?? null;

  const articleDomain = journalDomain
    ? resolveDomain(journalDomain)
    : a.domain
      ? resolveDomain(a.domain)
      : inferArticleDomain({
          title: cleanedTitle,
          keywords: keywords ?? '',
          abstract: a.abstract ?? '',
          journalName: journalName ?? '',
          journalDomain: null,
        });

  db.prepare(
    `INSERT INTO articles (id, journal_id, journal_name, domain, title, authors, authors_raw, authors_alt, volume, issue, year,
                           pub_date, pages, lang, keywords, abstract, issn, url, pdf_url, detail_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       journal_id = COALESCE(excluded.journal_id, journal_id),
       journal_name = COALESCE(excluded.journal_name, journal_name),
       domain = COALESCE(excluded.domain, domain),
       title = excluded.title,
       authors = COALESCE(excluded.authors, authors),
       authors_raw = COALESCE(authors_raw, excluded.authors_raw),
       authors_alt = CASE WHEN excluded.authors IS NOT NULL THEN excluded.authors_alt ELSE authors_alt END,
       volume = COALESCE(excluded.volume, NULLIF(NULLIF(volume, ''), '0')),
       issue = COALESCE(excluded.issue, NULLIF(NULLIF(issue, ''), '0')),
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
    a.id, n(a.journal_id), n(journalName), n(articleDomain), cleanedTitle, n(authors), n(authorsRaw), n(authorsAlt),
    n(volume), n(issue), n(a.year), n(a.pub_date), n(a.pages), n(a.lang), n(keywords), n(a.abstract), n(a.issn),
    n(a.url), n(a.pdf_url), n(a.detail_at),
  );
  refreshFts(db, a.id);
}

/**
 * Idempotent migration for existing DB rows:
 * - Cleans journal names (removes tatweel, collapses whitespace) and classifies journal domains
 *   using normalized name matching + data/journal_domains.json overrides.
 * - Preserves original authors in authors_raw, cleans titles/bilingual duplicates into authors + authors_alt.
 * - Cleans tatweel/whitespace in titles and journal_name, repairs keywords, converts "0"/"" volume/issue to NULL.
 * - Syncs article domains to their journal's domain and refreshes FTS5 rows.
 */
export function cleanAndClassifyExistingDetailed(db, { overrides } = {}) {
  const overridePath = process.env.ASJP_JOURNAL_DOMAINS || DEFAULT_OVERRIDES_PATH;
  const overrideMap = overrides ?? loadJournalDomainOverrides(overridePath);
  const domainPairsBefore = db
    .prepare(
      `SELECT COUNT(*) AS c FROM (
         SELECT DISTINCT a.journal_id, COALESCE(a.domain, j.domain, 'unclassified') AS d
         FROM articles a LEFT JOIN journals j ON j.id = a.journal_id
         WHERE a.journal_id IS NOT NULL
       )`,
    )
    .get().c;
  const journalRows = db.prepare('SELECT id, name, domain FROM journals').all();
  const updJournal = db.prepare('UPDATE journals SET name = ?, domain = ? WHERE id = ?');
  const journalInfoById = new Map();
  let journalsUpdated = 0;
  let articlesUpdated = 0;

  inTransaction(db, () => {
    for (const j of journalRows) {
      const nextName = j.name ? cleanText(j.name) : null;
      const nextDomain = classifyJournalDomain({
        id: j.id,
        name: nextName ?? '',
        fallbackDomain: j.domain,
        overrides: overrideMap,
      });
      journalInfoById.set(j.id, { name: nextName, domain: nextDomain });
      if (nextName !== j.name || nextDomain !== j.domain) {
        updJournal.run(n(nextName), n(nextDomain), j.id);
        journalsUpdated++;
      }
    }

    const articleRows = db
      .prepare(
        `SELECT id, journal_id, journal_name, domain, title, authors, authors_raw, authors_alt,
                volume, issue, keywords, abstract
         FROM articles`,
      )
      .all();
    const updArticle = db.prepare(
      `UPDATE articles
       SET journal_name = ?, domain = ?, title = ?, authors = ?, authors_raw = ?, authors_alt = ?,
           volume = ?, issue = ?, keywords = ?
       WHERE id = ?`,
    );

    for (const r of articleRows) {
      const jInfo = r.journal_id ? journalInfoById.get(r.journal_id) : null;
      const nextTitle = cleanText(r.title);
      const nextJournalName = jInfo?.name ?? (r.journal_name ? cleanText(r.journal_name) : null);
      const rawSource = r.authors_raw ?? r.authors;
      const cleanedA = rawSource ? cleanAuthorsDetailed(rawSource) : { authors: null, authorsAlt: null, authorsRaw: null };
      const nextAuthors = cleanedA.authors;
      const nextAuthorsRaw = r.authors_raw ?? cleanedA.authorsRaw;
      const nextAuthorsAlt = cleanedA.authorsAlt;
      const nextVolume = cleanVolIssue(r.volume);
      const nextIssue = cleanVolIssue(r.issue);
      const nextKeywords = r.keywords ? cleanKeywords(r.keywords) : null;
      const nextDomain = jInfo?.domain
        ?? inferArticleDomain({
          title: nextTitle,
          keywords: nextKeywords ?? '',
          abstract: r.abstract ?? '',
          journalName: nextJournalName ?? '',
          journalDomain: null,
        });

      if (
        nextJournalName !== r.journal_name ||
        nextDomain !== r.domain ||
        nextTitle !== r.title ||
        nextAuthors !== r.authors ||
        nextAuthorsRaw !== r.authors_raw ||
        nextAuthorsAlt !== r.authors_alt ||
        nextVolume !== r.volume ||
        nextIssue !== r.issue ||
        nextKeywords !== r.keywords
      ) {
        updArticle.run(
          n(nextJournalName),
          n(nextDomain),
          nextTitle,
          n(nextAuthors),
          n(nextAuthorsRaw),
          n(nextAuthorsAlt),
          n(nextVolume),
          n(nextIssue),
          n(nextKeywords),
          r.id,
        );
        refreshFts(db, r.id);
        articlesUpdated++;
      }
    }
  });
  const journalsTotal = db.prepare('SELECT COUNT(*) AS c FROM journals').get().c;
  const journalsWithArticles = db
    .prepare('SELECT COUNT(DISTINCT journal_id) AS c FROM articles WHERE journal_id IS NOT NULL')
    .get().c;
  const domainPairsAfter = db
    .prepare(
      `SELECT COUNT(*) AS c FROM (
         SELECT DISTINCT a.journal_id, COALESCE(j.domain, a.domain, 'unclassified') AS d
         FROM articles a LEFT JOIN journals j ON j.id = a.journal_id
         WHERE a.journal_id IS NOT NULL
       )`,
    )
    .get().c;

  return {
    journalsUpdated,
    articlesUpdated,
    totalUpdated: journalsUpdated + articlesUpdated,
    overridesLoaded: Object.keys(overrideMap).length,
    overridesPath: overrides ? 'custom' : overridePath,
    journals: {
      total: journalsTotal,
      with_articles: journalsWithArticles,
      empty: journalsTotal - journalsWithArticles,
      domain_pairs_before: domainPairsBefore,
      domain_pairs_after: domainPairsAfter,
    },
  };
}

export function cleanAndClassifyExisting(db, opts = {}) {
  return cleanAndClassifyExistingDetailed(db, opts).totalUpdated;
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
        `SELECT a.*, COALESCE(j.domain, a.domain) AS domain, COALESCE(j.name, a.journal_name) AS journal_name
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
      `SELECT a.*, COALESCE(j.domain, a.domain) AS domain, COALESCE(j.name, a.journal_name) AS journal_name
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
    domains: db.prepare('SELECT COUNT(DISTINCT COALESCE(j.domain, a.domain)) c FROM articles a LEFT JOIN journals j ON j.id = a.journal_id WHERE COALESCE(j.domain, a.domain) IS NOT NULL').get().c,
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
      `SELECT COALESCE(j.domain, a.domain, 'unclassified') AS slug,
              COUNT(DISTINCT a.journal_id) AS journals,
              COUNT(a.id) AS articles
       FROM articles a
       LEFT JOIN journals j ON j.id = a.journal_id
       GROUP BY COALESCE(j.domain, a.domain, 'unclassified')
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
       WHERE (? IS NULL OR j.domain = ? OR j.domain = 'multidisciplinary')
       GROUP BY j.id
       ORDER BY CASE WHEN ? IS NOT NULL AND j.domain = ? THEN 0 ELSE 1 END, articles DESC, j.id ASC
       LIMIT ?`,
    )
    .all(resolved, resolved, resolved, resolved, limit);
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
  scored.sort((a, b) => a.score - b.score || (b.year ?? 0) - (a.year ?? 0) || a.id - b.id);
  return scored.slice(0, limit);
}

function runSearchFts(db, ftsQuery, { yearFrom, yearTo, domain, journalId, lang, limit }) {
  const resolvedDomain = domain ? resolveDomain(domain) : null;
  const normalizedLang = lang ? String(lang).trim().toLowerCase().slice(0, 2) : null;
  return db
    .prepare(
      `SELECT a.*, COALESCE(j.domain, a.domain) AS domain, COALESCE(j.name, a.journal_name) AS journal_name,
              bm25(articles_fts, 10.0, 3.0, 5.0, 1.0) AS score
       FROM articles_fts
       JOIN articles a ON a.id = articles_fts.rowid
       LEFT JOIN journals j ON j.id = a.journal_id
       WHERE articles_fts MATCH ?
         AND (? IS NULL OR a.year >= ?)
         AND (? IS NULL OR a.year <= ?)
         AND (? IS NULL OR COALESCE(j.domain, a.domain) = ? OR COALESCE(j.domain, a.domain) = 'multidisciplinary')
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

function runSearchFallback(db, groups, { yearFrom, yearTo, domain, journalId, lang, limit, allowOrFallback = true }) {
  const resolvedDomain = domain ? resolveDomain(domain) : null;
  const normalizedLang = lang ? String(lang).trim().toLowerCase().slice(0, 2) : null;
  const rows = db
    .prepare(
      `SELECT a.*, COALESCE(j.domain, a.domain) AS domain, COALESCE(j.name, a.journal_name) AS journal_name
       FROM articles a
       LEFT JOIN journals j ON j.id = a.journal_id
       WHERE (? IS NULL OR a.year >= ?)
         AND (? IS NULL OR a.year <= ?)
         AND (? IS NULL OR COALESCE(j.domain, a.domain) = ? OR COALESCE(j.domain, a.domain) = 'multidisciplinary')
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
  if (!out.length && allowOrFallback && groups.length > 1) {
    out = rankCandidates(rows, groups, { limit, requireAll: false });
  }
  return out;
}

/**
 * Search titles/authors/keywords/abstracts with stop-word removal, academic synonyms,
 * IDF + coverage-weighted ranking, and automatic fallback when SQLite lacks FTS5.
 */
export function search(
  db,
  {
    query,
    yearFrom,
    yearTo,
    domain,
    journalId,
    lang,
    limit = 8,
    allowOrFallback = true,
    expandSynonyms = true,
    stripStopWords = true,
  },
) {
  const groups = queryGroups(query, { expandSynonyms, stripStopWords });
  if (!groups.length) return [];
  const opts = { yearFrom, yearTo, domain, journalId, lang, limit, allowOrFallback };

  if (db._hasFts5) {
    try {
      const groupExpr = (g) => (g.terms.length === 1 ? `"${g.terms[0]}"*` : `(${g.terms.map((t) => `"${t}"*`).join(' OR ')})`);
      const andExpr = groups.map(groupExpr).join(' AND ');
      let rows = runSearchFts(db, andExpr, { ...opts, limit: Math.max(limit * 3, 24) });
      if (rows.length) {
        return rankCandidates(rows, groups, { limit, requireAll: true });
      }
      if (allowOrFallback && groups.length > 1) {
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
