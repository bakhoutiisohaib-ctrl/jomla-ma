# إعداد نسخة على حاسوب جديد

استنسخ المستودع (تحقق من إعداد خصوصيته في GitHub؛ ظهرت حالته Public عند فحص22 نوفمبر):

```powershell
git clone https://github.com/bakhoutiisohaib-ctrl/jomla-ma.git
cd jomla-ma
git status
```

تحتاج Git وNode/npm وMongoDB للاختبار المحلي. البيئة التي جرى فحص إصدارها عند
التسليم تستخدم Node 25.9.0 وnpm 11.12.1؛ هذا توثيق للإصدار وليس اعتماداً لكل أنظمة
التشغيل. راع متطلبات engines للحزم المقفلة، ولا تعالج فشل التثبيت بترقية عشوائية.

تحديث 20 دجنبر 2026. الحزم المقفلة للخادم كتحتاج Node.js بإصدار
`20.19.0` على الأقل. بعد تحديث حزم الخادم، استعمل تثبيتاً مستقلاً لكل نسخة عمل.
إذا كان `node_modules` وصلة لمشروع آخر، لا تشغّل `npm ci` فوقها.
جرّبنا التثبيت في مجلد منفصل على Windows مع `npm ci --ignore-scripts`
وثنائية MongoDB محلية محددة عبر `MONGOMS_SYSTEM_BINARY`، وتحققنا من حزم
التشغيل بتثبيت نظيف منفصل على Linux باستخدام `npm ci --omit=dev --ignore-scripts`.
اختبارات المعاينة تحتاج حزم التطوير. ما تفعّل حتى مزوّد خارجي بهاد الخطوات.

## تثبيت الاعتماديات

```powershell
cd backend
npm ci
cd ../frontend
npm ci
cd ..
```

`package-lock.json` في المجلدين هو المرجع. لا تحتاج نقل node_modules أو الكاش.
لا تشغل تثبيتاً أو بناءً ثقيلاً على قرص ممتلئ. الأوامر هنا لم تُعد تجربتها على حاسوب
جديد أثناء دفعة التوثيق؛ تحقق من نجاح كل خطوة ولا تتجاوز الأخطاء.

## معاينة مصطنعة معزولة

بعد بناء الواجهة:

```powershell
cd frontend
npm run build
cd ../backend
node scripts/preview-isolated.js
```

السكربت ينشئ Mongo مؤقتة وبيانات وصوراً مصطنعة، ويخدم الواجهة على
`http://127.0.0.1:5055`. لا يقرأ إعداد قاعدة التطبيق الأصلية. يحتاج تنزيل MongoDB
أو وجود ثنائيتها في الكاش. حسابات الاختبار وكلمة مرورها محددة صراحة في السكربت؛
لا تستخدمها في بيئة عامة. إيقاف المعاينة ينهي القاعدة المؤقتة ويحذف صورها المؤقتة.

المعاينة المعزولة تستعمل `wiredTiger` صراحة. لا تغيّر قاعدة قائمة ولا تستعمل بيانات حقيقية.

### معاينة مكتب البائع الاختيارية

من جذر المستودع وفي نافذة PowerShell جديدة، بعد تثبيت الاعتماديات، يمكن بناء
واجهة مستقلة دون استبدال بناء المعاينة العادية. خصّص مجلد البناء التالي للمخرجات فقط؛
أمر البناء يستبدل محتوياته. لا تضع فيه صوراً أو أدلة شخصية.

```powershell
cd frontend
$env:BUILD_PATH = '../.local/seller-flow-build'
npm run build
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
cd ../backend
$env:JOMLA_PREVIEW_PORT = '5057'
node scripts/preview-isolated.js
```

