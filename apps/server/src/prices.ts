import { portfolio, securityDividend, securityPrice, type Db } from "@trackalizer/db";
import { outcomeOf, writeJobRun } from "./jobLog.ts";
import { allPrices, announcedDividends, depotTransactions, ownPortfolios } from "./portfolios.ts";
import { anchorFetchedPrices, holdings, MICRO, priceChecks, splitRatios, unadjustedPrice, type PriceCheckDto, type SecurityDataSettings } from "@trackalizer/shared";
import { limitBody } from "./network.ts";
import { getSetting, setSetting } from "./settings.ts";
import { and, eq, gte, isNull, max } from "drizzle-orm";

/** Upper limit for an answer of a price or dividend source. */
const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
/** Daily prices are fetched after the evening close of Lang & Schwarz (23:00), Berlin time. */
const FETCH_AFTER = "23:15";
const CHECK_INTERVAL_MS = 15 * 60_000;
/** A run fetches again this many days before the latest fetched price (late corrections). */
const OVERLAP_DAYS = 10;
const LSTC = "https://www.ls-tc.de/_rpc/json";
const TRADEGATE = "https://www.tradegatebsx.com/refresh.php";
const DIVVYDIARY = "https://api.divvydiary.com/symbols";
const ECB = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml";
/** Dividends are kept from this many days back (the forecast looks a year back plus a little). */
const DIVIDEND_DAYS = 400;
const SETTINGS_KEY = "security_data";
const HEADERS = { "user-agent": "Mozilla/5.0 (compatible; Trackalizer)", accept: "application/json" };
const RETRY_DELAY_MS = 1000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** "fetch failed (ECONNRESET)": Node's fetch hides the reason in `cause`. */
function networkError(e: unknown): string {
  if (!(e instanceof Error)) return String(e);
  if (e.name === "TimeoutError") return "timeout";
  const cause = e.cause as { code?: string; message?: string } | undefined;
  const reason = cause?.code ?? cause?.message;
  return reason ? `${e.message} (${reason})` : e.message;
}

