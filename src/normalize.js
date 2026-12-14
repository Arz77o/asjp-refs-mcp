// Text normalisation used for both indexing and querying (Arabic + French/English).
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
