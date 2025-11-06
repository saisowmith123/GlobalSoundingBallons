// api/windborne/[hour].ts
import type { VercelRequest, VercelResponse } from "@vercel/node";

const UPSTREAM = "https://a.windbornesystems.com/treasure";
const FETCH_TIMEOUT_MS = 10000;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function isHour(s: string): boolean {
  return /^[0-2][0-9]$/.test(s) && Number(s) <= 23;
}

async function fetchWithTimeout(url: string, ms: number) {
  const ac = new AbortController();
  const id = setTimeout(() => ac.abort(), ms);
  try {
    return await fetch(url, { signal: ac.signal, cache: "no-store" });
  } finally {
    clearTimeout(id);
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  // Set CORS headers
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");

  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }

  const { hour } = req.query;

  if (typeof hour !== "string" || !isHour(hour)) {
    return res.status(400).json({ error: "hour must be 00..23" });
  }

  const upstream = `${UPSTREAM}/${hour}.json`;

  try {
    const r = await fetchWithTimeout(upstream, FETCH_TIMEOUT_MS);
    if (!r.ok) {
      return res.status(502).json({
        error: "upstream_error",
        status: r.status,
      });
    }

    const body = await r.text();
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader(
      "Cache-Control",
      "public, s-maxage=600, stale-while-revalidate=60"
    );
    return res.status(200).send(body);
  } catch (e: any) {
    const msg = e?.message || String(e);
    const status = msg.includes("abort") ? 504 : 502;
    return res.status(status).json({
      error: "proxy_failure",
      message: msg,
    });
  }
}
