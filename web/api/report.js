// Vercel function behind /api/report (the Vercel project's root is this web folder): takes the website's anonymous
// error reports (src/report.ts) and writes
// each as one line to the function log (Vercel: the project's Logs tab, search "blendlings-report"). With the
// environment variable REPORT_WEBHOOK set to a Discord webhook address, each report is also posted there, so it
// outlives the log. It keeps nothing itself, and a report carries no wallet address: long hex strings are cut on
// the page and once more here.

/** The fields a report may carry, and how long each may be. Anything else is dropped. */
const FIELDS = { at: 60, name: 60, code: 60, message: 300, build: 16, lang: 5, screen: 12, ua: 160 };
const BIGGEST = 2000;
/** Reports taken per minute by one running copy of this function. */
const PER_MINUTE = 30;
let taken = [];

const clean = (v, n) =>
  String(v ?? "")
    .replace(/0x[0-9a-fA-F]{8,}/g, "0x…")
    .replace(/[\u0000-\u001f]+/g, " ")
    .slice(0, n);

/** The report in a request body, cut down to the known fields; null when the body is not a report. */
export function read(body) {
  let data = body;
  try {
    if (Buffer.isBuffer(data)) data = data.toString("utf8");
    if (typeof data === "string") {
      if (data.length > BIGGEST) return null;
      data = JSON.parse(data);
    }
  } catch {
    return null;
  }
  if (!data || typeof data !== "object" || Array.isArray(data) || JSON.stringify(data).length > BIGGEST) return null;
  const out = {};
  for (const [k, n] of Object.entries(FIELDS)) out[k] = clean(data[k], n);
  return out.message ? out : null;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).end();
  // only this site's own pages report here
  const origin = req.headers.origin;
  if (origin) {
    let host = "";
    try {
      host = new URL(origin).host;
    } catch {}
    if (host !== req.headers.host) return res.status(403).end();
  }
  const now = Date.now();
  taken = taken.filter((t) => now - t < 60_000);
  if (taken.length >= PER_MINUTE) return res.status(429).end();
  const report = read(req.body);
  if (!report) return res.status(400).end();
  taken.push(now);
  console.log("blendlings-report " + JSON.stringify(report));
  const hook = process.env.REPORT_WEBHOOK;
  if (hook) {
    const content = `**${report.at}** ${report.name} ${report.code}\n${report.message}\n\`${report.build} · ${report.lang} · ${report.screen} · ${report.ua}\``.slice(0, 1900);
    await fetch(hook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
      signal: AbortSignal.timeout(3000),
    }).catch(() => {});
  }
  return res.status(204).end();
}
