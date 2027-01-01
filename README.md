# 🏆 مدينتك أذكى؟

منصة ألعاب يومية سريعة من «يوميات مبرمج»، عربي أولاً مع زر English، تعمل من الجوال بلا تسجيل.
مدينتك أذكى؟ أثبتها وارفعها لصدارة المدن:

| اللعبة | الفكرة |
|---|---|
| 🏆 **أذكى مدينة** | ٥ أسئلة سريعة ضد **لاعب حقيقي** من مدينة أخرى (مطابقة فورية أو تحدي صديق برمز)، ونقاطك ترفع مدينتك في لوحة الصدارة |
| 🎨 **طابق لون مدينتك** | اخلط الدهانات وطابق لون اليوم، ونافس أهل مدينتك |
| 🧠 **الإجابة النادرة** | ٧ أسئلة… كلما ندرت إجابتك زادت نقاطك |
| 🗺️ **خمّن المكان والسنة** | مشاهد من التاريخ: أين؟ ومتى؟ |
| ✏️ **ارسمها بضربة واحدة** | دائرة أو قلب… ونسبة كمال رسمك |

لوحة صدارة المدن تعرض **المدينة المتصدرة** بنقاطها وإجاباتها الصحيحة، وجدولاً كاملاً
(المدينة، الإجابات الصحيحة، النقاط، اللاعبون، نسبة الفوز) بتبويبين: **اليوم** و**كل الوقت**،
وتتحدث مباشرة بعد كل مباراة.

