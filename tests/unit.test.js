import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchArticleDetails } from '../src/asjp.js';
import { normalize, queryGroups } from '../src/normalize.js';
import { cleanAuthors, cleanKeywords, parseArticlePage, parseDomainJournalsPage, parseDomainListPage, parseJournalPage, parseLiveSearchPage } from '../src/parse.js';
import { formatApa, formatArabic, formatBibtex, formatCitation } from '../src/cite.js';
import { cleanAndClassifyExisting, detailedStats, getArticle, inTransaction, listDomains, listJournals, openDb, search, upsertArticle, upsertJournal } from '../src/db.js';
import { inferArticleDomain, resolveDomain } from '../src/domains.js';
import { extractConcepts, prepareLiteratureReview, prepareResearchPlan, selectBalancedAbstractTargets } from '../src/research.js';

const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

test('normalize: Arabic variants, diacritics, French accents', () => {
  assert.equal(normalize('الإعلامُ'), normalize('الاعلام'));
  assert.equal(normalize('مدرسة'), normalize('مدرسه'));
  assert.equal(normalize('Étude Économique'), 'etude economique');
});

test('domains: resolves slugs and Arabic/French aliases', () => {
  assert.equal(resolveDomain('economics'), 'economics');
  assert.equal(resolveDomain('حقوق'), 'law');
  assert.equal(resolveDomain('العلوم السياسية'), 'law');
  assert.equal(resolveDomain('إعلام آلي'), 'cs_tech');
  assert.equal(resolveDomain('علم النفس'), 'humanities');
  assert.equal(resolveDomain('Informatique'), 'cs_tech');
});

test('parseJournalPage: French/English journal', () => {
  const { journal, articles } = parseJournalPage(fx('journal-fr.html'), 960);
  assert.equal(journal.name, 'Agropastoralis Scientia');
  assert.equal(articles.length, 3);
  const a = articles.find((x) => x.id === 299679);
  assert.equal(a.authors, 'Zouaoui Refka; Krifi Ridha; Ammari Youssef');
  assert.equal(a.pub_date, '2026-07-10'); // publication date, not reception date
  assert.equal(a.year, 2026);
  assert.equal(a.volume, '3');
  assert.equal(a.issue, '1');
  assert.equal(a.pages, '309-321');
  assert.equal(a.lang, 'fr');
  assert.equal(articles.find((x) => x.id === 241982).year, 2023);
  assert.equal(articles.find((x) => x.id === 299676).lang, 'en');
  assert.equal(a.url, 'https://asjp.cerist.dz/en/article/299679');
});

test('parseJournalPage: Arabic labels', () => {
  const { articles } = parseJournalPage(fx('journal-ar.html'), 867);
  assert.equal(articles.length, 2);
  assert.equal(articles[0].authors, 'فسيو صالح; ميهوبي فوزي');
  assert.equal(articles[0].pub_date, '2026-06-10');
  assert.equal(articles[0].pages, '97-111');
  assert.equal(articles[0].lang, 'ar');
});

test('parseArticlePage: abstract, keywords, no emails', () => {
  const d = parseArticlePage(fx('article.html'));
  assert.equal(d.title, 'Le portail algérien des revues scientifiques');
  assert.match(d.abstract, /étude descriptive/);
  assert.match(d.abstract, /ASJP portal/);
  assert.ok(!/@/.test(JSON.stringify(d)), 'emails must not be extracted');
  assert.equal(d.keywords, 'Portail algérien; Revues scientifiques; édition scientifique');
  assert.equal(d.issn, '2716-9022');
  assert.match(d.pdf_url, /downArticle/);

  const messy = parseArticlePage('<meta name="citation_keywords" content="Public Procurement,; Corruption Tendencies,; Agency Theory">');
  assert.equal(messy.keywords, 'Public Procurement; Corruption Tendencies; Agency Theory');
});

