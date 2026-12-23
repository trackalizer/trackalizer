import { portfolio, type Db } from "@trackalizer/db";
import { completeOrderPurpose, parseDkbPurchase, sameAccountNumber, type PendingOrdersSyncDto } from "@trackalizer/shared";
import type { PaperlessService } from "./paperless.ts";
import { completeOrders, ownPortfolios, pendingBookings } from "./portfolios.ts";
import { applyRules } from "./routes/budget.ts";

const DAY_MS = 86_400_000;
/** The statement is dated on or shortly before the booking day. */
const LOOK_BACK_DAYS = 14;

/**
 * Completes securities orders fetched without price and shares from their purchase statements in
 * the user's Paperless-ngx: on demand, after a fetch, and once a day while some are waiting.
 */
export class DepotOrderService {
  #db: Db;
  #paperless: PaperlessService;
  #timer: ReturnType<typeof setInterval> | null = null;

  constructor(db: Db, paperless: PaperlessService) {
    this.#db = db;
    this.#paperless = paperless;
  }

  async sync(me: string): Promise<PendingOrdersSyncDto> {
    const waiting = pendingBookings(this.#db, me);
    if (!waiting.length) return { completed: 0, pending: 0 };
    const first = waiting.map((b) => b.date).sort()[0]!;
    const from = new Date(Date.parse(first) - LOOK_BACK_DAYS * DAY_MS).toISOString().slice(0, 10);
    const documents = await this.#paperless.allDocuments(me, { content__icontains: "Wertpapier Abrechnung Kauf", created__gte: from });
    const depots = ownPortfolios(this.#db, me).filter((d) => d.accountNumber);
    const statements = documents.flatMap((d) => parseDkbPurchase(d.content) ?? []).filter((s) => depots.some((d) => sameAccountNumber(d.accountNumber, s.accountNumber)));
    const ids = completeOrders(this.#db, me, statements.map((s) => ({ number: s.number, amount: -s.net, purpose: (cut) => completeOrderPurpose(cut, s) })));
    // Now the fee is known: split it off
    applyRules(this.#db, me, ids);
    return { completed: ids.length, pending: waiting.length - ids.length };
  }

  /** In the background: without Paperless, or when it does not answer, the orders just keep waiting. */
  async syncQuietly(me: string): Promise<void> {
    const { url, hasToken } = this.#paperless.settings(me);
    if (!url || !hasToken) return;
    await this.sync(me).catch(() => undefined);
  }

  async syncAll(): Promise<void> {
    const users = new Set(this.#db.select({ userId: portfolio.userId }).from(portfolio).all().map((p) => p.userId));
    for (const me of users) await this.syncQuietly(me);
  }

  start(): void {
    this.stop();
    void this.syncAll();
    this.#timer = setInterval(() => void this.syncAll(), DAY_MS);
    this.#timer.unref?.();
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }
}
