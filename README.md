# Raha AI Bridge · رها

[راهنمای فارسی](docs/FA.md) · [Setup](docs/EN.md) · [Changes](CHANGELOG.md) · [Muse](docs/worker-prompt.md)

نسخهٔ ۱.۰.۰ یک دستیار شخصی تلگرام با پنل فارسی روی رایانهٔ خودت است. برنامه یک دریافت‌کنندهٔ تلگرام دارد. برای شروع، فقط یک سرویس را انتخاب کن. اتصال ChatGPT با مجوز استفاده از سهمیهٔ حساب در اولویت است.

## شروع سریع

۱. در ویندوز، بستهٔ مستقل را از حالت فشرده خارج کن و Raha.exe را اجرا کن. برای اجرای سورس روی ویندوز، مک یا لینوکس ابتدا [Node.js 24 LTS یا جدیدتر](https://nodejs.org/en/download) را نصب کن، سپس Start-Windows.cmd یا دستور زیر را اجرا کن. برای اجرای سورس نصب بستهٔ npm لازم نیست.

    node app.mjs

۲. در پنل محلی، ChatGPT و سپس Continue with ChatGPT را انتخاب کن. در صفحهٔ رسمی OpenAI وارد حساب شو و اجازهٔ مصرف اشتراک را بررسی کن. بعد از بازگشت «دریافت مدل‌ها» و «فعال‌کردن مدل» را بزن.

۳. در [BotFather](https://t.me/BotFather) با /newbot یک ربات مجزا بساز. توکن ربات را فقط در پنل خصوصی وارد کن. لینک یک‌بارمصرف را با حساب تلگرام خودت باز کن و Start را بزن. پنجرهٔ برنامه را باز نگه دار.

۴. ابتدا /ping و سپس یک سؤال واقعی بفرست. /ping فقط دریافت و ارسال تلگرام را می‌سنجد. پاسخ به سؤال واقعی نشانهٔ اتصال به مدل است.

**هزینه** · مسیر ChatGPT از OAuth و Responses API استفاده می‌کند. نیازی به API Key جداگانهٔ OpenAI ندارد. استفاده به مجوز حساب، فضای کار و سهمیه وابسته است. [سطح مصرف و اعتبار](https://chatgpt.com/settings/usage) را بررسی کن. گفتگوها، حافظه، ابزارها و فایل‌های حساب ChatGPT خودکار منتقل نمی‌شوند. رها سرویس پولی جایگزین را خودکار انتخاب نمی‌کند.

| سرویس | آنچه لازم است |
| --- | --- |
| ChatGPT | مجوز مصرف اشتراک در هنگام ورود |
| Grok، Gemini، Claude و OpenRouter | کلید همان ارائه‌دهنده و در صورت لزوم اعتبار |
| OpenAI-compatible | آدرس پایهٔ HTTPS و در صورت نیاز کلید |
| Ollama و LM Studio | سرور محلی با مدل فعال |
| Muse | عامل، زمان‌بند و فضای مشترک خصوصی |
| ربات تلگرام دیگر | فعال‌بودن ارتباط بین دو ربات در هر دو طرف و پشتیبانی از Reply |

## English

Raha is an independent, locally run Telegram assistant. Start with Node.js 24+ and run **node app.mjs**. No runtime npm packages are required. The dashboard is in Persian. Follow [English setup](docs/EN.md) for sign-in, local models, optional voice, the Windows tray, Linux services, Docker, encrypted backup and testing. Only the paired owner can use the personal ChatGPT plan. ChatGPT plan authorization is subject to account eligibility and usage controls.

## Sources

- [OpenAI registration and sign-in](https://developers.openai.com/siwc/token-sharing-open-source/sign-in)
- [OpenAI models and inference](https://developers.openai.com/siwc/token-sharing-open-source/models-and-inference)
- [OpenAI preview limits](https://developers.openai.com/siwc/token-sharing-open-source/preview-limitations)
- [Telegram Bot API](https://core.telegram.org/bots/api) and [bot-to-bot rules](https://core.telegram.org/bots/features#bot-to-bot-communication)
- [Grok API](https://docs.grok.com/developers/quickstart)
- [Vazirmatn](https://github.com/rastikerdar/vazirmatn) · Arabic variable subset from Fontsource 6.0.1 under [OFL](ui/OFL.txt)

MIT. This release builds on the existing Raha Telegram–Muse bridge and the standalone Raha AI Bridge 0.1.0 prototype. No affiliation with OpenAI, Telegram, xAI or other providers.