test('parseDomainListPage and parseDomainJournalsPage', () => {
  const domHtml = `
    <a href="https://asjp.cerist.dz/en/8_ComputerScience_1">Informatique</a>
    <a href="https://asjp.cerist.dz/en/12_Economics,EconometricsandFinance_1">Economie</a>
  `;
  const list = parseDomainListPage(domHtml);
  assert.equal(list.length, 2);
  assert.equal(list[0].id, 8);
  assert.equal(list[0].path, '/en/8_ComputerScience_1');

  const pageHtml = `
    <div><a href="https://asjp.cerist.dz/en/PresentationRevue/1041">مجلة القانون</a></div>
    <div><a href="https://asjp.cerist.dz/en/PresentationRevue/1004">مجلة الأعمال</a></div>
    <ul class="pagination"><li><a href="https://asjp.cerist.dz/en/26_213_Loi_2">2</a></li></ul>
  `;
  const parsed = parseDomainJournalsPage(pageHtml);
  assert.deepEqual(parsed.journals, [
    { id: 1041, name: 'مجلة القانون' },
    { id: 1004, name: 'مجلة الأعمال' },
  ]);
  assert.deepEqual(parsed.nextPages, ['/en/26_213_Loi_2']);
});

function seeded() {
  const db = openDb(':memory:');
  const specs = [
    ['journal-fr.html', 960, 'health_bio'],
    ['journal-ar.html', 867, 'humanities'],
  ];
  for (const [f, id, domain] of specs) {
    const { journal, articles } = parseJournalPage(fx(f), id);
    inTransaction(db, () => {
      upsertJournal(db, { ...journal, domain });
      articles.forEach((a) => upsertArticle(db, a));
    });
  }
  return db;
}

test('search: Arabic variants, French accents, year/domain/lang/journal filters, OR fallback', () => {
  const db = seeded();
  assert.equal(search(db, { query: 'الاعلام الذكاء الاصطناعي' })[0].id, 300001);
  assert.equal(search(db, { query: 'تزييف' })[0].id, 300002); // prefix match
  assert.equal(search(db, { query: 'amelioration cerisier' })[0].id, 299679); // accent-insensitive
  assert.equal(search(db, { query: 'steppiques', yearFrom: 2024 }).length, 0);
  assert.equal(search(db, { query: 'steppiques', yearTo: 2024 })[0].id, 241982);
  assert.ok(search(db, { query: 'cerisier bibliometrie' }).length >= 1); // OR fallback
  assert.deepEqual(search(db, { query: '   ' }), []);

  // Domain, journal, and language filtering
  assert.equal(search(db, { query: 'الاعلام', domain: 'humanities' }).length, 2);
  assert.equal(search(db, { query: 'الاعلام', domain: 'economics' }).length, 0);
  assert.equal(search(db, { query: 'cerisier', lang: 'fr' }).length, 1);
  assert.equal(search(db, { query: 'cerisier', lang: 'ar' }).length, 0);
  assert.equal(search(db, { query: 'الاعلام', journalId: 867 }).length, 2);

  // Domain & journal listings
  const domains = listDomains(db);
  assert.equal(domains.length, 2);
  assert.equal(listJournals(db, { domain: 'humanities' }).length, 1);
});

test('search fallback works identically when SQLite has no FTS5 module', () => {
  const db = openDb(':memory:', { fts5: false });
  const specs = [
    ['journal-fr.html', 960, 'health_bio'],
    ['journal-ar.html', 867, 'humanities'],
  ];
  for (const [f, id, domain] of specs) {
    const { journal, articles } = parseJournalPage(fx(f), id);
    inTransaction(db, () => {
      upsertJournal(db, { ...journal, domain });
      articles.forEach((a) => upsertArticle(db, a));
    });
  }
  assert.equal(search(db, { query: 'الاعلام الذكاء الاصطناعي' })[0].id, 300001);
  assert.equal(search(db, { query: 'تزييف' })[0].id, 300002);
  assert.equal(search(db, { query: 'amelioration cerisier', lang: 'fr' })[0].id, 299679);
  assert.equal(search(db, { query: 'الاعلام', domain: 'economics' }).length, 0);
  assert.ok(search(db, { query: 'cerisier bibliometrie' }).length >= 1); // OR fallback
});

test('upsert keeps abstract when a later listing crawl has none', () => {
  const db = seeded();
  const row = getArticle(db, 299679);
  upsertArticle(db, { ...row, abstract: 'Résumé en français.' });
  const { articles } = parseJournalPage(fx('journal-fr.html'), 960);
  upsertArticle(db, articles.find((x) => x.id === 299679));
  assert.equal(getArticle(db, 299679).abstract, 'Résumé en français.');
  assert.equal(search(db, { query: 'résumé français' })[0].id, 299679);
});

