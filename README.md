# asjp-refs-mcp — فهرس مراجع ASJP كأداة لـ Claude وأي وكيل ذكاء اصطناعي

يجمع **بيانات وصفية فقط** (العنوان، المؤلفون، المجلة، التخصص، السنة، الملخص، الرابط الأصلي) عن مقالات
المنصة الجزائرية للمجلات العلمية (`asjp.cerist.dz`)، ويقدّمها عبر:

- **MCP محلي (`pnpm serve`)**: للربط المباشر بـ Claude Desktop عبر `stdio`.
- **خادم HTTP موحّد (`pnpm start` أو `pnpm api`)**: يجمع **Remote MCP (`/mcp`)** + **REST API** + صفحة تعريفية (`/`) مع حماية Rate Limit.

## الأدوات والبرومبتات المتاحة للوكيل
**الأدوات (Tools):**
- `get_index_stats`: عرض إحصائيات الفهرس الحيّة (إجمالي المقالات والمجلات، التوزيع حسب التخصصات واللغات، النطاق الزمني، وحالة محرك البحث).
- `search_references`: بحث بالعربية/الفرنسية/الإنجليزية مع إزالة كلمات التوقف، وتوسيع المرادفات الأكاديمية (`تكوين ↔ تدريب`...)، وترتيب بـ IDF، وتوسيع تلقائي عبر التخصصات، وبحث حي مباشر من موقع ASJP عند غياب نتائج محلية.
- `list_domains` و`list_journals`: استعراض التخصصات والمجلات المفهرسة وعدد مقالاتها.
- `get_article`: عرض تفاصيل المقال وجلب الملخص ورابط PDF تلقائياً من ASJP عند الحاجة.
- `get_citation`: توليد استشهادات بـ 3 أنماط: **APA 7** (`apa`)، **BibTeX** (`bibtex`)، و**التوثيق العربي الجامعي** (`arabic`).
- `prepare_research_plan`: يفكك عنوان البحث إلى محاور، يبحث عن المراجع الحقيقية، يجلب ملخصات أفضل النتائج، يكشف الفجوات، ويجهّز بنية خطة متكيّفة (ثنائية للحقوق/الاقتصاد/الإنسانية، وعلمية IMRAD للإعلام الآلي/التكنولوجيا).
- `prepare_literature_review`: يجمع ملخصات وبيانات عدة مقالات منتقاة لبناء **جدول الدراسات السابقة** وتحديد الفجوة البحثية دون هلوسة.

**برومبتات جاهزة في Claude (MCP Prompts):**
- `create_research_plan` — إعداد خطة بحث أكاديمية مربوطة بمراجع ASJP.
- `literature_review_matrix` — إعداد جدول مقارنة الدراسات السابقة.

## المتطلبات والتثبيت
Node.js **22.13 أو أحدث** و`pnpm` (بدون تثبيت قاعدة بيانات أو Docker):
```powershell
corepack enable pnpm
pnpm install
pnpm test
```

## 1) بناء الفهرس حسب التخصصات (على جهازك)
```powershell
$env:ASJP_CONTACT="your-email@example.com"

# فهرسة التخصصات الأربعة الأساسية (اقتصاد، حقوق، إعلام آلي، علوم إنسانية)
pnpm crawl --domain starter --per-domain 6

# أو تخصصات محددة فقط
pnpm crawl --domain economics,law --per-domain 10

# أو مجلات محددة مع وسم التخصص
pnpm crawl --journals 63 --domain economics

# عرض قائمة التخصصات المتاحة
pnpm crawl --domains-list

# (اختياري) جلب الملخصات والكلمات المفتاحية لآخر 100 مقال
pnpm crawl --details --limit 100
```
- الزاحف يلتزم بـ `robots.txt`، ويحافظ على تأخير 1.5 ثانية بين الطلبات، ولا يخزن إيميلات أو نصوص المقالات الكاملة.

## 2) الربط بـ Claude Desktop (محلياً بضغطة واحدة)
```powershell
pnpm claude:config --print    # لمعاينة الإعداد فقط
pnpm claude:config            # لكتابة الإعداد تلقائياً مع نسخة احتياطية
```
بعدها أعد تشغيل **Claude Desktop** بالكامل واطلب منه مثلاً:
> «أعدّ لي خطة بحث ماستر بعنوان: أثر التسويق الإلكتروني على ولاء المستهلك في المؤسسات الجزائرية، بالاعتماد على مراجع ASJP الحقيقية فقط».

## 3) التشغيل كخادم HTTP + Remote MCP
```powershell
pnpm start    # http://127.0.0.1:8787  (صفحة البداية /  و  Remote MCP على /mcp)
```
المسارات المتاحة:
- `GET /` — صفحة الحالة وإرشادات الربط بـ Claude
- `GET /health` و`GET /stats` — حالة الخادم وإحصائيات الفهرس المفصّلة
- `POST/GET/DELETE /mcp` — نقطة Remote MCP (Streamable HTTP) لـ Claude.ai Connectors
- `GET /domains` و`GET /journals?domain=economics`
- `GET /search?q=التسويق&domain=economics&lang=ar&year_from=2020&limit=8`
- `GET /article/301015`
- `GET /cite/301015?style=arabic|apa|bibtex`
- `GET /plan?title=التسويق الإلكتروني&domain=economics&level=master`

متغيرات البيئة الاختيارية: `PORT`، `HOST`، `ASJP_RATE_LIMIT` (الافتراضي 60 طلب/دقيقة لكل IP)، `ASJP_API_KEY` (اختياري للحماية)، `ASJP_DB_URL` (رابط مباشر لتحميل `asjp.db` تلقائياً عند التشغيل السحابي).

## 4) النشر المجاني على الإنترنت (بدون Docker على جهازك!)
يمكنك نشر الخادم مجاناً عبر **Render.com** (أو **Koyeb**) مباشرة من GitHub باستخدام Node.js الأصلي:
1. ارفع المشروع على مستودع GitHub (مع إبقاء `data/asjp.db` خارج Git أو رفعه كملف في **GitHub Release** مجاني).
2. إذا رفعت `data/asjp.db` في GitHub Release، انسخ رابط التحميل المباشر الخاص به.
3. على [render.com](https://render.com): اختر **New → Blueprint** واربط المستودع (يحتوي المشروع على [render.yaml](render.yaml) جاهز)، وضع رابط الملف في المتغير `ASJP_DB_URL`.
4. بمجرد اكتمال النشر، ستحصل على رابط HTTPS مثل `https://asjp-refs-mcp.onrender.com/mcp` يمكنك إضافته مباشرة في **Claude.ai → Settings → Connectors → Add custom connector** ليستخدمه أي طالب مجاناً!

> قبل أي إطلاق عام واسع: راسل CERIST (`supportasjp@cerist.dz`) وراجع شروط استخدام منصة ASJP.