افتح `http://127.0.0.1:5057/supplier` بحساب مورد تجريبي مالك من السكربت.
جُرّبت هذه المعاينة على حاسوب التطوير، وليس على تثبيت جديد. بيانات المعاملات
والطلبات المستخدمة في المراجعة لا تأتي جاهزة بعد إعادة التشغيل. الحجز والإرجاع
داخل سجل مؤقت لا يغيّر المخزون الفعلي، ولا يُحوَّل مال أو يُرسل شيء للناقل.
استخدم نافذة جديدة للعودة إلى إعداد المعاينة الافتراضي.

### معاينة صور المنتج على المنفذ 5058

استعمل خطوات معاينة مكتب البائع أعلاه مع ضبط `BUILD_PATH` على
`../.local/seller-media-build` قبل البناء وضبط `JOMLA_PREVIEW_PORT` على
`5058` قبل تشغيل الخادم. افتح `http://127.0.0.1:5058/supplier` بحساب المالك
التجريبي. جُرّبت هذه الخطوات على حاسوب التطوير. لم يُختبر تثبيت جديد.

تبدأ المعاينة بمنتج تجريبي له ثلاث صور. يمكنك تجربة مسودة خاصة بلا صور أو
إضافة ثلاث صور تجريبية مختلفة لمعاينة أدوات التعديل وتصدير الفيديو المحلي
في متصفح متوافق. يتطلب النشر من ثلاث إلى عشر صور مع الغلاف. المسودات والصور
مؤقتة وتزول بإيقاف هذه المعاينة. لا يلزم مفتاح خدمة خارجية لأدوات الاستوديو.

### تجربة Google الاختيارية للصور والفيديو

تعمل أدوات الصور المحلية من دون أي مفتاح. اترك إعدادات تجربة Google مغلقة في
الوضع العادي. راجع [سجل تجربة المورد](V49_GROUPED_SUPPLIER_OFFICE_CHECKPOINT.md)
قبل أي اختبار مدفوع. لم تُختبر الخدمة الحقيقية ولا التثبيت على جهاز جديد.

الاختبار المعزول يستعمل خادم تطوير واحداً مع `NODE_ENV=development` وعامل
`JOB_WORKER_MODE=embedded` وقاعدة تجريبية لها الفهرس الفريد لمهام الخلفية.
يتطلب التفعيل المقصود ضبط `JOMLA_GOOGLE_MEDIA_PILOT=true` وتحديد معرّف مالك
تجريبي واحد في `JOMLA_GOOGLE_MEDIA_OWNER` ومفتاح مستقل في
`JOMLA_GOOGLE_MEDIA_API_KEY` على الخادم حصراً. علامة بناء الواجهة الوحيدة هي
`REACT_APP_GOOGLE_MEDIA_PILOT=true`. لا تضع مفاتيح في الواجهة أو المستودع.
معاينة 5058 العادية تبقى مغلقة أمام الربط الخارجي.

أُجريت الاختبارات بمحاكاة Google. لكل مالك في قاعدة التجربة محاولة واحدة للصورة
وأخرى للفيديو، بما فيها المحاولة الفاشلة. استرجاع المهمة بعد انتهاء المعاينة لا
يعيد التوليد. احتفظ بسجلات المهام لمنع تكرار الطلبات. لا تتجاوز هذه التجربة
مرحلة التطوير.

## تطوير Frontend وBackend منفصلين

انسخ `backend/.env.example` إلى `backend/.env` فقط إن لم يوجد الملف. اضبط URI
لقاعدة جديدة مصطنعة (مثلاً `jomla_dev_synthetic`)، وJWT_SECRET عشوائياً جديداً.
لا تنسخ قاعدة أو مفاتيح تشغيل قديمة. أبق مزودي AI والاكتشاف الخارجي معطلين.

شغّل Mongo محلياً فقط، ثم من backend: `npm run preflight` وبعد نجاحه `npm start`.
من نافذة ثانية داخل frontend: `npm start`. الواجهة على localhost:3000 وتمرير API
إلى localhost:5000. تحقق من `/health/ready` على API ومن طلب API فعلي، لا من الصفحة فقط.
قاعدة جديدة ستكون فارغة؛ لا تشغل seed على قاعدة أخرى بالخطأ. خادم Backend الحالي
لا يحدد عنوان loopback عند listen؛ شغّل هذه الطريقة فقط في بيئة تطوير معزولة غير
معرّضة للشبكة، أو راجع ربطه بـloopback قبل الاستخدام على جهاز مشترك.

