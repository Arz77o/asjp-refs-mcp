// Canonical academic disciplines mapped to official ASJP domain/subdomain pages,
// plus article-level domain inference for multidisciplinary journals.
import { normalize } from './normalize.js';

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
];

export const STARTER_DOMAINS = ['economics', 'law', 'cs_tech', 'humanities'];

const BY_SLUG = new Map(DOMAINS.map((d) => [d.slug, d]));

const MULTIDISCIPLINARY_PATTERNS = [
  /المجله الجزايريه للعلوم$/i,
  /للبحوث والدراسات$/i,
  /للدراسات والبحوث$/i,
  /^(africa|ussnan|الجميل|البشري|امنير|اكاديميا|academia)/i,
  /افاق المعارف/i,
];

export function isMultidisciplinaryJournal(journalName = '') {
  const n = normalize(journalName);
  if (!n) return false;
  return MULTIDISCIPLINARY_PATTERNS.some((rx) => rx.test(n));
}

/**
 * Infer article-level academic domain from title/keywords/abstract when a journal is
 * multidisciplinary or unclassified (or when the article strongly belongs to another field).
 */
export function inferArticleDomain({ title = '', keywords = '', abstract = '', journalName = '', journalDomain = null }) {
  const hay = normalize(`${title} ${title} ${keywords} ${abstract}`);
  if (!hay) return journalDomain ? resolveDomain(journalDomain) : null;

  let bestSlug = null;
  let bestScore = 0;
  let secondScore = 0;

  for (const d of DOMAINS) {
    let score = 0;
    for (const cue of d.cues ?? []) {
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

  const resolvedJournal = journalDomain ? resolveDomain(journalDomain) : null;
  if (!resolvedJournal) return bestScore >= 2 && bestScore > secondScore ? bestSlug : null;
  if (isMultidisciplinaryJournal(journalName) && bestScore >= 2 && bestScore > secondScore) return bestSlug;
  // For specialized journals, only override on an overwhelming, unambiguous distinct domain signal
  if (bestSlug && bestSlug !== resolvedJournal && bestScore >= 4 && bestScore >= secondScore + 2) {
    return bestSlug;
  }
  return resolvedJournal;
}

export function getDomainInfo(slug) {
  return BY_SLUG.get(slug) ?? null;
}

export function resolveDomain(input) {
  if (!input) return null;
  const q = String(input).trim().toLowerCase();
  if (!q) return null;
  if (BY_SLUG.has(q)) return q;
  for (const d of DOMAINS) {
    if (d.aliases.some((a) => q === a.toLowerCase() || q.includes(a.toLowerCase()))) {
      return d.slug;
    }
  }
  return q;
}

export function domainLabel(slug) {
  const info = getDomainInfo(slug);
  return info ? `${info.name_ar} (${info.slug})` : slug || 'غير مصنّف';
}
