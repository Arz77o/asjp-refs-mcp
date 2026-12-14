// Canonical academic disciplines mapped to official ASJP domain/subdomain pages.
// Plan styles:
//   - 'binary': الخطة الثنائية الجزائرية (فصول -> مباحث -> مطالب)
//   - 'scientific': البنية العلمية (مقدمة، مراجعة أدبيات، منهجية، دراسة تطبيقية/نتائج)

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
  },
  {
    slug: 'islamic',
    name_ar: 'العلوم الإسلامية',
    name_fr: 'Sciences Islamiques',
    name_en: 'Islamic Sciences',
    plan_style: 'binary',
    asjp_paths: ['/en/29_Islamicsciences_1'],
    aliases: ['islamic', 'sharia', 'islam', 'إسلامية', 'العلوم الإسلامية', 'شريعة', 'فقه'],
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
  },
];

export const STARTER_DOMAINS = ['economics', 'law', 'cs_tech', 'humanities'];

const BY_SLUG = new Map(DOMAINS.map((d) => [d.slug, d]));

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
