// Grounded research plan preparation & literature review matrix assembly over real ASJP metadata.
import { AsjpClient, fetchArticleDetails, liveSearchAndCache } from './asjp.js';
import { getArticlesByIds, search, stats } from './db.js';
import { domainLabel, getDomainInfo, resolveDomain } from './domains.js';
import { renderResult } from './format.js';
import { normalize, searchText } from './normalize.js';

const MIN_PLAN_SCORE = 3;

const STOP_WORDS = new Set([
  // Arabic academic boilerplate & function words
  'في', 'على', 'من', 'إلى', 'عن', 'مع', 'بين', 'نحو', 'حول', 'لدى', 'عبر', 'ضوء', 'ظل', 'خلال', 'إطار',
  'دور', 'أثر', 'تأثير', 'واقع', 'آفاق', 'تحديات', 'دراسة', 'حالة', 'مقارنة', 'تحليل', 'تقييم', 'قياس',
  'مذكرة', 'بحث', 'مقال', 'أهمية', 'مدى', 'علاقة', 'مساهمة', 'تفعيل', 'تطوير', 'تحسين', 'استخدام', 'تطبيق',
  'الجزائر', 'تطبيقية', 'ميدانية', 'نظرية', 'تحليلية', 'استطلاعية',
  'التي', 'الذي', 'هذا', 'هذه', 'تلك', 'ذلك', 'أن', 'أو', 'و', 'ف', 'ب', 'ل', 'ك',
  // French boilerplate & function words
  'le', 'la', 'les', 'des', 'du', 'de', 'd', 'et', 'ou', 'pour', 'dans', 'sur', 'au', 'aux', 'par', 'avec',
  'en', 'un', 'une', 'role', 'impact', 'effet', 'etude', 'cas', 'analyse', 'evaluation', 'algerie',
  'entre', 'vers', 'chez', 'sous', 'face', 'son', 'sa', 'ses', 'leur', 'leurs',
  // English boilerplate & function words
  'the', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'with', 'from', 'by', 'as', 'an', 'a', 'between',
  'role', 'impact', 'effect', 'effects', 'study', 'case', 'analysis', 'evaluation', 'algeria',
  'towards', 'using', 'based', 'evidence', 'empirical', 'systematic', 'review',
].map((w) => normalize(w)));

const LEVEL_GUIDES = {
  coursework: {
    label_ar: 'بحث صفي (مقياس جامعي)',
    binary: 'مقدمة (إشكالية مختصرة) ← مبحثين (كل مبحث بمطلبين) ← خاتمة + قائمة المراجع.',
    scientific: 'مقدمة وإشكالية ← خلفية نظرية ومراجعة سريعة ← المنهج/التحليل ← النتائج والخاتمة + قائمة المراجع.',
  },
  licence: {
    label_ar: 'مذكرة ليسانس',
    binary: 'مقدمة عامة (إشكالية، فرضيات، أهداف، منهج) ← فصلين (فصل نظري + فصل تطبيقي/دراسة حالة، لكل فصل مبحثان ومطلبان) ← خاتمة وتوصيات + قائمة المراجع.',
    scientific: 'مقدمة وإشكالية ← فصل 1: الإطار النظري والدراسات السابقة ← فصل 2: المنهجية والتصميم/التحليل ← فصل 3: النتائج والمناقشة ← خاتمة وآفاق + قائمة المراجع.',
  },
  master: {
    label_ar: 'مذكرة ماستر',
    binary: 'مقدمة عامة (إشكالية، أسئلة فرعية، فرضيات، دراسات سابقة، منهج) ← فصلين إلى ثلاثة فصول متوازنة (ثنائية: مبحثين/مطلبين أو ثلاثة مباحث، تشمل الجانب النظري والدراسة الميدانية/التطبيقية) ← خاتمة وتوصيات + قائمة المراجع.',
    scientific: 'مقدمة (السياق، الإشكالية، الأهداف، المساهمة) ← الفصل 1: مراجعة الأدبيات والدراسات السابقة ← الفصل 2: المنهجية والنظام/النموذج المقترح ← الفصل 3: التنفيذ والتجارب والنتائج ومناقشتها ← خاتمة وآفاق مستقبلية + قائمة المراجع.',
  },
  phd: {
    label_ar: 'أطروحة دكتوراه',
    binary: 'مقدمة عامة معمّقة (إشكالية مركّبة، فرضيات متعددة، فجوة بحثية، إطار منهجي) ← بابين أو 3–4 فصول معمّقة متوازنة (تأصيل نظري، تحليل نقدي، دراسة ميدانية/مقارنة موسّعة، نموذج مقترح) ← خاتمة عامة وإضافات علمية + قائمة المراجع.',
    scientific: 'مقدمة وإشكالية ومساهمة علمية ← مراجعة شاملة للأدبيات وتحليل الفجوة البحثية ← المنهجية والنموذج النظري/الخوارزمي ← التجارب والتحقق والمقارنة مع الأعمال السابقة ← المناقشة والحدود والآفاق + قائمة المراجع.',
  },
};

