# TG Scraper Web

Веб-панель для анализа публичной веб-ленты Telegram-канала. Стек: HTML/CSS/JavaScript + Vercel Functions (Node.js).

## Деплой в Vercel
1. Импортируйте этот репозиторий в Vercel.
2. Framework Preset: Other.
3. Build Command и Output Directory оставьте пустыми (Vercel отдаёт index.html и запускает api/*.js как Functions).
4. Node.js Runtime: актуальный LTS.
5. При необходимости добавьте TG_PROXY_URL в Project → Settings → Environment Variables. Поддерживаются HTTP(S) и SOCKS4/5. Не храните учётные данные прокси в Git.

## Возможности текущей версии
- Анализ публичного канала по t.me-ссылке или username.
- Чтение доступной публичной веб-ленты и последних публикаций.
- Подсчёт видимых просмотров и среднего охвата.
- Фильтры по минимальным подписчикам, средним просмотрам и дате последней публикации.
- Проверка наличия видимых ссылок на комментарии.
- Исключение указанных публичных каналов.
- Поиск ссылок на другие публичные каналы, размещённых в публикациях.
- CSV-экспорт и локальная история поисков.

## Ограничения
Это анализ одного указанного публичного канала, а не полный каталог TGStat и не эквивалент настольного TGParser. Не выполняется массовый сбор участников/личных контактов, поиск скрытых администраторов, вход в приватные сообщества или отправка тестовых комментариев. Для каталога по тематикам нужен отдельный разрешённый API/источник данных. Прокси только маршрутизирует запросы и не снимает ограничения платформы.

История пока хранится в localStorage конкретного браузера. Для многопользовательского режима потребуется БД и авторизация.

Никогда не коммитьте Telegram-сессии, API secrets, токены ботов или credentials прокси в репозиторий.


## Guala Telegram Mini App (initial integration)

The root `index.html` is now a Telegram Mini App-ready interface. It loads the official Telegram Web App SDK, adapts to Telegram theme colors, provides up to 50 seed inputs, sequential public-feed checks, progress/stop controls, CSV export, and local browser history.

### Bot webhook
A minimal Telegram bot webhook is available at `/api/bot`. Configure these Vercel environment variables:
- `TELEGRAM_BOT_TOKEN` — token from BotFather (secret; never commit it).
- `MINI_APP_URL` — public HTTPS URL of this deployed Mini App.
- `TG_WEBHOOK_SECRET` — optional webhook secret token.

Set the webhook URL in Telegram Bot API to `https://YOUR_DOMAIN/api/bot` and configure the Mini App URL / menu button with BotFather.

### Cloudflare MTProto API
The MTProto API Worker is defined in `cloudflare/worker.js` and configured by `wrangler.jsonc`. It provides `/health`, Telegram account authorization routes under `/api/auth/*`, and `/api/scrape`. The Worker uses a Durable Object for encrypted session storage.

Configure these Cloudflare Worker variables/secrets in the dashboard (never commit their values): `TG_API_ID`, `TG_API_HASH`, `TELEGRAM_BOT_TOKEN`, `ADMIN_TG_ID`, and `SESSION_ENCRYPTION_KEY` (base64-encoded 32-byte key). After adding or changing Worker variables/secrets, deploy a new Worker version so the new configuration is active.

The Mini App must be opened from the Telegram bot so Telegram Web App `initData` is available. The Worker validates that data and restricts account access to the configured `ADMIN_TG_ID`. The analyzer works only with public information available to the connected account; it does not enumerate channel members or bypass Telegram privacy restrictions.
