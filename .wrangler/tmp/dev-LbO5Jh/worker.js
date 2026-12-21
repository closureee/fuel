var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// lib/adapter.js
var ENV = {};
function bind(env) {
  ENV = env || {};
  const vars = {};
  for (const k of Object.keys(ENV)) if (typeof ENV[k] === "string") vars[k] = ENV[k];
  globalThis.process = { env: vars };
}
__name(bind, "bind");
function getStore(name) {
  const kv = ENV.FUEL;
  if (!kv) throw new Error("Storage is not connected. In Cloudflare, add a KV binding named FUEL to this project, then redeploy.");
  const key = /* @__PURE__ */ __name((k) => name + ":" + k, "key");
  return {
    async get(k, opts) {
      return kv.get(key(k), opts && opts.type === "json" ? "json" : "text");
    },
    async setJSON(k, v, opts) {
      await kv.put(key(k), JSON.stringify(v), opts && opts.ttl ? { expirationTtl: opts.ttl } : void 0);
    }
  };
}
__name(getStore, "getStore");

// lib/auth.js
function pinConfigured() {
  return (globalThis.process && process.env.APP_PIN || "").trim().length > 0;
}
__name(pinConfigured, "pinConfigured");
function authed(req) {
  const pin = (globalThis.process && process.env.APP_PIN || "").trim();
  const url = new URL(req.url);
  const given = (req.headers.get("x-pin") || url.searchParams.get("pin") || "").trim();
  if (!pin || given.length !== pin.length) return false;
  let diff = 0;
  for (let i = 0; i < pin.length; i++) diff |= pin.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
__name(authed, "authed");
var json = /* @__PURE__ */ __name((obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } }), "json");
var NOPIN = "APP_PIN is not set. In Cloudflare, add APP_PIN under Settings, Variables and Secrets, then redeploy.";

// lib/data.mjs
var data_default = /* @__PURE__ */ __name(async (req) => {
  if (!pinConfigured()) return json({ error: NOPIN }, 500);
  if (!authed(req)) return json({}, 401);
  try {
    const store = getStore("fuel");
    if (req.method === "GET") {
      const main = await store.get("main", { type: "json" }) || { data: null, updated: 0 };
      const steps = await store.get("steps", { type: "json" }) || {};
      return json({ data: main.data, updated: main.updated, steps });
    }
    const { data, updated } = await req.json();
    if (!data || typeof data !== "object") return json({ error: "Bad data" }, 400);
    await store.setJSON("main", { data, updated });
    return json({ ok: true });
  } catch (e) {
    return json({ error: String(e && e.message || e) }, 500);
  }
}, "default");