test('citations: APA, BibTeX, and Arabic academic format', () => {
  const row = { id: 7, title: 'A title', authors: 'Bedboudi Sihem; Ben Ali Karim', journal_name: 'Paradigmes', year: 2024, volume: '7', issue: '3', pages: '119-130', url: 'https://x/7' };
  assert.equal(formatApa(row), 'Bedboudi, S., & Ben, A. K. (2024). A title. Paradigmes, 7(3), 119-130. https://x/7');
  assert.match(formatBibtex(row), /@article\{Bedboudi2024_7,/);
  assert.match(formatBibtex(row), /pages = \{119--130\}/);

  const arRow = { id: 5957, title: 'آثار السياسة النقدية.', authors: 'رضا جاوحدو; عبد اللطيف بلغرسة', journal_name: 'مجلة العلوم الاقتصادية', year: 2002, volume: '1', issue: '1', pages: '169-185', url: 'https://asjp.cerist.dz/en/article/5957' };
  const arCite = formatArabic(arRow);
  assert.equal(arCite, 'رضا جاوحدو وعبد اللطيف بلغرسة، «آثار السياسة النقدية»، مجلة العلوم الاقتصادية، المجلد 1، العدد 1، 2002، ص ص 169-185. https://asjp.cerist.dz/en/article/5957');
  assert.equal(formatCitation(arRow, 'arabic'), arCite);

  // Arabic style: 1, 2, 3 (Arabic comma + و, never &), 4+ authors
  assert.equal(
    formatArabic({ ...arRow, authors: 'أحمد بن علي' }),
    'أحمد بن علي، «آثار السياسة النقدية»، مجلة العلوم الاقتصادية، المجلد 1، العدد 1، 2002، ص ص 169-185. https://asjp.cerist.dz/en/article/5957',
  );
  const ar3 = formatArabic({ ...arRow, authors: 'حيتامة العبد; شيخاوي سيهام; مطاالي ليلى' });
  assert.match(ar3, /^حيتامة العبد، شيخاوي سيهام، ومطاالي ليلى، «/);
  assert.ok(!ar3.includes('&'), 'Arabic citation must never use &');
  const ar4 = formatArabic({ ...arRow, authors: 'أحمد علي; سارة محمد; خالد عمر; ليلى حسن' });
  assert.match(ar4, /^أحمد علي وآخرون، «/);

  // APA style keeps Arabic names as-is
  assert.match(
    formatApa({ id: 212105, title: 'الصورة الإعلانية', authors: 'نصرالدين عبدالقادر عثمان; طارق اسماعيل محمد', journal_name: 'مجلة العلوم الاقتصادية', year: 2022, volume: '22', issue: '1', pages: '55-69', url: 'https://asjp.cerist.dz/en/article/212105' }),
    /^نصرالدين عبدالقادر عثمان, & طارق اسماعيل محمد \(2022\)\./,
  );
});

test('research plan & literature review: concepts, adaptive plan style, and gap detection', async () => {
  const db = seeded();
  const concepts = extractConcepts('أثر الذكاء الاصطناعي والبلوكشين على الإعلام في الجزائر');
  assert.equal(concepts[0], 'الذكاء الاصطناعي', 'main concept must be split cleanly from والبلوكشين');
  assert.ok(concepts.includes('البلوكشين'));
  assert.ok(concepts.includes('الإعلام'));

  const plan = await prepareResearchPlan(db, {
    title: 'أثر الذكاء الاصطناعي والبلوكشين على الإعلام في الجزائر',
    domain: 'humanities',
    level: 'master',
    fetchAbstracts: false,
  });
  assert.equal(plan.plan_style, 'binary');
  assert.equal(plan.main_concept, 'الذكاء الاصطناعي');
  assert.ok(plan.articles.length >= 1);
  assert.ok(plan.gaps.some((g) => g.concept === 'البلوكشين'), 'should report uncovered concepts like البلوكشين');
  assert.match(plan.text, /ممنوع اختراع المراجع/);

  const csPlan = await prepareResearchPlan(db, {
    title: 'Deep Learning for Intrusion Detection',
    domain: 'إعلام آلي',
    level: 'phd',
    fetchAbstracts: false,
  });
  assert.equal(csPlan.plan_style, 'scientific');

  const review = await prepareLiteratureReview(db, {
    articleIds: [300001, 300002, 999999],
    topic: 'الذكاء الاصطناعي والإعلام',
    fetchAbstracts: false,
  });
  assert.equal(review.articles.length, 2);
  assert.deepEqual(review.missing_ids, [999999]);
  assert.match(review.text, /جدول الدراسات السابقة/);
});

test('data cleaning: duplicate authors, broken Arabic keywords, and live search HTML', () => {
  assert.equal(cleanAuthors('رقام ليندة; رقام ليندة; علي محمد'), 'رقام ليندة; علي محمد');
  assert.equal(cleanKeywords('المسؤ ; لية الاجتماعية; التنمية المستدامة,;'), 'المسؤولية الاجتماعية; التنمية المستدامة');
  assert.equal(
    cleanKeywords('المقا ; لة الصناعة التقليدية ; التدريب ; التك ; ين ; الجزائر'),
    'المقاولة الصناعة التقليدية; التدريب; التكوين; الجزائر',
  );
  assert.equal(
    cleanKeywords('التس ; يق ; الحك ; مة ; التم ; يل ; القان ; ن ; التكن ; لوجيا ; التح ; ل الرقمي'),
    'التسويق; الحكومة; التمويل; القانون; التكنولوجيا; التحول الرقمي',
  );
  // Valid short standalone keywords must NOT be falsely merged
  assert.equal(cleanKeywords('سياسة; فن; طب; تدريب; تكوين; الجزائر'), 'سياسة; فن; طب; تدريب; تكوين; الجزائر');

  const liveHtml = `
    <table>
      <thead><tr><th><h4><a href="https://asjp.cerist.dz/en/article/158081">إدارة <span class="surligne1">الموارد</span> البشرية</a></h4></th></tr></thead>
      <tbody>
        <tr><th>الملخص</th><td><p>ملخص الدراسة <oooo class="point">....</oooo> حول التكوين في المؤسسات.</p></td></tr>
        <tr><th>المؤلف</th><td>أحمد بن علي</td></tr>
        <tr><th>المجلة</th><td><a href="https://asjp.cerist.dz/en/PresentationRevue/63">مجلة العلوم الاقتصادية</a></td></tr>
        <tr><th>تاريخ النشر</th><td>15-05-2024</td></tr>
      </tbody>
    </table>
  `;
  const parsed = parseLiveSearchPage(liveHtml);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].id, 158081);
  assert.equal(parsed[0].year, 2024);
  assert.equal(parsed[0].journal_id, 63);
  assert.match(parsed[0].abstract, /التكوين/);
});

