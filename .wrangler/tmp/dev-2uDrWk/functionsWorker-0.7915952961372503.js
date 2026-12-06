var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// .wrangler/tmp/pages-EJKjOw/functionsWorker-0.7915952961372503.mjs
var __defProp2 = Object.defineProperty;
var __name2 = /* @__PURE__ */ __name((target, value) => __defProp2(target, "name", { value, configurable: true }), "__name");
var ENV = {};
function bind(env) {
  ENV = env || {};
  const vars = {};
  for (const k of Object.keys(ENV)) if (typeof ENV[k] === "string") vars[k] = ENV[k];
  globalThis.process = { env: vars };
}
__name(bind, "bind");
__name2(bind, "bind");
function getStore(name) {
  const kv = ENV.FUEL;
  if (!kv) throw new Error("Storage is not connected. In Cloudflare, add a KV binding named FUEL to this project, then redeploy.");
  const key = /* @__PURE__ */ __name2((k) => name + ":" + k, "key");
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
__name2(getStore, "getStore");
function pinConfigured() {
  return (globalThis.process && process.env.APP_PIN || "").trim().length > 0;
}
__name(pinConfigured, "pinConfigured");
__name2(pinConfigured, "pinConfigured");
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
__name2(authed, "authed");
var json = /* @__PURE__ */ __name2((obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } }), "json");
var NOPIN = "APP_PIN is not set. In Cloudflare, add APP_PIN under Settings, Variables and Secrets, then redeploy.";
var TEXT_MODELS = /* @__PURE__ */ __name2(() => [process.env.GROQ_MODEL, "openai/gpt-oss-120b", "openai/gpt-oss-20b", "llama-3.3-70b-versatile", "llama-3.1-8b-instant"].filter(Boolean), "TEXT_MODELS");
var VISION_MODELS = /* @__PURE__ */ __name2(() => [process.env.GROQ_VISION_MODEL, "qwen/qwen3.6-27b", "meta-models/muse-spark-open", "meta-llama/llama-4-scout-17b-16e-instruct", "meta-llama/llama-4-maverick-17b-128e-instruct"].filter(Boolean), "VISION_MODELS");
var modelProblem = /* @__PURE__ */ __name2((st, msg) => (st === 400 || st === 404) && /model|decommission|not found|does not exist|not support|image/i.test(msg), "modelProblem");
function parse(t) {
  t = String(t || "").replace(/<think>[\s\S]*?<\/think>/g, "");
  const a = t.indexOf("{"), b = t.lastIndexOf("}");
  if (a < 0 || b < a) throw new Error("AI gave an unreadable answer. Try again.");
  return JSON.parse(t.slice(a, b + 1));
}
__name(parse, "parse");
__name2(parse, "parse");
var gemCache = null;
async function geminiModels(key) {
  const env = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL] : [];
  const fallback = ["gemini-flash-latest", "gemini-3.8-flash", "gemini-3.7-flash", "gemini-3.6-flash", "gemini-3.5-flash"];
  if (!gemCache) {
    try {
      const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(2500) });
      const j = await r.json();
      const ver = /* @__PURE__ */ __name2((n) => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0), "ver");
      gemCache = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes("generateContent")).map((m) => m.name.replace(/^models\//, "")).filter((n) => /^gemini-[\d.]+-flash(-lite)?$/.test(n)).sort((a, b) => ver(b) - ver(a) || (a.includes("lite") ? -1 : 1));
    } catch (e) {
      gemCache = [];
    }
  }
  return [.../* @__PURE__ */ new Set([...env, ...gemCache.slice(0, 4), ...fallback])].slice(0, 6);
}
__name(geminiModels, "geminiModels");
__name2(geminiModels, "geminiModels");
async function gemini(key, prompt, image, started, attempt, prefer) {
  let list = await geminiModels(key);
  if (prefer && /^gemini-[\w.-]+$/.test(prefer)) list = [prefer, ...list.filter((m) => m !== prefer)];
  const i = Math.max(0, attempt | 0);
  if (i >= list.length) return json({ error: "Google's free AI is busy right now. Try again in a few minutes, or enter it by hand." }, 503);
  const model = list[i];
  const more = i + 1 < list.length;
  const retry = /* @__PURE__ */ __name2((why) => more ? json({ retry: true, why: model + ": " + why }) : json({ error: "Google's free AI is busy right now. Try again in a few minutes, or enter it by hand. (" + why + ")" }, 503), "retry");
  const parts = [{ text: prompt }];
  if (image) parts.push({ inline_data: { mime_type: "image/jpeg", data: image } });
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
__name2(gemini, "gemini");
var ai_default = /* @__PURE__ */ __name2(async (req) => {
  if (!pinConfigured()) return json({ error: NOPIN }, 500);
  if (!authed(req)) return json({}, 401);
  const key = (process.env.GROQ_API_KEY || "").trim(), gkey = (process.env.GEMINI_API_KEY || "").trim();
  if (req.method === "GET") return json({ on: !!(key || gkey) });
  if (!key && !gkey) return json({ error: "AI is not set up. Add GEMINI_API_KEY in Cloudflare (Settings, Variables and Secrets), then redeploy." }, 501);
  try {
    const { mode, text: text2, serving, image, attempt, prefer } = await req.json();
    let models, content;
    if (mode === "photo") {
      if (!image) return json({ error: "No photo" }, 400);
      models = VISION_MODELS();
      content = [
        { type: "text", text: 'Identify each distinct food or drink in this photo. Estimate the portion shown and its calories. Return ONLY JSON: {"items":[{"name":string,"serving":string,"cal":number,"p":number,"c":number,"f":number}],"note":string}. p, c, f are grams for the portion shown. Use typical nutrition values. In note, mention anything uncertain such as hidden oil, sauce, or hard-to-judge size. If there is no food, return {"items":[],"note":"No food found"}.' },
        { type: "image_url", image_url: { url: "data:image/jpeg;base64," + image } }
      ];
    } else {
      const name = String(text2 || "").slice(0, 200).trim();
      if (!name) return json({ error: "Type a food name first" }, 400);
      models = TEXT_MODELS();
      content = `Estimate nutrition for exactly ONE serving of this food: "${name}". Serving: "${String(serving || "").slice(0, 100) || "one typical serving"}". If it is a restaurant or branded item, use its typical published values. Return ONLY JSON: {"name":string,"serving":string,"cal":number,"p":number,"c":number,"f":number,"confidence":"low"|"medium"|"high"}. p, c, f are grams. serving describes the serving size you assumed.`;
    }
    const started = Date.now();
    if (gkey) return await gemini(gkey, typeof content === "string" ? content : content[0].text, mode === "photo" ? image : null, started, attempt, prefer);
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
var onRequest = /* @__PURE__ */ __name2(async ({ request, env }) => {
  bind(env);
  return ai_default(request);
}, "onRequest");
var data_default = /* @__PURE__ */ __name2(async (req) => {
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
var onRequest2 = /* @__PURE__ */ __name2(async ({ request, env }) => {
  bind(env);
  return data_default(request);
}, "onRequest");
var UA = "FuelPersonalTracker/1.0 (personal calorie tracker; github.com/closureee/fuel)";
var num = /* @__PURE__ */ __name2((v) => v === void 0 || v === null || v === "" || isNaN(+v) ? null : +v, "num");
function kcal(n, suf) {
  const k = num(n["energy-kcal" + suf]);
  if (k !== null) return k;
  const kj = num(n["energy-kj" + suf]) ?? num(n["energy" + suf]);
  return kj !== null ? kj / 4.184 : null;
}
__name(kcal, "kcal");
__name2(kcal, "kcal");
var food_default = /* @__PURE__ */ __name2(async (req) => {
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
var onRequest3 = /* @__PURE__ */ __name2(async ({ request, env }) => {
  bind(env);
  return food_default(request);
}, "onRequest");
var migrate_default = /* @__PURE__ */ __name2(async (req) => {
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
var onRequest4 = /* @__PURE__ */ __name2(async ({ request, env }) => {
  bind(env);
  return migrate_default(request);
}, "onRequest");
var text = /* @__PURE__ */ __name2((t, status = 200) => new Response(t, { status, headers: { "content-type": "text/plain" } }), "text");
var num2 = /* @__PURE__ */ __name2((v) => {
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
__name2(parseDays, "parseDays");
var steps_default = /* @__PURE__ */ __name2(async (req) => {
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
var onRequest5 = /* @__PURE__ */ __name2(async ({ request, env }) => {
  bind(env);
  return steps_default(request);
}, "onRequest");
var routes = [
  {
    routePath: "/api/ai",
    mountPath: "/api",
    method: "",
    middlewares: [],
    modules: [onRequest]
  },
  {
    routePath: "/api/data",
    mountPath: "/api",
    method: "",
    middlewares: [],
    modules: [onRequest2]
  },
  {
    routePath: "/api/food",
    mountPath: "/api",
    method: "",
    middlewares: [],
    modules: [onRequest3]
  },
  {
    routePath: "/api/migrate",
    mountPath: "/api",
    method: "",
    middlewares: [],
    modules: [onRequest4]
  },
  {
    routePath: "/api/steps",
    mountPath: "/api",
    method: "",
    middlewares: [],
    modules: [onRequest5]
  }
];
function lexer(str) {
  var tokens = [];
  var i = 0;
  while (i < str.length) {
    var char = str[i];
    if (char === "*" || char === "+" || char === "?") {
      tokens.push({ type: "MODIFIER", index: i, value: str[i++] });
      continue;
    }
    if (char === "\\") {
      tokens.push({ type: "ESCAPED_CHAR", index: i++, value: str[i++] });
      continue;
    }
    if (char === "{") {
      tokens.push({ type: "OPEN", index: i, value: str[i++] });
      continue;
    }
    if (char === "}") {
      tokens.push({ type: "CLOSE", index: i, value: str[i++] });
      continue;
    }
    if (char === ":") {
      var name = "";
      var j = i + 1;
      while (j < str.length) {
        var code = str.charCodeAt(j);
        if (
          // `0-9`
          code >= 48 && code <= 57 || // `A-Z`
          code >= 65 && code <= 90 || // `a-z`
          code >= 97 && code <= 122 || // `_`
          code === 95
        ) {
          name += str[j++];
          continue;
        }
        break;
      }
      if (!name)
        throw new TypeError("Missing parameter name at ".concat(i));
      tokens.push({ type: "NAME", index: i, value: name });
      i = j;
      continue;
    }
    if (char === "(") {
      var count = 1;
      var pattern = "";
      var j = i + 1;
      if (str[j] === "?") {
        throw new TypeError('Pattern cannot start with "?" at '.concat(j));
      }
      while (j < str.length) {
        if (str[j] === "\\") {
          pattern += str[j++] + str[j++];
          continue;
        }
        if (str[j] === ")") {
          count--;
          if (count === 0) {
            j++;
            break;
          }
        } else if (str[j] === "(") {
          count++;
          if (str[j + 1] !== "?") {
            throw new TypeError("Capturing groups are not allowed at ".concat(j));
          }
        }
        pattern += str[j++];
      }
      if (count)
        throw new TypeError("Unbalanced pattern at ".concat(i));
      if (!pattern)
        throw new TypeError("Missing pattern at ".concat(i));
      tokens.push({ type: "PATTERN", index: i, value: pattern });
      i = j;
      continue;
    }
    tokens.push({ type: "CHAR", index: i, value: str[i++] });
  }
  tokens.push({ type: "END", index: i, value: "" });
  return tokens;
}
__name(lexer, "lexer");
__name2(lexer, "lexer");
function parse2(str, options) {
  if (options === void 0) {
    options = {};
  }
  var tokens = lexer(str);
  var _a = options.prefixes, prefixes = _a === void 0 ? "./" : _a, _b = options.delimiter, delimiter = _b === void 0 ? "/#?" : _b;
  var result = [];
  var key = 0;
  var i = 0;
  var path = "";
  var tryConsume = /* @__PURE__ */ __name2(function(type) {
    if (i < tokens.length && tokens[i].type === type)
      return tokens[i++].value;
  }, "tryConsume");
  var mustConsume = /* @__PURE__ */ __name2(function(type) {
    var value2 = tryConsume(type);
    if (value2 !== void 0)
      return value2;
    var _a2 = tokens[i], nextType = _a2.type, index = _a2.index;
    throw new TypeError("Unexpected ".concat(nextType, " at ").concat(index, ", expected ").concat(type));
  }, "mustConsume");
  var consumeText = /* @__PURE__ */ __name2(function() {
    var result2 = "";
    var value2;
    while (value2 = tryConsume("CHAR") || tryConsume("ESCAPED_CHAR")) {
      result2 += value2;
    }
    return result2;
  }, "consumeText");
  var isSafe = /* @__PURE__ */ __name2(function(value2) {
    for (var _i = 0, delimiter_1 = delimiter; _i < delimiter_1.length; _i++) {
      var char2 = delimiter_1[_i];
      if (value2.indexOf(char2) > -1)
        return true;
    }
    return false;
  }, "isSafe");
  var safePattern = /* @__PURE__ */ __name2(function(prefix2) {
    var prev = result[result.length - 1];
    var prevText = prefix2 || (prev && typeof prev === "string" ? prev : "");
    if (prev && !prevText) {
      throw new TypeError('Must have text between two parameters, missing text after "'.concat(prev.name, '"'));
    }
    if (!prevText || isSafe(prevText))
      return "[^".concat(escapeString(delimiter), "]+?");
    return "(?:(?!".concat(escapeString(prevText), ")[^").concat(escapeString(delimiter), "])+?");
  }, "safePattern");
  while (i < tokens.length) {
    var char = tryConsume("CHAR");
    var name = tryConsume("NAME");
    var pattern = tryConsume("PATTERN");
    if (name || pattern) {
      var prefix = char || "";
      if (prefixes.indexOf(prefix) === -1) {
        path += prefix;
        prefix = "";
      }
      if (path) {
        result.push(path);
        path = "";
      }
      result.push({
        name: name || key++,
        prefix,
        suffix: "",
        pattern: pattern || safePattern(prefix),
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    var value = char || tryConsume("ESCAPED_CHAR");
    if (value) {
      path += value;
      continue;
    }
    if (path) {
      result.push(path);
      path = "";
    }
    var open = tryConsume("OPEN");
    if (open) {
      var prefix = consumeText();
      var name_1 = tryConsume("NAME") || "";
      var pattern_1 = tryConsume("PATTERN") || "";
      var suffix = consumeText();
      mustConsume("CLOSE");
      result.push({
        name: name_1 || (pattern_1 ? key++ : ""),
        pattern: name_1 && !pattern_1 ? safePattern(prefix) : pattern_1,
        prefix,
        suffix,
        modifier: tryConsume("MODIFIER") || ""
      });
      continue;
    }
    mustConsume("END");
  }
  return result;
}
__name(parse2, "parse2");
__name2(parse2, "parse");
function match(str, options) {
  var keys = [];
  var re = pathToRegexp(str, keys, options);
  return regexpToFunction(re, keys, options);
}
__name(match, "match");
__name2(match, "match");
function regexpToFunction(re, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.decode, decode = _a === void 0 ? function(x) {
    return x;
  } : _a;
  return function(pathname) {
    var m = re.exec(pathname);
    if (!m)
      return false;
    var path = m[0], index = m.index;
    var params = /* @__PURE__ */ Object.create(null);
    var _loop_1 = /* @__PURE__ */ __name2(function(i2) {
      if (m[i2] === void 0)
        return "continue";
      var key = keys[i2 - 1];
      if (key.modifier === "*" || key.modifier === "+") {
        params[key.name] = m[i2].split(key.prefix + key.suffix).map(function(value) {
          return decode(value, key);
        });
      } else {
        params[key.name] = decode(m[i2], key);
      }
    }, "_loop_1");
    for (var i = 1; i < m.length; i++) {
      _loop_1(i);
    }
    return { path, index, params };
  };
}
__name(regexpToFunction, "regexpToFunction");
__name2(regexpToFunction, "regexpToFunction");
function escapeString(str) {
  return str.replace(/([.+*?=^!:${}()[\]|/\\])/g, "\\$1");
}
__name(escapeString, "escapeString");
__name2(escapeString, "escapeString");
function flags(options) {
  return options && options.sensitive ? "" : "i";
}
__name(flags, "flags");
__name2(flags, "flags");
function regexpToRegexp(path, keys) {
  if (!keys)
    return path;
  var groupsRegex = /\((?:\?<(.*?)>)?(?!\?)/g;
  var index = 0;
  var execResult = groupsRegex.exec(path.source);
  while (execResult) {
    keys.push({
      // Use parenthesized substring match if available, index otherwise
      name: execResult[1] || index++,
      prefix: "",
      suffix: "",
      modifier: "",
      pattern: ""
    });
    execResult = groupsRegex.exec(path.source);
  }
  return path;
}
__name(regexpToRegexp, "regexpToRegexp");
__name2(regexpToRegexp, "regexpToRegexp");
function arrayToRegexp(paths, keys, options) {
  var parts = paths.map(function(path) {
    return pathToRegexp(path, keys, options).source;
  });
  return new RegExp("(?:".concat(parts.join("|"), ")"), flags(options));
}
__name(arrayToRegexp, "arrayToRegexp");
__name2(arrayToRegexp, "arrayToRegexp");
function stringToRegexp(path, keys, options) {
  return tokensToRegexp(parse2(path, options), keys, options);
}
__name(stringToRegexp, "stringToRegexp");
__name2(stringToRegexp, "stringToRegexp");
function tokensToRegexp(tokens, keys, options) {
  if (options === void 0) {
    options = {};
  }
  var _a = options.strict, strict = _a === void 0 ? false : _a, _b = options.start, start = _b === void 0 ? true : _b, _c = options.end, end = _c === void 0 ? true : _c, _d = options.encode, encode = _d === void 0 ? function(x) {
    return x;
  } : _d, _e = options.delimiter, delimiter = _e === void 0 ? "/#?" : _e, _f = options.endsWith, endsWith = _f === void 0 ? "" : _f;
  var endsWithRe = "[".concat(escapeString(endsWith), "]|$");
  var delimiterRe = "[".concat(escapeString(delimiter), "]");
  var route = start ? "^" : "";
  for (var _i = 0, tokens_1 = tokens; _i < tokens_1.length; _i++) {
    var token = tokens_1[_i];
    if (typeof token === "string") {
      route += escapeString(encode(token));
    } else {
      var prefix = escapeString(encode(token.prefix));
      var suffix = escapeString(encode(token.suffix));
      if (token.pattern) {
        if (keys)
          keys.push(token);
        if (prefix || suffix) {
          if (token.modifier === "+" || token.modifier === "*") {
            var mod = token.modifier === "*" ? "?" : "";
            route += "(?:".concat(prefix, "((?:").concat(token.pattern, ")(?:").concat(suffix).concat(prefix, "(?:").concat(token.pattern, "))*)").concat(suffix, ")").concat(mod);
          } else {
            route += "(?:".concat(prefix, "(").concat(token.pattern, ")").concat(suffix, ")").concat(token.modifier);
          }
        } else {
          if (token.modifier === "+" || token.modifier === "*") {
            throw new TypeError('Can not repeat "'.concat(token.name, '" without a prefix and suffix'));
          }
          route += "(".concat(token.pattern, ")").concat(token.modifier);
        }
      } else {
        route += "(?:".concat(prefix).concat(suffix, ")").concat(token.modifier);
      }
    }
  }
  if (end) {
    if (!strict)
      route += "".concat(delimiterRe, "?");
    route += !options.endsWith ? "$" : "(?=".concat(endsWithRe, ")");
  } else {
    var endToken = tokens[tokens.length - 1];
    var isEndDelimited = typeof endToken === "string" ? delimiterRe.indexOf(endToken[endToken.length - 1]) > -1 : endToken === void 0;
    if (!strict) {
      route += "(?:".concat(delimiterRe, "(?=").concat(endsWithRe, "))?");
    }
    if (!isEndDelimited) {
      route += "(?=".concat(delimiterRe, "|").concat(endsWithRe, ")");
    }
  }
  return new RegExp(route, flags(options));
}
__name(tokensToRegexp, "tokensToRegexp");
__name2(tokensToRegexp, "tokensToRegexp");
function pathToRegexp(path, keys, options) {
  if (path instanceof RegExp)
    return regexpToRegexp(path, keys);
  if (Array.isArray(path))
    return arrayToRegexp(path, keys, options);
  return stringToRegexp(path, keys, options);
}
__name(pathToRegexp, "pathToRegexp");
__name2(pathToRegexp, "pathToRegexp");
var escapeRegex = /[.+?^${}()|[\]\\]/g;
function getOriginalPathPrefix(requestPath, normalizedPrefix) {
  let end = 0;
  for (let index = 0; index < normalizedPrefix.length; index++) {
    end++;
    if (normalizedPrefix[index] === "/") {
      while (requestPath[end] === "/") {
        end++;
      }
    }
  }
  return requestPath.slice(0, end);
}
__name(getOriginalPathPrefix, "getOriginalPathPrefix");
__name2(getOriginalPathPrefix, "getOriginalPathPrefix");
function* executeRequest(request) {
  const requestPath = new URL(request.url).pathname;
  const normalizedRequestPath = requestPath.replace(/\/+/g, "/");
  for (const route of [...routes].reverse()) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath) || routeMatcher(normalizedRequestPath);
    const originalMountMatch = mountMatcher(requestPath);
    const mountMatchResult = originalMountMatch || mountMatcher(normalizedRequestPath);
    if (matchResult && mountMatchResult) {
      const path = originalMountMatch ? originalMountMatch.path : getOriginalPathPrefix(requestPath, mountMatchResult.path);
      for (const handler of route.middlewares.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path
        };
      }
    }
  }
  for (const route of routes) {
    if (route.method && route.method !== request.method) {
      continue;
    }
    const routeMatcher = match(route.routePath.replace(escapeRegex, "\\$&"), {
      end: true
    });
    const mountMatcher = match(route.mountPath.replace(escapeRegex, "\\$&"), {
      end: false
    });
    const matchResult = routeMatcher(requestPath);
    const mountMatchResult = mountMatcher(requestPath);
    if (matchResult && mountMatchResult && route.modules.length) {
      for (const handler of route.modules.flat()) {
        yield {
          handler,
          params: matchResult.params,
          path: matchResult.path
        };
      }
      break;
    }
  }
}
__name(executeRequest, "executeRequest");
__name2(executeRequest, "executeRequest");
var pages_template_worker_default = {
  async fetch(originalRequest, env, workerContext) {
    let request = originalRequest;
    const handlerIterator = executeRequest(request);
    let data = {};
    let isFailOpen = false;
    const next = /* @__PURE__ */ __name2(async (input, init) => {
      if (input !== void 0) {
        let url = input;
        if (typeof input === "string") {
          url = new URL(input, request.url).toString();
        }
        request = new Request(url, init);
      }
      const result = handlerIterator.next();
      if (result.done === false) {
        const { handler, params, path } = result.value;
        const context = {
          request: new Request(request.clone()),
          functionPath: path,
          next,
          params,
          get data() {
            return data;
          },
          set data(value) {
            if (typeof value !== "object" || value === null) {
              throw new Error("context.data must be an object");
            }
            data = value;
          },
          env,
          waitUntil: workerContext.waitUntil.bind(workerContext),
          passThroughOnException: /* @__PURE__ */ __name2(() => {
            isFailOpen = true;
          }, "passThroughOnException")
        };
        const response = await handler(context);
        if (!(response instanceof Response)) {
          throw new Error("Your Pages function should return a Response");
        }
        return cloneResponse(response);
      } else if ("ASSETS") {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      } else {
        const response = await fetch(request);
        return cloneResponse(response);
      }
    }, "next");
    try {
      return await next();
    } catch (error) {
      if (isFailOpen) {
        const response = await env["ASSETS"].fetch(request);
        return cloneResponse(response);
      }
      throw error;
    }
  }
};
var cloneResponse = /* @__PURE__ */ __name2((response) => (
  // https://fetch.spec.whatwg.org/#null-body-status
  new Response(
    [101, 204, 205, 304].includes(response.status) ? null : response.body,
    response
  )
), "cloneResponse");
var drainBody = /* @__PURE__ */ __name2(async (request, env, _ctx, middlewareCtx) => {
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
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
__name2(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name2(async (request, env, _ctx, middlewareCtx) => {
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
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = pages_template_worker_default;
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
__name2(__facade_register__, "__facade_register__");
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
__name2(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");
__name2(__facade_invoke__, "__facade_invoke__");
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  static {
    __name(this, "___Facade_ScheduledController__");
  }
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name2(this, "__Facade_ScheduledController__");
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
  const fetchDispatcher = /* @__PURE__ */ __name2(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name2(function(type, init) {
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
__name2(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name2((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name2((type, init) => {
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
__name2(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;

// ../../../tmp/wr/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody2 = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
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
var middleware_ensure_req_body_drained_default2 = drainBody2;

// ../../../tmp/wr/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError2(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError2(e.cause)
  };
}
__name(reduceError2, "reduceError");
var jsonError2 = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError2(e);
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
var middleware_miniflare3_json_error_default2 = jsonError2;

// .wrangler/tmp/bundle-b3HIcI/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__2 = [
  middleware_ensure_req_body_drained_default2,
  middleware_miniflare3_json_error_default2
];
var middleware_insertion_facade_default2 = middleware_loader_entry_default;

// ../../../tmp/wr/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__2 = [];
function __facade_register__2(...args) {
  __facade_middleware__2.push(...args.flat());
}
__name(__facade_register__2, "__facade_register__");
function __facade_invokeChain__2(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__2(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__2, "__facade_invokeChain__");
function __facade_invoke__2(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__2(request, env, ctx, dispatch, [
    ...__facade_middleware__2,
    finalMiddleware
  ]);
}
__name(__facade_invoke__2, "__facade_invoke__");

// .wrangler/tmp/bundle-b3HIcI/middleware-loader.entry.ts
var __Facade_ScheduledController__2 = class ___Facade_ScheduledController__2 {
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
    if (!(this instanceof ___Facade_ScheduledController__2)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler2(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__2 === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__2.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__2) {
    __facade_register__2(middleware);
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
          const controller = new __Facade_ScheduledController__2(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__2(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler2, "wrapExportedHandler");
function wrapWorkerEntrypoint2(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__2 === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__2.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__2) {
    __facade_register__2(middleware);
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
        const controller = new __Facade_ScheduledController__2(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__2(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint2, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY2;
if (typeof middleware_insertion_facade_default2 === "object") {
  WRAPPED_ENTRY2 = wrapExportedHandler2(middleware_insertion_facade_default2);
} else if (typeof middleware_insertion_facade_default2 === "function") {
  WRAPPED_ENTRY2 = wrapWorkerEntrypoint2(middleware_insertion_facade_default2);
}
var middleware_loader_entry_default2 = WRAPPED_ENTRY2;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__2 as __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default2 as default
};
//# sourceMappingURL=functionsWorker-0.7915952961372503.js.map
