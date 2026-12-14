// Grounded research plan preparation & literature review matrix assembly over real ASJP metadata.
import { AsjpClient, fetchArticleDetails, liveSearchAndCache } from './asjp.js';
import { getArticlesByIds, search } from './db.js';
import { domainLabel, getDomainInfo, resolveDomain } from './domains.js';
import { renderResult } from './format.js';
import { normalize } from './normalize.js';

const STOP_WORDS = new Set([
  // Arabic academic boilerplate & function words
  'في', 'على', 'من', 'إلى', 'عن', 'مع', 'بين', 'نحو', 'حول', 'لدى', 'عبر', 'ضوء', 'ظل', 'خلال', 'إطار',
  'دور', 'أثر', 'تأثير', 'واقع', 'آفاق', 'تحديات', 'دراسة', 'حالة', 'مقارنة', 'تحليل', 'تقييم', 'قياس',
  'مذكرة', 'بحث', 'مقال', 'أهمية', 'مدى', 'علاقة', 'مساهمة', 'تفعيل', 'تطوير', 'تحسين', 'استخدام', 'تطبيق',
  'الجزائر', 'الجزائرية', 'الجزائري', 'تطبيقية', 'ميدانية', 'نظرية', 'تحليلية', 'استطلاعية',
  'التي', 'الذي', 'هذا', 'هذه', 'تلك', 'ذلك', 'أن', 'أو', 'و', 'ف', 'ب', 'ل', 'ك',
  // French boilerplate & function words
  'le', 'la', 'les', 'des', 'du', 'de', 'd', 'et', 'ou', 'pour', 'dans', 'sur', 'au', 'aux', 'par', 'avec',
  'en', 'un', 'une', 'role', 'impact', 'effet', 'etude', 'cas', 'analyse', 'evaluation', 'algerie', 'algerienne',
  'entre', 'vers', 'chez', 'sous', 'face', 'son', 'sa', 'ses', 'leur', 'leurs',
  // English boilerplate & function words
  'the', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'with', 'from', 'by', 'as', 'an', 'a', 'between',
  'role', 'impact', 'effect', 'effects', 'study', 'case', 'analysis', 'evaluation', 'algeria', 'algerian',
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

  // Split into contiguous spans separated by stop words so phrases stay intact
  const spans = [];
  let current = [];
  for (const w of words) {
    const norm = normalize(w);
    if (!norm || norm.length < 2 || STOP_WORDS.has(norm)) {
      if (current.length) {
        spans.push(current.join(' '));
        current = [];
      }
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
  const queries = [
    { label: 'العنوان الكامل', query: title, limit: 8 },
    ...concepts.map((c) => ({ label: c, query: c, limit: 6 })),
  ];

  const byId = new Map();
  const conceptHits = new Map();
  let usedFallbackCrossDomain = false;

  const runBatch = (useDomain) => {
    for (const q of queries) {
      const rows = search(db, {
        query: q.query,
        domain: useDomain ? requestedDomain : null,
        lang,
        yearFrom,
        yearTo,
        limit: q.limit,
      });
      if (q.label !== 'العنوان الكامل') {
        const existing = conceptHits.get(q.label) ?? new Set();
        for (const r of rows) existing.add(r.id);
        conceptHits.set(q.label, existing);
      }
      for (const r of rows) {
        if (!byId.has(r.id)) {
          byId.set(r.id, { ...r, matchedAxes: [], matchedFullTitle: false, bestScore: r.score ?? 0 });
        }
        const entry = byId.get(r.id);
        if (q.label === 'العنوان الكامل') entry.matchedFullTitle = true;
        if ((r.score ?? 0) < entry.bestScore) entry.bestScore = r.score ?? 0;
        if (!entry.matchedAxes.includes(q.label)) entry.matchedAxes.push(q.label);
      }
    }
  };

  runBatch(true);
  if (byId.size < 3 && requestedDomain) {
    usedFallbackCrossDomain = true;
    runBatch(false);
  }

  // Optional live ASJP fallback for completely missing concepts when network access is allowed
  let liveFallbackHits = 0;
  if (fetchAbstracts) {
    const httpClient = client ?? new AsjpClient({ delayMs: 800 });
    const missingConcepts = concepts.filter((c) => (conceptHits.get(c)?.size ?? 0) === 0).slice(0, 2);
    const liveTargets = byId.size === 0 ? [title, ...missingConcepts.slice(0, 1)] : missingConcepts;
    for (const qText of liveTargets) {
      try {
        const liveRows = await liveSearchAndCache(db, qText, { limit: 4, client: httpClient });
        for (const r of liveRows) {
          liveFallbackHits++;
          if (concepts.includes(qText)) {
            const set = conceptHits.get(qText) ?? new Set();
            set.add(r.id);
            conceptHits.set(qText, set);
          }
          if (!byId.has(r.id)) {
            byId.set(r.id, { ...r, matchedAxes: [], matchedFullTitle: !concepts.includes(qText), bestScore: -10 });
          }
          const entry = byId.get(r.id);
          if (!concepts.includes(qText)) entry.matchedFullTitle = true;
          const axisLabel = concepts.includes(qText) ? `${qText} (ASJP الحي)` : 'العنوان الكامل (ASJP الحي)';
          if (!entry.matchedAxes.includes(axisLabel)) entry.matchedAxes.push(axisLabel);
        }
      } catch {
        // Offline / unreachable: proceed cleanly with local results
      }
    }
  }

  // Rank articles: multi-axis / full-title matches first, then relevance score, then year
  const compareArticles = (a, b) =>
    Number(b.matchedFullTitle) - Number(a.matchedFullTitle) ||
    b.matchedAxes.length - a.matchedAxes.length ||
    (a.bestScore ?? 0) - (b.bestScore ?? 0) ||
    (b.year ?? 0) - (a.year ?? 0);

  const allCandidates = [...byId.values()].sort(compareArticles);

  // Build a balanced top-15 list: multi-axis/full-title matches first, then round-robin per concept axis
  const ranked = [];
  const pickedIds = new Set();
  const pushItem = (item) => {
    if (!item || pickedIds.has(item.id)) return false;
    pickedIds.add(item.id);
    ranked.push(item);
    return true;
  };

  for (const a of allCandidates) {
    if (ranked.length >= 6) break;
    if (a.matchedFullTitle || a.matchedAxes.length >= 2) pushItem(a);
  }
  const conceptQueues = concepts.map((c) =>
    allCandidates.filter((a) => a.matchedAxes.some((ax) => ax === c || ax.startsWith(`${c} (`))),
  );
  let madeProgress = true;
  while (ranked.length < 15 && madeProgress) {
    madeProgress = false;
    for (const q of conceptQueues) {
      const next = q.find((a) => !pickedIds.has(a.id));
      if (next && pushItem(next)) {
        madeProgress = true;
        if (ranked.length >= 15) break;
      }
    }
  }
  for (const a of allCandidates) {
    if (ranked.length >= 15) break;
    pushItem(a);
  }

  // Select up to maxAbstracts articles for live abstract enrichment in a balanced way:
  // priority for full-title/multi-axis hits, then round-robin evenly across every concept axis.
  const abstractOrder = selectBalancedAbstractTargets(ranked, concepts, maxAbstracts);

  // Enrich selected balanced targets with live abstracts when missing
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
            ranked[idx] = { ...updated, matchedAxes: a.matchedAxes, matchedFullTitle: a.matchedFullTitle, bestScore: a.bestScore };
            enrichedCount++;
          }
        } catch {
          // Offline or ASJP unavailable: continue gracefully with metadata already in SQLite
        }
      }
    }
  }

  // Determine effective domain & plan methodology style
  let effectiveDomain = requestedDomain;
  if (!effectiveDomain && ranked.length) {
    const counts = new Map();
    for (const a of ranked) {
      if (a.domain) counts.set(a.domain, (counts.get(a.domain) ?? 0) + 1);
    }
    effectiveDomain = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  }
  const domainInfo = getDomainInfo(effectiveDomain);
  const planStyle = domainInfo?.plan_style ?? 'binary';
  const levelKey = LEVEL_GUIDES[level] ? level : 'master';
  const levelGuide = LEVEL_GUIDES[levelKey];

  const coverage = concepts.map((c) => {
    const count = conceptHits.get(c)?.size ?? 0;
    const status = count >= 3 ? 'covered' : count >= 1 ? 'weak' : 'missing';
    return { concept: c, count, status };
  });
  const gaps = coverage.filter((c) => c.status !== 'covered');

  const lines = [
    `# حزمة إعداد خطة بحث مبنية على مراجع ASJP الحقيقية`,
    `- **العنوان المقترح:** ${title}`,
    `- **التخصص:** ${domainLabel(effectiveDomain)}`,
    `- **المستوى الأكاديمي:** ${levelGuide.label_ar} (${levelKey})`,
    `- **البنية المنهجية الموصى بها:** ${planStyle === 'scientific' ? 'علمية/تطبيقية (IMRAD / نظري-تطبيقي)' : 'الخطة الثنائية الجزائرية (فصول/مباحث/مطالب)'}`,
    `- **هيكل المستوى:** ${levelGuide[planStyle]}`,
    `- **إجمالي المراجع الحقيقية المسترجعة:** ${ranked.length} (منها ${ranked.filter((a) => a.abstract).length} بملخصات كاملة)`,
  ];
  if (usedFallbackCrossDomain) {
    lines.push(`- **تنبيه التخصص:** كانت النتائج قليلة داخل تخصص "${domainLabel(requestedDomain)}"، فتم توسيع البحث تلقائياً ليشمل المجلات متعددة التخصصات وبقية التخصصات.`);
  }
  if (liveFallbackHits > 0) {
    lines.push(`- **البحث الحي في ASJP:** تم استكمال المحاور الناقصة بـ ${liveFallbackHits} مرجعاً إضافياً مباشراً من موقع ASJP الحي وحفظها في الفهرس.`);
  }

  lines.push(`\n## تغطية محاور العنوان وتحليل الفجوات`);
  if (!coverage.length) {
    lines.push(`- لم تُستخرج مفاهيم فرعية منفصلة من العنوان؛ اعتُمد البحث بالعنوان الكامل.`);
  } else {
    for (const c of coverage) {
      const badge = c.status === 'covered' ? 'مغطّى جيداً' : c.status === 'weak' ? 'تغطية محدودة' : 'فجوة — لا توجد مراجع في الفهرس الحالي';
      lines.push(`- **${c.concept}**: ${c.count} مرجع (${badge})`);
    }
  }

  lines.push(`\n## تعليمات صارمة لصياغة الخطة (ممنوع اختراع المراجع)`);
  lines.push(`1. التزم فقط بالمقالات المدرجة أدناه، واذكر معرف المقال [id] ورابطه الأصلي بجانب كل مبحث أو محور يعتمد عليه.`);
  lines.push(`2. إذا كان أحد محاور العنوان مصنّفاً كـ «فجوة» أو «تغطية محدودة»، صرّح بوضوح للطالب: «لم تتوفر مراجع كافية في ASJP لهذا المحور»، واقترح كلمات بحث بديلة (بالعربية والفرنسية) أو تعديلاً طفيفاً على العنوان، ولا تخترع أي مرجع لتغطيته.`);
  lines.push(`3. صُغ إشكالية واضحة، وفرضيات/أسئلة فرعية، ثم وزّع الخطة وفق الهيكل المنهجي المحدد أعلاه.`);

  lines.push(`\n## المراجع الحقيقية المتوفرة من ASJP (${ranked.length})`);
  if (!ranked.length) {
    lines.push(`لا توجد مراجع مطابقة في الفهرس المحلي حالياً لهذا العنوان. اطلب من الطالب تجربة كلمات مفتاحية أوسع أو بالفرنسية، أو فهرسة مجلات إضافية في هذا التخصص.`);
  } else {
    for (const a of ranked) {
      lines.push(`\n${renderResult(a, { withAbstract: true })}\n  محاور التطابق: ${a.matchedAxes.join(' | ')}`);
    }
  }

  return {
    title,
    domain: effectiveDomain,
    domain_label: domainLabel(effectiveDomain),
    level: levelKey,
    plan_style: planStyle,
    concepts,
    coverage,
    gaps,
    articles: ranked,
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
