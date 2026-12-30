# Raha AI Bridge · رها

[راهنمای فارسی](docs/FA.md) · [Setup](docs/EN.md) · [Changes](CHANGELOG.md) · [Muse](docs/worker-prompt.md)

نسخهٔ ۱.۲.۰ یک دستیار شخصی تلگرام با پنل فارسی روی رایانهٔ خودت است. برنامه یک دریافت‌کنندهٔ تلگرام دارد. برای شروع، فقط یک سرویس را انتخاب کن. برای استفاده از اشتراک ChatGPT یا Grok مسیر شخصی را انتخاب کن. رها با رد مجوز یا پایان سهمیه به‌طور خودکار سراغ کلید پولی نمی‌رود.

[ویندوز ۶۴ بیتی](https://codeload.github.com/Hosseinronaghi/Raha-Ai-Bridge/zip/01796ccfb29c463040fdf4f6266f324d377404f8) · [اندروید ۹ به بالا](https://raw.githubusercontent.com/Hosseinronaghi/Raha-Ai-Bridge/7275b82da7fcd09cccd556df80383c882087a649/distribution/Raha-AI-Bridge-1.2.0-Android.apk) · [سورس کامل](https://codeload.github.com/Hosseinronaghi/Raha-Ai-Bridge/zip/7275b82da7fcd09cccd556df80383c882087a649) · [راهنمای گوشی](android/README.md)

برای دریافت مستقیم ویندوز، کل ZIP را در یک مسیر کوتاه مثل `C:\Raha` استخراج کن. `Extract.cmd` را اجرا کن تا بستهٔ کامل را به‌صورت آفلاین بسازد، هش آن را بررسی و محتویات را استخراج کند. سپس `Raha.exe` را در پوشهٔ بازشده اجرا کن. نسخهٔ ویندوز امضای Authenticode ندارد. نتیجهٔ اجرای آزمون‌های محیط مقصد در [Actions](https://github.com/Hosseinronaghi/Raha-Ai-Bridge/actions) ثبت می‌شود. در بستهٔ یک‌تکهٔ صفحهٔ انتشار، مرحلهٔ Extract.cmd لازم نیست.

## شروع سریع

۱. در ویندوز، بستهٔ مستقل را از حالت فشرده خارج کن و Raha.exe را اجرا کن. برای اجرای سورس روی ویندوز، مک یا لینوکس ابتدا [Node.js 24 LTS یا جدیدتر](https://nodejs.org/en/download) را نصب کن، سپس Start-Windows.cmd یا دستور زیر را اجرا کن. برای اجرای دستی سورس، در پوشهٔ پروژه این دو فرمان را اجرا کن.

    npm ci --ignore-scripts
    node app.mjs

۲. در پنل محلی، ChatGPT و سپس Continue with ChatGPT را انتخاب کن. در صفحهٔ رسمی OpenAI وارد حساب شو و اجازهٔ مصرف اشتراک را بررسی کن. برای **Grok**، [ابزار رسمی Grok Build](https://docs.grok.com/build/overview) را نصب کن. در رها گزینهٔ Grok Build و سپس «ورود به Grok Build» را بزن. در [داشبورد گراک](https://grok.com/dashboard) هزینهٔ اضافی و شارژ خودکار را بررسی کن. در هر دو روش «دریافت مدل‌ها»، «آزمایش پاسخ» و سپس «فعال‌کردن مدل» را بزن. آزمون یک درخواست کوتاه به همان سرویس می‌فرستد و از سهمیه استفاده می‌کند.

۳. در [BotFather](https://t.me/BotFather) با /newbot یک ربات مجزا بساز. توکن ربات را فقط در پنل خصوصی وارد کن. لینک یک‌بارمصرف را با حساب تلگرام خودت باز کن و Start را بزن. پنجرهٔ برنامه را باز نگه دار.

۴. ابتدا /ping و سپس یک سؤال واقعی بفرست. /ping فقط دریافت و ارسال تلگرام را می‌سنجد. پاسخ به سؤال واقعی نشانهٔ اتصال به مدل است.

**هزینه** · مسیر ChatGPT از OAuth و Responses API استفاده می‌کند. نیازی به API Key جداگانهٔ OpenAI ندارد. استفاده به مجوز حساب، فضای کار و سهمیه وابسته است. [سطح مصرف و اعتبار](https://chatgpt.com/settings/usage) را بررسی کن. گفتگوها، حافظه، ابزارها و فایل‌های حساب ChatGPT خودکار منتقل نمی‌شوند. رها سرویس پولی جایگزین را خودکار انتخاب نمی‌کند.

| سرویس | آنچه لازم است |
| --- | --- |
| ChatGPT | مجوز مصرف اشتراک در هنگام ورود |
| Grok Build | ابزار رسمی دسکتاپ و ورود به حساب واجد شرایط، بدون هرمس یا کلید xAI |
| روش اختیاری Grok | Hermes CLI محلی، ورود xai-oauth و مجوز حساب برای مدل متنی |
| Grok با کلید، Gemini، Claude و OpenRouter | کلید همان ارائه‌دهنده و در صورت لزوم اعتبار |
| OpenAI-compatible | آدرس پایهٔ HTTPS و در صورت نیاز کلید |
| Ollama و LM Studio | سرور محلی با مدل فعال |
| Muse | عامل، زمان‌بند و فضای مشترک خصوصی |
| ربات تلگرام دیگر | فعال‌بودن ارتباط بین دو ربات در هر دو طرف و پشتیبانی از Reply |

## ارتقا و استفاده

پیش از ارتقا، برنامه را ببند و از پوشهٔ دادهٔ شخصی نسخهٔ پشتیبان بگیر. بستهٔ جدید را کامل در پوشه‌ای جدا استخراج کن. برای شروع از /menu در گفتگوی خصوصی ربات استفاده کن. [راهنمای فارسی](docs/FA.md) شامل جداکردن حساب‌ها، نصب صدا و بازیابی نسخهٔ قبلی است.

## English

Raha is an independent, locally run Telegram assistant. Extract the complete Windows kit and start Raha.exe, or use Node.js 24+ with **npm ci --ignore-scripts** and **node app.mjs**. Choose Grok Build for sign-in with the official desktop CLI. Hermes remains optional. The dashboard is in Persian. Follow [English setup](docs/EN.md) for sign-in, local models, optional voice, the Windows tray, Linux services, Docker, encrypted backup and testing. Only the paired owner can use the personal ChatGPT plan. ChatGPT plan authorization is subject to account eligibility and usage controls.

## Sources

- [OpenAI registration and sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)
- [OpenAI models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
- [OpenAI preview limits](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
- [Telegram Bot API](https://core.telegram.org/bots/api) and [bot-to-bot rules](https://core.telegram.org/bots/features#bot-to-bot-communication)
- [Hermes subscription sign-in](https://hermesagent.com/docs/guides/xai-grok-oauth)
- [Grok API](https://docs.grok.com/developers/quickstart)
- [Vazirmatn](https://github.com/rastikerdar/vazirmatn) · Arabic variable subset from Fontsource 6.0.1 under [OFL](ui/OFL.txt)

MIT. This release builds on the existing Raha Telegram–Muse bridge and the standalone Raha AI Bridge 0.1.0 prototype. No affiliation with OpenAI, Telegram, xAI or other providers.