/** Extract high-signal conceptual phrases from a research title (Arabic/French/English). */
export function extractConcepts(title) {
  const words = String(title ?? '')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2);

  // Split into contiguous spans separated by stop words or prefixed Arabic conjunction "وال..."
  const spans = [];
  let current = [];
  for (const w of words) {
    const norm = normalize(w);
    if (!norm || norm.length < 2 || STOP_WORDS.has(norm)) {
      if (current.length) {
        spans.push(current.join(' '));
        current = [];
      }
    } else if (/^وال[\u0600-\u06FF]{3,}$/u.test(w) && !norm.startsWith('والد') && !norm.startsWith('والي')) {
      if (current.length) {
        spans.push(current.join(' '));
        current = [];
      }
      current.push(w.slice(1)); // drop leading "و", keep "ال..."
    } else {
      current.push(w);
    }
  }
  if (current.length) spans.push(current.join(' '));

  // Keep distinct non-trivial concept phrases (prefer 1-3 word phrases)
  const concepts = [];
  const seen = new Set();
  for (const span of spans) {
    const parts = span.split(' ');
    const chunks = parts.length > 3 ? [parts.slice(0, 2).join(' '), parts.slice(2).join(' ')] : [span];
    for (const c of chunks) {
      const key = normalize(c);
      if (key && key.length >= 3 && !seen.has(key)) {
        seen.add(key);
        concepts.push(c);
      }
    }
  }
  return concepts.slice(0, 5);
}

/** Check whether ALL normalized+stemmed tokens of a concept occur in `text`. */
export function matchesConceptInText(text, concept) {
  const tokens = searchText(concept).split(' ').filter((t) => t.length >= 2);
  if (!tokens.length) return false;
  const words = searchText(text).split(' ').filter(Boolean);
  if (!words.length) return false;
  return tokens.every((tok) => words.some((w) => w.startsWith(tok)));
}

function hasAdjacentConceptInText(text, concept) {
  const tokens = searchText(concept).split(' ').filter((t) => t.length >= 2);
  if (tokens.length < 2) return false;
  const words = searchText(text).split(' ').filter(Boolean);
  for (let i = 0; i <= words.length - tokens.length; i++) {
    if (tokens.every((tok, j) => words[i + j].startsWith(tok))) return true;
  }
  return false;
}

/**
 * Evaluate an article against the extracted main concepts:
 * - matchedConcepts: concepts present in title, keywords, or abstract (AND on concept's own tokens)
 * - titleKeywordConcepts: concepts present specifically in title or keywords (for coverage metrics)
 * - matchedFullTitle: true ONLY when ALL main concepts occur in title, keywords, or abstract
 * - planScore: deterministic relevance score (title > keywords > abstract, + adjacency & multi-concept bonuses)
 */
