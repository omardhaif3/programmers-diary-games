# خادم «مدينتك أذكى؟» المجاني — Cloudflare Worker

هذا المجلد فيه خادم المباريات الحقيقية ولوحات الصدارة، ليعمل موقع
GitHub Pages الثابت (https://omardhaif3.github.io/programmers-diary-games/)
باللعب الحقيقي: مطابقة لاعب حقيقي، تحدي صديق برمز، لوحة صدارة المدن
(اليوم/كل الوقت)، لوحة لون اليوم، وعدّادات الإجابة النادرة.

- **مجاني بالكامل**: خطة Cloudflare Workers المجانية (١٠٠ ألف طلب/يوم)
  تشمل Durable Objects بنسخة SQLite.
- **بدون قاعدة بيانات خارجية**: كائن Durable Object واحد (`GamesBackend`)
  يحفظ كل الحالة ويسلسل الطلبات، فالمطابقة ذرّية ولا يتصادم لاعبان على
  نفس الخصم.
- **CORS** مضبوط على `https://omardhaif3.github.io` (غيّره في
  `wrangler.toml` → `ALLOWED_ORIGINS` إذا انتقل الموقع).

## النشر — الطريقة الأولى: Wrangler (الأضمن، دقيقتان)

1. أنشئ حساباً مجانياً على https://dash.cloudflare.com/sign-up
2. من مجلد المشروع:

```bash
cd worker
npm install
npx wrangler login     # يفتح المتصفح لتسجيل الدخول مرة واحدة
npx wrangler deploy
```

3. سيطبع Wrangler رابط الخادم، مثل:
   `https://madinatak-azka-api.<اسم-حسابك>.workers.dev`
4. افتح الرابط مع `/health` للتأكد:
   `https://madinatak-azka-api.<اسم-حسابك>.workers.dev/health`
   يجب أن يرد `{"ok":true,...}`.

## النشر — الطريقة الثانية: من لوحة Cloudflare (بدون أوامر)

1. ادخل https://dash.cloudflare.com ← **Workers & Pages** ← **Create** ←
   **Hello World** ← سمّه `madinatak-azka-api` ← **Deploy**.
2. افتح الـWorker ← **Edit code**، امسح المحتوى والصق محتوى
   `worker/src/index.js` كاملاً ← **Deploy**.
3. اربط التخزين: الـWorker ← **Settings** ← **Bindings** ← **Add** ←
   **Durable Object**: اسم المتغير `GAMES` واسم الكلاس `GamesBackend`
   ← **Deploy** من جديد إن طلب.
4. (اختياري) **Settings** ← **Variables** ← أضف `ALLOWED_ORIGINS` =
   `https://omardhaif3.github.io` (هذا هو الافتراضي في الكود أصلاً).

> إذا رفضت اللوحة إنشاء Durable Object من المحرر، استخدم الطريقة الأولى
> (Wrangler) فهي تنشئ الربط والترحيل تلقائياً من `wrangler.toml`.

## ربط الموقع بالخادم (خطوة واحدة)

في جذر المستودع ملف `config.js` يُحمَّل قبل اللعبة. ضع رابط الـWorker فيه:

```js
window.__GAMES_API_BASE__ = "https://madinatak-azka-api.<اسم-حسابك>.workers.dev";
```

ثم ادفع التغيير إلى GitHub (`git add config.js && git commit && git push`)،
وبعد دقيقة يعمل على GitHub Pages: اللعب ضد لاعب حقيقي، تحدي الصديق،
ولوحات الصدارة. بدون هذا الرابط تبقى الألعاب تعمل والخصم تدريبياً فقط.

للتجربة السريعة من متصفحك دون دفع: افتح الموقع ونفّذ في وحدة التحكم
`localStorage.setItem("games-api-base","https://...workers.dev")` ثم حدّث
الصفحة (واحذفه بـ`localStorage.removeItem("games-api-base")`).

## أسئلة الذكاء الاصطناعي (اختياري)

أسئلة «أذكى مدينة» تتولد جديدة كل مباراة إذا أضفت سراً واحداً:
`npx wrangler secret put GEMINI_API_KEY` (مفتاح مجاني من
https://aistudio.google.com/apikey) أو `OPENAI_API_KEY`. بدون مفتاح
يعمل بنك احتياطي كبير (٢٠٠ سؤال) يدور بلا تكرار على اللاعب.

## ملاحظات

- بروتوكول الـAPI نفسه المستخدم في كل النسخ:
  `POST /actions` بجسم `{ "action": "...", "args": { ... } }`
  والرد `{ "data": ... }`.
- النقاط تُتحقق وتُسقَّف في الخادم، ولا يقرأ المباراة إلا لاعباها.
- الحالة تُنظَّف تلقائياً (مباريات منتهية، لوحات يومية قديمة) حتى تبقى
  صغيرة داخل حدود الخطة المجانية.
- بديل Vercel السابق (`api/actions.js`) ما زال يعمل إذا انتقل الموقع
  إلى Vercel لاحقاً؛ عندها اترك `config.js` فارغاً.
