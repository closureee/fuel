import { timingSafeEqual } from "node:crypto";
export function authed(req) {
  const pin = process.env.APP_PIN || "";
  const url = new URL(req.url);
  const given = req.headers.get("x-pin") || url.searchParams.get("pin") || "";
  if (!pin || given.length !== pin.length) return false;
  return timingSafeEqual(Buffer.from(given), Buffer.from(pin));
}
export const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), { status, headers: { "content-type": "application/json" } });