صفحة **«عن المطوّر»** (من الهيدر وأسفل المنصة) تعرّف بصاحب المنصة **ضيف الله عمر**
— مهندس برمجيات ومدير مشاريع ERP وصاحب «يوميات مبرمج» — مع زر بارز لملفه الشخصي
[dhaifallah-five.vercel.app](https://dhaifallah-five.vercel.app/) وروابط إنستغرام
[@dh_3_f](https://instagram.com/dh_3_f) وفيسبوك وGitHub
[omardhaif3](https://github.com/omardhaif3).

## بنية المشروع

```
index.html + assets/   واجهة اللعبة الجاهزة (Static)
config.js              رابط خادم المباريات (Render حالياً)
server.js              خادم Render: الموقع الثابت + POST /actions في خدمة واحدة
render.yaml            إعداد خدمة Render المجانية (Blueprint)
worker/                خادم مباريات بديل على Cloudflare Workers
api/actions.js         منطق المباريات ولوحات الصدارة (Render/Vercel)
vercel.json            توجيه /actions إلى الـAPI + ترويسات التخزين المؤقت
src/                   كود المصدر الكامل (الواجهة + الخادم) للتطوير لاحقاً
.env.example           متغيرات قاعدة البيانات الاختيارية
```

الواجهة تنادي `POST /actions` بجسم `{ "action": "...", "args": { ... } }`
والدالة في `api/actions.js` تنفّذ: المطابقة بين لاعبين حقيقيين (`findMatch`)،
غرف تحدي الأصدقاء (`createChallenge` / `joinChallenge`)، مزامنة الأسئلة والنقاط
(`matchState` / `submitAnswer`)، ولوحة صدارة المدن (`cityLeaderboard`).

## النشر على Vercel + GitHub (حساب omardhaif3)

### ١) ارفع المشروع إلى GitHub
من داخل مجلد المشروع:

```bash
git init
git add .
git commit -m "مدينتك أذكى؟: منصة ألعاب يومية مع مطابقة لاعبين حقيقيين"
git branch -M main
git remote add origin https://github.com/omardhaif3/programmers-diary-games.git
git push -u origin main
```

(أنشئ مستودعاً فارغاً باسم `programmers-diary-games` أولاً من github.com ← New repository،
بدون README حتى لا يتعارض مع هذا الملف.)

### ٢) استورده في Vercel
1. ادخل [vercel.com](https://vercel.com) وسجّل الدخول بحساب GitHub.
2. **Add New ← Project** ثم اختر مستودع `programmers-diary-games` واضغط **Import**.
3. اترك الإعدادات كما هي (Framework Preset: **Other**، بدون Build Command) واضغط **Deploy**.
4. خلال دقيقة يظهر رابط موقعك مثل `https://programmers-diary-games.vercel.app` 🎉

### ٣) (مهم للمباريات الحقيقية) اربط قاعدة بيانات مجانية
بدون قاعدة بيانات تعمل الألعاب ولوحات الصدارة بذاكرة مؤقتة داخل الخادم (تُفقد عند إعادة التشغيل،
والمطابقة تعمل فقط إذا وقع اللاعبان على نفس النسخة). للتجربة الكاملة:

1. في مشروعك على Vercel: تبويب **Storage ← Create Database ← Upstash Redis** (خطة مجانية).
2. اربطها بالمشروع — سيضيف Vercel متغيرات `KV_REST_API_URL` و`KV_REST_API_TOKEN` تلقائياً
   (أو ضع `UPSTASH_REDIS_REST_URL` و`UPSTASH_REDIS_REST_TOKEN` يدوياً في Settings ← Environment Variables).
3. أعد النشر (**Deployments ← Redeploy**) وستصبح المطابقة ولوحات الصدارة دائمة ومشتركة بين كل اللاعبين.

## اللعب الحقيقي على GitHub Pages — خادم Render مجاني (الحالي)

GitHub Pages يستضيف الصفحات فقط، فالمطابقة الحقيقية تعمل على خدمة Render
مجانية واحدة (`server.js` + `api/actions.js`، بذاكرة داخلية وقفل يمنع سباق
إنشاء غرفتين)، و`config.js` يوجّه الموقع إليها:
`https://programmers-diary-games-api.onrender.com` — مع CORS مضبوط على
`https://omardhaif3.github.io` (متغير `ALLOWED_ORIGINS`).

- النشر: اربط المستودع بخدمة Render Web Service (Node، خطة Free)،
  Build Command فارغ/‏`echo`، وStart Command: ‏`node server.js`
  (أو استخدم `render.yaml` كـBlueprint).
- ملاحظة: الخدمة المجانية تنام بعد خمول؛ أول بحث قد يستغرق حتى دقيقة
  ليستيقظ الخادم، والواجهة تعيد الاتصال تلقائياً وتعرض ذلك بوضوح.
- المطابقة: أول لاعب يبحث يقابل أول لاعب منتظر فوراً مهما كانت مدينتهما
  (حتى نفس المدينة)، وغرف الانتظار التي توقف صاحبها عن الاستطلاع تنتهي
  تلقائياً، وإعادة البحث تدمج أي غرف عالقة بدل أن يبقى لاعبان لا يرى
  أحدهما الآخر.

## بديل: خادم Cloudflare Worker مجاني

GitHub Pages يستضيف الصفحات فقط، فالمطابقة الحقيقية وتحدي الصديق ولوحات
الصدارة تحتاج خادماً. الحل المجاني الجاهز في مجلد `worker/`:
Cloudflare Worker + Durable Object واحد (ضمن الخطة المجانية، بلا قاعدة
بيانات خارجية)، وCORS مضبوط على `https://omardhaif3.github.io`.

1. انشر الـWorker: `cd worker && npm install && npx wrangler login && npx wrangler deploy`
   (أو من لوحة Cloudflare — التفاصيل في `worker/README.md`).
2. ضع رابط الـWorker في `config.js` بدل رابط Render.
3. ادفع إلى GitHub — وسيعمل اللعب الحقيقي على الموقع المنشور.

## ملاحظات

- لا حاجة لكلمة مرور أو مفاتيح داخل الكود؛ كل الأسرار في متغيرات بيئة Vercel.
- رابط التحدي: افتح الموقع مع `?challenge=ABC123` ليدخل صديقك مباشرة إلى غرفتك،
  أو شارك الرمز من داخل اللعبة (واتساب/فيسبوك/نسخ).
- إذا لم يظهر خصم حقيقي خلال ١٥ ثانية يعرض عليك اللعب ضد «خصم تدريبي» أو إكمال الانتظار.
