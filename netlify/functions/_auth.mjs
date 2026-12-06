import { timingSafeEqual } from "node:crypto";
export function pinConfigured() {
  return (process.env.APP_PIN || "").trim().length > 0;
}
export function authed(req) {
  const pin = (process.env.APP_PIN || "").trim();
  const url = new URL(req.url);
  const given = (req.headers.get("x-pin") || url.searchParams.get("pin") || "").trim();
  if (!pin || given.length !== pin.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(pin));
}
export const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
export const NOPIN = "APP_PIN is not set on Netlify. Add it under Environment variables (all scopes, including Functions), then redeploy.";
