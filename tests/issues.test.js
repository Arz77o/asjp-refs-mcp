import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createAppHandler } from '../src/api.js';
import { CITE_NOTE, formatApa, formatArabic, formatBibtex } from '../src/cite.js';
import { cleanAndClassifyExisting, cleanAndClassifyExistingDetailed, getArticle, inTransaction, listJournals, openDb, upsertArticle, upsertJournal } from '../src/db.js';
import { classifyJournalDomain } from '../src/domains.js';
import { exportJournalsCsv } from '../src/export-journals.js';
import { renderResult } from '../src/format.js';
import { cleanAuthorsDetailed, cleanText, cleanVolIssue } from '../src/parse.js';
import { evaluateCandidate, extractConcepts, matchesConceptInText, prepareResearchPlan } from '../src/research.js';

const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');
const REAL_DB = fileURLToPath(new URL('../data/asjp.db', import.meta.url));

function seedRegressionFixtureDb(dbPath) {
  const db = openDb(dbPath);
  inTransaction(db, () => {
    upsertJournal(db, { id: 63, name: 'مجلة العلوم الاقتصادية وعلوم التسيير', domain: 'economics' });
    upsertJournal(db, { id: 590, name: 'دراسات إقتصادية', domain: 'cs_tech' });
    upsertJournal(db, { id: 623, name: 'أبحاث إقتصادية معاصرة', domain: 'cs_tech' });
    upsertJournal(db, { id: 755, name: 'Séminaire Mathématique de Béjaia', domain: 'cs_tech' });
    upsertJournal(db, { id: 796, name: 'مجلة البيبان للدراسات القانونية والسياسية', domain: 'law' });
    upsertJournal(db, { id: 823, name: 'مجـــــــــــــــــــــــلة المشكلة الاقـــــــــــــــــــتصادية والتنمية', domain: 'economics' });
    upsertJournal(db, { id: 834, name: 'مجلة العلوم وافاق المعارف', domain: 'law' });
    upsertJournal(db, { id: 881, name: 'المجلة الدولية للدراسات الإنسانية', domain: 'economics' });

    upsertArticle(db, {
      id: 185085, journal_id: 823, title: 'التسويق الالكتروني كآلية لدخول الأسواق الدولية',
      authors: 'نورالدين جليد; ياسين جليد', volume: '0', issue: '0', year: 2021, pages: '91-117',
      lang: 'ar', url: 'https://asjp.cerist.dz/en/article/185085',
    });
    upsertArticle(db, {
      id: 189084, journal_id: 63, title: 'التسويق الالكتروني وآلية حماية المستهلك',
      authors: 'نبو Nebbou Ismail إسماعيل; جرادة Djerada Lakhdar لخضر', volume: '10', issue: '1', year: 2021,
      lang: 'ar', url: 'https://asjp.cerist.dz/en/article/189084',
    });
    upsertArticle(db, {
      id: 123778, journal_id: 623, title: 'دور التسويق الفيروسي في اتخاذ قرار الشراء -دراسة حالة مؤسسة اوريفليم-',
      authors: 'عائشة بوعامر', volume: '2', issue: '2', year: 2019, pages: '81-101', lang: 'ar',
      url: 'https://asjp.cerist.dz/en/article/123778',
    });
    upsertArticle(db, {
      id: 144827, journal_id: 63, title: 'بين حدة النزاع و درجة التوافق بين الأزواج في صنع قرار الشراء',
      authors: 'Bouali Soufyane; Douha Selma', volume: '20', issue: '2', year: 2020, pages: '369-378', lang: 'ar',
      url: 'https://asjp.cerist.dz/en/article/144827',
    });
    upsertArticle(db, {
      id: 212105, journal_id: 63, title: 'الصورة الإعلانية وأثرها على قرارات الشراء لدى المستهلكين',
      authors: 'باحث تجريبي', volume: '12', issue: '2', year: 2022, lang: 'ar',
      url: 'https://asjp.cerist.dz/en/article/212105',
    });
    upsertArticle(db, {
      id: 219192, journal_id: 63, title: 'مدى تأثير تغليف المنتجات الغذائية على سلوك المستهلك الجزائري',
      authors: 'باحث رابع', volume: '10', issue: '1', year: 2022, lang: 'ar',
      url: 'https://asjp.cerist.dz/en/article/219192',
    });
    upsertArticle(db, {
      id: 255046, journal_id: 623, title: 'سلوك المستهلك الجزائري تجاه التجارة الرقمية',
      authors: 'باحث ثالث', volume: '7', issue: '2', year: 2024, lang: 'ar',
      url: 'https://asjp.cerist.dz/en/article/255046',
    });
    upsertArticle(db, {
      id: 238152, journal_id: 881, title: 'النظرية العامة للقرار الإداري في ظل المستجدات الإلكترونية',
      authors: 'خليفي وردة', volume: '2', issue: '2', year: 2023, pages: '121-132',
      lang: 'ar', url: 'https://asjp.cerist.dz/en/article/238152',
    });
    upsertArticle(db, {
      id: 263843, journal_id: 63, title: 'دراسة اقتصادية حول المؤسسات',
      authors: 'العربي Abdelkader', volume: '5', issue: '1', year: 2024, lang: 'ar',
      url: 'https://asjp.cerist.dz/en/article/263843',
    });
    upsertArticle(db, {
      id: 275697, journal_id: 63, title: 'سلوك المستهلك الجزائري اتجاه التحول نحو أدوات الذكاء الاصطناعي',
      authors: 'باحث ثان', volume: '14', issue: '1', year: 2024, lang: 'ar',
      url: 'https://asjp.cerist.dz/en/article/275697',
    });
    upsertArticle(db, {
      id: 282096, journal_id: 63,
      title: 'فعالية التسويق الإلكتروني للخدمات عبر شبكات التواصل الاجتماعي: دراسة ميدانية على عيّنة من الوكالات الإشهارية بولاية عنابة',
      authors: 'بدبودي سهام', volume: '25', issue: '2', year: 2025, pages: '178-192',
      lang: 'ar', url: 'https://asjp.cerist.dz/en/article/282096',
    });
  });
  cleanAndClassifyExisting(db);
  return db;
}