export function evaluateCandidate(article, concepts) {
  const titleText = article.title ?? '';
  const keywordsText = article.keywords ?? '';
  const abstractText = article.abstract ?? '';

  const matchedConcepts = [];
  const titleKeywordConcepts = [];
  let planScore = 0;

  for (const c of concepts) {
    // Require every token of a concept to appear within a single field (title, keywords, or abstract)
    // so unrelated words scattered across title + abstract cannot form a false match.
    const inTitle = matchesConceptInText(titleText, c);
    const inKeywords = matchesConceptInText(keywordsText, c);
    const inTitleOrKeywords = inTitle || inKeywords;
    const inAbstract = matchesConceptInText(abstractText, c);
    const inFull = inTitleOrKeywords || inAbstract;

    if (inFull) {
      matchedConcepts.push(c);
      if (inTitleOrKeywords) titleKeywordConcepts.push(c);
      if (inTitle) {
        planScore += 12;
        if (hasAdjacentConceptInText(titleText, c)) planScore += 4;
      } else if (inKeywords) {
        planScore += 6;
      } else if (inAbstract) {
        planScore += 3;
      }
      if (inAbstract && inTitleOrKeywords) planScore += 1;
    }
  }

  if (matchedConcepts.length > 1) {
    planScore += (matchedConcepts.length - 1) * 15;
  }

  const matchedMainConcept = concepts.length > 0 && matchedConcepts.includes(concepts[0]);
  const matchedFullTitle = concepts.length > 0 && matchedConcepts.length === concepts.length;
  const matchedAxes = matchedFullTitle ? ['العنوان الكامل', ...matchedConcepts] : [...matchedConcepts];

  return {
    matchedConcepts,
    titleKeywordConcepts,
    matchedMainConcept,
    matchedFullTitle,
    matchedAxes,
    planScore,
  };
}

/**
 * Gather real ASJP references across title concepts, enrich top hits with abstracts,
 * detect coverage gaps, and package structured instructions for drafting an adaptive research plan.
 */
