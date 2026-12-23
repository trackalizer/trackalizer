import { serve } from "@hono/node-server";
import { createDb, runMigrations } from "@trackalizer/db";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

// Everything the server writes (database, backups, uploads) is for its own user only
process.umask(0o077);

const env = loadEnv();
const db = createDb(env.DATABASE_PATH);
runMigrations(db);

const { app, backups, polar, calendars, prices, offReports, depotOrders, setupCode } = createApp(db, env);
// No account yet: the first one (the admin) needs this code, so only whoever sees the log can create it
if (setupCode) {
  console.log(
    env.SETUP_TOKEN
      ? "No account yet. Create the first one with the setup code from SETUP_TOKEN."
      : `No account yet. Setup code for the first account: ${setupCode}`,
  );
}
backups.schedule();
polar.start();
calendars.start();
prices.start();
offReports.start();
depotOrders.start();

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  console.log(`Trackalizer listening on port ${info.port}, public URL ${env.PUBLIC_URL}`);
});

function shutdown() {
  backups.stop();
  polar.stop();
  calendars.stop();
  prices.stop();
  offReports.stop();
  depotOrders.stop();
  server.close(() => {
    db.sqlite.close();
    process.exit(0);
  });
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