test('IDF ranking, stop-word removal, academic synonyms, and article-level domain classification', async () => {
  // Stop words removed & synonyms expanded
  const groups = queryGroups('التكوين في المؤسسات الاقتصادية');
  assert.ok(!groups.some((g) => g.primary === 'في'), 'Arabic stop word في must be stripped');
  assert.ok(groups[0].terms.includes('تدريب'), 'تكوين must expand to synonym تدريب');

  // Multidisciplinary journal article classified at article level — without leaking arts/geology into economics!
  assert.equal(
    inferArticleDomain({ title: 'أهمية تكوين الموارد البشرية في ظل العولمة', journalName: 'المجلة الجزائرية للعلوم', journalDomain: 'cs_tech' }),
    'economics',
  );
  assert.equal(
    inferArticleDomain({ title: 'دور الفنون الجميلة في تكوين التربية الروحية والعلاج بالفن', journalName: 'الجميل', journalDomain: 'humanities' }),
    'humanities',
  );
  assert.equal(
    inferArticleDomain({ title: 'خامات المغنتيت مثال عن تكوينات حديدية طبقية الشكل', journalName: 'مجلة العلوم والتكنولوجيا', journalDomain: 'cs_tech' }),
    'cs_tech',
  );

  // Balanced abstract selection picks full-title match first then alternates evenly across axes
  const mockRanked = [
    { id: 1, matchedFullTitle: true, matchedAxes: ['العنوان الكامل', 'التكوين', 'المؤسسات الاقتصادية'] },
    { id: 2, matchedFullTitle: false, matchedAxes: ['المؤسسات الاقتصادية'] },
    { id: 3, matchedFullTitle: false, matchedAxes: ['المؤسسات الاقتصادية'] },
    { id: 4, matchedFullTitle: false, matchedAxes: ['المؤسسات الاقتصادية'] },
    { id: 5, matchedFullTitle: false, matchedAxes: ['التكوين'] },
    { id: 6, matchedFullTitle: false, matchedAxes: ['التكوين'] },
    { id: 7, matchedFullTitle: false, matchedAxes: ['التكوين'] },
  ];
  const picked = selectBalancedAbstractTargets(mockRanked, ['التكوين', 'المؤسسات الاقتصادية'], 6).map((i) => mockRanked[i].id);
  assert.equal(picked[0], 1, 'full-title hit must be first');
  assert.ok(picked.includes(5) && picked.includes(6), 'must pick top articles from التكوين axis evenly');
  assert.ok(picked.includes(2) && picked.includes(3), 'must pick top articles from المؤسسات الاقتصادية axis evenly');

  // IDF ensures rare target term ("التكوين"/"تدريب") outranks ubiquitous phrase ("المؤسسات الاقتصادية")
  for (const fts5 of [true, false]) {
    const db = openDb(':memory:', { fts5 });
    upsertJournal(db, { id: 63, name: 'مجلة العلوم الاقتصادية', domain: 'economics' });
    upsertJournal(db, { id: 982, name: 'المجلة الجزائرية للعلوم', domain: 'cs_tech' });
    inTransaction(db, () => {
      for (let i = 1; i <= 6; i++) {
        upsertArticle(db, {
          id: i, journal_id: 63, journal_name: 'مجلة العلوم الاقتصادية',
          title: `الامتثال الجبائي في المؤسسات الاقتصادية الجزائرية ${i}`, year: 2024, lang: 'ar', url: `https://x/${i}`,
        });
      }
      upsertArticle(db, {
        id: 256427, journal_id: 982, journal_name: 'المجلة الجزائرية للعلوم',
        title: 'أهمية تكوين الموارد البشرية في ظل العولمة', year: 2023, lang: 'ar', url: 'https://x/256427',
      });
      upsertArticle(db, {
        id: 500, journal_id: 63, journal_name: 'مجلة العلوم الاقتصادية',
        title: 'أثر تدريب العاملين على أداء المؤسسات الاقتصادية', year: 2025, lang: 'ar', url: 'https://x/500',
      });
    });

    // Journal 982 (المجلة الجزائرية للعلوم) is classified as multidisciplinary,
    // and economics domain filters include both economics and multidisciplinary journals!
    assert.equal(getArticle(db, 256427).domain, 'multidisciplinary');

    // Searching "التكوين في المؤسسات الاقتصادية" must rank article 500 (تدريب + المؤسسات الاقتصادية) #1!
    const res = search(db, { query: 'التكوين في المؤسسات الاقتصادية', domain: 'economics', limit: 3 });
    assert.equal(res[0].id, 500);
    assert.ok(
      search(db, { query: 'التكوين', domain: 'economics', limit: 5 }).some((r) => r.id === 256427),
      'multidisciplinary journal articles must be included under domain=economics',
    );

    // detailedStats returns complete breakdown (7 economics + 1 multidisciplinary)
    const ds = detailedStats(db);
    assert.equal(ds.articles, 8);
    assert.equal(ds.by_domain.find((d) => d.slug === 'economics').articles, 7);
    assert.equal(ds.by_domain.find((d) => d.slug === 'multidisciplinary').articles, 1);

    // cleanAndClassifyExisting cleans cleanly and is idempotent
    assert.equal(typeof cleanAndClassifyExisting(db), 'number');
    assert.equal(cleanAndClassifyExisting(db), 0);
  }

  // fetchArticleDetails upgrades truncated/shorter titles from citation_title, never shortens longer ones
  const titleDb = openDb(':memory:');
  try {
    upsertJournal(titleDb, { id: 826, name: 'Test Journal', domain: 'economics' });
    upsertArticle(titleDb, { id: 100, journal_id: 826, title: 'E-marketing and consumer protection mechanis...', year: 2021, lang: 'en', url: 'https://asjp.cerist.dz/en/article/100' });
    upsertArticle(titleDb, { id: 101, journal_id: 826, title: 'A much longer existing Arabic and English title that must never be shortened', year: 2021, lang: 'en', url: 'https://asjp.cerist.dz/en/article/101' });
    const mockClient = {
      async getHtml(path) {
        if (path === '/en/article/100') {
          return '<html><head><meta name="citation_title" content="E-marketing and consumer protection mechanisms"></head></html>';
        }
        if (path === '/en/article/101') {
          return '<html><head><meta name="citation_title" content="Short title"></head></html>';
        }
        return null;
      },
    };
    const upgraded = await fetchArticleDetails(titleDb, 100, mockClient);
    assert.equal(upgraded.title, 'E-marketing and consumer protection mechanisms');
    const kept = await fetchArticleDetails(titleDb, 101, mockClient);
    assert.equal(kept.title, 'A much longer existing Arabic and English title that must never be shortened');
  } finally {
    titleDb.close();
  }
});
