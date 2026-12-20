import { TelegramClient } from "teleproto";
import { StringSession } from "teleproto/sessions";

const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET,POST,OPTIONS",
  "access-control-allow-headers": "content-type,x-telegram-init-data",
};
const json = (data, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", ...cors },
});
const credentials = (env) => {
  const apiId = Number(env.TG_API_ID);
  if (!apiId || !env.TG_API_HASH) throw new Error("Set TG_API_ID and TG_API_HASH in Worker secrets.");
  return { apiId, apiHash: env.TG_API_HASH };
};
async function sign(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}
async function owner(request, env) {
  const raw = request.headers.get("x-telegram-init-data") || "";
  if (!raw) throw new Error("Telegram initData is missing. Close this page and open GUALA using the button inside the Telegram bot.");
  if (!env.TELEGRAM_BOT_TOKEN) throw new Error("Cloudflare Worker is missing TELEGRAM_BOT_TOKEN.");
  if (!env.ADMIN_TG_ID) throw new Error("Cloudflare Worker is missing ADMIN_TG_ID.");
  const p = new URLSearchParams(raw);
  const hash = p.get("hash");
  const user = JSON.parse(p.get("user") || "{}");
  const authDate = Number(p.get("auth_date"));
  if (!hash || String(user.id) !== String(env.ADMIN_TG_ID) || !authDate || Date.now()/1000-authDate > 86400) throw new Error("Only the configured GUALA owner can use this API.");
  p.delete("hash");
  const check = [...p.entries()].sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => k+"="+v).join("\n");
  const secret = await sign(new TextEncoder().encode("WebAppData"), new TextEncoder().encode(env.TELEGRAM_BOT_TOKEN));
  const digest = await sign(secret, new TextEncoder().encode(check));
  const actual = [...digest].map(x => x.toString(16).padStart(2,"0")).join("");
  if (actual !== hash) throw new Error("Invalid Telegram Mini App signature.");
  return String(user.id);
}
async function storage(env, id, action, data = {}) {
  const stub = env.SESSIONS.get(env.SESSIONS.idFromName(id));
  const r = await stub.fetch("https://session/" + action, { method: "POST", body: JSON.stringify(data) });
  if (!r.ok) throw new Error("Session storage error.");
  return r.json();
}
async function clientFor(env, session = "") {
  return new TelegramClient(new StringSession(session), credentials(env).apiId, credentials(env).apiHash, {
    connectionRetries: 2, requestRetries: 2, floodSleepThreshold: 10, autoReconnect: false,
  });
}
function channelName(input) {
  const s = String(input || "").trim();
  const m = s.match(/(?:https?:\/\/)?(?:www\.)?(?:t\.me|telegram\.me)\/(?:s\/)?([A-Za-z0-9_]{5,})/i) || s.match(/^@?([A-Za-z0-9_]{5,})$/);
  if (!m) throw new Error("Invalid public Telegram channel username or link.");
  return m[1];
}
function channelLinks(text) {
  const found = new Set();
  for (const m of String(text || "").matchAll(/(?:https?:\/\/)?(?:www\.)?t\.me\/([A-Za-z0-9_]{5,})/gi)) {
    if (!["share","addstickers","joinchat","c"].includes(m[1].toLowerCase())) found.add(m[1]);
  }
  return [...found];
}
export class GualaSessionStore {
  constructor(ctx, env) { this.ctx = ctx; this.env = env; }
  async seal(value) {
    const raw = this.env.SESSION_ENCRYPTION_KEY || "";
    if (!raw) throw new Error("Set SESSION_ENCRYPTION_KEY secret before connecting Telegram.");
    const keyBytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
    if (keyBytes.length !== 32) throw new Error("SESSION_ENCRYPTION_KEY must be base64 for exactly 32 random bytes.");
    const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const data = new TextEncoder().encode(JSON.stringify(value));
    const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data);
    const bytes = new Uint8Array(iv.length + encrypted.byteLength);
    bytes.set(iv); bytes.set(new Uint8Array(encrypted), iv.length);
    return btoa(String.fromCharCode(...bytes));
  }
  async open(value) {
    if (!value) return null;
    const raw = this.env.SESSION_ENCRYPTION_KEY || "";
    if (!raw) throw new Error("SESSION_ENCRYPTION_KEY secret is missing.");
    const keyBytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
    if (keyBytes.length !== 32) throw new Error("SESSION_ENCRYPTION_KEY must be base64 for exactly 32 random bytes.");
    const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
    const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: bytes.slice(0,12) }, key, bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(plain));
  }
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405 });
    const body = await request.json().catch(() => ({}));
    if (path === "/get") return Response.json({
      session: await this.open(await this.ctx.storage.get("session")) || "",
      pending: await this.open(await this.ctx.storage.get("pending")),
    });
    if (path === "/save") {
      await this.ctx.storage.put("session", await this.seal(body.session || ""));
      await this.ctx.storage.delete("pending");
      return Response.json({ ok: true });
    }
    if (path === "/pending") {
      await this.ctx.storage.put("pending", await this.seal(body.pending));
      return Response.json({ ok: true });
    }
    if (path === "/clear") {
      await this.ctx.storage.deleteAll();
      return Response.json({ ok: true });
    }
    return new Response("Not found", { status: 404 });
  }
}
export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const path = new URL(request.url).pathname;
    if (path === "/health") return json({ ok: true, service: "GUALA MTProto API", version: "0.1.1", config: { adminId: Boolean(env.ADMIN_TG_ID), botToken: Boolean(env.TELEGRAM_BOT_TOKEN), apiId: Boolean(env.TG_API_ID), apiHash: Boolean(env.TG_API_HASH), sessionKey: Boolean(env.SESSION_ENCRYPTION_KEY), sessions: Boolean(env.SESSIONS) } });
    try {
      const id = await owner(request, env);
      if (path === "/api/auth/send-code" && request.method === "POST") {
        const { phone } = await request.json();
        if (!/^\+[1-9]\d{7,14}$/.test(String(phone || ""))) return json({ error: "Enter phone in international format, e.g. +374..." }, 400);
        const client = await clientFor(env);
        try {
          await client.connect();
          const sent = await client.sendCode(credentials(env), phone);
          await storage(env, id, "pending", { pending: { phone, phoneCodeHash: sent.phoneCodeHash, session: client.session.save() } });
          return json({ ok: true, codeType: sent.type || "telegram" });
        } finally { await client.disconnect(); }
      }
      if ((path === "/api/auth/verify-code" || path === "/api/auth/password") && request.method === "POST") {
        const body = await request.json();
        const saved = await storage(env, id, "get");
        if (!saved.pending?.phone || !saved.pending?.phoneCodeHash) return json({ error: "Request a login code first." }, 400);
        const client = await clientFor(env, saved.pending.session || "");
        try {
          await client.connect();
          if (path.endsWith("verify-code")) {
            try {
              await client.signInUser(credentials(env), {
                phoneNumber: saved.pending.phone,
                phoneCode: async () => String(body.code || ""),
                onError: async () => false,
              });
            } catch (e) {
              if (/SESSION_PASSWORD_NEEDED|password/i.test(String(e?.errorMessage || e?.message))) return json({ ok: false, needPassword: true }, 409);
              throw e;
            }
          } else {
            await client.signInWithPassword(credentials(env), {
              password: async () => String(body.password || ""),
              onError: async () => false,
            });
          }
          if (!(await client.isUserAuthorized())) throw new Error("Telegram did not confirm authorization.");
          await storage(env, id, "save", { session: client.session.save() });
          return json({ ok: true, connected: true });
        } finally { await client.disconnect(); }
      }
      if (path === "/api/auth/status") {
        const saved = await storage(env, id, "get");
        if (!saved.session) return json({ connected: false });
        const client = await clientFor(env, saved.session);
        try {
          await client.connect();
          const connected = await client.isUserAuthorized();
          const me = connected ? await client.getMe() : null;
          return json({ connected, account: me ? { id: String(me.id), username: me.username || null, firstName: me.firstName || null } : null });
        } finally { await client.disconnect(); }
      }
      if (path === "/api/auth/logout" && request.method === "POST") {
        await storage(env, id, "clear");
        return json({ ok: true });
      }
      if (path === "/api/scrape" && request.method === "POST") {
        const body = await request.json();
        const seeds = [...new Set((Array.isArray(body.channels) ? body.channels : [body.channel]).filter(Boolean).map(channelName))].slice(0, 50);
        if (!seeds.length) return json({ error: "Add public channels first." }, 400);
        const saved = await storage(env, id, "get");
        if (!saved.session) return json({ error: "Connect your Telegram account first." }, 401);
        const client = await clientFor(env, saved.session);
        const results = [];
        try {
          await client.connect();
          if (!(await client.isUserAuthorized())) return json({ error: "Telegram session expired. Reconnect the account." }, 401);
          for (const seed of seeds) {
            const entity = await client.getEntity(seed);
            const messages = await client.getMessages(entity, { limit: Math.min(100, Math.max(1, Number(body.maxPosts) || 30)) });
            const found = new Map();
            const commenters = new Map();
            for (const message of messages) {
              for (const name of channelLinks(message.message || "")) {
                if (name.toLowerCase() !== seed.toLowerCase()) found.set(name.toLowerCase(), { username: name, url: "https://t.me/" + name, source: "post:" + message.id });
              }
              if (message.replies?.replies > 0) {
                try {
                  const replies = await client.api.messages.getReplies({
                    peer: entity, msgId: message.id, offsetId: 0, offsetDate: 0,
                    addOffset: 0, limit: 50, maxId: 0, minId: 0, hash: 0,
                  });
                  for (const reply of replies.messages || []) {
                    for (const name of channelLinks(reply.message || "")) {
                      if (name.toLowerCase() !== seed.toLowerCase()) found.set(name.toLowerCase(), { username: name, url: "https://t.me/" + name, source: "comment:" + reply.id });
                    }
                    if (reply.fromId) {
                      try {
                        const user = await client.getEntity(reply.fromId);
                        if (user?.username) {
                          let about = "";
                          try { about = (await client.getFullUser(user)).about || ""; } catch {}
                          for (const name of channelLinks(about)) found.set(name.toLowerCase(), { username: name, url: "https://t.me/" + name, source: "bio:@" + user.username, owner: user.username });
                          commenters.set(String(user.id), { username: user.username, firstName: user.firstName || "", bioLinks: channelLinks(about) });
                        }
                      } catch {}
                    }
                  }
                } catch {}
              }
            }
            results.push({
              seed, title: entity.title || entity.username || seed,
              subscribers: entity.participantsCount ?? null, postsScanned: messages.length,
              discovered: [...found.values()], commenters: [...commenters.values()],
            });
          }
          await storage(env, id, "save", { session: client.session.save() });
          return json({ ok: true, results, discovered: [...new Map(results.flatMap(x => x.discovered).map(x => [x.username.toLowerCase(), x])).values()] });
        } finally { await client.disconnect(); }
      }
      return json({ error: "Route not found." }, 404);
    } catch (error) {
      return json({ error: String(error?.message || error).slice(0, 500) }, 400);
    }
  },
};