// lib/ai.mjs
var TEXT_MODELS = /* @__PURE__ */ __name(() => [process.env.GROQ_MODEL, "openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"].filter(Boolean), "TEXT_MODELS");
var VISION_MODELS = /* @__PURE__ */ __name(() => [process.env.GROQ_VISION_MODEL, "qwen/qwen3.6-27b", "meta-models/muse-spark-open", "meta-llama/llama-4-scout-17b-16e-instruct", "meta-llama/llama-4-maverick-17b-128e-instruct"].filter(Boolean), "VISION_MODELS");
var modelProblem = /* @__PURE__ */ __name((st, msg) => (st === 400 || st === 404) && /model|decommission|not found|does not exist|not support|image/i.test(msg), "modelProblem");
function parse(t) {
  t = String(t || "").replace(/<think>[\s\S]*?<\/think>/g, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("AI gave an unreadable answer. Try again.");
  return JSON.parse(t.slice(a, b + 1));
}
__name(parse, "parse");
var gemCache = null;
async function geminiModels(key) {
  const env = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : [];
  const fallback = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash"];
  if (!gemCache) {
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(2500) });
      const j = await r.json();
      const ver = /* @__PURE__ */ __name((n) => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0), "ver");
      gemCache = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => m.name.replace(/^models\//, "")).filter((n) => /^gemini-[\d.]+-flash(-lite)?$/.test(n)).sort((a, b) => ver(b) - ver(a) || (a.includes("lite") ? -1 : 1));
    } catch (e) {
      gemCache = [];
    }
  }
  return [.../* @__PURE__ */ new Set([...env, ...gemCache.slice(0, 4), ...fallback])].slice(0, 6);
}
__name(geminiModels, "geminiModels");
async function gemini(key, prompt, images, started, attempt, prefer) {
  let list = await geminiModels(key);
  if (prefer && /^gemini-[\w.-]+$/.test(prefer)) list = [prefer, ...list.filter((m) => m !== prefer)];
  const i = Math.max(0, attempt | 0);
  if (i >= list.length) return json({ error: "Google's free AI is busy right now. Try again in a few minutes, or enter it by hand." }, 503);
  const model = list[i];
  const more = i + 1 < list.length;
  const retry = /* @__PURE__ */ __name((why) => more ? json({ retry: true, why: model + ": " + why }) : json({ error: "Google's free AI is busy right now. Try again in a few minutes, or enter it by hand. (" + why + ")" }, 503), "retry");
  const parts = [{ text: prompt }];
  for (const im of images || []) parts.push({ inline_data: { mime_type: "image/jpeg", data: im } });
  let r;
  try {
    r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0.2, responseMimeType: "application/json" } }),
      signal: AbortSignal.timeout(Math.max(2500, 2e4 - (Date.now() - started)))
    });
  } catch (e) {
    return retry("took too long");
  }
  const j = await r.json().catch(() => ({}));
  const msg = j.error && j.error.message || String(r.status);
  if (r.status === 400 && /api key/i.test(msg) || r.status === 401 || r.status === 403 && /key|permission/i.test(msg)) return json({ error: "Google says the API key is wrong or not allowed. Re-copy GEMINI_API_KEY into Cloudflare (no spaces), then redeploy. (" + msg + ")" }, 502);
  if (r.status === 429 && !/demand|overload/i.test(msg)) return more ? retry("limit reached") : json({ error: "Free AI limit reached for now. Wait a minute, or enter it by hand." }, 429);
  if (!r.ok) {
    if (r.status >= 500 || r.status === 429 || r.status === 404 || /demand|overload|unavailable|not found|not supported|unsupported/i.test(msg)) return retry(msg);
    return json({ error: "AI error (" + model + ": " + msg + ")" }, 502);
  }
  const text2 = ((j.candidates || [])[0]?.content?.parts || []).map((p) => p.text || "").join("");
  try {
    return json({ ...parse(text2), model });
  } catch (e) {
    return retry("unreadable answer");
  }
}
__name(gemini, "gemini");
var ai_default = /* @__PURE__ */ __name(async (req) => {
  if (!pinConfigured()) return json({ error: NOPIN }, 500);
  if (!authed(req)) return json({}, 401);
  const key = (process.env.GROQ_API_KEY || "").trim(), gkey = (process.env.GEMINI_API_KEY || "").trim();
  if (req.method === "GET") return json({ on: !!(key || gkey) });
  if (!key && !gkey) return json({ error: "AI is not set up. Add GEMINI_API_KEY in Cloudflare (Settings, Variables and Secrets), then redeploy." }, 501);
  try {
    const { mode, text: text2, serving, image, images, note, items, attempt, prefer, question, history, context, memory } = await req.json();
    let models, content, pics = [];
    if (mode === "photo") {
      pics = (Array.isArray(images) ? images : image ? [image] : []).filter((x) => typeof x === "string" && x.length > 100).slice(0, 6);
      if (!pics.length) return json({ error: "No photo" }, 400);
      models = VISION_MODELS();
      const userNote = String(note || "").slice(0, 500).trim();
      const prev = Array.isArray(items) ? items.slice(0, 20).map((i) => ({ name: String(i && i.name || "").slice(0, 120).trim(), serving: String(i && i.serving || "").slice(0, 160).trim(), servings: +(i && i.servings) > 0 ? +i.servings : 1 })).filter((i) => i.name) : null;
      let p = pics.length > 1 ? `These ${pics.length} photos all show ONE meal eaten together. Some photos may show the same food from different angles, so count each food only once. ` : "This photo shows a meal. ";
      if (prev && prev.length) {
        p += "The user reviewed an earlier AI estimate and corrected it. Their list is the truth:\n" + JSON.stringify(prev) + `
Return exactly these foods, one item each, in the same order (you may tidy a name, but keep its meaning). Do not bring back foods the user removed, and do not add new foods unless the user's note asks for it. Treat each "serving" text as what they actually ate (for example "no jelly" means leave the jelly out, "half" means half). "servings" is a multiplier they set on that serving text (0.5 = half of it); include it in your numbers. Use the photos to judge sizes and ingredients, then recalculate calories and macros from scratch. `;
      } else {
        p += "Identify each distinct food or drink. Estimate the portion shown and its calories. ";
      }
      if (userNote) p += `The user added this note about what they actually ate; follow it: "${userNote.replace(/"/g, "'")}". `;
      p += 'Return ONLY JSON: {"items":[{"name":string,"serving":string,"cal":number,"p":number,"c":number,"f":number}],"note":string}. "serving" describes the portion the numbers are for. p, c, f are grams for that portion. Use typical nutrition values. In note, briefly mention anything uncertain such as hidden oil, sauce, or hard-to-judge size. If there is no food, return {"items":[],"note":"No food found"}.';
      content = [{ type: "text", text: p }, ...pics.map((im) => ({ type: "image_url", image_url: { url: "data:image/jpeg;base64," + im } }))];
    } else if (mode === "chat") {
      const q = String(question || "").slice(0, 1e3).trim();
      if (!q) return json({ error: "Type a question first" }, 400);
      models = TEXT_MODELS();
      const hist = (Array.isArray(history) ? history : []).slice(-10).map((m) => (m && m.r === "u" ? "User: " : "Buddy: ") + String(m && m.t || "").slice(0, 1500)).join("\n");
      content = `You are Fuel Buddy, the friendly assistant inside the user's personal calorie, steps and water tracker app called Fuel. Talk like a supportive, upbeat friend: short, clear, warm, a light emoji now and then. Keep most answers under 120 words unless they ask for detail. You can answer (1) questions about the user's own logs and progress, using ONLY the app data below, and (2) general questions about nutrition, calories, deficits, maintenance, steps, water, exercise and healthy eating. Rules for the user's data: never invent foods, numbers or dates that are not in the data. If something is not logged, say so plainly. Exercise and step calories, maintenance and deficits in the data are estimates; say so when it matters. Dates are YYYY-MM-DD; 'today' is the date in the data. Units: show weight in the user's weight unit and water in their water unit from settings. Health rules: give general information, not medical advice. Never suggest eating below 1,200 kcal a day (1,500 for men) or losing more than about 1% of body weight a week, and never encourage skipping meals, purging, or extreme restriction. If the user seems distressed about food or their body, or describes something that sounds like disordered eating, respond kindly, do not give numbers or plans, and gently suggest talking to a doctor or someone they trust. For medical conditions, medications, pregnancy or anything serious, suggest checking with a doctor. Formatting: plain sentences; you may use **bold** for key numbers and short '- ' bullet lines. No tables, no headings. MEMORY: you have a saved memory of things the user told you about themselves (below). Use it naturally to personalise answers (their likes, dislikes, foods they eat, routines, goals, how they like answers), but only where it actually helps; don't recite it. If the user's latest message tells you something durable about themselves that is worth remembering for future chats (a food they like or dislike, an allergy or food they avoid, a usual meal or routine, a goal, a preference for how you answer, their schedule), add it to "remember" as a short third-person fact, e.g. "Loves spicy food" or "Usually skips breakfast". Only save things the user said about themselves, never guesses, never numbers already in the app data, never anything about self-harm or disordered eating. Do not repeat facts already in memory. At most 3 new facts. If the user asks you to forget something, or says a saved fact is no longer true, put the exact old fact text in "forget" (and the corrected fact in "remember" if there is one). Return ONLY JSON: {"reply": string, "remember": string[], "forget": string[]} (use empty arrays when nothing changes).

SAVED MEMORY ABOUT THE USER:
` + (Array.isArray(memory) && memory.length ? memory.slice(0, 80).map((m) => "- " + String(m).slice(0, 200)).join("\n") : "(nothing saved yet)") + "\n\nAPP DATA (JSON):\n" + String(context || "{}").slice(0, 4e4) + "\n\n" + (hist ? "CONVERSATION SO FAR:\n" + hist + "\n\n" : "") + "User: " + q;
    } else {
      const name = String(text2 || "").slice(0, 200).trim();
      if (!name) return json({ error: "Type a food name first" }, 400);
      models = TEXT_MODELS();
      content = `Estimate nutrition for exactly ONE serving of this food: "${name}". Serving: "${String(serving || "").slice(0, 100) || "one typical serving"}". If it is a restaurant or branded item, use its typical published values. Return ONLY JSON: {"name":string,"serving":string,"cal":number,"p":number,"c":number,"f":number,"confidence":"low"|"medium"|"high"}. p, c, f are grams. serving describes the serving size you assumed.`;
    }
    const started = Date.now();
    if (gkey) return await gemini(gkey, typeof content === "string" ? content : content[0].text, pics, started, attempt, prefer);
    let last = "";
    for (const model of models) {
      if (Date.now() - started > 6e3) break;
      const body = { model, messages: [{ role: "user", content }], temperature: 0.2, max_completion_tokens: 2e3 };
      if (/gpt-oss/.test(model)) body.reasoning_effort = "low";
      const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + key, "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(Math.max(3e3, 2e4 - (Date.now() - started)))
      });
      const j = await r.json().catch(() => ({}));
      const msg = j.error && j.error.message || String(r.status);
      if (r.status === 401) return json({ error: "Groq says the API key is wrong. Re-copy GROQ_API_KEY into Cloudflare (no spaces), then redeploy." }, 502);
      if (r.status === 429) return json({ error: "Free AI limit reached for now. Wait a bit, or enter it by hand." }, 429);
      if (!r.ok) {
        last = model + ": " + msg;
        if (modelProblem(r.status, msg)) continue;
        return json({ error: "AI error (" + last + ")" }, 502);
      }
      const text3 = j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      try {
        return json(parse(text3));
      } catch (e) {
        last = model + ": unreadable answer";
        continue;
      }
    }
    return json({ error: "AI error (" + (last || "no model answered in time") + ")" }, 502);
  } catch (e) {
    const m = String(e && e.message || e);
    return json({ error: /abort|timeout/i.test(m) ? "AI took too long. Try again." : m }, 500);
  }
}, "default");

