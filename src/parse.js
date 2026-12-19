// HTML parsers & data cleaners for ASJP pages (journals, articles, domains, and live search).
import * as cheerio from 'cheerio';
import { hasArabic, normalize } from './normalize.js';

const BASE = 'https://asjp.cerist.dz';
export const cleanText = (s = '') =>
  String(s ?? '')
    .replace(/\u0640+/g, '') // remove Arabic tatweel/kashida
    .replace(/\s+/g, ' ')
    .trim();
const clean = cleanText;

/** Normalize volume/issue strings: treat "", "0", "00" and whitespace as NULL. */
export function cleanVolIssue(v) {
  if (v === undefined || v === null) return null;
  const s = cleanText(v);
  if (!s || /^0+$/.test(s)) return null;
  return s;
}

function toIso(dmy) {
  const m = /(\d{2})-(\d{2})-(\d{4})/.exec(dmy);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

export function guessLang(title) {
  if (hasArabic(title)) return 'ar';
  return /\b(le|la|les|des|du|de|et|pour|dans|une|un|sur|au|aux)\b/i.test(title) ? 'fr' : 'en';
}

// Strip academic titles as whole words only (never stripping prefixes inside names like "Driss").
const TITLE_PATTERNS = [
  // Arabic compound dotted abbreviations: أ.د. / أ.د / أ. د. / ا.د
  /(?<![\p{L}\p{N}.])[أا]\s*\.\s*د\s*\.(?:\s*)/gu,
  /(?<![\p{L}\p{N}.])[أا]\s*\.\s*د(?![\p{L}\p{N}])/gu,
  // Arabic dotted doctor abbreviation: د. (not preceded by a dot, so compound abbreviations like "ط.د." are not half-stripped)
  /(?<![\p{L}\p{N}.])د\s*\.(?:\s*)/gu,
  // Arabic full-word academic titles (handles both ة and ه endings)
  /(?<![\p{L}\p{N}])(?:الدكتور[ةه]?|دكتور[ةه]?|الأستاذ[ةه]?|الاستاذ[ةه]?|أستاذ[ةه]?|استاذ[ةه]?)(?![\p{L}\p{N}])/gu,
  // Latin dotted abbreviations: Prof. / Pr. / Dr.
  /(?<![\p{L}\p{N}.])(?:Prof|Pr|Dr)\.(?:\s*)/giu,
  // Latin whole-word titles: Associate Professor / Assistant Professor / Professor / Prof / Pr / Dr
  /(?<![\p{L}\p{N}])(?:Associate\s+Professor|Assistant\s+Professor|Professor|Prof|Pr|Dr)(?![\p{L}\p{N}])/giu,
];

export function stripAuthorTitles(raw = '') {
  let s = cleanText(raw);
  if (!s) return '';
  let prev;
  do {
    prev = s;
    for (const rx of TITLE_PATTERNS) {
      s = s.replace(rx, ' ');
    }
    s = s.replace(/\s+/g, ' ').replace(/^[\s\-–—:/.,]+|[\s\-–—:/,]+$/g, '').trim();
  } while (s !== prev);
  return s;
}

const AR_CONSONANT_MAP = {
  ب: 'b',
  ت: 't', ط: 't', ة: 't',
  ث: 's', س: 's', ص: 's', ش: 's',
  ج: 'z', ز: 'z', ذ: 'z', ظ: 'z',
  ح: 'h', خ: 'h', ه: 'h',
  د: 'd', ض: 'd',
  ر: 'r',
  ف: 'f',
  ق: 'k', ك: 'k', غ: 'k',
  ل: 'l',
  م: 'm',
  ن: 'n',
};

function arabicConsonants(str) {
  const out = [];
  for (const ch of normalize(str)) {
    const mapped = AR_CONSONANT_MAP[ch];
    if (mapped) out.push(mapped);
  }
  return out;
}

function latinConsonants(str) {
  const s = normalize(str)
    .replace(/dj/g, 'z')
    .replace(/ch|sh/g, 's')
    .replace(/kh|gh/g, 'h')
    .replace(/ph/g, 'f')
    .replace(/th/g, 't')
    .replace(/([a-z])\1+/g, '$1');
  const map = {
    b: 'b', p: 'b',
    t: 't',
    s: 's', c: 'k',
    z: 'z', j: 'z', g: 'k',
    h: 'h',
    d: 'd',
    r: 'r',
    f: 'f', v: 'f',
    k: 'k', q: 'k',
    l: 'l',
    m: 'm',
    n: 'n',
  };
  const out = [];
  for (const ch of s) {
    if (map[ch]) out.push(map[ch]);
  }
  return out;
}

function consonantCompat(x, y) {
  return (
    x === y ||
    (x === 'z' && (y === 'k' || y === 's')) ||
    (x === 's' && (y === 'k' || y === 'z')) ||
    (x === 'h' && y === 'k') ||
    (x === 'k' && y === 'h')
  );
}

/**
 * Order-preserving Longest Common Subsequence similarity normalized by the LONGER consonant
 * sequence (`Math.max`), so a short surname like "العربي" ([l,r,b]) cannot falsely match a
 * longer unrelated given name like "Abdelkader" ([b,d,l,k,d,r]).
 */
function consonantSimilarity(arStr, latStr) {
  const a = arabicConsonants(arStr);
  const b = latinConsonants(latStr);
  if (!a.length || !b.length) return 0;

  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      if (consonantCompat(a[i - 1], b[j - 1])) {
        dp[i][j] = dp[i - 1][j - 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i - 1][j], dp[i][j - 1]);
      }
    }
  }
  return dp[m][n] / Math.max(m, n);
}

