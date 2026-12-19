// Shared MCP server definition used by BOTH local stdio (src/server.js) and Remote HTTP MCP (src/api.js).
import { McpServer } from '@modelcontextprotocol/server';
import * as z from 'zod/v4';
import { fetchArticleDetails, liveSearchAndCache } from './asjp.js';
import { BUILD_INFO } from './build-info.js';
import { CITE_NOTE, formatCitation } from './cite.js';
import { detailedStats, getArticle, listDomains, listJournals, search, stats } from './db.js';
import { domainLabel } from './domains.js';
import { renderResult } from './format.js';
import { prepareLiteratureReview, prepareResearchPlan } from './research.js';

const text = (t, isError = false) => ({
  content: [{ type: 'text', text: t }],
  ...(isError ? { isError: true } : {}),
});

export function createMcpServer(db, { client } = {}) {
  const server = new McpServer(
    { name: 'asjp-references', version: '0.3.0' },
    {
      instructions:
        'Searches a local/hosted index of Algerian academic articles from ASJP (asjp.cerist.dz), mostly Arabic, French and English. ' +
        'Use it to find REAL references for student theses (مذكرات), prepare grounded research plans (خطط بحث), and compare prior studies (الدراسات السابقة). ' +
        'STRICT RULES: Only cite articles returned by these tools, always give the article URL, never invent or complete missing reference details or methodologies, ' +
        'declare gaps honestly when the current index lacks references for a sub-topic (suggesting the student also search asjp.cerist.dz directly), and tell the student to open the original article page to verify before citing.',
    },
  );

  server.registerTool(
    'get_index_stats',
    {
      description:
        'Get live coverage statistics of the ASJP index: total articles, journals, abstracts count, publication year range, language breakdown, and per-domain counts. Use this to understand index coverage limits.',
      inputSchema: z.object({}),
    },
    async () => {
      const s = detailedStats(db);
      const yr = s.year_range ? `${s.year_range.from}–${s.year_range.to}` : 'غير متوفر';
      const langLine = Object.entries(s.languages).map(([k, v]) => `${k}: ${v}`).join(' | ') || 'لا يوجد';
      const domLines = s.by_domain.map((d) => `  - ${d.slug} (${d.name_ar}): ${d.articles} مقال في ${d.journals} مجلة`);
      return text(
        [
          `إحصائيات فهرس ASJP الحالي:`,
          `- إصدار الخادم (build_id): ${BUILD_INFO.build_id}`,
          `- إجمالي المقالات: ${s.articles} (منها ${s.with_abstracts} بملخص محفوظ)`,
          `- إجمالي المجلات: ${s.journals}`,
          `- النطاق الزمني: ${yr}`,
          `- اللغات: ${langLine}`,
          `- محرك البحث: ${s.fts5_enabled ? 'SQLite FTS5 + IDF/Synonyms' : 'Pure SQL/IDF + Synonyms (non-FTS5)'}`,
          `- التوزيع حسب التخصص:`,
          ...(domLines.length ? domLines : ['  (الفهرس فارغ حالياً)']),
        ].join('\n'),
      );
    },
  );

  server.registerTool(
    'search_references',
    {
      description:
        'Search Algerian journal articles (ASJP) by keywords in title, authors, keywords, or abstract. ' +
        'Automatically removes Arabic/French/English stop words, expands academic synonyms (e.g. التكوين ↔ التدريب), ranks by IDF & concept coverage, ' +
        'broadens across domains when domain results are scarce, and can fall back to live ASJP search on 0 local hits.',
      inputSchema: z.object({
        query: z.string().min(2).describe('Search words, e.g. "التكوين في المؤسسات الاقتصادية" or "marketing digital"'),
        domain: z.string().optional().describe('Academic domain slug or name, e.g. "economics", "law", "cs_tech", "humanities", "حقوق", "اقتصاد", "إعلام آلي"'),
        journal_id: z.number().int().optional().describe('Filter to a specific ASJP journal id'),
        lang: z.enum(['ar', 'fr', 'en']).optional().describe('Article language filter: ar, fr, or en'),
        year_from: z.number().int().optional().describe('Earliest publication year'),
        year_to: z.number().int().optional().describe('Latest publication year'),
        limit: z.number().int().min(1).max(20).optional().describe('Number of results (default 8)'),
        live_fallback: z.boolean().optional().describe('Query live ASJP catalog if local index returns 0 hits (default: true)'),
      }),
    },
    async ({ query, domain, journal_id, lang, year_from, year_to, limit, live_fallback }) => {
      const maxResults = limit ?? 8;
      const idxStats = stats(db);
      const coverageLine = `الفهرس الحالي يضم ${idxStats.articles} مقال من ${idxStats.journals} مجلة (من ~300,000 مقال في ASJP) — يُنصح أيضاً بالبحث مباشرةً في https://asjp.cerist.dz`;
      let rows = idxStats.articles > 0
        ? search(db, { query, domain, journalId: journal_id, lang, yearFrom: year_from, yearTo: year_to, limit: maxResults })
        : [];

      // Auto-broaden across domains if a domain filter returned fewer than 3 matches
      let broadened = [];
      if (domain && rows.length < 3 && !journal_id) {
        const allDomainRows = search(db, { query, lang, yearFrom: year_from, yearTo: year_to, limit: maxResults });
        const seen = new Set(rows.map((r) => r.id));
        broadened = allDomainRows.filter((r) => !seen.has(r.id)).slice(0, Math.max(3, maxResults - rows.length));
      }

      if (rows.length || broadened.length) {
        const sections = [];
        if (rows.length) {
          sections.push(`${rows.length} result(s) for "${query}":\n\n${rows.map((r) => renderResult(r)).join('\n\n')}`);
        }
        if (broadened.length) {
          sections.push(
            `نتائج إضافية من تخصصات أخرى في الفهرس الحالي (${broadened.length}):\n\n${broadened.map((r) => renderResult(r)).join('\n\n')}`,
          );
        }
        return text(`${coverageLine}\n\n${sections.join('\n\n---\n\n')}`);
      }

      // Live ASJP fallback when local index has 0 hits
      if (live_fallback !== false) {
        try {
          const liveRows = await liveSearchAndCache(db, query, { limit: maxResults, client });
          if (liveRows.length) {
            return text(
              `${coverageLine}\n\n${liveRows.length} result(s) fetched live from ASJP for "${query}" (تم جلبها مباشرة من موقع ASJP وحفظها في الفهرس):\n\n` +
                liveRows.map((r) => renderResult(r)).join('\n\n'),
            );
          }
        } catch {
          // Offline or live ASJP unreachable: return clear not-found guidance
        }
      }

      return text(
        `${coverageLine}\n\nNo articles found for "${query}" in the current index (في الفهرس الحالي). Try other or fewer keywords, the Arabic/French equivalent, or search directly on https://asjp.cerist.dz.`,
      );
    },
  );

  server.registerTool(
    'get_article',
    {
      description:
        'Get full details of one article by its id (from search_references), including abstract, keywords, domain, and PDF URL when available.',
      inputSchema: z.object({ id: z.number().int().describe('Article id') }),
    },
    async ({ id }) => {
      let row = getArticle(db, id);
      if (!row) return text(`No article with id ${id} in the index.`, true);
      let note = '';
      if (!row.abstract && !row.detail_at) {
        try {
          row = (await fetchArticleDetails(db, id, client)) ?? row;
        } catch (e) {
          note = `\n(Could not fetch the abstract from ASJP right now: ${e.message})`;
        }
      }
      return text(renderResult(row, { withAbstract: true }) + (row.pdf_url ? `\n  PDF: ${row.pdf_url}` : '') + note);
    },
  );

  server.registerTool(
    'get_citation',
    {
      description:
        'Build a formatted citation for an article id from its stored metadata. Supports APA 7 ("apa"), BibTeX ("bibtex"), and Algerian/Arabic university format ("arabic").',
      inputSchema: z.object({
        id: z.number().int().describe('Article id'),
        style: z.enum(['apa', 'bibtex', 'arabic']).optional().describe('Citation style: apa (default), bibtex, or arabic'),
      }),
    },
    async ({ id, style }) => {
      const row = getArticle(db, id);
      if (!row) return text(`No article with id ${id} in the index.`, true);
      const out = formatCitation(row, style ?? 'apa');
      return text(`${out}\n\n${CITE_NOTE}`);
    },
  );

  server.registerTool(
    'list_domains',
    {
      description: 'List all indexed academic domains/disciplines in the ASJP database along with journal and article counts.',
      inputSchema: z.object({}),
    },
    async () => {
      const domains = listDomains(db);
      if (!domains.length) return text(`No domains indexed yet. (build_id: ${BUILD_INFO.build_id})`);
      const lines = domains.map(
        (d) => `- ${d.slug}: ${d.name_ar} (${d.name_fr}) — ${d.journals} مجلة، ${d.articles} مقال [خطة: ${d.plan_style}]`,
      );
      return text(`التخصصات المفهرسة حالياً (build_id: ${BUILD_INFO.build_id}):\n${lines.join('\n')}`);
    },
  );

  server.registerTool(
    'list_journals',
    {
      description: 'List indexed ASJP journals, optionally filtered by academic domain.',
      inputSchema: z.object({
        domain: z.string().optional().describe('Filter by domain slug or name (e.g. economics, law, cs_tech, humanities, multidisciplinary)'),
        limit: z.number().int().min(1).max(100).optional().describe('Maximum number of journals to return (default 30)'),
      }),
    },
    async ({ domain, limit }) => {
      const rows = listJournals(db, { domain, limit: limit ?? 30 });
      if (!rows.length) return text(domain ? `No journals found for domain "${domain}".` : 'No journals indexed yet.');
      const lines = rows.map(
        (j) => `- [${j.id}] ${j.name ?? 'بدون اسم'} — ${domainLabel(j.domain)} (${j.articles} مقال)`,
      );
      return text(`المجلات المفهرسة (${rows.length}):\n${lines.join('\n')}`);
    },
  );

  server.registerTool(
    'prepare_research_plan',
    {
      description:
        'Gather real ASJP references across the concepts of a research title, fetch abstracts for top candidates, analyze coverage gaps (with optional live ASJP fallback), ' +
        'and return a grounded evidence pack with the appropriate Algerian university outline template (binary for Law/Economics/Humanities, scientific/IMRAD for CS/Tech).',
      inputSchema: z.object({
        title: z.string().min(4).describe('Proposed research or thesis title (Arabic, French, or English)'),
        domain: z.string().optional().describe('Academic discipline (e.g. economics, law, cs_tech, humanities, حقوق, اقتصاد, إعلام آلي)'),
        level: z.enum(['coursework', 'licence', 'master', 'phd']).optional().describe('Academic level (default: master)'),
        lang: z.enum(['ar', 'fr', 'en']).optional().describe('Preferred reference language filter'),
        year_from: z.number().int().optional().describe('Earliest reference year'),
        year_to: z.number().int().optional().describe('Latest reference year'),
        fetch_abstracts: z.boolean().optional().describe('Fetch missing abstracts and run live fallback for missing axes (default: true)'),
      }),
    },
    async ({ title, domain, level, lang, year_from, year_to, fetch_abstracts }) => {
      const pack = await prepareResearchPlan(db, {
        title,
        domain,
        level: level ?? 'master',
        lang,
        yearFrom: year_from,
        yearTo: year_to,
        fetchAbstracts: fetch_abstracts ?? true,
        client,
      });
      return text(pack.text);
    },
  );

  server.registerTool(
    'prepare_literature_review',
    {
      description:
        'Fetch full metadata and abstracts for a selected list of ASJP article IDs to build a grounded comparative Literature Review Matrix (جدول الدراسات السابقة) and identify research gaps.',
      inputSchema: z.object({
        article_ids: z.array(z.number().int()).min(1).max(12).describe('List of ASJP article IDs from search_references'),
        topic: z.string().optional().describe('The student research topic/title to compare the prior studies against'),
        fetch_abstracts: z.boolean().optional().describe('Fetch missing abstracts live from ASJP (default: true)'),
      }),
    },
    async ({ article_ids, topic, fetch_abstracts }) => {
      const pack = await prepareLiteratureReview(db, {
        articleIds: article_ids,
        topic,
        fetchAbstracts: fetch_abstracts ?? true,
        client,
      });
      if (!pack.articles.length) return text('None of the provided article IDs were found in the index.', true);
      return text(pack.text);
    },
  );

  // MCP Prompts — directly selectable in Claude!
  server.registerPrompt(
    'create_research_plan',
    {
      title: 'إعداد خطة بحث أكاديمية (ASJP)',
      description: 'يساعد الطالب على إعداد خطة بحث متكيّفة مع التخصص والمستوى ومربوطة بصرامة بمراجع ASJP الحقيقية مع كشف الفجوات.',
      argsSchema: {
        title: z.string().describe('عنوان البحث أو المذكرة المقترح'),
        domain: z.string().optional().describe('التخصص (مثلاً: اقتصاد، حقوق، إعلام آلي، علوم إنسانية)'),
        level: z.enum(['coursework', 'licence', 'master', 'phd']).optional().describe('المستوى الأكاديمي (coursework / licence / master / phd)'),
      },
    },
    ({ title, domain, level }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text:
              `أريد إعداد خطة بحث أكاديمية دقيقة للعنوان التالي: «${title}»` +
              `${domain ? ` في تخصص (${domain})` : ''}` +
              `${level ? ` بمستوى (${level})` : ''}.\n\n` +
              `استخدم أولاً أداة \`prepare_research_plan\` لجمع المراجع الحقيقية من ASJP وتحليل تغطية محاور العنوان.\n` +
              `بعد ذلك:\n` +
              `1. صُغ إشكالية رئيسية وأسئلة فرعية وفرضيات (أو أهداف بحثية حسب التخصص).\n` +
              `2. اقترح خطة بحث متوازنة تناسب التخصص والمستوى (خطة ثنائية للحقوق والاقتصاد والعلوم الإنسانية، أو علمية IMRAD/تطبيقية للإعلام الآلي والتكنولوجيا).\n` +
              `3. اربط كل مبحث/محور بالمراجع الحقيقية الموجودة فعلياً في نتائج الأداة مع ذكر معرفها ورابطها الأصلي.\n` +
              `4. لأي محور لا تتوفر له مراجع كافية في الفهرس الحالي، صرّح بذلك بوضوح واقترح على الطالب البحث مباشرةً في asjp.cerist.dz أو تجربة كلمات بحث بديلة أو تعديل العنوان — ولا تخترع أي مرجع أبداً.\n` +
              `5. اعرض في النهاية قائمة المراجع المقترحة موثّقة باستخدام أداة \`get_citation\`.`,
          },
        },
      ],
    }),
  );

  server.registerPrompt(
    'literature_review_matrix',
    {
      title: 'جدول الدراسات السابقة وتحليل الفجوة البحثية (ASJP)',
      description: 'ينشئ جدولاً مقارناً للدراسات السابقة من ASJP مع استخراج الفجوة البحثية دون اختراع أي تفاصيل.',
      argsSchema: {
        topic: z.string().describe('موضوع البحث أو المذكرة'),
        domain: z.string().optional().describe('التخصص (اختياري)'),
      },
    },
    ({ topic, domain }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text:
              `ساعدني في إعداد «جدول الدراسات السابقة» لموضوع: «${topic}»${domain ? ` في تخصص (${domain})` : ''}.\n\n` +
              `1. ابحث أولاً عبر \`search_references\` عن أكثر 5 إلى 8 دراسات صلة بالموضوع.\n` +
              `2. استدعِ \`prepare_literature_review\` بمعرفات تلك المقالات لجلب ملخصاتها وبياناتها الكاملة.\n` +
              `3. أنشئ جدول مقارنة منظّم يضم: (الباحث والسنة | العنوان والمجلة | المشكلة/الهدف | المنهج | أبرز النتائج | الفجوة وصلتها بموضوعي).\n` +
              `4. التزم حرفياً بما ورد في الملخصات (إن غاب المنهج أو النتائج فاكتب «غير مذكور في الملخص — يُرجى مراجعة النص الكامل»)، ثم اكتب فقرة تعقيب تحدد الفجوة البحثية وأرفق روابط المقالات الأصلية.`,
          },
        },
      ],
    }),
  );

  return server;
}
