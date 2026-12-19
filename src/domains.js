// Canonical academic disciplines mapped to official ASJP domain/subdomain pages,
// plus normalized journal-level domain classification and override file support.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { normalize } from './normalize.js';

export const DEFAULT_OVERRIDES_PATH = fileURLToPath(new URL('../data/journal_domains.json', import.meta.url));

export const DOMAINS = [
  {
    slug: 'economics',
    name_ar: 'العلوم الاقتصادية والتجارية وعلوم التسيير',
    name_fr: 'Économie, Gestion et Finance',
    name_en: 'Economics, Management & Finance',
    plan_style: 'binary',
    asjp_paths: [
      '/en/12_Economics,EconometricsandFinance_1',
      '/en/5_Business,ManagementandAccounting_1',
      '/en/30_AdministrativeSciencesandPublicManagement_1',
    ],
    aliases: [
      'economics', 'economy', 'economie', 'gestion', 'management', 'finance', 'accounting', 'commerce', 'marketing',
      'اقتصاد', 'الاقتصاد', 'العلوم الاقتصادية', 'تسيير', 'علوم التسيير', 'التجارة', 'العلوم التجارية', 'مالية', 'محاسبة', 'تسويق',
    ],
    cues: [
      'اقتصاد', 'تسيير', 'تسويق', 'محاسب', 'مالي', 'بنك', 'مصرف', 'جباي', 'ضريب', 'تدقيق', 'استثمار', 'موارد بشري',
      'تكوين الموارد', 'تكوين العاملين', 'تكوين الموظفين', 'تدريب الموارد', 'تدريب العاملين', 'اداره الموارد',
      'مقاول', 'رياده', 'تجاره', 'موسسه اقتصاد', 'تنافسيه', 'زبون', 'مستهلك', 'سوق', 'بورصه', 'حكمه', 'حوكمه',
      'تنميه اقتصاد', 'نمو اقتصاد', 'تضخم', 'نقدي', 'ميزانيه', 'ارباح', 'مخاطر مالي', 'مسووليه اجتماعي',
      'economi', 'management', 'marketing', 'finance', 'financ', 'comptab', 'audit', 'banqu', 'fiscal', 'entrepreneuriat', 'entreprise', 'ressources humaines',
    ],
  },
  {
    slug: 'law',
    name_ar: 'الحقوق والعلوم السياسية',
    name_fr: 'Droit et Sciences Politiques',
    name_en: 'Law & Political Science',
    plan_style: 'binary',
    asjp_paths: [
      '/en/26_213_Loi_1',
      '/en/26_225_Sciencespolitiquesetrelationsinternationales_1',
    ],
    aliases: [
      'law', 'loi', 'droit', 'legal', 'political', 'politics', 'politique', 'international',
      'حقوق', 'الحقوق', 'قانون', 'القانون', 'العلوم السياسية', 'سياسة', 'علاقات دولية', 'دستور', 'جنائي', 'مدني', 'إداري',
    ],
    cues: [
      'قانون', 'تشريع', 'دستور', 'قضاء', 'قضائي', 'محكمه', 'جريمه', 'جنائي', 'عقوب', 'دولي', 'علاقات دولي', 'سياسه', 'سياسي',
      'حقوق الانسان', 'الاداري', 'المدني', 'التجاري الجزائري', 'التحكيم', 'صفقات عمومي', 'نزاع', 'مسووليه قانوني', 'برلمان', 'دبلوماسي',
      'امن وطني', 'سياده', 'عقد', 'عقود', 'ملكية فكري', 'droit', 'juridique', 'constitution', 'penal', 'legislat', 'politique', 'diplomat',
    ],
  },
  {
    slug: 'cs_tech',
    name_ar: 'الإعلام الآلي والرياضيات والعلوم التكنولوجية',
    name_fr: 'Informatique, Mathématiques et Ingénierie',
    name_en: 'Computer Science, Math & Engineering',
    plan_style: 'scientific',
    asjp_paths: [
      '/en/8_ComputerScience_1',
      '/en/19_Mathematics_1',
      '/en/14_Engineering_1',
    ],
    aliases: [
      'cs', 'cs_tech', 'tech', 'computer', 'informatique', 'ai', 'math', 'mathematics', 'engineering', 'ingenierie', 'technology',
      'إعلام آلي', 'اعلام الي', 'معلوماتية', 'حاسوب', 'ذكاء اصطناعي', 'رياضيات', 'الرياضيات', 'هندسة', 'تكنولوجيا', 'العلوم التكنولوجية',
    ],
    cues: [
      'خوارزم', 'برمج', 'شبكات عصبي', 'تعلم الي', 'تعلم عميق', 'امن سيبراني', 'تشفير', 'قواعد بيانات', 'معالجه صور', 'حاسوب',
      'رياضيات', 'معادل', 'تفاضل', 'مصفوف', 'هندسه مدني', 'هندسه كهربائي', 'ميكانيك', 'طاقة متجدد', 'الكترونيك', 'انترنت الاشياء',
      'جيولوج', 'مغنتيت', 'خامات', 'معادن', 'صخور', 'فيزياء', 'كيمياء', 'خرسان', 'تكنولوجي', 'تقني',
      'algorithm', 'neural', 'machine learning', 'deep learning', 'software', 'cyber', 'iot', 'cloud', 'blockchain', 'mathemat', 'equation', 'optimiz', 'engineering', 'informatique', 'reseau', 'geolog', 'mineral', 'physic', 'chemi',
    ],
  },
  {
    slug: 'humanities',
    name_ar: 'العلوم الإنسانية والاجتماعية',
    name_fr: 'Sciences Humaines et Sociales',
    name_en: 'Humanities & Social Sciences',
    plan_style: 'binary',
    asjp_paths: [
      '/en/26_SocialSciences_1',
      '/en/25_Psychology_1',
      '/en/3_ArtsandHumanities_1',
    ],
    aliases: [
      'humanities', 'social', 'psychology', 'psychologie', 'sociology', 'sociologie', 'history', 'histoire', 'media', 'communication', 'education', 'arts',
      'إنسانية', 'انسانية', 'العلوم الإنسانية', 'العلوم الاجتماعية', 'اجتماعية', 'علم النفس', 'علم الاجتماع', 'إعلام', 'اتصال', 'تاريخ', 'تربية', 'فلسفة', 'أدب',
    ],
    cues: [
      'علم النفس', 'نفسي', 'سيكولوج', 'اجتماع', 'سوسيولوج', 'تربي', 'تعليمي', 'بيداغوج', 'تلميذ', 'مدرسه', 'اعلام', 'صحاف', 'اتصال',
      'تاريخ', 'حضار', 'فلسف', 'ادب', 'شعر', 'روايه', 'لساني', 'لغوي', 'ترجم', 'ارطوفونيا', 'ثقاف', 'تراث', 'اسره', 'طفل', 'شباب',
      'فنون', 'الفن', 'تشكيلي', 'مسرح', 'موسيقي', 'روحي', 'علاج بالفن', 'توجيه مدرسي',
      'psycholog', 'sociolog', 'pedagog', 'didact', 'education', 'linguist', 'litterat', 'histoire', 'philosoph', 'media', 'communication', 'orthophon', 'arts',
    ],
  },
  {
    slug: 'islamic',
    name_ar: 'العلوم الإسلامية',
    name_fr: 'Sciences Islamiques',
    name_en: 'Islamic Sciences',
    plan_style: 'binary',
    asjp_paths: ['/en/29_Islamicsciences_1'],
    aliases: ['islamic', 'sharia', 'islam', 'إسلامية', 'العلوم الإسلامية', 'شريعة', 'فقه'],
    cues: ['فقه', 'شريعه', 'قران', 'حديث نبوي', 'تفسير', 'عقيده', 'مقاصد الشريعه', 'اصول الفقه', 'وقف اسلامي', 'زكاه', 'اسلامي'],
  },
  {
    slug: 'health_bio',
    name_ar: 'العلوم الطبية والبيولوجية والزراعية',
    name_fr: 'Médecine, Biologie et Agronomie',
    name_en: 'Medicine, Biology & Agriculture',
    plan_style: 'scientific',
    asjp_paths: [
      '/en/20_Medicine_1',
      '/en/2_AgriculturalandBiologicalSciences_1',
      '/en/4_Biochemistry,GeneticsandMolecularBiology_1',
    ],
    aliases: ['health', 'health_bio', 'medicine', 'medecine', 'biology', 'agriculture', 'طب', 'بيولوجيا', 'زراعة', 'فلاحة', 'صحة'],
    cues: ['طب', 'مرض', 'سرطان', 'بيولوج', 'زراع', 'فلاح', 'تربه', 'نبات', 'حيوان', 'بكتيريا', 'جين', 'صيدل', 'medec', 'biolog', 'agronom', 'agricul', 'clinic', 'patient', 'disease', 'cell'],
  },
  {
    slug: 'multidisciplinary',
    name_ar: 'متعدد التخصصات',
    name_fr: 'Multidisciplinaire',
    name_en: 'Multidisciplinary',
    plan_style: 'binary',
    asjp_paths: [],
    aliases: [
      'multidisciplinary', 'multi', 'general', 'interdisciplinary',
      'متعدد التخصصات', 'متعددة التخصصات', 'عام',
    ],
    cues: [],
  },
];