/**
 * If a single author entry contains both Arabic and Latin forms of the same person
 * (e.g. "نبو Nebbou Ismail إسماعيل" or "لحول Lahouel"), return the Arabic form as `main`
 * and the Latin form as `alt`. If unsure (e.g. missing given name in Arabic or different names),
 * keep the original untouched.
 */
export function splitBilingualAuthor(name) {
  const cleaned = cleanText(name);
  if (!cleaned) return { main: '', alt: null };
  const hasAr = /[\u0600-\u06FF]/.test(cleaned);
  const hasLat = /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(cleaned);
  if (!hasAr || !hasLat) return { main: cleaned, alt: null };

  // Strip separator punctuation like "/" or parentheses between bilingual forms
  const tokens = cleaned
    .replace(/[\/()[\]|]+/g, ' ')
    .split(/\s+/)
    .map((t) => t.replace(/^[.\-–—:]+|[.\-–—:]+$/g, ''))
    .filter(Boolean);

  const arTokens = [];
  const latTokens = [];
  for (const t of tokens) {
    const tAr = /[\u0600-\u06FF]/.test(t);
    const tLat = /[A-Za-zÀ-ÖØ-öø-ÿ]/.test(t);
    if (tAr && tLat) return { main: cleaned, alt: null }; // mixed within one token: unsure
    if (tAr) arTokens.push(t);
    else if (tLat) latTokens.push(t);
  }

  if (!arTokens.length || !latTokens.length) return { main: cleaned, alt: null };
  // Never drop Latin when Arabic only has 1 word while Latin has 2+ words (would lose given/family name)
  if (arTokens.length === 1 && latTokens.length >= 2) return { main: cleaned, alt: null };
  if (Math.abs(arTokens.length - latTokens.length) > 2) return { main: cleaned, alt: null };

  const arName = arTokens.join(' ');
  const latName = latTokens.join(' ');
  const sim = Math.max(
    consonantSimilarity(arName, latName),
    // Also check reversed family/given order when both sides have 2+ tokens
    arTokens.length >= 2 && latTokens.length >= 2
      ? consonantSimilarity(arName, [...latTokens].reverse().join(' '))
      : 0,
  );
  if (sim < 0.65) return { main: cleaned, alt: null };

  return { main: arName, alt: latName };
}

