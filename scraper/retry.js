// Retry helper for upstream APIs that rate-limit CI runners (Workday answers 429
// or an HTML page to datacenter IPs). Backs off, honours Retry-After, never
// loops forever. The scraper keeps its honest User-Agent; we only wait and retry.
import fetch from "node-fetch";

const RETRY_STATUS = new Set([429, 502, 503, 504]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function waitMs(res, attempt, baseMs) {
  const ra = res && res.headers && res.headers.get("retry-after");
  const secs = ra ? Number(ra) : NaN;
  if (Number.isFinite(secs) && secs >= 0) return Math.min(secs, 60) * 1000;
  return Math.min(baseMs * 2 ** attempt, 60000) + Math.floor(Math.random() * 500);
}

function looksJson(res) {
  const ct = (res.headers && res.headers.get("content-type")) || "";
  return ct.toLowerCase().includes("json");
}

export async function fetchWithRetry(url, options = {}, { retries = 5, baseMs = 2000, log = console.log } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    let res;
    try {
      res = await fetch(url, options);
    } catch (err) {
      lastErr = err;
      if (attempt === retries) throw err;
      const ms = waitMs(null, attempt, baseMs);
      log(`  fetch error (${err.message}); retry ${attempt + 1}/${retries} in ${ms} ms`);
      await sleep(ms);
      continue;
    }
    const blockedHtml = res.ok && !looksJson(res);
    if (!RETRY_STATUS.has(res.status) && !blockedHtml) return res;
    if (attempt === retries) return res;
    const ms = waitMs(res, attempt, baseMs);
    log(`  upstream ${blockedHtml ? "answered non-JSON" : "HTTP " + res.status}; retry ${attempt + 1}/${retries} in ${ms} ms`);
    await sleep(ms);
  }
  throw lastErr || new Error("fetchWithRetry: exhausted");
}