export const STARTER_DOMAINS = ['economics', 'law', 'cs_tech', 'humanities'];

const BY_SLUG = new Map(DOMAINS.map((d) => [d.slug, d]));

const EXPLICIT_MULTIDISCIPLINARY_PATTERNS = [
  /المجله الجزايريه للعلوم$/i,
  /افاق المعارف/i,
  /المجله الدوليه للدراسات الانسانيه/i,
  /البحوث والدراسات المعاصره/i,
  /^(africa|مجله التميز|البشري|امنير|اكاديميا|academia)$/i,
];

const GENERIC_MULTIDISCIPLINARY_SUFFIXES = [
  /للبحوث والدراسات$/i,
  /للدراسات والبحوث$/i,
];

// Keyword rules for classifying a journal from its own name (normalized at module load).
// Each entry is [keywordOrPhrase, weight].
const RAW_JOURNAL_NAME_RULES = {
  economics: [
    ['اقتصاد', 2], ['تسيير', 2], ['تجاري', 2], ['تجاره', 2], ['مالي', 2], ['محاسب', 2],
    ['مقاول', 2], ['رياد', 2], ['تسويق', 2], ['اعمال', 1], ['اداره', 1], ['اداري', 1], ['تنميه', 1],
    ['economi', 2], ['economic', 2], ['commercial', 2], ['gestion', 2], ['management', 2], ['manager', 2],
    ['finance', 2], ['financ', 2], ['accounting', 2], ['business', 2], ['entrepreneur', 2],
  ],
  law: [
    ['قانون', 2], ['حقوق', 2], ['سياسي', 2], ['سياسه', 2], ['امن وطني', 2], ['الامن الوطني', 2], ['دستور', 2],
    ['قضائي', 2], ['محامي', 2], ['تشريع', 2], ['استراتيجي', 1],
    ['droit', 2], ['loi', 2], ['juridique', 2], ['politique', 2], ['law', 2], ['legal', 2], ['security', 1], ['strategic', 1],
  ],
  health_bio: [
    ['صحه', 2], ['طبي', 2], ['بيولوج', 2], ['زراع', 2], ['فلاح', 2], ['صيدل', 2],
    ['health', 2], ['medec', 2], ['medic', 2], ['biolog', 2], ['agro', 2], ['agricul', 2],
  ],
  cs_tech: [
    ['اعلام الي', 2], ['معلوماتي', 2], ['حاسوب', 2], ['رياضيات', 2], ['هندس', 2], ['تكنولوج', 2],
    ['فيزيا', 2], ['كيميا', 2],
    ['computer', 2], ['informatique', 2], ['mathemat', 2], ['engineering', 2], ['technolog', 2],
  ],
  islamic: [
    ['اسلامي', 2], ['شريع', 2], ['فقه', 2], ['قران', 2], ['islamic', 2], ['sharia', 2],
  ],
  humanities: [
    ['انساني', 2], ['اجتماعي', 2], ['نفسي', 2], ['تربوي', 2], ['تربي', 2], ['تعليمي', 2],
    ['ادب', 2], ['شعر', 2], ['تاريخ', 2], ['تراث', 2], ['اعلامي', 2], ['اتصالي', 2],
    ['جغرافي', 2], ['فلسف', 2], ['لساني', 2], ['لغوي', 2], ['ارطوفون', 2], ['طفل', 1], ['بدني', 1],
    ['psycholog', 2], ['sociolog', 2], ['pedagog', 2], ['geograph', 2], ['histoire', 2],
    ['litterat', 2], ['philosoph', 2], ['linguist', 2], ['arts', 2],
  ],
};