/**
 * Clean author lists and return structured `{ authors, authorsAlt, authorsRaw }`:
 * - strips academic titles (whole words only)
 * - separates Arabic+Latin duplicates of the same person (keeps Arabic in authors, Latin in authorsAlt)
 * - removes tatweel and collapses whitespace
 * - deduplicates repeated author entries
 */
export function cleanAuthorsDetailed(raw) {
  const authorsRaw = raw ? String(raw).replace(/\s+/g, ' ').trim() : null;
  if (!authorsRaw) return { authors: null, authorsAlt: null, authorsRaw: null };

  const parts = authorsRaw.split(/[;،,]/).map((s) => s.trim()).filter(Boolean);
  const out = [];
  const alts = [];
  const seen = new Set();
  const seenAlt = new Set();

  for (const part of parts) {
    const noTitle = stripAuthorTitles(part);
    if (!noTitle) continue;
    const { main, alt } = splitBilingualAuthor(noTitle);
    const key = normalize(main);
    if (!key) continue;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(main);
    }
    if (alt) {
      const altKey = normalize(alt);
      if (altKey && !seenAlt.has(altKey)) {
        seenAlt.add(altKey);
        alts.push(alt);
      }
    }
  }
  return {
    authors: out.length ? out.join('; ') : null,
    authorsAlt: alts.length ? alts.join('; ') : null,
    authorsRaw,
  };
}

/** Deduplicate, strip titles, and normalize author lists. */
export function cleanAuthors(raw) {
  return cleanAuthorsDetailed(raw).authors;
}

/**
 * Clean & repair ASJP keyword strings:
 * - repairs ASJP's upstream server bug where the Arabic letter "و" inside words was replaced
 *   with " ; " (e.g. "المقا ; لة" -> "المقاولة", "التك ; ين" -> "التكوين", "المسؤ ; لية" -> "المسؤولية")
 * - splits on ; ؛ ، , and deduplicates
 * - drops stray 1-character noise fragments
 */
const BROKEN_WAW_SUFFIX =
  '(?:لوجي[ةا]?|ماتي?ة?|لي[ةا]|يات|رين|رات|لات|نات|دات|ل[ةي]|ين|ي[ةقردلمعفس]|د[ةي]|م[ةي]|ون|ات|ني[ة]?|ري[ة]?|تي[ة]?|قي[ة]?|بي[ة]?|[أإآا-ية])';
const BROKEN_WAW_RX = new RegExp(`([أإآا-ي]{2,})\\s*[;؛]\\s*(${BROKEN_WAW_SUFFIX})(?=$|[\\s;؛،,])`, 'gu');