export async function prepareResearchPlan(
  db,
  { title, domain = null, level = 'master', lang = null, yearFrom = null, yearTo = null, fetchAbstracts = true, maxAbstracts = 6, client = null },
) {
  const requestedDomain = domain ? resolveDomain(domain) : null;
  const concepts = extractConcepts(title);
  const effectiveConcepts = concepts.length ? concepts : [title];
  const mainConcept = effectiveConcepts[0];

  const byId = new Map();
  // Whole-index (domain-filtered) per-concept pool, independent of the main-concept filter
  const conceptPoolByConcept = new Map(effectiveConcepts.map((c) => [c, new Map()]));
  let usedFallbackCrossDomain = false;

  const absorbConceptRow = (concept, row) => {
    const pool = conceptPoolByConcept.get(concept);
    if (!pool) return null;
    const ev = evaluateCandidate(row, [concept]);
    if (!ev.matchedConcepts.includes(concept) || ev.planScore < MIN_PLAN_SCORE) return null;
    const entry = {
      ...row,
      planScore: ev.planScore,
      inTitleKeywords: ev.titleKeywordConcepts.includes(concept),
    };
    const existing = pool.get(row.id);
    if (!existing || entry.planScore > existing.planScore) {
      pool.set(row.id, entry);
      return entry;
    }
    return existing;
  };

  const absorbRow = (row) => {
    const ev = evaluateCandidate(row, effectiveConcepts);
    // Require >= 1 whole concept match, INCLUDING the main concept (first/head noun phrase of the title)
    if (ev.matchedConcepts.length < 1 || !ev.matchedMainConcept || ev.planScore < MIN_PLAN_SCORE) return null;

    const existing = byId.get(row.id);
    if (!existing || ev.planScore > existing.planScore) {
      const merged = {
        ...row,
        matchedConcepts: ev.matchedConcepts,
        titleKeywordConcepts: ev.titleKeywordConcepts,
        matchedMainConcept: ev.matchedMainConcept,
        matchedFullTitle: ev.matchedFullTitle,
        matchedAxes: ev.matchedAxes,
        planScore: ev.planScore,
        bestScore: -ev.planScore,
      };
      byId.set(row.id, merged);
      return merged;
    }
    return existing;
  };

  // Search strictly with AND on tokens, NO OR fallback:
  // 1. Every concept independently over the (domain-filtered) index so coverage & other-axis refs are complete
  // 2. Main concept paired with each secondary concept so multi-concept intersections are never crowded out
  const runBatch = (useDomain) => {
    for (const concept of effectiveConcepts) {
      const conceptRows = search(db, {
        query: concept,
        domain: useDomain ? requestedDomain : null,
        lang,
        yearFrom,
        yearTo,
        limit: 200,
        allowOrFallback: false,
        expandSynonyms: false,
        stripStopWords: false,
      });
      for (const r of conceptRows) {
        absorbConceptRow(concept, r);
        if (concept === mainConcept) absorbRow(r);
      }
    }

    for (const concept of effectiveConcepts.slice(1)) {
      const pairRows = search(db, {
        query: `${mainConcept} ${concept}`,
        domain: useDomain ? requestedDomain : null,
        lang,
        yearFrom,
        yearTo,
        limit: 50,
        allowOrFallback: false,
        expandSynonyms: false,
        stripStopWords: false,
      });
      for (const r of pairRows) absorbRow(r);
    }
  };

  runBatch(true);
  if (byId.size < 3 && requestedDomain) {
    usedFallbackCrossDomain = true;
    runBatch(false);
  }

  // Compute title/keywords coverage per concept across the WHOLE (domain-filtered) index,
  // independent of the main-concept filter.
  const countTitleKeywordHits = (concept) => {
    const ids = new Set();
    const pool = conceptPoolByConcept.get(concept);
    if (pool) {
      for (const a of pool.values()) {
        if (a.inTitleKeywords) ids.add(a.id);
      }
    }
    for (const a of byId.values()) {
      if (a.titleKeywordConcepts.includes(concept)) ids.add(a.id);
    }
    return ids.size;
  };

  // Optional live ASJP fallback for missing concepts (paired with mainConcept for secondary axes)
  const normalizedLang = lang ? String(lang).trim().toLowerCase().slice(0, 2) : null;
  let liveFallbackHits = 0;
  if (fetchAbstracts) {
    const httpClient = client ?? new AsjpClient({ delayMs: 800 });
    const missingConcepts = effectiveConcepts.filter((c) => countTitleKeywordHits(c) === 0).slice(0, 2);
    for (const c of missingConcepts) {
      const qText = c === mainConcept ? mainConcept : `${mainConcept} ${c}`;
      try {
        const liveRows = await liveSearchAndCache(db, qText, { limit: 4, client: httpClient });
        for (const r of liveRows) {
          if (normalizedLang && String(r.lang ?? '').trim().toLowerCase().slice(0, 2) !== normalizedLang) continue;
          if (yearFrom != null && (r.year == null || r.year < yearFrom)) continue;
          if (yearTo != null && (r.year == null || r.year > yearTo)) continue;
          absorbConceptRow(c, r);
          const isNew = !byId.has(r.id);
          if (absorbRow(r) && isNew) liveFallbackHits++;
        }
      } catch {
        // Offline / unreachable: proceed cleanly with local results
      }
    }
  }

  // Strict deterministic ranking: number of matched concepts (desc) -> full-title -> score -> newer year -> id
  const compareArticles = (a, b) =>
    b.matchedConcepts.length - a.matchedConcepts.length ||
    Number(b.matchedFullTitle) - Number(a.matchedFullTitle) ||
    b.planScore - a.planScore ||
    (b.year ?? 0) - (a.year ?? 0) ||
    a.id - b.id;

  const allCandidates = [...byId.values()].sort(compareArticles);

  // Dedupe top 15 strictly in compareArticles order: ALL multi-concept matches first, then single-concept supporting refs
  const ranked = [];
  const pickedIds = new Set();
  for (const a of allCandidates) {
    if (ranked.length >= 15) break;
    if (a.matchedConcepts.length >= 2 && !pickedIds.has(a.id)) {
      pickedIds.add(a.id);
      ranked.push(a);
    }
  }
  for (const a of allCandidates) {
    if (ranked.length >= 15) break;
    if (!pickedIds.has(a.id)) {
      pickedIds.add(a.id);
      ranked.push(a);
    }
  }

  // Select up to maxAbstracts articles for live abstract enrichment in a balanced way
  const abstractOrder = selectBalancedAbstractTargets(ranked, effectiveConcepts, maxAbstracts);

  // Enrich selected targets with live abstracts when missing, then re-evaluate labels/coverage & filter
  let enrichedCount = 0;
  if (fetchAbstracts && abstractOrder.length) {
    const httpClient = client ?? new AsjpClient({ delayMs: 800 });
    for (const idx of abstractOrder) {
      if (enrichedCount >= maxAbstracts) break;
      const a = ranked[idx];
      if (!a.abstract && !a.detail_at) {
        try {
          const updated = await fetchArticleDetails(db, a.id, httpClient);
          if (updated) {
            const ev = evaluateCandidate(updated, effectiveConcepts);
            const refreshed = {
              ...updated,
              matchedConcepts: ev.matchedConcepts,
              titleKeywordConcepts: ev.titleKeywordConcepts,
              matchedMainConcept: ev.matchedMainConcept,
              matchedFullTitle: ev.matchedFullTitle,
              matchedAxes: ev.matchedAxes,
              planScore: ev.planScore,
              bestScore: -ev.planScore,
            };
            ranked[idx] = refreshed;
            for (const c of effectiveConcepts) absorbConceptRow(c, updated);
            if (ev.matchedMainConcept && ev.matchedConcepts.length >= 1) byId.set(updated.id, refreshed);
            else byId.delete(updated.id);
            enrichedCount++;
          }
        } catch {
          // Offline or ASJP unavailable: continue gracefully with metadata already in SQLite
        }
      }
    }
    if (enrichedCount > 0) {
      const kept = ranked.filter((a) => a.matchedMainConcept && a.matchedConcepts.length >= 1);
      kept.sort(compareArticles);
      ranked.splice(0, ranked.length, ...kept);
    }
  }

  const primaryArticles = effectiveConcepts.length > 1
    ? ranked.filter((a) => a.matchedConcepts.length >= 2)
    : ranked;
  const supportingArticles = effectiveConcepts.length > 1
    ? ranked.filter((a) => a.matchedConcepts.length === 1)
    : [];

  // Top 3–5 articles per non-main concept across the whole (domain-filtered) index
  const rankedIds = new Set(ranked.map((a) => a.id));
  const otherAxesArticles = effectiveConcepts.length > 1
    ? effectiveConcepts.slice(1).map((c) => {
        const pool = conceptPoolByConcept.get(c);
        const sorted = pool
          ? [...pool.values()]
              .filter((a) => !rankedIds.has(a.id))
              .sort((a, b) => b.planScore - a.planScore || (b.year ?? 0) - (a.year ?? 0) || a.id - b.id)
              .slice(0, 5)
          : [];
        return {
          concept: c,
          total: countTitleKeywordHits(c),
          articles: sorted,
        };
      })
    : [];

  // Determine effective domain & plan methodology style
  let effectiveDomain = requestedDomain;
  if (!effectiveDomain && ranked.length) {
    const counts = new Map();
    for (const a of ranked) {
      if (a.domain && a.domain !== 'multidisciplinary') {
        counts.set(a.domain, (counts.get(a.domain) ?? 0) + 1);
      }
    }
    effectiveDomain = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  }
  const domainInfo = getDomainInfo(effectiveDomain);
  const planStyle = domainInfo?.plan_style ?? 'binary';
  const levelKey = LEVEL_GUIDES[level] ? level : 'master';
  const levelGuide = LEVEL_GUIDES[levelKey];

  // Concept coverage counts ONLY articles whose title or keywords contain the whole concept
  const coverage = concepts.map((c) => {
    const count = countTitleKeywordHits(c);
    const status = count >= 3 ? 'covered' : count >= 1 ? 'weak' : 'missing';
    return { concept: c, count, status };
  });
  const gaps = coverage.filter((c) => c.status !== 'covered');

  const idxStats = stats(db);
  const coverageHeader = `الفهرس الحالي يضم ${idxStats.articles} مقال من ${idxStats.journals} مجلة (من ~300,000 مقال في ASJP) — يُنصح أيضاً بالبحث مباشرةً في https://asjp.cerist.dz`;

  const lines = [
    coverageHeader,
    ``,
    `# حزمة إعداد خطة بحث مبنية على مراجع الفهرس الحالي من ASJP`,
    `- **العنوان المقترح:** ${title}`,
    `- **المحور الرئيسي المطلوب:** ${mainConcept}`,
    `- **التخصص:** ${domainLabel(effectiveDomain)}`,
    `- **المستوى الأكاديمي:** ${levelGuide.label_ar} (${levelKey})`,
    `- **البنية المنهجية الموصى بها:** ${planStyle === 'scientific' ? 'علمية/تطبيقية (IMRAD / نظري-تطبيقي)' : 'الخطة الثنائية الجزائرية (فصول/مباحث/مطالب)'}`,
    `- **هيكل المستوى:** ${levelGuide[planStyle]}`,
    `- **إجمالي المراجع الحقيقية المسترجعة:** ${ranked.length} (منها ${ranked.filter((a) => a.abstract).length} بملخصات كاملة)`,
  ];
  if (usedFallbackCrossDomain) {
    lines.push(`- **تنبيه التخصص:** كانت النتائج قليلة داخل تخصص "${domainLabel(requestedDomain)}"، فتم توسيع البحث تلقائياً في الفهرس الحالي ليشمل بقية التخصصات.`);
  }
  if (liveFallbackHits > 0) {
    lines.push(`- **البحث الحي في ASJP:** تم استكمال المحاور الناقصة بـ ${liveFallbackHits} مرجعاً إضافياً مباشراً من موقع ASJP الحي وحفظها في الفهرس.`);
  }

  lines.push(`\n## تغطية محاور العنوان وتحليل الفجوات (بناءً على العناوين والكلمات المفتاحية في الفهرس الحالي)`);
  if (!coverage.length) {
    lines.push(`- لم تُستخرج مفاهيم فرعية منفصلة من العنوان؛ اعتُمد البحث بمصطلحات العنوان.`);
  } else {
    for (const c of coverage) {
      const badge = c.status === 'covered' ? 'مغطّى جيداً في الفهرس الحالي' : c.status === 'weak' ? 'تغطية محدودة في الفهرس الحالي' : 'فجوة — لا توجد مراجع في الفهرس الحالي';
      lines.push(`- **${c.concept}**: ${c.count} مرجع (${badge})`);
    }
  }

  lines.push(`\n## تعليمات صارمة لصياغة الخطة (ممنوع اختراع المراجع)`);
  lines.push(`1. التزم فقط بالمقالات المدرجة أدناه، واذكر معرف المقال [id] ورابطه الأصلي بجانب كل مبحث أو محور يعتمد عليه.`);
  lines.push(`2. إذا كان أحد محاور العنوان مصنّفاً كـ «فجوة» أو «تغطية محدودة»، صرّح بوضوح للطالب: «لم تتوفر مراجع كافية في الفهرس الحالي لهذا المحور»، واقترح عليه البحث مباشرةً في موقع asjp.cerist.dz أو تجربة كلمات بحث بديلة (بالعربية والفرنسية)، ولا تخترع أي مرجع لتغطيته.`);
  lines.push(`3. صُغ إشكالية واضحة، وفرضيات/أسئلة فرعية، ثم وزّع الخطة وفق الهيكل المنهجي المحدد أعلاه.`);

  if (effectiveConcepts.length > 1) {
    lines.push(`\n## المراجع الرئيسية المتطابقة مع أكثر من محور (${primaryArticles.length})`);
    if (!primaryArticles.length) {
      lines.push(`لا توجد مراجع في الفهرس الحالي تطابق أكثر من محور في آنٍ واحد. يُنصح بالبحث مباشرةً في https://asjp.cerist.dz.`);
    } else {
      for (const a of primaryArticles) {
        lines.push(`\n${renderResult(a, { withAbstract: true })}\n  محاور التطابق (${a.matchedConcepts.length}/${effectiveConcepts.length}): ${a.matchedAxes.join(' | ')}`);
      }
    }

    lines.push(`\n## المراجع المساندة — Supporting Refs (تغطي المحور الرئيسي «${mainConcept}» فقط: ${supportingArticles.length})`);
    if (!supportingArticles.length) {
      lines.push(`لا توجد مراجع مساندة إضافية.`);
    } else {
      for (const a of supportingArticles) {
        lines.push(`\n${renderResult(a, { withAbstract: true })}\n  محاور التطابق (1/${effectiveConcepts.length}): ${a.matchedAxes.join(' | ')}`);
      }
    }

    lines.push(`\n## مراجع للمحاور الأخرى`);
    for (const grp of otherAxesArticles) {
      if (grp.articles.length) {
        lines.push(`\n### محور «${grp.concept}» (${grp.total} مرجع في الفهرس الحالي — عرض أفضل ${grp.articles.length})`);
        for (const a of grp.articles) {
          lines.push(`\n${renderResult(a, { withAbstract: true })}\n  محاور التطابق: ${grp.concept}`);
        }
      } else if (grp.total > 0) {
        lines.push(`\n### محور «${grp.concept}» (${grp.total} مرجع في الفهرس الحالي)`);
        lines.push(`جميع المراجع المطابقة لهذا المحور مدرجة أعلاه.`);
      } else {
        lines.push(`\n### محور «${grp.concept}» (0 مرجع في الفهرس الحالي)`);
        lines.push(`لا توجد مراجع مطابقة لهذا المحور في الفهرس الحالي. يُنصح بالبحث مباشرةً في https://asjp.cerist.dz.`);
      }
    }
  } else if (!ranked.length) {
    lines.push(`\n## المراجع الحقيقية المتوفرة في الفهرس الحالي (0)`);
    lines.push(`لا توجد مراجع مطابقة للمحور الرئيسي «${mainConcept}» في الفهرس الحالي لهذا العنوان. يُنصح الطالب بالبحث مباشرةً في https://asjp.cerist.dz أو تجربة كلمات مفتاحية أوسع أو بالفرنسية.`);
  } else {
    lines.push(`\n## المراجع الحقيقية المتوفرة في الفهرس الحالي (${ranked.length})`);
    for (const a of ranked) {
      lines.push(`\n${renderResult(a, { withAbstract: true })}\n  محاور التطابق (1/1): ${a.matchedAxes.join(' | ')}`);
    }
  }

  const orderedArticles = [...primaryArticles, ...supportingArticles];

  return {
    title,
    main_concept: mainConcept,
    domain: effectiveDomain,
    domain_label: domainLabel(effectiveDomain),
    level: levelKey,
    plan_style: planStyle,
    concepts,
    coverage,
    gaps,
    primary_articles: primaryArticles,
    supporting_articles: supportingArticles,
    other_axes_articles: otherAxesArticles,
    articles: orderedArticles,
    text: lines.join('\n'),
  };
}

