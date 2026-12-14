import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { inTransaction, openDb, upsertArticle, upsertJournal } from '../src/db.js';
import { parseJournalPage } from '../src/parse.js';
import { createAppHandler } from '../src/api.js';

const fx = (f) => readFileSync(new URL(`./fixtures/${f}`, import.meta.url), 'utf8');

function seed(path) {
  const db = openDb(path);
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
  db.close();
}

test('MCP server over stdio: initialize, list tools & prompts, call all new tools', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'asjp-')), 'test.db');
  seed(dbPath);
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/server.js'], {
    env: { ...process.env, ASJP_DB: dbPath },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const pending = new Map();
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      pending.get(msg.id)?.(msg);
    }
  });
  let nextId = 1;
  const rpc = (method, params) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      const t = setTimeout(() => reject(new Error(`timeout on ${method}`)), 8000);
      pending.set(id, (m) => { clearTimeout(t); resolve(m); });
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  try {
    const init = await rpc('initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '0' },
    });
    assert.ok(init.result, JSON.stringify(init));
    assert.match(init.result.instructions, /never invent/);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

    const tools = await rpc('tools/list', {});
    assert.deepEqual(
      tools.result.tools.map((t) => t.name).sort(),
      ['get_article', 'get_citation', 'get_index_stats', 'list_domains', 'list_journals', 'prepare_literature_review', 'prepare_research_plan', 'search_references'],
    );

    const idxStats = await rpc('tools/call', { name: 'get_index_stats', arguments: {} });
    assert.match(idxStats.result.content[0].text, /إجمالي المقالات: 5/);

    const prompts = await rpc('prompts/list', {});
    assert.deepEqual(
      prompts.result.prompts.map((p) => p.name).sort(),
      ['create_research_plan', 'literature_review_matrix'],
    );

    const doms = await rpc('tools/call', { name: 'list_domains', arguments: {} });
    assert.match(doms.result.content[0].text, /humanities/);

    const jrnls = await rpc('tools/call', { name: 'list_journals', arguments: { domain: 'humanities' } });
    assert.match(jrnls.result.content[0].text, /\[867\]/);

    const s = await rpc('tools/call', { name: 'search_references', arguments: { query: 'الذكاء الاصطناعي الإعلام', domain: 'humanities' } });
    assert.ok(!s.result.isError, JSON.stringify(s));
    assert.match(s.result.content[0].text, /\[300001\]/);
    assert.match(s.result.content[0].text, /https:\/\/asjp\.cerist\.dz\/en\/article\/300001/);

    const c = await rpc('tools/call', { name: 'get_citation', arguments: { id: 299679, style: 'apa' } });
    assert.match(c.result.content[0].text, /Zouaoui, R\., Krifi, R\., & Ammari, Y\. \(2026\)/);

    const cAr = await rpc('tools/call', { name: 'get_citation', arguments: { id: 300001, style: 'arabic' } });
    assert.match(cAr.result.content[0].text, /المجلد/);

    const plan = await rpc('tools/call', {
      name: 'prepare_research_plan',
      arguments: { title: 'الذكاء الاصطناعي في الإعلام', domain: 'humanities', level: 'master', fetch_abstracts: false },
    });
    assert.ok(!plan.result.isError);
    assert.match(plan.result.content[0].text, /\[300001\]/);

    const lit = await rpc('tools/call', {
      name: 'prepare_literature_review',
      arguments: { article_ids: [300001, 300002], topic: 'الإعلام والذكاء الاصطناعي', fetch_abstracts: false },
    });
    assert.ok(!lit.result.isError);
    assert.match(lit.result.content[0].text, /جدول الدراسات السابقة/);

    const bad = await rpc('tools/call', { name: 'get_citation', arguments: { id: 1 } });
    assert.equal(bad.result.isError, true);

    const invalid = await rpc('tools/call', { name: 'search_references', arguments: { query: 'x', limit: 99 } });
    assert.equal(invalid.result.isError, true); // schema validation rejects out-of-range input
  } finally {
    child.kill();
    await once(child, 'exit');
  }
});