/**
 * Open a temp copy of data/asjp.db when present (preserving WAL state), or a deterministic
 * regression fixture DB on fresh clones/CI where gitignored data/asjp.db is absent.
 * Always call `cleanup()` in `finally`.
 */
function openTestDb() {
  const dir = mkdtempSync(join(tmpdir(), 'asjp-issues-'));
  const dbPath = join(dir, 'asjp.db');
  let db;
  let isRealDb = false;

  if (existsSync(REAL_DB)) {
    copyFileSync(REAL_DB, dbPath);
    for (const ext of ['-wal', '-shm']) {
      if (existsSync(`${REAL_DB}${ext}`)) copyFileSync(`${REAL_DB}${ext}`, `${dbPath}${ext}`);
    }
    db = openDb(dbPath);
    isRealDb = true;
  } else {
    db = seedRegressionFixtureDb(dbPath);
  }

  return {
    db,
    dir,
    dbPath,
    isRealDb,
    cleanup() {
      try { db.close(); } catch { /* ignore */ }
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

async function callMcpTool(baseUrl, name, args = {}) {
  const res = await fetch(`${baseUrl}/mcp`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  });
  assert.equal(res.status, 200);
  const raw = await res.text();
  const dataLine = raw
    .split('\n')
    .find((l) => l.startsWith('data:'));
  const parsed = JSON.parse(dataLine ? dataLine.slice(5).trim() : raw);
  return parsed.result;
}

test('Issue 1: journal domain normalization, overrides, multidisciplinary filter semantics, and CSV export', () => {
  // Auto-classification uses normalize() on journal names even without overrides
  assert.equal(classifyJournalDomain({ id: 590, name: 'دراسات إقتصادية', fallbackDomain: 'cs_tech', overrides: {} }), 'economics');
  assert.equal(classifyJournalDomain({ id: 623, name: 'أبحاث إقتصادية معاصرة', fallbackDomain: 'cs_tech', overrides: {} }), 'economics');
  assert.equal(classifyJournalDomain({ id: 834, name: 'مجلة العلوم وافاق المعارف', fallbackDomain: 'law', overrides: {} }), 'multidisciplinary');
  assert.equal(classifyJournalDomain({ id: 881, name: 'المجلة الدولية للدراسات الإنسانية', fallbackDomain: 'economics', overrides: {} }), 'multidisciplinary');

  // Normalized rules (e.g. قضائي -> قضايي) & discipline keywords beating generic suffixes
  assert.equal(classifyJournalDomain({ id: 9001, name: 'مجلة الاجتهاد القضائي', overrides: {} }), 'law');
  assert.equal(classifyJournalDomain({ id: 9002, name: 'مجلة القانون للدراسات والبحوث', overrides: {} }), 'law');
  assert.equal(classifyJournalDomain({ id: 9003, name: 'مجلة الاقتصاد للبحوث والدراسات', overrides: {} }), 'economics');
  assert.equal(classifyJournalDomain({ id: 9004, name: 'مجلة الشريعة للدراسات والبحوث', overrides: {} }), 'islamic');
  assert.equal(classifyJournalDomain({ id: 9005, name: 'مجلة النور للبحوث والدراسات', overrides: {} }), 'multidisciplinary');

  // Overrides always win over auto-classification
  assert.equal(
    classifyJournalDomain({ id: 881, name: 'المجلة الدولية للدراسات الإنسانية', fallbackDomain: 'economics', overrides: { '881': 'humanities' } }),
    'humanities',
  );

  // On the index: list_journals(domain="economics") includes 590 and 623 (as economics),
  // and 881 & 834 are tagged "multidisciplinary" (included by domain filters per 1d, excluded if overridden to another discipline)
  const ctx = openTestDb();
  try {
    const econ = listJournals(ctx.db, { domain: 'economics', limit: 200 });
    const byId = new Map(econ.map((j) => [j.id, j]));

    assert.equal(byId.get(590)?.domain, 'economics');
    assert.equal(byId.get(623)?.domain, 'economics');
    assert.equal(byId.get(881)?.domain, 'multidisciplinary');
    assert.equal(byId.get(834)?.domain, 'multidisciplinary');
    assert.ok(!byId.has(796), 'law journal 796 must be excluded from economics');
    assert.ok(!byId.has(755), 'cs_tech journal 755 must be excluded from economics');

    // If override file sets 881 and 834 to humanities/law, economics filter excludes them
    cleanAndClassifyExisting(ctx.db, { overrides: { '590': 'economics', '623': 'economics', '881': 'humanities', '834': 'law' } });
    const econAfterOverride = listJournals(ctx.db, { domain: 'economics', limit: 200 });
    const idsAfterOverride = new Set(econAfterOverride.map((j) => j.id));
    assert.ok(idsAfterOverride.has(590));
    assert.ok(idsAfterOverride.has(623));
    assert.ok(!idsAfterOverride.has(881), '881 must be excluded when overridden to humanities');
    assert.ok(!idsAfterOverride.has(834), '834 must be excluded when overridden to law');

    // CSV export writes id,name,domain,article_count
    const csvPath = join(ctx.dir, 'journals.csv');
    const exp = exportJournalsCsv(ctx.db, csvPath);
    assert.ok(exp.count >= 8);
    const lines = readFileSync(csvPath, 'utf8').trim().split('\n');
    assert.equal(lines[0], 'id,name,domain,article_count');
    assert.ok(lines.some((l) => l.startsWith('590,') && l.includes(',economics,')));
  } finally {
    ctx.cleanup();
  }
});

test('Issue 2 & 4: prepare_research_plan filters irrelevant hits, enforces full-title/coverage rules, and fixes gap text', async () => {
  const ctx = openTestDb();
  try {
    const title = 'أثر التسويق الإلكتروني على قرار الشراء لدى المستهلك الجزائري';
    const concepts = extractConcepts(title);
    assert.deepEqual(concepts, ['التسويق الإلكتروني', 'قرار الشراء', 'المستهلك الجزائري']);

    const plan = await prepareResearchPlan(ctx.db, {
      title,
      domain: 'economics',
      fetchAbstracts: false,
    });

    const ids = plan.articles.map((a) => a.id);
    assert.equal(ids.length, new Set(ids).size, 'articles must be deduped by id');
    assert.ok(!ids.includes(238152), 'plan must NOT contain irrelevant article 238152');
    assert.ok(plan.articles.length >= 1, 'plan must return at least 1 relevant article');
    assert.equal(plan.main_concept, 'التسويق الإلكتروني');

    // Every returned article must match the main concept and be strictly ordered by matched concept count desc
    for (let i = 0; i < plan.articles.length; i++) {
      const a = plan.articles[i];
      assert.ok(a.matchedMainConcept, `article ${a.id} must match main concept "${plan.main_concept}"`);
      assert.ok(a.matchedConcepts.includes(plan.main_concept), `article ${a.id} matchedConcepts must include main concept`);
      if (i > 0) {
        assert.ok(
          plan.articles[i - 1].matchedConcepts.length >= a.matchedConcepts.length,
          'articles must be sorted by matched concept count descending',
        );
      }
      if (a.matchedFullTitle || a.matchedAxes.includes('العنوان الكامل')) {
        for (const c of concepts) {
          const inSingleField =
            matchesConceptInText(a.title ?? '', c) ||
            matchesConceptInText(a.keywords ?? '', c) ||
            matchesConceptInText(a.abstract ?? '', c);
          assert.ok(inSingleField, `article ${a.id} labeled العنوان الكامل must contain "${c}"`);
        }
      }
      assert.ok(a.matchedConcepts.length >= 1, `article ${a.id} must match at least 1 whole concept`);
    }
    assert.ok(
      plan.primary_articles.every((a) => a.matchedConcepts.length >= 2),
      'primary_articles must only contain multi-concept matches',
    );
    assert.ok(
      plan.supporting_articles.every((a) => a.matchedConcepts.length === 1),
      'supporting_articles must only contain single-concept matches',
    );
    assert.match(plan.text, /المراجع المساندة — Supporting Refs/);
    assert.match(plan.text, /## مراجع للمحاور الأخرى/);

    // Whole-index per-concept coverage independent of the main-concept filter
    const covByConcept = new Map(plan.coverage.map((c) => [c.concept, c]));
    assert.ok(covByConcept.get('التسويق الإلكتروني')?.count >= 1);
    assert.ok(
      covByConcept.get('قرار الشراء')?.count >= 3,
      `expected coverage(قرار الشراء) >= 3, got ${covByConcept.get('قرار الشراء')?.count}`,
    );
    assert.equal(covByConcept.get('قرار الشراء')?.status, 'covered');
    assert.ok(
      covByConcept.get('المستهلك الجزائري')?.count >= 3,
      `expected coverage(المستهلك الجزائري) >= 3, got ${covByConcept.get('المستهلك الجزائري')?.count}`,
    );
    assert.equal(covByConcept.get('المستهلك الجزائري')?.status, 'covered');

    const otherBuy = plan.other_axes_articles.find((g) => g.concept === 'قرار الشراء');
    const otherCons = plan.other_axes_articles.find((g) => g.concept === 'المستهلك الجزائري');
    assert.ok(otherBuy && otherBuy.articles.length >= 3 && otherBuy.articles.length <= 5);
    assert.ok(otherBuy.articles.some((a) => a.id === 212105), 'other-axis refs for قرار الشراء must include 212105');
    assert.ok(otherCons && otherCons.articles.length >= 3 && otherCons.articles.length <= 5);
    assert.ok(otherCons.articles.some((a) => a.id === 275697), 'other-axis refs for المستهلك الجزائري must include 275697');

    assert.match(plan.text, /الفهرس الحالي يضم \d+ مقال من \d+ مجلة \(من ~300,000 مقال في ASJP\)/);
    assert.match(plan.text, /لم تتوفر مراجع كافية في الفهرس الحالي لهذا المحور/);
    assert.ok(!plan.text.includes('لم تتوفر مراجع كافية في ASJP لهذا المحور'));
    assert.match(plan.text, /asjp\.cerist\.dz/);

    const shortTitle = 'أثر التسويق الإلكتروني على قرار الشراء';
    const shortConcepts = extractConcepts(shortTitle);
    const shortPlan = await prepareResearchPlan(ctx.db, {
      title: shortTitle,
      domain: 'economics',
      fetchAbstracts: false,
    });
    const shortIds = shortPlan.articles.map((a) => a.id);
    assert.ok(!shortIds.includes(144830), 'article 144830 matching 0 concepts must be excluded');
    assert.ok(!shortIds.includes(144832), 'article 144832 matching 0 concepts must be excluded');
    for (const secondaryOnlyId of [212105, 144827, 123778, 135420]) {
      assert.ok(!shortIds.includes(secondaryOnlyId), `article ${secondaryOnlyId} matching only secondary concept must be excluded`);
    }
    for (const a of shortPlan.articles) {
      assert.ok(a.matchedMainConcept, `article ${a.id} must match main concept`);
      if (a.matchedFullTitle || a.matchedAxes.includes('العنوان الكامل')) {
        for (const c of shortConcepts) {
          const inSingleField =
            matchesConceptInText(a.title ?? '', c) ||
            matchesConceptInText(a.keywords ?? '', c) ||
            matchesConceptInText(a.abstract ?? '', c);
          assert.ok(inSingleField, `article ${a.id} labeled العنوان الكامل must match "${c}"`);
        }
      }
    }

    const plan2 = await prepareResearchPlan(ctx.db, { title, domain: 'economics', fetchAbstracts: false });
    assert.deepEqual(plan2.articles.map((a) => a.id), ids, 'ranking must be stable');
  } finally {
    ctx.cleanup();
  }
});

test('Issue 2: single-field concept matching, title/keywords-only coverage, live fallback filters, and post-enrichment re-sort', async () => {
  // Cross-field scattered tokens (قرار in title + شراء in abstract) must NOT falsely match "قرار الشراء"
  const crossField = evaluateCandidate(
    { title: 'قرارات المحكمة العليا', keywords: '', abstract: 'تناولت القضية عقد شراء عقار.' },
    ['قرار الشراء'],
  );
  assert.deepEqual(crossField.matchedConcepts, []);
  assert.equal(crossField.matchedFullTitle, false);
  assert.equal(crossField.planScore, 0);

  const db = openDb(':memory:');
  try {
    upsertJournal(db, { id: 63, name: 'مجلة العلوم الاقتصادية', domain: 'economics' });
    inTransaction(db, () => {
      // Article 1: matches concept ONLY in abstract (must NOT count toward coverage)
      upsertArticle(db, {
        id: 1,
        journal_id: 63,
        title: 'دراسة حول الأداء المالي للمؤسسات',
        abstract: 'تتناول هذه الدراسة دور التسويق الإلكتروني في رفع المبيعات.',
        year: 2024,
        lang: 'ar',
        url: 'https://asjp.cerist.dz/en/article/1',
      });
      // Article 2: matches ALL concepts in title -> must be labeled "العنوان الكامل"
      upsertArticle(db, {
        id: 2,
        journal_id: 63,
        title: 'أثر التسويق الإلكتروني على قرار الشراء لدى المستهلك',
        year: 2025,
        lang: 'ar',
        url: 'https://asjp.cerist.dz/en/article/2',
      });
    });

    const plan = await prepareResearchPlan(db, {
      title: 'أثر التسويق الإلكتروني على قرار الشراء',
      domain: 'economics',
      fetchAbstracts: false,
    });

    const eMarketingCov = plan.coverage.find((c) => c.concept === 'التسويق الإلكتروني');
    assert.equal(eMarketingCov.count, 1);
    assert.equal(eMarketingCov.status, 'weak');

    const a2 = plan.articles.find((a) => a.id === 2);
    assert.equal(a2.matchedFullTitle, true);
    assert.ok(a2.matchedAxes.includes('العنوان الكامل'));

    const a1 = plan.articles.find((a) => a.id === 1);
    assert.ok(a1, 'abstract-only whole-concept hit can remain as lower-ranked candidate');
    assert.equal(a1.matchedFullTitle, false);
    assert.ok(!a1.matchedAxes.includes('العنوان الكامل'));

    // Live fallback respects yearFrom/lang filters & enrichment re-sorts promoted articles
    const mockClient = {
      async liveSearch() {
        return [
          { id: 901, journal_id: 63, title: 'قرار الشراء في الأسواق القديمة', year: 2015, lang: 'ar', url: 'https://asjp.cerist.dz/en/article/901' },
          { id: 902, journal_id: 63, title: 'decision d achat et marketing', year: 2025, lang: 'fr', url: 'https://asjp.cerist.dz/en/article/902' },
        ];
      },
      async getHtml(path) {
        if (path === '/en/article/3') {
          return '<html><head><meta name="citation_keywords" content="التسويق الإلكتروني; قرار الشراء; الولاء الرقمي"></head><body><h3>الملخص</h3><p>التسويق الإلكتروني وقرار الشراء والولاء الرقمي.</p></body></html>';
        }
        return null;
      },
    };
    upsertArticle(db, {
      id: 3, journal_id: 63, title: 'دراسة حول التسويق الإلكتروني الحديث', year: 2026, lang: 'ar',
      url: 'https://asjp.cerist.dz/en/article/3',
    });
    const filteredPlan = await prepareResearchPlan(db, {
      title: 'أثر التسويق الإلكتروني على قرار الشراء والولاء الرقمي',
      domain: 'economics',
      lang: 'ar',
      yearFrom: 2020,
      fetchAbstracts: true,
      client: mockClient,
    });
    assert.ok(!filteredPlan.articles.some((a) => a.id === 901), 'live fallback must respect yearFrom');
    assert.ok(!filteredPlan.articles.some((a) => a.id === 902), 'live fallback must respect lang');
    // Article 3 (2026) enriched with قرار الشراء in keywords should outrank older single-concept hits
    const art3 = filteredPlan.articles.find((a) => a.id === 3);
    assert.ok(art3.matchedConcepts.includes('قرار الشراء'));
    assert.equal(filteredPlan.articles[0].id, 3, 'newly promoted higher-scoring article must move to top after enrichment');
  } finally {
    db.close();
  }
});

test('Issue 3: dirty metadata cleaning (titles, bilingual authors, tatweel, vol/issue 0) and idempotent migration', () => {
  // 1. Academic titles stripped as whole words only
  const t1 = cleanAuthorsDetailed('دكتور نصرالدين عبدالقادر عثمان; الاستاذ الدكتور طارق اسماعيل محمد');
  assert.equal(t1.authors, 'نصرالدين عبدالقادر عثمان; طارق اسماعيل محمد');
  assert.equal(t1.authorsRaw, 'دكتور نصرالدين عبدالقادر عثمان; الاستاذ الدكتور طارق اسماعيل محمد');

  // Ensure whole-word boundary protects names containing "Dr" (e.g. "Driss") & compound abbreviations like "ط.د."
  const tSafe = cleanAuthorsDetailed('Pr. Ahmed Benali; Benlaldj Driss; Prof. Karim; Dr. Aicha; أ.د. كمال حوشين; د.علي سماي; دكتوره سارة');
  assert.equal(tSafe.authors, 'Ahmed Benali; Benlaldj Driss; Karim; Aicha; كمال حوشين; علي سماي; سارة');
  assert.equal(cleanAuthorsDetailed('ط.د. فلة محتال').authors, 'ط.د. فلة محتال');

  // 2. Bilingual Arabic + Latin duplicate of same person -> keep Arabic, store Latin in authorsAlt
  const t2 = cleanAuthorsDetailed('نبو Nebbou Ismail إسماعيل');
  assert.equal(t2.authors, 'نبو إسماعيل');
  assert.equal(t2.authorsAlt, 'Nebbou Ismail');

  // Unsure bilingual cases (different surname+given name or missing given name in Arabic) -> kept as is
  assert.equal(cleanAuthorsDetailed('العربي Abdelkader').authors, 'العربي Abdelkader');
  assert.equal(cleanAuthorsDetailed('العربي Abdelkader').authorsAlt, null);
  assert.equal(cleanAuthorsDetailed('الساسي Helal').authors, 'الساسي Helal');
  assert.equal(cleanAuthorsDetailed('سليماني Slimani Elhocine').authors, 'سليماني Slimani Elhocine');

  // 3. Tatweel removed & whitespace collapsed
  assert.equal(
    cleanText('مجـــــــــــــــــــــــلة المشكلة الاقـــــــــــــــــــتصادية والتنمية'),
    'مجلة المشكلة الاقتصادية والتنمية',
  );

  // 4. Volume/issue "0" and "" treated as NULL
  assert.equal(cleanVolIssue('0'), null);
  assert.equal(cleanVolIssue(''), null);
  assert.equal(cleanVolIssue('00'), null);
  assert.equal(cleanVolIssue('25'), '25');

  // 5. Article 185085 has NULL volume/issue and never prints "0(0)" anywhere; 263843 keeps full name
  const ctx = openTestDb();
  try {
    const a185 = getArticle(ctx.db, 185085);
    assert.ok(a185);
    assert.equal(a185.volume, null);
    assert.equal(a185.issue, null);
    assert.equal(a185.journal_name, 'مجلة المشكلة الاقتصادية والتنمية');

    for (const rendered of [renderResult(a185), formatApa(a185), formatBibtex(a185), formatArabic(a185)]) {
      assert.ok(!rendered.includes('0(0)'), `must not print 0(0): ${rendered}`);
      assert.ok(!rendered.includes('ـ'), `must not contain tatweel: ${rendered}`);
    }

    const a263 = getArticle(ctx.db, 263843);
    assert.ok(a263);
    assert.equal(a263.authors, 'العربي Abdelkader', 'must never drop Abdelkader from article 263843');

    // BibTeX normalizes en-dash pages and omits "0-0"
    assert.match(formatBibtex({ id: 1, title: 'T', authors: 'A B', pages: '10–20' }), /pages = \{10--20\}/);
    assert.ok(!formatBibtex({ id: 1, title: 'T', authors: 'A B', pages: '0-0' }).includes('pages ='));

    // Running migration again is idempotent (0 rows updated) and reports journal reconciliation
    const detailed = cleanAndClassifyExistingDetailed(ctx.db);
    assert.equal(typeof detailed.journalsUpdated, 'number');
    assert.equal(typeof detailed.articlesUpdated, 'number');
    assert.equal(detailed.totalUpdated, 0);
    assert.ok(detailed.overridesLoaded >= 1);
    assert.ok(detailed.journals && typeof detailed.journals.total === 'number');
    assert.equal(detailed.journals.domain_pairs_before, detailed.journals.domain_pairs_after);
    assert.equal(detailed.journals.total, detailed.journals.with_articles + detailed.journals.empty);
    assert.equal(cleanAndClassifyExisting(ctx.db), 0);
  } finally {
    ctx.cleanup();
  }
});

test('Issue 4, 5 & Regression via MCP tools: get_citation(282096 & -1), search nonsense, get_article(282096)', async () => {
  const ctx = openTestDb();
  const mockClient = {
    async liveSearch() {
      return [];
    },
    async getHtml(path) {
      if (path === '/en/article/282096') return fx('article.html');
      return null;
    },
  };
  const app = createAppHandler(ctx.db, { apiKey: '', rateLimit: 0, client: mockClient });
  const srv = createServer(app).listen(0, '127.0.0.1');
  await once(srv, 'listening');
  const base = `http://127.0.0.1:${srv.address().port}`;

  try {
    // Issue 5: get_citation(282096, "apa") and ("bibtex")
    const apaRes = await callMcpTool(base, 'get_citation', { id: 282096, style: 'apa' });
    assert.ok(!apaRes.isError);
    const apaText = apaRes.content[0].text;
    assert.match(apaText, /^بدبودي سهام \(2025\)\./, 'Arabic name must not be reordered');
    assert.match(apaText, /25\(2\), 178-192/);
    assert.match(apaText, /https:\/\/asjp\.cerist\.dz\/en\/article\/282096/);
    assert.ok(apaText.includes(CITE_NOTE), 'must include exact verification note');
    assert.ok(apaText.includes('ترتيب الاسم مستنتج تلقائياً، تحقق منه في صفحة المقال الأصلية.'));

    const bibRes = await callMcpTool(base, 'get_citation', { id: 282096, style: 'bibtex' });
    assert.ok(!bibRes.isError);
    const bibText = bibRes.content[0].text;
    assert.match(bibText, /@article\{.+2025_282096,/);
    assert.match(bibText, /author = \{بدبودي سهام\}/);
    assert.match(bibText, /volume = \{25\}/);
    assert.match(bibText, /number = \{2\}/);
    assert.match(bibText, /pages = \{178--192\}/);
    assert.match(bibText, /url = \{https:\/\/asjp\.cerist\.dz\/en\/article\/282096\}/);
    assert.ok(bibText.includes('ترتيب الاسم مستنتج تلقائياً، تحقق منه في صفحة المقال الأصلية.'));

    // get_citation(-1) is an error
    const errRes = await callMcpTool(base, 'get_citation', { id: -1 });
    assert.equal(errRes.isError, true);

    // Regression: search for "xqzvwk blorptastic" returns "no articles found" + coverage header
    const noHit = await callMcpTool(base, 'search_references', { query: 'xqzvwk blorptastic' });
    assert.ok(!noHit.isError);
    const noHitText = noHit.content[0].text;
    assert.match(noHitText, /No articles found for "xqzvwk blorptastic"/i);
    assert.match(noHitText, /الفهرس الحالي يضم \d+ مقال من \d+ مجلة \(من ~300,000 مقال في ASJP\)/);
    assert.match(noHitText, /asjp\.cerist\.dz/);

    // /version, /domains build_id, and MCP list_domains include build_id & multidisciplinary
    const verRes = await fetch(`${base}/version`);
    assert.equal(verRes.status, 200);
    const ver = await verRes.json();
    assert.ok(ver.build_id, '/version must expose build_id');
    assert.ok(ver.overrides_loaded >= 1, '/version must report loaded overrides');

    const domHttp = await (await fetch(`${base}/domains`)).json();
    assert.equal(domHttp.build_id, ver.build_id, '/domains must expose matching build_id');
    assert.ok(domHttp.domains.some((d) => d.slug === 'multidisciplinary'), '/domains must include multidisciplinary');

    const domMcp = await callMcpTool(base, 'list_domains', {});
    assert.ok(!domMcp.isError);
    const domMcpText = domMcp.content[0].text;
    assert.ok(domMcpText.includes(ver.build_id), 'MCP list_domains must include build_id');
    assert.match(domMcpText, /multidisciplinary/);

    // Regression: get_article(282096) returns abstract, keywords, and PDF link
    const artRes = await callMcpTool(base, 'get_article', { id: 282096 });
    assert.ok(!artRes.isError);
    const artText = artRes.content[0].text;
    assert.match(artText, /\[282096\]/);
    assert.match(artText, /Keywords:/);
    assert.match(artText, /Abstract:/);
    assert.match(artText, /PDF: https:\/\/asjp\.cerist\.dz\/en\/downArticle\//);
  } finally {
    await app.close();
    srv.close();
    ctx.cleanup();
  }
});