// lib/food.mjs
var UA = "FuelPersonalTracker/1.0 (personal calorie tracker; github.com/closureee/fuel)";
var num = /* @__PURE__ */ __name((v) => v === void 0 || v === null || v === "" || isNaN(+v) ? null : +v, "num");
function kcal(n, suf) {
  const k = num(n["energy-kcal" + suf]);
  if (k !== null) return k;
  const kj = num(n["energy-kj" + suf]) ?? num(n["energy" + suf]);
  return kj !== null ? kj / 4.184 : null;
}
__name(kcal, "kcal");
var food_default = /* @__PURE__ */ __name(async (req) => {
  if (!pinConfigured()) return json({ error: NOPIN }, 500);
  if (!authed(req)) return json({}, 401);
  const q = (new URL(req.url).searchParams.get("q") || "").trim().toLowerCase().slice(0, 80);
  if (q.length < 2) return json({ error: "Type at least 2 letters" }, 400);
  let store = null;
  try {
    store = getStore("offcache");
    const c = await store.get(q, { type: "json" });
    if (c && Date.now() - c.t < 7 * 864e5) return json({ items: c.items, cached: true });
  } catch (e) {
  }
  const url = "https://world.openfoodfacts.org/cgi/search.pl?search_simple=1&action=process&json=1&page_size=24&search_terms=" + encodeURIComponent(q) + "&fields=product_name,brands,serving_size,serving_quantity,nutriments";
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8e3) });
    if (r.status === 429) return json({ error: "Food database is busy (too many searches). Wait a minute and try again." }, 429);
    if (!r.ok) return json({ error: "Food database is not responding right now (" + r.status + "). Try again soon or enter calories by hand." }, 502);
    const j = await r.json();
    const items = (j.products || []).map((p) => {
      const n = p.nutriments || {};
      return {
        name: (p.product_name || "").trim(),
        brand: (p.brands || "").split(",")[0].trim(),
        serving: (p.serving_size || "").trim(),
        sq: num(p.serving_quantity),
        ks: kcal(n, "_serving"),
        k100: kcal(n, "_100g"),
        p100: num(n.proteins_100g),
        c100: num(n.carbohydrates_100g),
        f100: num(n.fat_100g),
        ps: num(n.proteins_serving),
        cs: num(n.carbohydrates_serving),
        fs: num(n.fat_serving)
      };
    }).filter((x) => x.name && (x.ks !== null || x.k100 !== null)).slice(0, 15);
    try {
      if (store) await store.setJSON(q, { t: Date.now(), items }, { ttl: 7 * 86400 });
    } catch (e) {
    }
    return json({ items });
  } catch (e) {
    return json({ error: "Food database did not answer in time. Try again or enter calories by hand." }, 504);
  }
}, "default");