## التحقق الموجه

أوامر PowerShell من المجلد المناسب:

```powershell
# backend
npm test -- --runTestsByPath tests/accountRecovery.test.js tests/backup.test.js tests/pilot_journey.test.js
# frontend
$env:CI = 'true'
npm test -- --watchAll=false --runInBand --runTestsByPath src/RecoveryPage.test.jsx
npm run build
```

هذه أوامر لإعادة التحقق وليست إعلان نجاح جديد. الاختبارات تنشئ قواعد مؤقتة؛ لا
توجهها إلى قاعدة حقيقية. راجع [النسخ](BACKUPS.md) قبل أي تمرين استرجاع.

لاختبار البريد الخاص فقط، الإعدادات هي `NODE_ENV=test` و
`RECOVERY_MAIL_MODE=private-file` و`RECOVERY_MAIL_DIR` كمسار مطلق خاص خارج الويب
والمستودع، و`RECOVERY_ORIGIN` كأصل localhost أو 127.0.0.1. لا ترفع محتوى البريد
ولا روابط استرجاع الحساب إلى GitHub. لا يوجد إرسال بريد حقيقي حالياً.

## مواصلة العمل من جهازين

قبل العمل: `git status` ثم `git pull --ff-only` إذا كان مجلد العمل نظيفاً. عند وجود
تعديلات أو اختلاف تاريخ توقف وراجعها؛ لا تستخدم reset أو force-push. بعد المرحلة
راجع الفرق والاختبارات والتقرير ثم اتبع [دليل المزامنة](GITHUB_SYNC.md).


## Full backend regression prerequisites (2026-11-27)

Use a clean, isolated worktree, disposable MongoDB, private media and logging directories, and synthetic credentials for the full Windows regression. Create a fresh `results` subdirectory under `R41_OUTPUT` before running the tests. The RFQ suite creates its ignored `reports/phase-r2-evidence` directory if needed. Keep raw results outside Git. The offline checker validates both historical options in [the published example](../ops/pilot/phase3-cost-model.json.example) against their recorded totals. It additionally validates the original private `reports/phase3-cost-model.json` when present. Leave that file ignored. A clean checkout requires no private model or production data. See the [earlier regression setup and limits](v49-full-backend-2026-11-27.md). These checks cannot authorize deployment.

## حفظ سجل مكتب البائع محلياً على المنفذ 5059

استعمل ملفات الواجهة نفسها التي بُنيت لمعاينة 5058. من مجلد `backend` شغّل
`node scripts/preview-isolated.js --office sales` وافتح
[صفحة البائع المحلية](http://127.0.0.1:5059/supplier) بحساب المالك التجريبي.
يحتفظ هذا الوضع بالسجل والصور في مجلد `.jomla-synthetic-office` داخل مجلد
المستخدم. استعمل بيانات وهمية فقط. أوقف المعاينة عبر Ctrl+C وانتظر انتهاء
النسخ قبل إغلاق النافذة. أعد تشغيل الاسم نفسه وسجّل الدخول من جديد للمتابعة.

لأخذ نسخة يدوية بعد الإيقاف شغّل `node scripts/office-local.js backup sales manual`.
لاسترجاعها باسم جديد شغّل `node scripts/office-local.js restore manual restored`.
افتح النسخة عبر `node scripts/preview-isolated.js --office restored` وقارن
الأرصدة والصور بالأصل. اختر اسماً جديداً إذا كان اسم النسخة أو الوجهة مستعملاً.
النسخ على القرص نفسه وغير مشفرة. جُرّبت الأوامر على حاسوب التطوير ببيانات
معزولة. راجع [دليل الحفظ والاختبارات](SELLER_REGISTER_LOCAL.md) للتفاصيل.
