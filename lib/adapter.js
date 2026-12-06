// Runs the shared handlers on Cloudflare Pages Functions.
// env comes from the Pages project: KV binding FUEL + variables APP_PIN, GEMINI_API_KEY, GROQ_API_KEY.
let ENV = {};
export function bind(env) {
  ENV = env || {};
  const vars = {};
  for (const k of Object.keys(ENV)) if (typeof ENV[k] === "string") vars[k] = ENV[k];
  globalThis.process = { env: vars };
}
export function getStore(name) {
  const kv = ENV.FUEL;
  if (!kv) throw new Error("Storage is not connected. In Cloudflare, add a KV binding named FUEL to this project, then redeploy.");
  const key = (k) => name + ":" + k;
  return {
    async get(k, opts) { return kv.get(key(k), opts && opts.type === "json" ? "json" : "text"); },
    async setJSON(k, v, opts) { await kv.put(key(k), JSON.stringify(v), opts && opts.ttl ? { expirationTtl: opts.ttl } : undefined); },
  };
}