const JOURNAL_NAME_RULES = Object.fromEntries(
  Object.entries(RAW_JOURNAL_NAME_RULES).map(([slug, rules]) => [
    slug,
    rules.map(([kw, weight]) => [normalize(kw), weight]),
  ]),
);

export function isMultidisciplinaryJournal(journalName = '') {
  const n = normalize(journalName);
  if (!n) return false;
  return (
    EXPLICIT_MULTIDISCIPLINARY_PATTERNS.some((rx) => rx.test(n)) ||
    GENERIC_MULTIDISCIPLINARY_SUFFIXES.some((rx) => rx.test(n))
  );
}

/** Load manual journal domain overrides from data/journal_domains.json (or ASJP_JOURNAL_DOMAINS). */
export function loadJournalDomainOverrides(overridePath = process.env.ASJP_JOURNAL_DOMAINS || DEFAULT_OVERRIDES_PATH) {
  if (!overridePath || !existsSync(overridePath)) return {};
  try {
    const raw = JSON.parse(readFileSync(overridePath, 'utf8'));
    if (!raw || typeof raw !== 'object') return {};
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k.startsWith('_') || typeof v !== 'string') continue;
      const slug = resolveDomain(v);
      if (slug) out[String(k)] = slug;
    }
    return out;
  } catch {
    return {};
  }
}