test('Unified HTTP server: landing, health, REST API, Remote MCP (/mcp), API key, and rate limit', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'asjp-')), 'api.db');
  seed(dbPath);
  const db = openDb(dbPath);
  const app = createAppHandler(db, { apiKey: 'secret', rateLimit: 20 });
  const srv = createServer(app).listen(0, '127.0.0.1');
  await once(srv, 'listening');
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    // Public landing page & health
    const home = await fetch(`${base}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /\/mcp/);
    const health = await (await fetch(`${base}/health`)).json();
    assert.equal(health.ok, true);
    assert.equal(health.articles, 5);
    const st = await (await fetch(`${base}/stats`, { headers: { 'x-api-key': 'secret' } })).json();
    assert.equal(st.articles, 5);
    assert.ok(Array.isArray(st.by_domain));

    // Auth enforced on API and MCP
    assert.equal((await fetch(`${base}/search?q=cerisier`)).status, 401);
    const h = { 'x-api-key': 'secret' };

    const doms = await (await fetch(`${base}/domains`, { headers: h })).json();
    assert.equal(doms.domains.length, 2);

    const r = await (await fetch(`${base}/search?q=${encodeURIComponent('الاعلام')}&domain=humanities`, { headers: h })).json();
    assert.deepEqual(r.results.map((x) => x.id).sort(), [300001, 300002]);
    assert.ok(!('journal_id' in r.results[0]));

    const a = await (await fetch(`${base}/article/299679`, { headers: h })).json();
    assert.equal(a.year, 2026);
    assert.equal(a.domain, 'health_bio');

    const c = await (await fetch(`${base}/cite/299679?style=bibtex`, { headers: h })).json();
    assert.match(c.citation, /@article\{Zouaoui2026_299679/);
    const cAr = await (await fetch(`${base}/cite/300001?style=arabic`, { headers: h })).json();
    assert.match(cAr.citation, /المجلد/);

    const planRes = await (await fetch(`${base}/plan?title=${encodeURIComponent('الإعلام والذكاء الاصطناعي')}&fetch_abstracts=0`, { headers: h })).json();
    assert.equal(planRes.plan_style, 'binary');
    assert.ok(planRes.articles.length >= 1);

    assert.equal((await fetch(`${base}/article/5`, { headers: h })).status, 404);

    // Remote MCP over Streamable HTTP (/mcp)
    const mcpInitRes = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: {
        ...h,
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'http-test', version: '0' } },
      }),
    });
    assert.equal(mcpInitRes.status, 200);
    const mcpInitText = await mcpInitRes.text();
    assert.match(mcpInitText, /asjp-references/);
  } finally {
    await app.close();
    srv.close();
    db.close();
  }
});

test('HTTP rate limiter returns 429 when exceeded', async () => {
  const db = openDb(':memory:');
  const app = createAppHandler(db, { apiKey: '', rateLimit: 2 });
  const srv = createServer(app).listen(0, '127.0.0.1');
  await once(srv, 'listening');
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    assert.equal((await fetch(`${base}/domains`)).status, 200);
    assert.equal((await fetch(`${base}/domains`)).status, 200);
    assert.equal((await fetch(`${base}/domains`)).status, 429);
  } finally {
    await app.close();
    srv.close();
    db.close();
  }
});

test('HTTP API CLI entry starts and serves requests directly', async () => {
  const dbPath = join(mkdtempSync(join(tmpdir(), 'asjp-')), 'cli-api.db');
  seed(dbPath);
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/api.js'], {
    env: { ...process.env, ASJP_DB: dbPath, PORT: '0', ASJP_API_KEY: '' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try {
    const port = await new Promise((resolvePort, reject) => {
      let err = '';
      const t = setTimeout(() => reject(new Error(`API failed to start: ${err}`)), 8000);
      child.stderr.on('data', (d) => {
        err += d;
        const m = /API on :(\d+)/.exec(err);
        if (m) { clearTimeout(t); resolvePort(Number(m[1])); }
      });
      child.once('exit', (code) => { clearTimeout(t); reject(new Error(`API exited early (${code}): ${err}`)); });
    });
    const res = await fetch(`http://127.0.0.1:${port}/article/299679`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).year, 2026);
  } finally {
    child.kill();
    await once(child, 'exit');
  }
});