// lib/steps.mjs
var text = /* @__PURE__ */ __name((t, status = 200) => new Response(t, { status, headers: { "content-type": "text/plain" } }), "text");
var num2 = /* @__PURE__ */ __name((v) => {
  const m = String(v ?? "").replace(/,/g, "").match(/\d+(\.\d+)?/);
  return m ? Math.round(+m[0]) : NaN;
}, "num");
function parseDays(raw) {
  const out = [];
  String(raw || "").split(/[\n\r;|]+/).forEach((line) => {
    const m = line.match(/(\d{4}-\d{2}-\d{2})(.*)/);
    if (m) out.push([m[1], num2(m[2])]);
  });
  return out;
}
__name(parseDays, "parseDays");
var steps_default = /* @__PURE__ */ __name(async (req) => {
  if (!pinConfigured()) return text(NOPIN, 500);
  if (!authed(req)) return text("Wrong PIN", 401);
  const q = new URL(req.url).searchParams;
  let pairs = [];
  if (q.get("date")) pairs.push([q.get("date"), num2(q.get("steps"))]);
  let daysRaw = q.get("days") || "";
  if (req.method === "POST") {
    const ct = req.headers.get("content-type") || "";
    try {
      if (ct.includes("json")) {
        const j = await req.json();
        daysRaw += "\n" + (j.days ?? "");
        if (j.date) pairs.push([j.date, num2(j.steps)]);
      } else if (ct.includes("form")) {
        const f = await req.formData();
        daysRaw += "\n" + (f.get("days") || "");
        if (f.get("date")) pairs.push([f.get("date"), num2(f.get("steps"))]);
      } else daysRaw += "\n" + await req.text();
    } catch (e) {
    }
  }
  const multi = parseDays(daysRaw);
  if (multi.length >= 3) {
    const oldest = multi.map((p) => p[0]).sort()[0];
    pairs = pairs.concat(multi.filter((p) => p[0] !== oldest));
  } else pairs = pairs.concat(multi);
  const now = Date.now(), maxDate = new Date(now + 36 * 36e5).toISOString().slice(0, 10), minDate = new Date(now - 400 * 864e5).toISOString().slice(0, 10);
  pairs = pairs.filter(([d, n]) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= maxDate && d >= minDate && n >= 0 && n <= 2e5);
  if (!pairs.length) return text("No valid days found. Send date=YYYY-MM-DD&steps=N, or days with one 'YYYY-MM-DD steps' per line.", 400);
  try {
    const store = getStore("fuel");
    const steps = await store.get("steps", { type: "json" }) || {};
    pairs.forEach(([d, n]) => steps[d] = { n, t: now });
    const out = {};
    Object.keys(steps).sort().slice(-400).forEach((k) => out[k] = steps[k]);
    await store.setJSON("steps", out);
    const fmt = pairs.sort((a, b) => a[0] < b[0] ? 1 : -1).map(([d, n]) => `${d}: ${n.toLocaleString("en-US")}`);
    return text(`Synced ${pairs.length} day${pairs.length > 1 ? "s" : ""} \u2713
` + fmt.join("\n"));
  } catch (e) {
    return text("Error: " + String(e && e.message || e), 500);
  }
}, "default");