export function cleanKeywords(raw) {
  if (!raw) return null;
  let text = String(raw)
    .replace(/([أإآا-ي]ؤ)\s*[;؛،,]\s*([أإآا-ي]{2,})/gu, '$1و$2')
    .replace(BROKEN_WAW_RX, '$1و$2');

  const parts = text.split(/[;؛،,\n]+/).map(clean).filter((p) => p.length >= 2);
  const out = [];
  const seen = new Set();
  for (const p of parts) {
    const key = normalize(p);
    if (!key || key.length < 2 || seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out.length ? out.join('; ') : null;
}

const LABELS = /(Received date|Date de r[ée]ception|Date de publication|Publication date|تاريخ الارسال|تاريخ الإرسال|تاريخ النشر|\bpages\b|\bص\s+\d)/i;

export function parseJournalPage(html, journalId) {
  const $ = cheerio.load(html);
  const h1 = $('h1 a[href*="PresentationRevue"]').first().text() || $('h1').first().text();
  const journal = { id: Number(journalId), name: clean(h1) || null };

  const articles = [];
  let volume = null;
  let volumeYear = null;
  let issue = null;

  $('h2, h3, h4').each((_, el) => {
    const tag = el.tagName.toLowerCase();
    const text = clean($(el).text());
    if (tag === 'h2') {
      volume = cleanVolIssue(/(\d+)/.exec(text)?.[1] ?? null);
      volumeYear = /\b(19|20)\d{2}\b/.exec(text)?.[0] ?? null;
      return;
    }
    if (tag === 'h3') {
      issue = cleanVolIssue(/(\d+)/.exec(text)?.[1] ?? null);
      return;
    }
    const link = $(el).find('a[href*="/article/"]').first();
    const id = /\/article\/(\d+)/.exec(link.attr('href') ?? '')?.[1];
    if (!id) return;

    const title = clean(link.text());
    const rest = text.replace(title, '').trim();
    const cut = rest.search(LABELS);
    const authorPart = cut === -1 ? rest : rest.slice(0, cut);
    const { authors, authorsAlt, authorsRaw } = cleanAuthorsDetailed(authorPart);

    const dates = [...rest.matchAll(/\d{2}-\d{2}-\d{4}/g)].map((m) => m[0]);
    const pubDate = dates.length ? toIso(dates[dates.length - 1]) : null;
    const pages = /(?:pages|ص)\s*(\d+\s*[-–]\s*\d+)/i.exec(rest)?.[1]?.replace(/\s+/g, '') ?? null;

    articles.push({
      id: Number(id),
      journal_id: journal.id,
      journal_name: journal.name,
      title,
      authors,
      authors_raw: authorsRaw,
      authors_alt: authorsAlt,
      volume,
      issue,
      year: pubDate ? Number(pubDate.slice(0, 4)) : volumeYear ? Number(volumeYear) : null,
      pub_date: pubDate,
      pages,
      lang: guessLang(title),
      url: `${BASE}/en/article/${id}`,
    });
  });

  return { journal, articles };
}

const meta = ($, name) => $(`meta[name="${name}"]`).attr('content');

/** Details only. Author emails (present on the page) are intentionally never read or stored. */
export function parseArticlePage(html) {
  const $ = cheerio.load(html);
  let abstract = null;
  $('h2, h3, h4').each((_, el) => {
    if (abstract) return;
    if (/^(r[ée]sum[ée]|abstract|الملخص|ملخص)(?=$|[\s:：])/i.test(clean($(el).text()))) {
      abstract = clean($(el).nextUntil('h1, h2, h3, h4').text());
    }
  });
  if (!abstract) abstract = clean(meta($, 'description') ?? '') || null;
  if (abstract && abstract.length > 4000) abstract = abstract.slice(0, 4000);

  return {
    title: clean(meta($, 'citation_title') ?? '') || null,
    abstract,
    keywords: cleanKeywords(meta($, 'citation_keywords')),
    issn: meta($, 'citation_issn') ?? null,
    pdf_url: meta($, 'citation_pdf_url') ?? null,
    lang: meta($, 'citation_language') ?? null,
    journal_name: clean(meta($, 'citation_journal_title') ?? '') || null,
  };
}

/** Parse ASJP's /indexdomaines/ajax response into [{ id, name, path }]. */
export function parseDomainListPage(html) {
  const $ = cheerio.load(html);
  const out = [];
  const seen = new Set();
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') ?? '';
    const m = /\/en\/(\d+[^"'#\s]*_\d+)$/.exec(href);
    if (!m) return;
    const path = `/en/${m[1]}`;
    if (seen.has(path)) return;
    seen.add(path);
    out.push({ id: Number(/^(\d+)/.exec(m[1])[1]), name: clean($(el).text()), path });
  });
  return out;
}

/** Parse an ASJP domain listing page (e.g. /en/26_213_Loi_1) into journals + pagination paths. */
export function parseDomainJournalsPage(html) {
  const $ = cheerio.load(html);
  const journals = [];
  const seen = new Set();
  $('a[href*="PresentationRevue/"]').each((_, el) => {
    const id = /PresentationRevue\/(\d+)/.exec($(el).attr('href') ?? '')?.[1];
    const name = clean($(el).text());
    if (!id || !name || seen.has(id)) return;
    seen.add(id);
    journals.push({ id: Number(id), name });
  });
  const nextPages = [];
  const seenPages = new Set();
  $('.pagination a[href], ul.pagination a[href]').each((_, el) => {
    const href = $(el).attr('href') ?? '';
    const m = /\/en\/(.+_\d+)$/.exec(href);
    if (!m) return;
    const path = `/en/${encodeURI(decodeURI(m[1]))}`;
    if (seenPages.has(path)) return;
    seenPages.add(path);
    nextPages.push(path);
  });
  return { journals, nextPages };
}

/** Parse ASJP's live general search HTML (/en/rechercheGeneral) into article objects. */
export function parseLiveSearchPage(html) {
  const $ = cheerio.load(html);
  const articles = [];
  const seen = new Set();

  $('table').each((_, tbl) => {
    const link = $(tbl).find('a[href*="/article/"]').first();
    const id = /\/article\/(\d+)/.exec(link.attr('href') ?? '')?.[1];
    if (!id || seen.has(id)) return;
    const title = clean(link.text());
    if (!title || title.length < 4) return;
    seen.add(id);

    let abstract = null;
    let authors = null;
    let authors_raw = null;
    let authors_alt = null;
    let journal_name = null;
    let journal_id = null;
    let year = null;
    let pub_date = null;

    $(tbl).find('tbody tr').each((__, tr) => {
      const label = clean($(tr).find('th').first().text());
      const cell = $(tr).find('td').first();
      if (!cell.length) return;
      cell.find('oooo.point').remove();
      const val = clean(cell.text());
      if (/^(الملخص|ملخص|abstract|r[ée]sum[ée])/i.test(label) && val) {
        abstract = val.slice(0, 4000);
      } else if (/^(المؤلف|المؤلفون|author|auteur)/i.test(label) && val) {
        const cleanedA = cleanAuthorsDetailed(val);
        authors = cleanedA.authors;
        authors_raw = cleanedA.authorsRaw;
        authors_alt = cleanedA.authorsAlt;
      } else if (/^(المجلة|journal|revue)/i.test(label) && val) {
        journal_name = val;
        const jHref = cell.find('a[href*="PresentationRevue/"], a[href*="Articles/"]').attr('href') ?? '';
        const jId = /(?:PresentationRevue|Articles)\/(\d+)/.exec(jHref)?.[1];
        if (jId) journal_id = Number(jId);
      } else if (/^(تاريخ|date|ann[ée]e|year)/i.test(label) && val) {
        pub_date = toIso(val);
        year = pub_date ? Number(pub_date.slice(0, 4)) : Number(/\b(19|20)\d{2}\b/.exec(val)?.[0] ?? 0) || null;
      }
    });

    if (!journal_name) {
      const jLink = $(tbl).find('a[href*="PresentationRevue/"], a[href*="Articles/"]').first();
      if (jLink.length) {
        journal_name = clean(jLink.text()) || null;
        const jId = /(?:PresentationRevue|Articles)\/(\d+)/.exec(jLink.attr('href') ?? '')?.[1];
        if (jId) journal_id = Number(jId);
      }
    }
    if (!year) {
      const mY = /\b(19|20)\d{2}\b/.exec($(tbl).text());
      if (mY) year = Number(mY[0]);
    }

    articles.push({
      id: Number(id),
      journal_id,
      journal_name,
      title,
      authors,
      authors_raw,
      authors_alt,
      year,
      pub_date,
      lang: guessLang(title),
      abstract,
      url: `${BASE}/en/article/${id}`,
    });
  });

  return articles;
}
