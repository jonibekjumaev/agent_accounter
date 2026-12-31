# Telegram hisobchi

Dizel/benzin sotuvchisi uchun Telegram hisobchi bot. Sotuvlarni oddiy matn bilan yozasiz
(`Амак хаво 330 лт 15000 карз`), bot yozib boradi, qoldiq litr, qarz, xarajat va foydani hisoblaydi,
so'rasangiz Excel yuboradi.

- **Hisob-kitob faqat kodda** (`src/calc.ts`). Gemini faqat matndan maydonlarni ajratadi.
- Stack: Vercel (webhook) + Postgres (Neon/Supabase) + bepul Gemini API + exceljs.

## Buyruqlar (oddiy matn)
| Yozasiz | Natija |
|---|---|
| `Янги рейс Хаётбек 2872 лт 15000` | yangi reys (xarid) |
| `Али 100 лт 16000 нахт` / `... карз` | sotuv (naqd / qarz). Bir nechta ochiq reys bo'lsa qaysi reysligini so'raydi |
| `Али 2 млн берди` | qarz to'lovi |
| `ремонт 50000` / `ремонт 50000 карз` | xarajat |
| `qoldiq`, `qarzlar` | hisobot |
| `bekor` | oxirgi yozuvni o'chirish (keyin to'g'risini yozing) |
| `Хаётбек reysni yop` | reysni yopish |
| `excel ber` | .xlsx (har reys uchun varaq, Расхот, Карз, Xulosa) |

Mijoz nomlari kirill/lotin va imlo farqlariga qaramay birlashtiriladi (Бобомурод = бобмурод).
Foyda: sotilganiga foyda = tushum − sotilgan litr × tannarx; qolgan tovar qiymati alohida; sof foyda = u − xarajatlar.

## Erkin suhbat (Gemini chat kabi)
- Hisobga aloqasiz har qanday savol/iltimos (umumiy bilim, tarjima, matn, maslahat, kalkulyator) Gemini orqali erkin javoblanadi; til foydalanuvchiniki (odatda o'zbek lotin).
- Oxirgi 10 ta xabar bazada (`chat_history`) saqlanadi, suhbat davom etadi.
- Hisob savollari (qoldiq, qarz, foyda) baribir **kodda** hisoblanadi; erkin suhbatda Gemini'ga faqat kod hisoblagan faktlar beriladi.
- **Rasm**: qo'lda yozilgan ro'yxat/chek bo'lsa bot yozuvlarni ko'rsatadi va tasdiq (`ha`) so'raydi, tasdiqsiz yozmaydi. Boshqa rasm bo'lsa tasvirlab/savolga javob beradi.
- **Ovozli xabar** (3 daqiqagacha): matnga aylantirilib oddiy xabardek ishlanadi.
- Ruxsat etilgan guruhda bot har bir xabarga (matn, rasm, ovoz) javob beradi. Faqat murojaatga javob berishi uchun `GROUP_REQUIRE_MENTION=true` qo'ying (@bot, bot xabariga reply, `?`, "bot").
- Uzun javoblar 4096 belgi chegarasida bo'lib yuboriladi. Bepul limit tugasa bot "keyinroq urinib ko'ring" deydi.

## Ishga tushirish
1. **Bot**: Telegram'da @BotFather → `/newbot` → token oling.
2. **Gemini**: https://aistudio.google.com/apikey dan bepul kalit oling.
3. **Postgres**: https://neon.tech (yoki Supabase) da bepul baza oching, `DATABASE_URL` (connection string) ni oling. Jadvallar birinchi so'rovda avtomatik yaratiladi.
4. **Vercel**: repo'ni Vercel'ga import qiling va Environment Variables qo'shing:
   - `TELEGRAM_BOT_TOKEN` — BotFather tokeni
   - `GEMINI_API_KEY` — Gemini kaliti
   - `DATABASE_URL` — Postgres manzili
   - `WEBHOOK_SECRET` — ixtiyoriy, istalgan uzun tasodifiy qator
   - `ALLOWED_CHAT_IDS` — ixtiyoriy, ruxsat etilgan guruh ID (masalan `-1001234567890`) yoki user ID'lar (vergul bilan). Bo'sh bo'lsa hamma yoza oladi — albatta to'ldiring.
   - `GEMINI_MODEL` — ixtiyoriy. Bo'sh qoldirilsa bot `models.list` orqali eng yangi flash/flash-lite modelni o'zi tanlaydi (404 bo'lsa keyingisiga o'tadi)
5. Deploy qiling, so'ng webhook'ni ulang (kompyuteringizda, token terminalda qoladi, repo'ga yozilmaydi):
   ```
   TELEGRAM_BOT_TOKEN=... node scripts/set-webhook.mjs https://<loyiha>.vercel.app/api/webhook <WEBHOOK_SECRET>
   ```
   - `GROUP_REQUIRE_MENTION` — ixtiyoriy, `true` bo'lsa guruhda faqat murojaatga javob beradi (standart: hammasiga javob)
   - `BOT_USERNAME` — ixtiyoriy, botning @username'i (`@`siz); guruhda boshqa botga yozilgan `/buyruq@boshqa_bot` ni e'tiborsiz qoldiradi
6. Botga `/start` yozing.

### Guruhda ishlatish
- Botni guruhga qo'shing. BotFather → `/mybots` → bot → Bot Settings → Group Privacy → **Turn off** (aks holda bot oddiy matnlarni ko'rmaydi, faqat `/buyruq`larni).
- Guruhdagi barcha a'zolar bitta umumiy hisobni yuritadi (hisob guruh ID'siga bog'langan).
- `GROUP_REQUIRE_MENTION=true` bo'lsa bot guruhdagi odamlar o'rtasidagi oddiy suhbatga javob bermaydi (jim turadi). Katta guruhda shuni yoqing.
- Guruh ID'ni bilish uchun guruhda `/id` yozing: bot chat ID va sizning user ID'ingizni qaytaradi. `/id` `ALLOWED_CHAT_IDS`dan oldin ishlaydi (ro'yxatda bo'lmasa ham), boshqa hech narsa ko'rsatmaydi.

## Dev
```
npm install
npm test        # hisob-kitob va handler testlari
npm run typecheck
```