/**
 * Pick indices in `ranked` to enrich with abstracts:
 * 1. Top full-title / multi-axis hits first (up to 2 slots)
 * 2. Round-robin evenly across every concept axis so no single axis starves another
 * 3. Fill any remaining slots in ranked order
 */
export function selectBalancedAbstractTargets(ranked, concepts = [], maxAbstracts = 6) {
  const chosen = [];
  const used = new Set();
  const pick = (idx) => {
    if (idx < 0 || idx >= ranked.length || used.has(idx) || chosen.length >= maxAbstracts) return false;
    used.add(idx);
    chosen.push(idx);
    return true;
  };

  // Priority 1: full-title or multi-axis matches (up to 2 slots so concept round-robin still gets fair budget)
  const multiBudget = Math.min(2, maxAbstracts);
  for (let i = 0; i < ranked.length && chosen.length < multiBudget; i++) {
    if (ranked[i].matchedFullTitle || (ranked[i].matchedAxes?.length ?? 0) >= 2) pick(i);
  }

  // Priority 2: round-robin evenly across every concept axis
  const queues = concepts.map((c) =>
    ranked
      .map((a, idx) => ({ a, idx }))
      .filter(({ a }) => (a.matchedAxes ?? []).some((ax) => ax === c || ax.startsWith(`${c} (`)))
      .map(({ idx }) => idx),
  );
  let progressed = true;
  while (chosen.length < maxAbstracts && progressed) {
    progressed = false;
    for (const q of queues) {
      const next = q.find((idx) => !used.has(idx));
      if (next !== undefined && pick(next)) {
        progressed = true;
        if (chosen.length >= maxAbstracts) break;
      }
    }
  }

  // Priority 3: fill remaining slots in ranked order
  for (let i = 0; i < ranked.length && chosen.length < maxAbstracts; i++) pick(i);
  return chosen;
}

