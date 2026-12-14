// Polite HTTP access to ASJP: identifies itself, honours robots.txt, rate-limits, retries.
import { getArticle, upsertArticle } from './db.js';
import { parseArticlePage } from './parse.js';

export const BASE = 'https://asjp.cerist.dz';
const UA = `asjp-refs-mcp/0.1 (research index; contact: ${process.env.ASJP_CONTACT ?? 'not-set'})`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class AsjpClient {
  constructor({ delayMs = 1500 } = {}) {
    this.delayMs = delayMs;
    this.last = 0;
    this.disallow = null;
  }

  async #loadRobots() {
    if (this.disallow) return;
    this.disallow = [];
    try {
      const res = await fetch(`${BASE}/robots.txt`, { headers: { 'user-agent': UA } });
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

  async getHtml(path) {
    if (!(await this.allowed(path))) throw new Error(`robots.txt disallows ${path}`);
    for (let attempt = 0; attempt < 3; attempt++) {
      const wait = this.last + this.delayMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.last = Date.now();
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
}

/** Fetch abstract/keywords/PDF link for one article and store them. */
export async function fetchArticleDetails(db, id, client = new AsjpClient()) {
  const html = await client.getHtml(`/en/article/${id}`);
  if (!html) return getArticle(db, id);
  const d = parseArticlePage(html);
  const row = getArticle(db, id);
  if (!row) return null;
  upsertArticle(db, { ...row, ...Object.fromEntries(Object.entries(d).filter(([, v]) => v)), detail_at: new Date().toISOString() });
  return getArticle(db, id);
}
