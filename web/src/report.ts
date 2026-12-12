// Anonymous error reports: when a move fails or the page throws, the built site posts one short line to its own
// server (web/api/report.js), so a player stuck somewhere does not stay invisible. No wallet address, handle, hash or
// key leaves the page: every long hex string and long number is cut out first. Nothing is sent from a dev server.

/** At most this many reports from one page load. */
const MOST = 8;

export type Report = { at: string; name: string; code: string; message: string };

/** Cuts wallet addresses, handles, transaction hashes, keys and long numbers out of a message. */
export const scrub = (s: string) =>
  s
    .replace(/0x[0-9a-fA-F]{8,}/g, "0x…")
    .replace(/\d{12,}/g, "…")
    .replace(/\s+/g, " ")
    .slice(0, 300);

/** A player saying no in the wallet is a choice, not a failure. */
const declined = (e: any) =>
  e?.code === 4001 || e?.code === "ACTION_REJECTED" || e?.code === "SIGNING_REJECTED" || /user (rejected|denied)/i.test(String(e?.message ?? e?.info?.error?.message ?? ""));

/** What is reported about a failure: where it happened and what it said. Null when there is nothing to report. */
export function describe(at: string, e: unknown, friendly?: string | null): Report | null {
  if (e == null || declined(e)) return null;
  const x = e as any;
  // a contract refusal is reported by its name (RoomFull, NotEnoughSeeds…), which tells more than the raw revert
  const name = String(x?.revert?.name ?? x?.name ?? typeof e);
  const message = scrub(String(friendly ?? x?.shortMessage ?? x?.reason ?? x?.message ?? e));
  if (!message) return null;
  return { at: scrub(at).slice(0, 60), name: scrub(name).slice(0, 60), code: scrub(String(x?.code ?? "")).slice(0, 60), message };
}

const told = new Set<string>();

/** Posts one report (once per message, a few per page load). Never throws: reporting must not break the game. */
export function report(at: string, e: unknown, friendly?: string | null) {
  try {
    if (!import.meta.env.PROD || told.size >= MOST) return;
    const r = describe(at, e, friendly);
    if (!r || told.has(r.message)) return;
    told.add(r.message);
    const body = JSON.stringify({
      ...r,
      build: __BUILD__,
      lang: document.documentElement.lang,
      screen: `${innerWidth}x${innerHeight}`,
      ua: navigator.userAgent.slice(0, 160),
    });
    const url = (import.meta.env.VITE_REPORT_URL as string | undefined) ?? `${import.meta.env.BASE_URL}api/report`;
    if (!navigator.sendBeacon?.(url, body)) void fetch(url, { method: "POST", body, keepalive: true }).catch(() => {});
  } catch {
    /* no report */
  }
}

/** Reports what nothing else caught: a script error, a promise nobody handled. */
export function watchErrors() {
  addEventListener("error", (ev) => report("page", ev.error ?? ev.message));
  addEventListener("unhandledrejection", (ev) => report("promise", ev.reason));
}
