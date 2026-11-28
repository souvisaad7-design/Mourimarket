# النسخ الاحتياطي لقاعدة البيانات

كل يوم أحد تأخذ GitHub نسخة كاملة من قاعدة بيانات الموقع، تشفّرها بكلمة سر تختارها أنت، وتحفظها 90 يوماً.
وكل 3 أيام تزور الموقع حتى لا تتوقف قاعدة البيانات المجانية (Supabase يوقفها بعد 7 أيام بلا نشاط).
كل هذا مجاني.

## التفعيل (مرة واحدة)

### 1. انسخ رابط الاتصال بقاعدة البيانات
1. افتح https://supabase.com/dashboard ← مشروع **maurimarket**.
2. اضغط زر **Connect** في أعلى الصفحة.
3. اختر **Session pooler** (وليس Direct connection ولا Transaction pooler).
4. انسخ الرابط. يبدو هكذا:
   `postgresql://postgres.ifgpposdzpvokmghltug:[YOUR-PASSWORD]@aws-…-eu-west-3.pooler.supabase.com:5432/postgres`
5. ضع كلمة سر قاعدة البيانات مكان `[YOUR-PASSWORD]`.
   إن نسيتها: **Project Settings ← Database ← Reset database password**.
   (تغييرها لا يؤثر على الموقع، فالموقع يستعمل حساباً آخر.)

### 2. أضف سرّين في GitHub
افتح https://github.com/souvisaad7-design/Mourimarket/settings/secrets/actions ← **New repository secret**:

| الاسم | القيمة |
|---|---|
| `BACKUP_DATABASE_URL` | الرابط من الخطوة 1 |
| `BACKUP_PASSPHRASE` | كلمة سر طويلة تختارها (12 حرفاً على الأقل) |

⚠️ **احفظ `BACKUP_PASSPHRASE` في مكان آمن خارج GitHub.** بدونها لا يمكن فتح أي نسخة احتياطية، ولا يمكن لأحد استرجاعها لك.

### 3. جرّب الآن
**Actions ← Weekly database backup ← Run workflow**. بعد دقيقة أو دقيقتين تظهر علامة ✅ وملف النسخة في أسفل الصفحة (Artifacts).

## الاسترجاع (عند الحاجة فقط)

1. نزّل الملف `souk-backup-YYYY-MM-DD.dump.gpg` من صفحة التشغيل في Actions (ستجده داخل ملف zip).
2. فك التشفير:
   ```bash
   gpg --decrypt souk-backup-YYYY-MM-DD.dump.gpg > backup.dump
   ```
3. أعد البيانات إلى قاعدة بيانات (الأفضل قاعدة جديدة فارغة أولاً للتأكد):
   ```bash
   pg_restore --no-owner --no-privileges --clean --if-exists -d "postgresql://…" backup.dump
   ```
   تحتاج أدوات PostgreSQL الإصدار 17.
   رسالة `schema "public" already exists` عادية ولا تؤثر على الاسترجاع.

إن احتجت الاسترجاع يوماً، اطلبه من المطوّر ومعك الملف وكلمة السر.

## ما الذي تحتويه النسخة؟
كل جداول الموقع: الحسابات، الإعلانات وصورها، الرسائل، الطلبات، الإعدادات والنصوص.
لا تحتوي فيديوهات الإعلانات، فهي محفوظة منفصلة في Vercel Blob.
