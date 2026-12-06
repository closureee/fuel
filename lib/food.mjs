import { getStore } from "./adapter.js";
import { authed, json, pinConfigured, NOPIN } from "./auth.js";
const UA = "FuelPersonalTracker/1.0 (personal calorie tracker; github.com/closureee/fuel)";
const num = (v) => (v === undefined || v === null || v === "" || isNaN(+v) ? null : +v);
function kcal(n, suf) {
  const k = num(n["energy-kcal" + suf]);
  if (k !== null) return k;
  const kj = num(n["energy-kj" + suf]) ?? num(n["energy" + suf]);
  return kj !== null ? kj / 4.184 : null;
}
export default async (req) => {
  if (!pinConfigured()) return json({ error: NOPIN }, 500);
  if (!authed(req)) return json({}, 401);
  const q = (new URL(req.url).searchParams.get("q") || "").trim().toLowerCase().slice(0, 80);
  if (q.length < 2) return json({ error: "Type at least 2 letters" }, 400);
  let store = null;
  try { store = getStore("offcache"); const c = await store.get(q, { type: "json" }); if (c && Date.now() - c.t < 7 * 864e5) return json({ items: c.items, cached: true }); } catch (e) {}
  const url = "https://world.openfoodfacts.org/cgi/search.pl?search_simple=1&action=process&json=1&page_size=24&search_terms=" +
    encodeURIComponent(q) + "&fields=product_name,brands,serving_size,serving_quantity,nutriments";
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(8000) });
    if (r.status === 429) return json({ error: "Food database is busy (too many searches). Wait a minute and try again." }, 429);
    if (!r.ok) return json({ error: "Food database is not responding right now (" + r.status + "). Try again soon or enter calories by hand." }, 502);
    const j = await r.json();
    const items = (j.products || []).map((p) => {
      const n = p.nutriments || {};
      return {
        name: (p.product_name || "").trim(), brand: (p.brands || "").split(",")[0].trim(),
        serving: (p.serving_size || "").trim(), sq: num(p.serving_quantity),
        ks: kcal(n, "_serving"), k100: kcal(n, "_100g"),
        p100: num(n.proteins_100g), c100: num(n.carbohydrates_100g), f100: num(n.fat_100g),
        ps: num(n.proteins_serving), cs: num(n.carbohydrates_serving), fs: num(n.fat_serving),
      };
    }).filter((x) => x.name && (x.ks !== null || x.k100 !== null)).slice(0, 15);
    try { if (store) await store.setJSON(q, { t: Date.now(), items }, { ttl: 7 * 86400 }); } catch (e) {}
    return json({ items });
  } catch (e) {
    return json({ error: "Food database did not answer in time. Try again or enter calories by hand." }, 504);
  }
};
