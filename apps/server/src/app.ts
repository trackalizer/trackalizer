import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, resolve } from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import type { Db } from "@trackalizer/db";
import { Hono, type MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { logger } from "hono/logger";
import { secureHeaders } from "hono/secure-headers";
import { AiService, type AnthropicFactory } from "./ai.ts";
import { createAuth, createSetupCode, isSignupOpen, withAppOrigin } from "./auth.ts";
import { BackupService, type BackupOptions } from "./backup.ts";
import type { Env } from "./env.ts";
import { OpenFoodFacts } from "./openfoodfacts.ts";
import { OffReportService } from "./offReports.ts";
import { OffWriter } from "./offWriter.ts";
import { offRoutes } from "./routes/off.ts";
import { DepotOrderService } from "./depotOrders.ts";
import { PaperlessService } from "./paperless.ts";
import { BookingSourceService } from "./bookingSource.ts";
import { PolarService } from "./polar.ts";
import { exerciseRoutes, polarRoutes } from "./routes/polar.ts";
import { aiRoutes } from "./routes/ai.ts";
import { paperlessRoutes } from "./routes/paperless.ts";
import { bookingSourceRoutes } from "./routes/bookingSource.ts";
import { backupRoutes } from "./routes/backups.ts";
import { jobRoutes } from "./routes/jobs.ts";
import { androidRoutes } from "./routes/android.ts";
import { AndroidAppService, androidPasskeyOrigin, isTemplateDebugCert } from "./android.ts";
import { updateRoutes } from "./routes/updates.ts";
import { AppUpdateService } from "./updates.ts";
import { diaryRoutes } from "./routes/diary.ts";
import { foodRoutes } from "./routes/foods.ts";
import { goalRoutes } from "./routes/goals.ts";
import { insightRoutes } from "./routes/insights.ts";
import { profileRoutes } from "./routes/profile.ts";
import { recipeRoutes } from "./routes/recipes.ts";
import { dishRoutes } from "./routes/dishes.ts";
import { measurementRoutes } from "./routes/measurements.ts";
import { mcpEndpoint, mcpSettingRoutes, tokenRoutes } from "./routes/mcp.ts";
import { oauthDiscovery, oauthRoutes } from "./routes/oauth.ts";
import { oauthUrls } from "./oauth.ts";
import { userRoutes } from "./routes/users.ts";
import { importRoutes } from "./routes/imports.ts";
import { calendarFeedRoutes, calendarRoutes } from "./routes/calendar.ts";
import { contactRoutes } from "./routes/contacts.ts";
import { budgetRoutes } from "./routes/budget.ts";
import { contractRoutes } from "./routes/contracts.ts";
import { pensionRoutes } from "./routes/pensions.ts";
import { portfolioRoutes } from "./routes/portfolios.ts";
import { priceFetchRoutes } from "./routes/prices.ts";
import { PriceService } from "./prices.ts";
import { ledgerRoutes } from "./routes/ledgers.ts";
import { shoppingRoutes } from "./routes/shopping.ts";
import { receiptRoutes } from "./routes/receipts.ts";
import { productRoutes } from "./routes/products.ts";
import { stockRoutes } from "./routes/stock.ts";
import { vehicleRoutes } from "./routes/vehicles.ts";
import { inventoryRoutes } from "./routes/inventory.ts";
import { CalendarService } from "./calendar.ts";
import { SecretBox } from "./secrets.ts";
import { resolveAuthSecret } from "./settings.ts";
import { clientHeaders, proxyList, withClientAddress } from "./network.ts";
import type { AppEnv, InternalBindings } from "./types.ts";

export interface AppDeps {
  /** Replaced in tests to avoid calls to the real Open Food Facts. */
  openFoodFacts?: OpenFoodFacts;
  /** Replaced in tests to avoid calls to the real Anthropic API. */
  anthropic?: AnthropicFactory;
  /** Replaced in tests to avoid calls to the real Polar API. */
  polarFetch?: typeof fetch;
  /** Replaced in tests to avoid calls to a real Paperless-ngx. */
  paperlessFetch?: typeof fetch;
  /** Replaced in tests to avoid calls to a real booking source. */
  bookingSourceFetch?: typeof fetch;
  /** Replaced in tests to avoid fetching subscribed calendars and waste dates. */
  calendarFetch?: typeof fetch;
  /** Replaced in tests to avoid fetching security prices from the exchanges. */
  priceFetch?: typeof fetch;
  /** Replaced in tests to avoid checks and writes at Open Food Facts when reporting products. */
  offWriteFetch?: typeof fetch;
  /** Replaced in tests to simulate a hanging backup share. */
  backup?: BackupOptions;
  /** Pause between the monthly OFF lookups (0 in tests). */
  offLookupGapMs?: number;
  /** Better Auth's rate limit (on in production; tests switch it on where they check it). */
  authRateLimit?: boolean;
}

/** Default request body limit: the largest JSON body is a base64 PDF of up to 10 MB. */
const MAX_BODY_BYTES = 15 * 1024 * 1024;
/** Limit for the public endpoints (sign-in, OAuth, MCP). */
const MAX_PUBLIC_BODY_BYTES = 1024 * 1024;
/** Uploads with their own, larger limit (set on the route). */
const LARGE_UPLOADS = new Set(["/api/android", "/api/import/mfp"]);

const limitBody = (maxSize: number) => bodyLimit({ maxSize, onError: (c) => c.json({ error: "file_too_large" }, 413) });
const defaultBodyLimit = limitBody(MAX_BODY_BYTES);
const publicBodyLimit = limitBody(MAX_PUBLIC_BODY_BYTES);
/** Bearer-token endpoints: no session cookie, called by other origins on purpose. */
const BEARER_PATHS = new Set(["/api/oauth/register", "/api/oauth/token", "/api/oauth/revoke", "/api/mcp"]);

/**
 * Changes made with a session cookie must come from the instance's own origin, a TRUSTED_ORIGINS
 * entry or the Android app (expo-origin "trackalizer://"). Browsers send Origin (and
 * Sec-Fetch-Site) with every cross-origin change, so a request without either is no browser
 * request from another site (e.g. older app versions) and passes.
 */
function originCheck(env: Env): MiddlewareHandler<AppEnv> {
  const allowed = new Set([new URL(env.PUBLIC_URL).origin, ...env.TRUSTED_ORIGINS.map((o) => (URL.canParse(o) ? new URL(o).origin : o))]);
  const trusted = (origin: string) => origin.startsWith("trackalizer://") || (URL.canParse(origin) && allowed.has(new URL(origin).origin));
  return async (c, next) => {
    const method = c.req.method;
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") return next();
    if (!c.req.header("cookie") || BEARER_PATHS.has(c.req.path) || (c.env as InternalBindings | undefined)?.internalUser) return next();
    const origin = c.req.header("origin") ?? c.req.header("expo-origin");
    const site = c.req.header("sec-fetch-site");
    const ok = origin !== undefined ? trusted(origin) : site !== "cross-site" && site !== "same-site";
    return ok ? next() : c.json({ error: "invalid_origin" }, 403);
  };
}

const bodyLimitExceptUploads: MiddlewareHandler = (c, next) => (LARGE_UPLOADS.has(c.req.path) ? next() : defaultBodyLimit(c, next));

/**
 * The request log without query strings (search texts, OAuth codes) and without the calendar feed's
 * secret token in its path.
 */
export function logLine(message: string, ...rest: string[]) {
  console.log(message.replace(/(\/api\/calendar\/feed\/)[^\s.?]+/, "$1…").replace(/\?\S*/, ""), ...rest);
}

/**
 * What the web app may load: everything from its own origin; images also as data: (QR code) and
 * blob: (photo previews); no plugins, no framing, forms only to itself.
 */
const CONTENT_SECURITY_POLICY = {
  defaultSrc: ["'self'"],
  scriptSrc: ["'self'"],
  styleSrc: ["'self'"],
  imgSrc: ["'self'", "data:", "blob:"],
  connectSrc: ["'self'"],
  objectSrc: ["'none'"],
  baseUri: ["'self'"],
  frameAncestors: ["'none'"],
  formAction: ["'self'"],
};

export function createApp(db: Db, env: Env, deps: AppDeps = {}) {
  const authSecret = resolveAuthSecret(db, env.AUTH_SECRET, env.DATABASE_PATH);
  // Origins a passkey sign-in may come from: the web address and, once an APK is uploaded, the
  // Android app (its signing key) – kept up to date in place, the passkey plugin reads it per request
  const passkeyOrigins = [new URL(env.PUBLIC_URL).origin];
  const setupCode = createSetupCode(db, env.SETUP_TOKEN);
  const auth = createAuth(db, env, authSecret, passkeyOrigins, { rateLimit: deps.authRateLimit, setupCode });
  const secrets = new SecretBox(authSecret);
  const ai = new AiService(db, secrets, deps.anthropic);
  const polar = new PolarService(db, secrets, env.PUBLIC_URL, deps.polarFetch);
  const paperless = new PaperlessService(db, secrets, deps.paperlessFetch);
  const depotOrders = new DepotOrderService(db, paperless);
  const bookingSource = new BookingSourceService(db, secrets, deps.bookingSourceFetch, (me) => depotOrders.syncQuietly(me));
  // Snapshots are written next to the database (a local disk with room for it) before they are
  // copied to the backup directory, which may be a network share
  const backups = new BackupService(db, env.BACKUP_PATH, {
    tmpDir: env.DATABASE_PATH === ":memory:" ? tmpdir() : dirname(resolve(env.DATABASE_PATH)),
    ...deps.backup,
  });
  const calendars = new CalendarService(db, deps.calendarFetch);
  const prices = new PriceService(db, deps.priceFetch);
  const android = new AndroidAppService(env.APP_PATH, env.PUBLIC_URL);
  const refreshAppOrigin = async () => {
    const appOrigin = androidPasskeyOrigin((await android.info()).certSha256 ?? null);
    passkeyOrigins.splice(1, passkeyOrigins.length - 1, ...(appOrigin ? [appOrigin] : []));
  };
  void refreshAppOrigin();
  const updates = new AppUpdateService(env.UPDATES_PATH, env.PUBLIC_URL);
  const off = deps.openFoodFacts ?? new OpenFoodFacts();
  const offReports = new OffReportService(db, secrets, new OffWriter(deps.offWriteFetch), deps.offLookupGapMs);

  const oauth = oauthUrls(env.PUBLIC_URL);
  const trustedProxies = proxyList(env.TRUSTED_PROXIES);
  const api = new Hono<AppEnv>()
    // Body limits come first, so no handler reads more than this; the small ones before the default
    .use("/auth/*", publicBodyLimit)
    .use("/oauth/*", publicBodyLimit)
    .use("/mcp", publicBodyLimit)
    .use(bodyLimitExceptUploads)
    .use(originCheck(env))
    .use(async (c, next) => {
      c.set("db", db);
      c.set("trustedProxies", trustedProxies);
      // Requests the MCP endpoint makes on behalf of a token's user (never set from outside)
      const internalUser = (c.env as InternalBindings | undefined)?.internalUser;
      if (internalUser) c.set("user", internalUser);
      else c.set("user", (await auth.api.getSession({ headers: clientHeaders(c) }))?.user ?? null);
      await next();
    })
    .get("/health", (c) => c.json({ status: "ok" }))
    // Public: whether the login page offers "create account" (only for the first account), and
    // the configured address – the login page warns when it is opened under another one
    .get("/signup", (c) => c.json({ open: isSignupOpen(db), origin: new URL(env.PUBLIC_URL).origin }))
    .on(["GET", "POST"], "/auth/*", (c) => auth.handler(withAppOrigin(withClientAddress(c))))
    .route("/measurements", measurementRoutes)
    .route("/foods", foodRoutes(off))
    .route("/off", offRoutes(offReports))
    .route("/diary", diaryRoutes)
    .route("/goals", goalRoutes)
    .route("/insights", insightRoutes)
    .route("/recipes", recipeRoutes)
    .route("/dishes", dishRoutes)
    .route("/polar", polarRoutes(polar))
    .route("/exercises", exerciseRoutes)
    .route("/ai", aiRoutes(ai))
    .route("/paperless", paperlessRoutes(paperless, ai, depotOrders))
    .route("/booking-source", bookingSourceRoutes(bookingSource))
    .route("/profile", profileRoutes)
    .route("/backups", backupRoutes(backups))
    .route("/jobs", jobRoutes)
    .route("/android", androidRoutes(android, refreshAppOrigin))
    .route("/updates", updateRoutes(updates))
    .route("/users", userRoutes)
    .route("/import", importRoutes)
    .route("/contacts", contactRoutes)
    .route("/ledgers", ledgerRoutes)
    .route("/shopping", shoppingRoutes)
    .route("/receipts", receiptRoutes(ai))
    .route("/products", productRoutes)
    .route("/stock", stockRoutes)
    .route("/vehicles", vehicleRoutes)
    .route("/inventory", inventoryRoutes(paperless))
    .route("/budget/portfolios/price-fetch", priceFetchRoutes(prices))
    .route("/budget/portfolios", portfolioRoutes)
    .route("/budget/contracts", contractRoutes)
    .route("/budget/pensions", pensionRoutes)
    .route("/budget", budgetRoutes)
    // The feed is public (secret token in the address); registered before the signed-in routes
    .route("/calendar/feed", calendarFeedRoutes)
    .route("/calendar", calendarRoutes(calendars, env.PUBLIC_URL))
    .route("/tokens", tokenRoutes)
    .route("/oauth", oauthRoutes(db, oauth))
    .route("/mcp/settings", mcpSettingRoutes);

  api.route(
    "/mcp",
    mcpEndpoint(db, oauth, async (path, token, init) => {
      const bindings: InternalBindings = { internalUser: token.user };
      const res = await api.request(
        path,
        init ? { method: init.method, headers: { "content-type": "application/json" }, body: init.body === undefined ? undefined : JSON.stringify(init.body) } : undefined,
        bindings,
      );
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null };
    }),
  );

  const app = new Hono().use(logger(logLine)).use(secureHeaders({ contentSecurityPolicy: CONTENT_SECURITY_POLICY })).route("/api", api);
  // OAuth discovery for MCP clients that sign in (claude.ai, ChatGPT)
  app.route("/.well-known", oauthDiscovery(oauth));

  // Digital Asset Links: lets the Android app (package and signing key of the uploaded APK) use
  // this domain's passkeys. Android fetches it from https://<domain>/.well-known/assetlinks.json.
  app.get("/.well-known/assetlinks.json", async (c) => {
    const info = await android.info();
    if (!info.packageName || !info.certSha256 || isTemplateDebugCert(info.certSha256)) return c.json([]);
    return c.json([
      {
        relation: ["delegate_permission/common.get_login_creds", "delegate_permission/common.handle_all_urls"],
        target: { namespace: "android_app", package_name: info.packageName, sha256_cert_fingerprints: [info.certSha256] },
      },
    ]);
  });

  // Serve the built web app (single page application) when available.
  const webDist = resolve(env.WEB_DIST);
  const indexFile = resolve(webDist, "index.html");
  if (existsSync(indexFile)) {
    const indexHtml = readFileSync(indexFile, "utf8");
    app.use("/*", serveStatic({ root: webDist }));
    app.get("*", (c) => (c.req.path.startsWith("/api/") ? c.notFound() : c.html(indexHtml)));
  }

  return { app, api, auth, setupCode, backups, ai, polar, calendars, prices, offReports, depotOrders };
}

export type ApiType = ReturnType<typeof createApp>["api"];
