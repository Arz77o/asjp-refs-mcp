// Unified HTTP Server:
//   - Remote MCP (Streamable HTTP):  POST/GET/DELETE /mcp
//   - Landing page & Claude guide:   GET /
//   - Health & live index stats:     GET /health
//   - JSON REST API:
//       GET /domains
//       GET /journals?domain=&limit=
//       GET /search?q=&domain=&lang=&journal_id=&year_from=&year_to=&limit=
//       GET /article/:id
//       GET /cite/:id?style=apa|bibtex|arabic
//       GET /plan?title=&domain=&level=&lang=&fetch_abstracts=0|1
//
// Env options:
//   PORT=8787  HOST=127.0.0.1 (defaults to 0.0.0.0 when PORT is provided by a cloud host)
//   ASJP_DB=data/asjp.db   ASJP_DB_URL=https://... (optional cloud bootstrap)
//   ASJP_API_KEY=...       (optional; if set, requires x-api-key or Authorization: Bearer)
//   ASJP_RATE_LIMIT=60     (requests per minute per IP; 0 disables)
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { BUILD_INFO } from './build-info.js';
import { CITE_NOTE, formatCitation } from './cite.js';
import { cleanAndClassifyExistingDetailed, detailedStats, ensureDbReady, getArticle, listDomains, listJournals, openDb, search, stats } from './db.js';
import { loadJournalDomainOverrides } from './domains.js';
import { createMcpServer } from './mcp.js';
import { prepareResearchPlan } from './research.js';

const pub = ({ id, title, authors, journal_name, domain, year, volume, issue, pages, lang, keywords, abstract, url, pdf_url }) => ({
  id, title, authors, journal: journal_name, domain: domain ?? null, year, volume, issue, pages, lang, keywords, abstract, url, pdf_url,
});

function createRateLimiter(limitPerMin) {
  const buckets = new Map();
  return (ip) => {
    if (!limitPerMin || limitPerMin <= 0) return { allowed: true };
    const now = Date.now();
    const windowMs = 60_000;
    let b = buckets.get(ip);
    if (!b || now >= b.resetAt) {
      b = { count: 0, resetAt: now + windowMs };
      buckets.set(ip, b);
    }
    b.count++;
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (now >= v.resetAt) buckets.delete(k);
    }
    if (b.count > limitPerMin) {
      return { allowed: false, retryAfter: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
    }
    return { allowed: true };
  };
}

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim();
  return req.socket?.remoteAddress ?? 'unknown';
}

function readRawBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolveBody, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new Error('Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function renderLandingPage(req, dbStats, domains) {
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers.host || '127.0.0.1:8787';
  const origin = `${proto}://${host}`;
  const mcpUrl = `${origin}/mcp`;
  const domainRows = domains
    .map((d) => `<li><strong>${d.name_ar}</strong> (<code>${d.slug}</code>) — ${d.journals} مجلة، ${d.articles} مقال</li>`)
    .join('');

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>asjp-refs-mcp — فهرس مراجع ASJP</title>
  <style>
    body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:780px;margin:2rem auto;padding:0 1rem;line-height:1.7;color:#111;background:#fafafa}
    .card{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:1.25rem 1.5rem;margin:1rem 0}
    code,pre{background:#f3f4f6;border-radius:6px;padding:.15rem .4rem;direction:ltr;unicode-bidi:embed}
    pre{padding:.85rem 1rem;overflow:auto}
    h1,h2{margin:.2rem 0 .7rem}
    .stats{display:flex;gap:1rem;flex-wrap:wrap}
    .stat{background:#f3f4f6;border-radius:10px;padding:.6rem 1rem}
  </style>
</head>
<body>
  <h1>asjp-refs-mcp — فهرس مراجع المنصة الجزائرية للمجلات العلمية (ASJP)</h1>
  <p>خادم MCP مفتوح ومجاني يقدّم بيانات وصفية حقيقية من ASJP لوكلاء الذكاء الاصطناعي (Claude وغيره) لمنع اختراع المراجع.</p>

  <div class="card">
    <h2>إحصائيات الفهرس الحالي</h2>
    <div class="stats">
      <div class="stat"><strong>${dbStats.articles}</strong> مقال</div>
      <div class="stat"><strong>${dbStats.journals}</strong> مجلة</div>
      <div class="stat"><strong>${dbStats.domains}</strong> تخصص</div>
    </div>
    ${domainRows ? `<ul>${domainRows}</ul>` : ''}
  </div>

  <div class="card">
    <h2>الربط المباشر بـ Claude (Remote MCP)</h2>
    <p>في <strong>Claude.ai</strong> أو <strong>Claude Desktop</strong>: افتح <em>Settings ← Connectors ← Add custom connector</em> وضع هذا الرابط:</p>
    <pre>${mcpUrl}</pre>
    <p>الأدوات المتاحة: <code>get_index_stats</code> · <code>search_references</code> · <code>get_article</code> · <code>get_citation</code> (APA / BibTeX / عربي) · <code>list_domains</code> · <code>list_journals</code> · <code>prepare_research_plan</code> · <code>prepare_literature_review</code>.</p>
  </div>

  <div class="card">
    <h2>واجهة REST API</h2>
    <pre>GET ${origin}/health
GET ${origin}/version
GET ${origin}/stats
GET ${origin}/domains
GET ${origin}/journals?domain=economics
GET ${origin}/search?q=التسويق&amp;domain=economics&amp;limit=5
GET ${origin}/article/301015
GET ${origin}/cite/301015?style=arabic
GET ${origin}/plan?title=التسويق الإلكتروني في المؤسسات الجزائرية&amp;domain=economics&amp;level=master</pre>
  </div>

  <footer style="margin-top:2rem;font-size:.9rem;color:#555;text-align:center">
    تطوير: <strong>Arbouz Abderrahmane</strong> ·
    <a href="https://github.com/Arz77o/asjp-refs-mcp" target="_blank" rel="noopener">GitHub</a> ·
    للاستخدام الأكاديمي وغير التجاري المجاني فقط (PolyForm Noncommercial 1.0.0)
  </footer>
</body>
</html>`;
}

export function createAppHandler(
  db,
  { apiKey = process.env.ASJP_API_KEY, rateLimit = Number(process.env.ASJP_RATE_LIMIT ?? 60), client } = {},
) {
  const checkLimit = createRateLimiter(rateLimit);
  const mcpHandler = createMcpHandler(() => createMcpServer(db, { client }), { legacy: 'stateless' });

  const handler = async (req, res) => {
    const cors = {
      'access-control-allow-origin': '*',
      'access-control-allow-methods': 'GET, POST, DELETE, OPTIONS',
      'access-control-allow-headers': 'content-type, accept, x-api-key, authorization, mcp-session-id, mcp-protocol-version',
      'access-control-expose-headers': 'mcp-session-id, mcp-protocol-version',
    };
    if (req.method === 'OPTIONS') {
      res.writeHead(204, cors);
      res.end();
      return;
    }

    const sendJson = (code, body, extraHeaders = {}) => {
      res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', ...cors, ...extraHeaders });
      res.end(JSON.stringify(body));
    };

    const u = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    // Always-public landing & health endpoints (useful for cloud health checks)
    if (u.pathname === '/' && req.method === 'GET') {
      const html = renderLandingPage(req, stats(db), listDomains(db));
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', ...cors });
      res.end(html);
      return;
    }
    if (u.pathname === '/health' && req.method === 'GET') {
      return sendJson(200, {
        ok: true,
        build_id: BUILD_INFO.build_id,
        version: BUILD_INFO.version,
        migration: db._startupMigration ?? null,
        ...stats(db),
        fts5_enabled: Boolean(db._hasFts5),
      });
    }
    if (u.pathname === '/version' && req.method === 'GET') {
      const overridesLoaded = db._startupMigration?.overridesLoaded ?? Object.keys(loadJournalDomainOverrides()).length;
      return sendJson(200, {
        name: 'asjp-refs-mcp',
        ...BUILD_INFO,
        fts5_enabled: Boolean(db._hasFts5),
        overrides_loaded: overridesLoaded,
        migration: db._startupMigration ?? null,
        stats: stats(db),
      });
    }
    if (u.pathname === '/stats' && req.method === 'GET') {
      return sendJson(200, detailedStats(db));
    }

    // Rate limit per IP
    const rl = checkLimit(getClientIp(req));
    if (!rl.allowed) {
      return sendJson(429, { error: 'rate limit exceeded, try again shortly' }, { 'retry-after': String(rl.retryAfter) });
    }

    // Optional API key check (supports x-api-key or Bearer token)
    if (apiKey) {
      const auth = req.headers.authorization;
      const bearer = typeof auth === 'string' && auth.startsWith('Bearer ') ? auth.slice(7).trim() : null;
      if (req.headers['x-api-key'] !== apiKey && bearer !== apiKey) {
        return sendJson(401, { error: 'invalid api key' });
      }
    }

    // Remote MCP endpoint (Streamable HTTP)
    if (u.pathname === '/mcp') {
      try {
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) {
          if (v === undefined) continue;
          if (Array.isArray(v)) v.forEach((val) => headers.append(k, val));
          else headers.set(k, v);
        }
        const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
        const rawBody = hasBody ? await readRawBody(req) : undefined;
        const webReq = new Request(u.toString(), {
          method: req.method,
          headers,
          ...(hasBody && rawBody?.length ? { body: rawBody } : {}),
        });
        const webRes = await mcpHandler.fetch(webReq);
        const outHeaders = { ...cors };
        webRes.headers.forEach((val, key) => {
          outHeaders[key] = val;
        });
        res.writeHead(webRes.status, outHeaders);
        if (webRes.body) {
          for await (const chunk of webRes.body) res.write(chunk);
        }
        res.end();
      } catch (e) {
        if (!res.headersSent) sendJson(500, { error: e.message });
        else res.end();
      }
      return;
    }

    const num = (k) => (u.searchParams.get(k) ? Number(u.searchParams.get(k)) : undefined);

    if (u.pathname === '/domains') {
      return sendJson(200, {
        build_id: BUILD_INFO.build_id,
        version: BUILD_INFO.version,
        domains: listDomains(db),
      });
    }
    if (u.pathname === '/journals') {
      const domain = u.searchParams.get('domain') || undefined;
      const limit = Math.min(num('limit') ?? 50, 200);
      return sendJson(200, { journals: listJournals(db, { domain, limit }) });
    }
    if (u.pathname === '/search') {
      const q = u.searchParams.get('q');
      if (!q) return sendJson(400, { error: 'missing q' });
      const limit = Math.min(num('limit') ?? 8, 20);
      const results = search(db, {
        query: q,
        domain: u.searchParams.get('domain') || undefined,
        journalId: num('journal_id'),
        lang: u.searchParams.get('lang') || undefined,
        yearFrom: num('year_from'),
        yearTo: num('year_to'),
        limit,
      }).map(pub);
      return sendJson(200, { results });
    }
    if (u.pathname === '/plan') {
      const title = u.searchParams.get('title');
      if (!title || title.trim().length < 4) return sendJson(400, { error: 'missing title (min 4 chars)' });
      const fetchAbs = u.searchParams.get('fetch_abstracts') !== '0';
      const pack = await prepareResearchPlan(db, {
        title,
        domain: u.searchParams.get('domain') || undefined,
        level: u.searchParams.get('level') || 'master',
        lang: u.searchParams.get('lang') || undefined,
        yearFrom: num('year_from'),
        yearTo: num('year_to'),
        fetchAbstracts: fetchAbs,
        client,
      });
      return sendJson(200, {
        ...pack,
        primary_articles: pack.primary_articles.map(pub),
        supporting_articles: pack.supporting_articles.map(pub),
        other_axes_articles: (pack.other_axes_articles ?? []).map((g) => ({
          ...g,
          articles: g.articles.map(pub),
        })),
        articles: pack.articles.map(pub),
      });
    }
    const m = /^\/(article|cite)\/(\d+)$/.exec(u.pathname);
    if (m) {
      const row = getArticle(db, Number(m[2]));
      if (!row) return sendJson(404, { error: 'not found' });
      if (m[1] === 'article') return sendJson(200, pub(row));
      const rawStyle = u.searchParams.get('style');
      const style = rawStyle === 'bibtex' || rawStyle === 'arabic' ? rawStyle : 'apa';
      return sendJson(200, { style, citation: formatCitation(row, style), note: CITE_NOTE });
    }
    return sendJson(404, { error: 'not found' });
  };

  handler.close = () => mcpHandler.close();
  return handler;
}

// Backwards-compatible default handler when imported directly by tests or scripts
let defaultHandler = null;
export function handle(req, res) {
  if (!defaultHandler) {
    defaultHandler = createAppHandler(openDb(), { apiKey: process.env.ASJP_API_KEY });
  }
  return defaultHandler(req, res);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await ensureDbReady();
  const db = openDb();
  const migration = cleanAndClassifyExistingDetailed(db);
  db._startupMigration = migration;
  const j = migration.journals;
  console.error(
    `[startup] build_id=${BUILD_INFO.build_id} migration: journals_updated=${migration.journalsUpdated} articles_updated=${migration.articlesUpdated} total_updated=${migration.totalUpdated} overrides_loaded=${migration.overridesLoaded} (${migration.overridesPath}) | journals_total=${j.total} with_articles=${j.with_articles} empty=${j.empty} domain_pairs_before=${j.domain_pairs_before} domain_pairs_after=${j.domain_pairs_after}`,
  );
  const app = createAppHandler(db);
  const port = Number(process.env.PORT ?? 8787);
  const host = process.env.HOST ?? (process.env.PORT ? '0.0.0.0' : '127.0.0.1');
  const srv = createServer(app).listen(port, host, () => {
    console.error(`API on :${srv.address().port} (host=${host}, MCP=/mcp)`, stats(db));
  });
}