// lib/migrate.mjs
var migrate_default = /* @__PURE__ */ __name(async (req) => {
  if (!pinConfigured()) return json({ error: NOPIN }, 500);
  if (!authed(req)) return json({}, 401);
  let from = "";
  try {
    from = ((await req.json()).from || "").trim().replace(/\/+$/, "");
  } catch (e) {
  }
  if (!/^https:\/\/[a-z0-9-]+\.netlify\.app$/i.test(from)) return json({ error: "Enter your old Netlify link, like https://name.netlify.app" }, 400);
  const pin = (req.headers.get("x-pin") || "").trim();
  let r;
  try {
    r = await fetch(from + "/.netlify/functions/data", { headers: { "x-pin": pin }, signal: AbortSignal.timeout(15e3) });
  } catch (e) {
    return json({ error: "Could not reach the old site. It may be paused." }, 502);
  }
  if (r.status === 401) return json({ error: "The old site rejected your PIN. Use the same PIN on both." }, 502);
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) return json({ error: "The old site did not return your data (" + r.status + "). It may be paused." }, 502);
  const store = getStore("fuel");
  const cur = await store.get("main", { type: "json" });
  if (j.data && !(cur && cur.data)) await store.setJSON("main", { data: j.data, updated: j.updated || Date.now() });
  if (j.steps && Object.keys(j.steps).length) {
    const st = await store.get("steps", { type: "json" }) || {};
    for (const d in j.steps) if (!st[d] || j.steps[d].t > st[d].t) st[d] = j.steps[d];
    await store.setJSON("steps", st);
  }
  return json({ data: j.data || null, updated: j.updated || 0, steps: j.steps || {} });
}, "default");

// worker.js
var routes = { data: data_default, ai: ai_default, food: food_default, steps: steps_default, migrate: migrate_default };
var worker_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const m = url.pathname.match(/^\/(?:api|\.netlify\/functions)\/([a-z]+)\/?$/);
    if (m && routes[m[1]]) {
      bind(env);
      return routes[m[1]](request);
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  }
};

// ../../../tmp/wr/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../tmp/wr/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-xsC7VZ/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = worker_default;

// ../../../tmp/wr/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-xsC7VZ/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=worker.js.map
