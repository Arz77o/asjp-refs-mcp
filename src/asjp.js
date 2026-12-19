// Polite HTTP access to ASJP: identifies itself, honours robots.txt, rate-limits, retries,
// and supports live search fallback across the full ASJP catalog when local results are empty.
import * as cheerio from 'cheerio';
import { getArticle, upsertArticle } from './db.js';
import { parseArticlePage, parseLiveSearchPage } from './parse.js';

export const BASE = 'https://asjp.cerist.dz';
const UA = `asjp-refs-mcp/0.3 (research index; contact: ${process.env.ASJP_CONTACT ?? 'not-set'})`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class AsjpClient {
  constructor({ delayMs = 1500 } = {}) {
    this.delayMs = delayMs;
    this.last = 0;
    this.disallow = null;
    this.session = null;
  }

  async #loadRobots() {
    if (this.disallow) return;
    this.disallow = [];
    try {
      const res = await fetch(`${BASE}/robots.txt`, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(10000) });
      if (!res.ok) return;
      let applies = false;
      for (const raw of (await res.text()).split('\n')) {
        const line = raw.split('#')[0].trim();
        const [k, ...v] = line.split(':');
        const key = k.trim().toLowerCase();
        const val = v.join(':').trim();
        if (key === 'user-agent') applies = val === '*';
        else if (applies && key === 'disallow' && val) this.disallow.push(val);
      }
    } catch {
      /* robots.txt unreachable: proceed, the real request will fail loudly if the site is down */
    }
  }

  async allowed(path) {
    await this.#loadRobots();
    return !this.disallow.some((rule) => path.startsWith(rule));
  }

  async #waitSlot() {
    const wait = this.last + this.delayMs - Date.now();
    if (wait > 0) await sleep(wait);
    this.last = Date.now();
  }

  async getHtml(path) {
    if (!(await this.allowed(path))) throw new Error(`robots.txt disallows ${path}`);
    for (let attempt = 0; attempt < 3; attempt++) {
      await this.#waitSlot();
      try {
        const res = await fetch(`${BASE}${path}`, {
          headers: { 'user-agent': UA, 'accept-language': 'en' },
          signal: AbortSignal.timeout(15000),
        });
        if (res.status === 404) return null;
        if (res.ok) return await res.text();
        if (res.status < 500) throw new Error(`HTTP ${res.status} for ${path}`);
      } catch (e) {
        if (attempt === 2) throw e;
      }
      await sleep(2000 * (attempt + 1));
    }
    return null;
  }

  /** Polite live search against ASJP's public /en/rechercheGeneral endpoint. */
  async liveSearch(query, { limit = 8 } = {}) {
    if (!(await this.allowed('/en/rechercheGeneral'))) return [];
    const now = Date.now();
    if (!this.session || now > this.session.expiresAt) {
      await this.#waitSlot();
      const home = await fetch(`${BASE}/en`, {
        headers: { 'user-agent': UA, 'accept-language': 'en' },
        signal: AbortSignal.timeout(15000),
      });
      if (!home.ok) return [];
      const cookies = (home.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
      const $ = cheerio.load(await home.text());
      const token = $('form[action*="rechercheGeneral"] input[name="_token"]').attr('value') ?? '';
      this.session = { cookies, token, expiresAt: now + 5 * 60_000 };
    }

    await this.#waitSlot();
    const body = new URLSearchParams();
    if (this.session.token) body.set('_token', this.session.token);
    body.set('rechercheG', query);

    const res = await fetch(`${BASE}/en/rechercheGeneral`, {
      method: 'POST',
      headers: {
        'user-agent': UA,
        'content-type': 'application/x-www-form-urlencoded',
        ...(this.session.cookies ? { cookie: this.session.cookies } : {}),
      },
      body,
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      this.session = null;
      return [];
    }
    const articles = parseLiveSearchPage(await res.text());
    return articles.slice(0, limit);
  }
}

/** Fetch abstract/keywords/PDF link for one article and store them. */
export async function fetchArticleDetails(db, id, client = new AsjpClient()) {
  const html = await client.getHtml(`/en/article/${id}`);
  if (!html) return getArticle(db, id);
  const d = parseArticlePage(html);
  const row = getArticle(db, id);
  if (!row) return null;
  const patch = Object.fromEntries(Object.entries(d).filter(([k, v]) => v && k !== 'title'));
  if (
    d.title &&
    (!row.title || d.title.length > row.title.length || /(?:\.\.\.|…)\s*$/.test(row.title))
  ) {
    patch.title = d.title;
  }
  upsertArticle(db, { ...row, ...patch, detail_at: new Date().toISOString() });
  return getArticle(db, id);
}

/** Run live ASJP search and cache returned articles into SQLite so get_article/get_citation work immediately. */
export async function liveSearchAndCache(db, query, { limit = 8, client = new AsjpClient({ delayMs: 800 }) } = {}) {
  const live = await client.liveSearch(query, { limit });
  const saved = [];
  for (const a of live) {
    upsertArticle(db, a);
    const stored = getArticle(db, a.id);
    if (stored) saved.push(stored);
  }
  return saved;
}