function tokenMatchesRule(normName, tokens, rule) {
  if (rule.includes(' ')) return normName.includes(rule);
  return tokens.some((t) => {
    if (t.startsWith(rule)) return true;
    const bare = t.replace(/^(?:وال|بال|كال|فال|لل|ال)/u, '');
    if (bare.length >= 3 && bare.startsWith(rule)) return true;
    // Handle bare leading Arabic conjunction "و" without definite article (e.g. "ومحاسبة" -> "محاسبه")
    const noWaw = t.startsWith('و') ? t.slice(1) : '';
    return noWaw.length >= 4 && noWaw.startsWith(rule);
  });
}

/**
 * Classify a journal's academic domain.
 * Priority:
 * 1. Override file data/journal_domains.json (always wins).
 * 2. Explicit multidisciplinary journal patterns on normalized name.
 * 3. Normalized discipline keyword matching on journal name.
 * 4. Generic multidisciplinary suffixes (only when no specific discipline matched).
 * 5. Fallback domain (e.g. from crawler source page) resolved via resolveDomain().
 */
export function classifyJournalDomain({ id, name = '', fallbackDomain = null, overrides = null } = {}) {
  const map = overrides ?? loadJournalDomainOverrides();
  if (id !== undefined && id !== null) {
    const forced = map[String(id)];
    if (forced) return resolveDomain(forced);
  }

  const normName = normalize(name);
  if (normName) {
    if (EXPLICIT_MULTIDISCIPLINARY_PATTERNS.some((rx) => rx.test(normName))) {
      return 'multidisciplinary';
    }

    const tokens = normName.split(' ').filter(Boolean);
    let bestSlug = null;
    let bestScore = 0;
    let secondScore = 0;

    for (const [slug, rules] of Object.entries(JOURNAL_NAME_RULES)) {
      let score = 0;
      for (const [kw, weight] of rules) {
        if (tokenMatchesRule(normName, tokens, kw)) score += weight;
      }
      if (score > bestScore) {
        secondScore = bestScore;
        bestScore = score;
        bestSlug = slug;
      } else if (score > secondScore) {
        secondScore = score;
      }
    }

    if (bestSlug && bestScore > 0 && bestScore > secondScore) {
      return bestSlug;
    }

    if (GENERIC_MULTIDISCIPLINARY_SUFFIXES.some((rx) => rx.test(normName))) {
      return 'multidisciplinary';
    }
  }

  return fallbackDomain ? resolveDomain(fallbackDomain) : null;
}

/**
 * Infer article-level academic domain from title/keywords/abstract when a journal is
 * multidisciplinary or unclassified (or when the article strongly belongs to another field).
 */
export function inferArticleDomain({ title = '', keywords = '', abstract = '', journalName = '', journalDomain = null }) {
  const resolvedJournal = journalDomain ? resolveDomain(journalDomain) : null;
  if (resolvedJournal && resolvedJournal !== 'multidisciplinary' && !isMultidisciplinaryJournal(journalName)) {
    return resolvedJournal;
  }

  const hay = normalize(`${title} ${title} ${keywords} ${abstract}`);
  if (!hay) return resolvedJournal;

  let bestSlug = null;
  let bestScore = 0;
  let secondScore = 0;

  for (const d of DOMAINS) {
    if (!d.cues?.length) continue;
    let score = 0;
    for (const cue of d.cues) {
      const c = normalize(cue);
      if (c && hay.includes(c)) score += c.includes(' ') ? 2 : 1;
    }
    if (score > bestScore) {
      secondScore = bestScore;
      bestScore = score;
      bestSlug = d.slug;
    } else if (score > secondScore) {
      secondScore = score;
    }
  }

  if (bestScore >= 2 && bestScore > secondScore) return bestSlug;
  return resolvedJournal;
}

export function getDomainInfo(slug) {
  return BY_SLUG.get(slug) ?? null;
}

export function resolveDomain(input) {
  if (!input) return null;
  const raw = String(input).trim().toLowerCase();
  if (!raw) return null;
  if (BY_SLUG.has(raw)) return raw;

  const q = normalize(raw);
  if (!q) return null;
  if (BY_SLUG.has(q)) return q;

  // Prefer exact alias match before substring match
  for (const d of DOMAINS) {
    if (d.aliases.some((a) => normalize(a) === q)) return d.slug;
  }
  for (const d of DOMAINS) {
    if (d.aliases.some((a) => {
      const na = normalize(a);
      return na.length >= 3 && q.includes(na);
    })) {
      return d.slug;
    }
  }
  return raw;
}

export function domainLabel(slug) {
  const info = getDomainInfo(slug);
  return info ? `${info.name_ar} (${info.slug})` : slug || 'غير مصنّف';
}
