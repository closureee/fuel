import { getStore } from "./adapter.js";
import { authed, json, pinConfigured, NOPIN } from "./auth.js";
// One-time copy of data from the old Netlify site into Cloudflare storage.
export default async (req) => {
  if (!pinConfigured()) return json({ error: NOPIN }, 500);
  if (!authed(req)) return json({}, 401);
  let from = "";
  try { from = ((await req.json()).from || "").trim().replace(/\/+$/, ""); } catch (e) {}
  if (!/^https:\/\/[a-z0-9-]+\.netlify\.app$/i.test(from)) return json({ error: "Enter your old Netlify link, like https://name.netlify.app" }, 400);
  const pin = (req.headers.get("x-pin") || "").trim();
  let r;
  try { r = await fetch(from + "/.netlify/functions/data", { headers: { "x-pin": pin }, signal: AbortSignal.timeout(15000) }); }
  catch (e) { return json({ error: "Could not reach the old site. It may be paused." }, 502); }
  if (r.status === 401) return json({ error: "The old site rejected your PIN. Use the same PIN on both." }, 502);
  const j = await r.json().catch(() => null);
  if (!r.ok || !j) return json({ error: "The old site did not return your data (" + r.status + "). It may be paused." }, 502);
  const store = getStore("fuel");
  const cur = await store.get("main", { type: "json" });
  if (j.data && !(cur && cur.data)) await store.setJSON("main", { data: j.data, updated: j.updated || Date.now() });
  if (j.steps && Object.keys(j.steps).length) {
    const st = (await store.get("steps", { type: "json" })) || {};
    for (const d in j.steps) if (!st[d] || j.steps[d].t > st[d].t) st[d] = j.steps[d];
    await store.setJSON("steps", st);
  }
  return json({ data: j.data || null, updated: j.updated || 0, steps: j.steps || {} });
};
