// Text normalisation, stop-word filtering, and academic synonym expansion (Arabic + French/English).
export function normalize(input = '') {
  return String(input ?? '')
    .normalize('NFKD')
    .replace(/[ً-ٰٟـ]/g, '') // Arabic diacritics + tatweel
    .replace(/[̀-ͯ]/g, '') // Latin accents (é -> e)
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hasArabic(s = '') {
  return /[؀-ۿ]/.test(s);
}

// Light Arabic stemming for search: drop a leading definite article / common clitic so that
// "التزييف" and "تزييف" (or "الاعلام" and "إعلام") hit the same index terms.
function stem(token) {
  if (!hasArabic(token)) return token;
  const m = /^(?:وال|بال|كال|فال|لل|ال)(.{3,})$/u.exec(token);
  return m ? m[1] : token;
}

/** Normalise + stem: the form used both when indexing and when querying. */
export function searchText(input = '') {
  return normalize(input).split(' ').filter(Boolean).map(stem).join(' ');
}

const RAW_STOP_WORDS = [
  // Arabic prepositions, connectors, and generic academic filler
  'في', 'على', 'من', 'إلى', 'عن', 'مع', 'بين', 'نحو', 'حول', 'لدى', 'عبر', 'ضوء', 'ظل', 'خلال', 'إطار',
  'دور', 'أثر', 'تأثير', 'واقع', 'آفاق', 'دراسة', 'حالة', 'مقارنة', 'تحليل', 'تقييم', 'قياس', 'بعض',
  'مذكرة', 'بحث', 'مقال', 'أهمية', 'مدى', 'علاقة', 'مساهمة', 'تفعيل', 'دراسه', 'تطبيقية', 'ميدانية', 'نظرية',
  'التي', 'الذي', 'هذا', 'هذه', 'تلك', 'ذلك', 'أن', 'أو', 'و', 'ف', 'ب', 'ل', 'ك', 'لا', 'ما', 'هو', 'هي',
  // French function words & boilerplate
  'le', 'la', 'les', 'des', 'du', 'de', 'd', 'et', 'ou', 'pour', 'dans', 'sur', 'au', 'aux', 'par', 'avec',
  'en', 'un', 'une', 'role', 'impact', 'effet', 'etude', 'cas', 'analyse', 'evaluation', 'entre', 'vers',
  // English function words & boilerplate
  'the', 'of', 'in', 'on', 'at', 'to', 'for', 'and', 'or', 'with', 'from', 'by', 'as', 'an', 'a', 'between',
  'role', 'impact', 'effect', 'effects', 'study', 'case', 'analysis', 'evaluation', 'using', 'based',
];

export const SEARCH_STOP_WORDS = new Set(RAW_STOP_WORDS.map((w) => searchText(w)).filter(Boolean));

// Algerian & bilingual academic synonym clusters (applied automatically during search).
const RAW_SYNONYM_GROUPS = [
  ['تكوين', 'تدريب', 'formation', 'training'],
  ['حوكمة', 'حكامة', 'gouvernance', 'governance'],
  ['رقمنة', 'رقمي', 'رقمية', 'إلكتروني', 'إلكترونية', 'digital', 'digitalisation', 'numerique'],
  ['قانون', 'تشريع', 'droit', 'loi'],
  ['قانوني', 'قانونية', 'تشريعي', 'تشريعية', 'juridique'],
  ['جريمة', 'إجرام', 'جنائي', 'جنائية', 'crime', 'penal'],
  ['مؤسسة', 'مؤسسات', 'شركة', 'شركات', 'entreprise', 'entreprises'],
  ['مستهلك', 'زبون', 'عميل', 'consommateur', 'client'],
  ['تسويق', 'marketing'],
  ['محاسبة', 'محاسبي', 'محاسبية', 'comptabilite', 'accounting'],
  ['تدقيق', 'مراجعة', 'audit'],
  ['ضريبة', 'ضرائب', 'جباية', 'جبائي', 'جبائية', 'fiscalite', 'fiscal'],
  ['بنك', 'بنوك', 'مصرف', 'مصارف', 'مصرفي', 'مصرفية', 'banque', 'bancaire'],
  ['سيبراني', 'سيبرانية', 'cyber', 'cybersecurite'],
  ['استثمار', 'استثمارات', 'investissement'],
  ['اتصال', 'إعلام', 'تواصل', 'communication', 'media'],
  ['تعليم', 'تربية', 'بيداغوجيا', 'education', 'enseignement', 'pedagogie'],
  ['نفسي', 'نفسية', 'سيكولوجي', 'psychologie', 'psychologique'],
  ['أداء', 'مردودية', 'فعالية', 'performance'],
  ['مقاولاتية', 'مقاولة', 'ريادة', 'entrepreneuriat', 'entrepreneurship'],
  ['ناشئة', 'مصغرة', 'pme', 'startup'],
];

const SYNONYM_MAP = new Map();
for (const rawGroup of RAW_SYNONYM_GROUPS) {
  const normGroup = [...new Set(rawGroup.map((w) => searchText(w)).filter(Boolean))];
  for (const term of normGroup) {
    const existing = SYNONYM_MAP.get(term) ?? new Set([term]);
    for (const other of normGroup) existing.add(other);
    SYNONYM_MAP.set(term, existing);
  }
}

/**
 * Convert a raw user search query into clean token groups:
 * - removes stop words (falling back to all tokens if everything was a stop word)
 * - expands each token with its academic synonyms (primary token first)
 */
export function queryGroups(input = '', { expandSynonyms = true, stripStopWords = true } = {}) {
  const all = searchText(input)
    .split(' ')
    .filter(Boolean)
    .map((t) => t.replace(/"/g, ''))
    .filter((t) => t.length >= 2);
  if (!all.length) return [];

  const meaningful = stripStopWords ? all.filter((t) => !SEARCH_STOP_WORDS.has(t)) : all;
  const selected = meaningful.length ? meaningful : all;
  const unique = [...new Set(selected)];

  return unique.map((primary) => {
    const syns = expandSynonyms ? SYNONYM_MAP.get(primary) : null;
    const terms = syns ? [primary, ...[...syns].filter((s) => s !== primary)] : [primary];
    return { primary, terms };
  });
}
