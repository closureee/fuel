export function pinConfigured() {
  return ((globalThis.process && process.env.APP_PIN) || "").trim().length > 0;
}
export function authed(req) {
  const pin = ((globalThis.process && process.env.APP_PIN) || "").trim();
  const url = new URL(req.url);
  const given = (req.headers.get("x-pin") || url.searchParams.get("pin") || "").trim();
  if (!pin || given.length !== pin.length) return false;
  let diff = 0;
  for (let i = 0; i < pin.length; i++) diff |= pin.charCodeAt(i) ^ given.charCodeAt(i);
  return diff === 0;
}
export const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
export const NOPIN = "APP_PIN is not set. In Cloudflare, add APP_PIN under Settings, Variables and Secrets, then redeploy.";