/** Day and time in Berlin (the exchanges' days). */
function berlin(at: Date): { day: string; time: string; weekday: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}`, weekday: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(parts.weekday!) };
}

const isWeekday = (day: string) => {
  const d = new Date(`${day}T12:00:00Z`).getUTCDay();
  return d >= 1 && d <= 5;
};
const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** The latest weekday whose prices should be there by now (its evening close has passed). */
export function dueDay(now: Date): string {
  const b = berlin(now);
  let day = b.day;
  if (!(b.weekday >= 1 && b.weekday <= 5 && b.time >= FETCH_AFTER)) day = addDays(day, -1);
  while (!isWeekday(day)) day = addDays(day, -1);
  return day;
}

/** "12,50" or 12.5 → 12.5 (Tradegate sends some numbers as German text). */
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/\s/g, "").replace(",", ".")) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Which ISINs to fetch, and for which days: from the first transaction until today, or until sold off; over all depots unless `rows` names some. */
export function wantedRanges(
  db: Db,
  today: string,
  rows = db.select().from(portfolio).all(),
): Map<string, { from: string; to: string; held: boolean; splits: { date: string; ratio: number }[] }> {
  const txs = depotTransactions(db, rows);
  const out = new Map<string, { from: string; to: string; held: boolean; splits: { date: string; ratio: number }[] }>();
  for (const t of txs) {
    if (!t.isin || !t.shares) continue;
    const r = out.get(t.isin);
    if (!r) out.set(t.isin, { from: t.date, to: t.date, held: false, splits: [] });
    else r.to = t.date;
  }
  // Held today in any depot (snapshots and corporate actions as the holdings count them)
  const held = new Set(rows.flatMap((r) => holdings(txs.filter((t) => t.portfolioId === r.id), new Map()).open.map((h) => h.isin)));
  for (const [isin, r] of out) {
    r.held = held.has(isin);
    if (r.held) r.to = today;
    r.splits = splitRatios(txs, isin);
  }
  return out;
}

export interface PriceFetchStatus {
  enabled: boolean;
  /** When the last run started and finished (ISO), null before the first one. */
  lastRun: string | null;
  running: boolean;
  /** The weekday whose prices are expected by now. */
  dueDay: string;
  securities: {
    isin: string;
    held: boolean;
    from: string;
    to: string;
    /** Lang & Schwarz instrument, null when not found there. */
    instrumentId: number | null;
    latestFetched: string | null;
    latestSource: string | null;
    error: string | null;
    /** Fetched days scaled to the broker's prices (an adjusted history), and left out (around a capital measure). */
    scaled: number;
    dropped: number;
    /** Days on which the fetched price is more than the limit off the broker's, newest first (at most 20). */
    flagged: PriceCheckDto[];
    latestCheck: PriceCheckDto | null;
    /** Dividends from DivvyDiary (held securities): rows kept, the next pay day, the last error. */
    dividends: { rows: number; next: { exDate: string; payDate: string; amount: number; currency: string; amountEur: number | null } | null; error: string | null };
  }[];
  /** Whether dividends are fetched (DivvyDiary, EUR at the ECB's daily rates). */
  dividendsEnabled: boolean;
}

/** ECB reference rates: currency → units per EUR ("USD" → 1.08); EUR itself is 1. */
export function parseEcbRates(xml: string): Map<string, number> {
  const out = new Map<string, number>([["EUR", 1]]);
  for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)) {
    const rate = Number(m[2]);
    if (rate > 0) out.set(m[1]!, rate);
  }
  return out;
}

/**
 * DivvyDiary's dividends of a security (`GET api.divvydiary.com/symbols/<ISIN>`, unofficial, no
 * key): paid and announced ones – its own estimates (`forecast: true`) are left out – with pay day
 * from `from` on, per share in millionths of their currency and of EUR (null without a rate).
 */
export function parseDivvyDiary(data: unknown, rates: Map<string, number>, from: string) {
  const list = (data as { dividends?: unknown })?.dividends;
  if (!Array.isArray(list)) return [];
  return list.flatMap((d: { exDate?: unknown; payDate?: unknown; amount?: unknown; currency?: unknown; forecast?: unknown; special?: unknown }) => {
    const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
    const exDate = day(d.exDate);
    const payDate = day(d.payDate) ?? exDate;
    const amount = typeof d.amount === "number" && d.amount > 0 ? d.amount : null;
    const currency = typeof d.currency === "string" && /^[A-Z]{3}$/.test(d.currency) ? d.currency : null;
    if (!exDate || !payDate || !amount || !currency || d.forecast === true || payDate < from) return [];
    const rate = rates.get(currency);
    return [{ exDate, payDate, amount: Math.round(amount * MICRO), currency, amountEur: rate ? Math.round((amount / rate) * MICRO) : null, special: d.special === true }];
  });
}

/**
 * Fetches security prices on weekday evenings: the daily history from Lang & Schwarz (EUR, by
 * ISIN, split-adjusted – multiplied back before splits the depot went through), for the days the
 * depots held the security; Tradegate's last price as fallback when L&S does not list a held one.
 */
export class PriceService {
  #db: Db;
  #fetch: typeof fetch;
  #timer: ReturnType<typeof setInterval> | null = null;
  #running = false;
  #lastRun: string | null = null;
  #attempted: string | null = null;
  #ids = new Map<string, number | null>();
  #errors = new Map<string, string | null>();
  #dividendErrors = new Map<string, string | null>();

  constructor(db: Db, fetchImpl: typeof fetch = fetch) {
    this.#db = db;
    this.#fetch = fetchImpl;
  }

  /** The instance setting (System → Connections → Prices & dividends): both on unless switched off. */
  settings(): SecurityDataSettings {
    const stored = getSetting<Partial<SecurityDataSettings>>(this.#db, SETTINGS_KEY);
    return { prices: stored?.prices !== false, dividends: stored?.dividends !== false };
  }

  saveSettings(settings: SecurityDataSettings): SecurityDataSettings {
    setSetting(this.#db, SETTINGS_KEY, settings);
    return this.settings();
  }

  /** Checks every 15 minutes whether a run is due; while prices are switched off it does nothing. */
  start(): void {
    this.stop();
    void this.syncDue();
    this.#timer = setInterval(() => void this.syncDue(), CHECK_INTERVAL_MS);
    this.#timer.unref?.();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  /** Runs once per due weekday when that day's fetched prices are missing. */
  async syncDue(now = new Date()): Promise<void> {
    if (!this.settings().prices) return;
    const due = dueDay(now);
    if (this.#attempted === due) return;
    const latest = this.#db.select({ day: max(securityPrice.date) }).from(securityPrice).where(eq(securityPrice.source, "lstc")).get()?.day ?? null;
    if (latest && latest >= due && this.#lastRun) return;
    this.#attempted = due;
    await this.sync(now);
  }

  /** GET as JSON; a network error, 429 or 5xx is tried once more after a pause. */
  async #json(url: string): Promise<unknown> {
    return (await this.#get(url)).json();
  }

  async #get(url: string, accept = "application/json"): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
      let res: Response;
      try {
        res = await this.#fetch(url, { headers: { ...HEADERS, accept }, signal: AbortSignal.timeout(30_000) });
      } catch (e) {
        if (attempt < 2) {
          await sleep(RETRY_DELAY_MS);
          continue;
        }
        throw new Error(networkError(e));
      }
      if (res.ok) return limitBody(res, MAX_RESPONSE_BYTES);
      if (attempt < 2 && (res.status === 429 || res.status >= 500)) {
        await sleep(RETRY_DELAY_MS);
        continue;
      }
      throw new Error(`http_${res.status}`);
    }
  }

  async #instrument(isin: string): Promise<number | null> {
    if (this.#ids.has(isin)) return this.#ids.get(isin)!;
    const hits = (await this.#json(`${LSTC}/.lstc/instrument/search/main?q=${isin}&localeId=2`)) as { isin?: string; instrumentId?: number }[];
    const id = Array.isArray(hits) ? (hits.find((h) => h.isin === isin)?.instrumentId ?? null) : null;
    this.#ids.set(isin, id);
    return id;
  }

  /** Daily mid prices of an instrument: Berlin day → EUR (weekdays only). */
  async #history(id: number): Promise<Map<string, number>> {
    const data = (await this.#json(`${LSTC}/instrument/chart/dataForInstrument?instrumentId=${id}&marketId=1&quotetype=mid&series=history&localeId=2`)) as {
      series?: { history?: { data?: [number, number][] } };
    };
    const out = new Map<string, number>();
    for (const [at, value] of data.series?.history?.data ?? []) {
      const day = berlin(new Date(at)).day;
      if (isWeekday(day) && num(value)) out.set(day, value);
    }
    return out;
  }

  /** Fetches the prices of all securities the depots hold or held. */
  async sync(now = new Date()): Promise<{ saved: number }> {
    if (this.#running) return { saved: 0 };
    this.#running = true;
    let saved = 0;
    const startedAt = new Date();
    const failed: { isin: string; error: string }[] = [];
    let securities = 0;
    try {
      const due = dueDay(now);
      for (const [isin, range] of wantedRanges(this.#db, berlin(now).day)) {
        securities++;
        try {
          saved += await this.#syncOne(isin, range, due);
          this.#errors.set(isin, null);
        } catch (e) {
          const error = e instanceof Error ? e.message : String(e);
          this.#errors.set(isin, error);
          failed.push({ isin, error });
        }
      }
    } catch (e) {
      failed.push({ isin: "", error: e instanceof Error ? e.message : String(e) });
    }
    let dividends = 0;
    const withDividends = this.settings().dividends;
    try {
      if (withDividends) dividends = await this.#syncDividends(berlin(now).day, failed);
    } finally {
      this.#running = false;
      this.#lastRun = now.toISOString();
    }
    if (securities || failed.length) {
      writeJobRun(this.#db, {
        job: "prices",
        startedAt,
        outcome: outcomeOf(Math.max(securities, failed.length), failed.length),
        message: `${saved} price(s) saved for ${securities} securities${withDividends ? `, ${dividends} dividend(s)` : ""}${failed.length ? `; failed: ${failed.map((f) => `${f.isin || "run"}: ${f.error}`).join("; ")}` : ""}`,
        details: { securities, saved, dividends, failed },
      });
    }
    return { saved };
  }

  async #syncOne(isin: string, range: { from: string; to: string; held: boolean; splits: { date: string; ratio: number }[] }, due: string): Promise<number> {
    const id = await this.#instrument(isin);
    const rows: { date: string; price: number; source: string }[] = [];
    if (id !== null) {
      const latest = this.#db.select({ day: max(securityPrice.date) }).from(securityPrice).where(and(eq(securityPrice.isin, isin), eq(securityPrice.source, "lstc"))).get()?.day;
      // Sold off and fetched before: nothing new to come
      if (!range.held && latest && latest >= range.to) return 0;
      const from = latest && latest > range.from ? addDays(latest, -OVERLAP_DAYS) : range.from;
      for (const [day, value] of await this.#history(id)) {
        if (day < from || day > range.to || day > due) continue;
        rows.push({ date: day, price: Math.round(unadjustedPrice(value, day, range.splits) * MICRO), source: "lstc" });
      }
    } else if (range.held) {
      // Not at L&S: Tradegate's last price for the due day
      const q = (await this.#json(`${TRADEGATE}?isin=${isin}`)) as { last?: unknown };
      const last = num(q.last);
      if (last === null) throw new Error("no_price");
      rows.push({ date: due, price: Math.round(last * MICRO), source: "tradegate" });
    } else {
      return 0;
    }
    if (!rows.length) return 0;
    this.#db.transaction((tx) => {
      for (const r of rows) {
        tx.insert(securityPrice)
          .values({ isin, ...r })
          .onConflictDoUpdate({ target: [securityPrice.isin, securityPrice.date, securityPrice.source], targetWhere: isNull(securityPrice.userId), set: { price: r.price } })
          .run();
      }
    });
    return rows.length;
  }

  /**
   * Dividends of the securities held today from DivvyDiary, converted at the ECB's daily rates; a
   * security's rows from DIVIDEND_DAYS back on are replaced. Failures go to `failed` as "dividends:<ISIN>".
   */
  async #syncDividends(today: string, failed: { isin: string; error: string }[]): Promise<number> {
    const held = [...wantedRanges(this.#db, today)].filter(([, r]) => r.held).map(([isin]) => isin);
    if (!held.length) return 0;
    let rates = new Map<string, number>([["EUR", 1]]);
    try {
      rates = parseEcbRates(await (await this.#get(ECB, "application/xml")).text());
    } catch (e) {
      failed.push({ isin: "ecb", error: e instanceof Error ? e.message : String(e) });
    }
    const from = addDays(today, -DIVIDEND_DAYS);
    let saved = 0;
    for (const isin of held) {
      try {
        const rows = parseDivvyDiary(await this.#json(`${DIVVYDIARY}/${isin}`), rates, from);
        this.#db.transaction((tx) => {
          tx.delete(securityDividend).where(and(eq(securityDividend.isin, isin), eq(securityDividend.source, "divvydiary"), gte(securityDividend.payDate, from))).run();
          for (const r of rows) tx.insert(securityDividend).values({ isin, ...r }).run();
        });
        saved += rows.length;
        this.#dividendErrors.set(isin, null);
      } catch (e) {
        const error = e instanceof Error ? e.message : String(e);
        this.#dividendErrors.set(isin, error);
        // Not listed there (404): normal for some funds, not a failure of the run
        if (error !== "http_404") failed.push({ isin: `dividends:${isin}`, error });
      }
    }
    return saved;
  }

  /**
   * The fetch status of the securities in the depots of `me`, its checks against the shared prices
   * and the account's own. Fetched prices and dividends count only for the days those depots held
   * the security: the later ones are there for other accounts' depots.
   */
  status(me: string, now = new Date()): PriceFetchStatus {
    const ranges = wantedRanges(this.#db, berlin(now).day, ownPortfolios(this.#db, me));
    const prices = allPrices(this.#db, me, [...ranges.keys()]);
    const today = berlin(now).day;
    const dividends = announcedDividends(this.#db, [...ranges.keys()], addDays(today, -DIVIDEND_DAYS));
    return {
      enabled: this.settings().prices,
      dividendsEnabled: this.settings().prices && this.settings().dividends,
      lastRun: this.#lastRun,
      running: this.#running,
      dueDay: dueDay(now),
      securities: [...ranges].map(([isin, r]) => {
        const isFetched = (p: { source: string }) => p.source === "lstc" || p.source === "tradegate";
        // A run fetches up to OVERLAP_DAYS before the first day held
        const first = addDays(r.from, -OVERLAP_DAYS);
        const rows = (prices.get(isin) ?? []).filter((p) => !isFetched(p) || (p.date >= first && p.date <= r.to));
        const fetched = rows.filter(isFetched).sort((a, b) => b.date.localeCompare(a.date))[0];
        const checks = priceChecks(rows);
        const { scaled, dropped } = anchorFetchedPrices(rows);
        return {
          isin,
          held: r.held,
          from: r.from,
          to: r.to,
          instrumentId: this.#ids.get(isin) ?? null,
          latestFetched: fetched?.date ?? null,
          latestSource: fetched?.source ?? null,
          error: this.#errors.get(isin) ?? null,
          scaled,
          dropped,
          flagged: checks.filter((c) => c.flagged).reverse().slice(0, 20),
          latestCheck: checks.at(-1) ?? null,
          dividends: (() => {
            if (!r.held) return { rows: 0, next: null, error: null };
            const list = dividends.get(isin) ?? [];
            const next = list.find((d) => d.payDate >= today);
            return { rows: list.length, next: next ? { exDate: next.exDate, payDate: next.payDate, amount: next.amount, currency: next.currency, amountEur: next.amountEur } : null, error: this.#dividendErrors.get(isin) ?? null };
          })(),
        };
      }),
    };
  }
}