/**
 * Gather full metadata and abstracts for selected article IDs to build a comparative
 * Literature Review Matrix (جدول الدراسات السابقة).
 */
export async function prepareLiteratureReview(
  db,
  { articleIds, topic = null, fetchAbstracts = true, client = null },
) {
  const uniqueIds = [...new Set(articleIds.map(Number).filter(Number.isInteger))].slice(0, 12);
  let rows = getArticlesByIds(db, uniqueIds);
  const foundIds = new Set(rows.map((r) => r.id));
  const missingIds = uniqueIds.filter((id) => !foundIds.has(id));

  if (fetchAbstracts && rows.length) {
    const httpClient = client ?? new AsjpClient({ delayMs: 800 });
    for (let i = 0; i < rows.length; i++) {
      if (!rows[i].abstract && !rows[i].detail_at) {
        try {
          const updated = await fetchArticleDetails(db, rows[i].id, httpClient);
          if (updated) rows[i] = updated;
        } catch {
          // Keep existing metadata gracefully
        }
      }
    }
  }

  const lines = [
    `# حزمة إعداد جدول الدراسات السابقة (Literature Review Matrix)`,
    ...(topic ? [`- **موضوع بحث الطالب:** ${topic}`] : []),
    `- **عدد الدراسات المنتقاة:** ${rows.length}`,
    ...(missingIds.length ? [`- **معرفات غير موجودة في الفهرس:** ${missingIds.join(', ')}`] : []),
    `\n## تعليمات بناء الجدول (الدقة العلمية ومنع الهلوسة)`,
    `1. أنشئ جدولاً مقارناً بالأعمدة التالية: (الباحث والسنة | عنوان الدراسة والمجلة | المشكلة/الهدف | المنهج/الأداة | أبرز النتائج | الفجوة البحثية وصلتها بموضوع الطالب).`,
    `2. اعتمد فقط على العنوان والملخص والكلمات المفتاحية الواردة أدناه. إذا لم يُذكر المنهج أو النتائج في الملخص، اكتب بوضوح: «غير مذكور في الملخص — يُرجى مراجعة النص الكامل» ولا تخمّن أبداً.`,
    `3. أضف في النهاية فقرة «التعقيب على الدراسات السابقة وتحديد الفجوة البحثية» وأرفق الروابط الأصلية لكل دراسة.`,
    `\n## بيانات وملخصات الدراسات المنتقاة`,
  ];

  for (const a of rows) {
    lines.push(`\n${renderResult(a, { withAbstract: true })}${a.pdf_url ? `\n  PDF: ${a.pdf_url}` : ''}`);
  }

  return {
    topic,
    articles: rows,
    missing_ids: missingIds,
    text: lines.join('\n'),
  };
}
