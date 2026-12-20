# TG Scraper Web

Telegram public-channel research dashboard built with HTML/CSS/JavaScript and Vercel Functions (Node.js).

## Deploy
Import this repository into Vercel. Framework preset: Other. Build command: leave empty. Output directory: leave empty. Root directory: `./`.

Optional server-side proxy environment variable:
`TG_PROXY_URL=https://user:password@host:port` or `socks5://user:password@host:port`.

## Scope
The API reads the public Telegram web preview for a public channel, extracts visible posts, view counts and public links/usernames present in the post HTML. It does not access private groups, enumerate channel members, reveal hidden administrator contacts, or bypass Telegram access restrictions. Search history is stored locally in the browser.

Never commit proxy credentials or API secrets to Git.
