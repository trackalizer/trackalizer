import { safeNextPath } from "@trackalizer/shared";
import { createRootRoute, createRoute, createRouter, redirect } from "@tanstack/react-router";
import { AppLayout } from "./pages/AppLayout.tsx";
import { InsightsPage } from "./pages/InsightsPage.tsx";
import { ActivityPage } from "./pages/ActivityPage.tsx";
import { BodyPage } from "./pages/BodyPage.tsx";
import { CALENDAR_VIEWS, CalendarPage } from "./pages/CalendarPage.tsx";
import { CalendarSettingsPage } from "./pages/CalendarSettingsPage.tsx";
import { ContactsPage } from "./pages/ContactsPage.tsx";
import { LedgersPage } from "./pages/LedgersPage.tsx";
import { VehiclePage, VehiclesPage } from "./pages/VehiclesPage.tsx";
import { InventoryItemPage, InventoryPage } from "./pages/InventoryPage.tsx";
import { BudgetAccountsPage, BudgetBookingsPage, BudgetCategoriesPage, BudgetPage, BudgetRulesPage } from "./pages/BudgetPage.tsx";
import { BudgetLimitsPage } from "./pages/BudgetLimitsPage.tsx";
import { BudgetAssetsPage } from "./pages/BudgetAssetsPage.tsx";
import { BudgetPensionsPage } from "./pages/BudgetPensionsPage.tsx";
import { BudgetContractsPage } from "./pages/BudgetContractsPage.tsx";
import { BudgetPortfoliosPage, DEPOT_VIEWS, type DepotView } from "./pages/BudgetPortfoliosPage.tsx";
import { ShoppingPage } from "./pages/ShoppingPage.tsx";
import { ReceiptsPage } from "./pages/ReceiptsPage.tsx";
import { ReceiptPage } from "./pages/ReceiptPage.tsx";
import { PricesPage } from "./pages/PricesPage.tsx";
import { StockPage } from "./pages/StockPage.tsx";
import type { CalendarView } from "./lib/calendar.ts";
import { DashboardPage } from "./pages/DashboardPage.tsx";
import { FOODS_LISTS, FoodsPage, type FoodsListKey } from "./pages/FoodsPage.tsx";
import { GoalsPage } from "./pages/GoalsPage.tsx";
import { LoginPage } from "./pages/LoginPage.tsx";
import { MonthPage } from "./pages/MonthPage.tsx";
import { NutritionPage } from "./pages/NutritionPage.tsx";
import { RecipePage } from "./pages/RecipePage.tsx";
import {
  ProfileAccountPage,
  ProfileAreasPage,
  ProfileAiEstimatePage,
  ProfileAiLabelPage,
  ProfileAiBodyPage,
  ProfileAiDatesPage,
  ProfileAiReceiptPage,
  ProfileAiVehiclePage,
  ProfileAiStatementPage,
  ProfileTokensPage,
  ProfilePolarPage,
  ProfilePaperlessPage,
  ProfileBookingSourcePage,
  ProfileOffPage,
  ProfileConnectionsPage, ProfileImportPage,
  ProfileAiPage,
  ProfileBodyPage,
  ProfileLayout,
  ProfileSecurityPage,
  ProfileSessionsPage,
  ProfileAppPage,
} from "./pages/ProfilePage.tsx";
import { SystemAppPage, SystemBackupPage, SystemLayout, SystemLogPage, SystemConnectionsPage, SystemMcpPage, SystemPolarPage, SystemSecuritiesPage, SystemUsersPage } from "./pages/SystemPage.tsx";
import { WeekPage } from "./pages/WeekPage.tsx";
import { OAuthAuthorizePage } from "./pages/OAuthAuthorizePage.tsx";

const rootRoute = createRootRoute();

/** ?next=/path: where to go after signing in (only paths of this site). */
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: LoginPage,
  validateSearch: (s: Record<string, unknown>): { next?: string } => {
    const next = typeof s.next === "string" ? safeNextPath(s.next, window.location.origin) : null;
    // `next: undefined` (not left out) also replaces an unchecked value from the root route's search
    return { next: next ?? undefined };
  },
});
/** OAuth consent for MCP clients (claude.ai, ChatGPT): outside the app layout, signs in on its own. */
const oauthAuthorizeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/oauth/authorize", component: OAuthAuthorizePage });

const appRoute = createRoute({ getParentRoute: () => rootRoute, id: "app", component: AppLayout });
const dashboardRoute = createRoute({ getParentRoute: () => appRoute, path: "/", component: DashboardPage });
/** Optional ?date=YYYY-MM-DD of the day, week and month views. */
const validateDateSearch = (search: Record<string, unknown>): { date?: string } =>
  typeof search.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(search.date) ? { date: search.date } : {};

export const nutritionRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/nutrition",
  component: NutritionPage,
  validateSearch: validateDateSearch,
});
const weekRoute = createRoute({ getParentRoute: () => appRoute, path: "/nutrition/week", component: WeekPage, validateSearch: validateDateSearch });
const monthRoute = createRoute({ getParentRoute: () => appRoute, path: "/nutrition/month", component: MonthPage, validateSearch: validateDateSearch });
const foodsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/nutrition/foods",
  component: FoodsPage,
  validateSearch: (search: Record<string, unknown>): { list?: FoodsListKey } =>
    FOODS_LISTS.includes(search.list as FoodsListKey) ? { list: search.list as FoodsListKey } : {},
});
const recipeRoute = createRoute({ getParentRoute: () => appRoute, path: "/nutrition/recipes/$id", component: RecipePage });
const bodyRoute = createRoute({ getParentRoute: () => appRoute, path: "/body", component: BodyPage });
const activityRoute = createRoute({ getParentRoute: () => appRoute, path: "/activity", component: ActivityPage });
const insightsRoute = createRoute({ getParentRoute: () => appRoute, path: "/insights", component: InsightsPage });
const calendarRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/calendar",
  component: CalendarPage,
  validateSearch: (search: Record<string, unknown>): { date?: string; view?: CalendarView } => ({
    ...validateDateSearch(search),
    ...(CALENDAR_VIEWS.includes(search.view as CalendarView) ? { view: search.view as CalendarView } : {}),
  }),
});
const calendarSettingsRoute = createRoute({ getParentRoute: () => appRoute, path: "/calendar/settings", component: CalendarSettingsPage });
const contactsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/contacts",
  component: ContactsPage,
  validateSearch: (search: Record<string, unknown>): { id?: string } => (typeof search.id === "string" ? { id: search.id } : {}),
});
const ledgersRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/ledgers",
  component: LedgersPage,
  validateSearch: (search: Record<string, unknown>): { id?: string } => (typeof search.id === "string" ? { id: search.id } : {}),
});
const shoppingRoute = createRoute({ getParentRoute: () => appRoute, path: "/shopping", component: ShoppingPage });
const receiptsRoute = createRoute({ getParentRoute: () => appRoute, path: "/shopping/receipts", component: ReceiptsPage });
const receiptRoute = createRoute({ getParentRoute: () => appRoute, path: "/shopping/receipts/$id", component: ReceiptPage });
const stockRoute = createRoute({ getParentRoute: () => appRoute, path: "/shopping/stock", component: StockPage });
const pricesRoute = createRoute({ getParentRoute: () => appRoute, path: "/shopping/prices", component: PricesPage });
const vehiclesRoute = createRoute({ getParentRoute: () => appRoute, path: "/vehicles", component: VehiclesPage });
const vehicleRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/vehicles/$id",
  component: VehiclePage,
  validateSearch: (search: Record<string, unknown>): { tab?: string } => (typeof search.tab === "string" ? { tab: search.tab } : {}),
});
const inventoryRoute = createRoute({ getParentRoute: () => appRoute, path: "/inventory", component: InventoryPage });
const inventoryItemRoute = createRoute({ getParentRoute: () => appRoute, path: "/inventory/$id", component: InventoryItemPage });
const strings = (search: Record<string, unknown>, keys: string[]) =>
  Object.fromEntries(keys.flatMap((k) => (typeof search[k] === "string" && search[k] ? [[k, search[k] as string]] : [])));
const budgetRoute = createRoute({ getParentRoute: () => appRoute, path: "/finance", component: BudgetPage, validateSearch: (s: Record<string, unknown>): { month?: string; span?: string } => strings(s, ["month", "span"]) });
const budgetBookingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/finance/bookings",
  component: BudgetBookingsPage,
  validateSearch: (s: Record<string, unknown>): { month?: string; span?: string; account?: string; category?: string; q?: string } => strings(s, ["month", "span", "account", "category", "q"]),
});
const budgetLimitsRoute = createRoute({ getParentRoute: () => appRoute, path: "/finance/limits", component: BudgetLimitsPage, validateSearch: (s: Record<string, unknown>): { month?: string } => strings(s, ["month"]) });
const budgetAccountsRoute = createRoute({ getParentRoute: () => appRoute, path: "/finance/accounts", component: BudgetAccountsPage });
const budgetAssetsRoute = createRoute({ getParentRoute: () => appRoute, path: "/finance/assets", component: BudgetAssetsPage });
const budgetPensionsRoute = createRoute({ getParentRoute: () => appRoute, path: "/finance/pensions", component: BudgetPensionsPage });
const budgetContractsRoute = createRoute({ getParentRoute: () => appRoute, path: "/finance/contracts", component: BudgetContractsPage });
const budgetPortfoliosRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/finance/portfolios",
  component: BudgetPortfoliosPage,
  validateSearch: (search: Record<string, unknown>): { view?: DepotView; portfolio?: string } => ({
    ...(DEPOT_VIEWS.includes(search.view as DepotView) ? { view: search.view as DepotView } : {}),
    ...(typeof search.portfolio === "string" && search.portfolio ? { portfolio: search.portfolio } : {}),
  }),
});
const budgetCategoriesRoute = createRoute({ getParentRoute: () => appRoute, path: "/finance/categories", component: BudgetCategoriesPage });
const budgetRulesRoute = createRoute({ getParentRoute: () => appRoute, path: "/finance/rules", component: BudgetRulesPage });
// The area was called "budget": old links and bookmarks lead to the same page under /finance
const legacyBudgetRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/budget/$",
  beforeLoad: ({ location }) => {
    throw redirect({ href: location.href.replace(/^\/budget/, "/finance"), replace: true });
  },
});
const legacyBudgetRootRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/budget",
  beforeLoad: ({ location }) => {
    throw redirect({ href: location.href.replace(/^\/budget/, "/finance"), replace: true });
  },
});
const goalsRoute = createRoute({ getParentRoute: () => appRoute, path: "/nutrition/goals", component: GoalsPage });

// Profile and system settings: layout with sub-pages; the bare path opens the first one.
const profileRoute = createRoute({ getParentRoute: () => appRoute, path: "/profile", component: ProfileLayout });
const profileIndexRoute = createRoute({
  getParentRoute: () => profileRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/profile/account", replace: true });
  },
});
const profileAccountRoute = createRoute({ getParentRoute: () => profileRoute, path: "/account", component: ProfileAccountPage });
const profileAreasRoute = createRoute({ getParentRoute: () => profileRoute, path: "/areas", component: ProfileAreasPage });
const profileBodyRoute = createRoute({ getParentRoute: () => profileRoute, path: "/body", component: ProfileBodyPage });
const profileSecurityRoute = createRoute({ getParentRoute: () => profileRoute, path: "/security", component: ProfileSecurityPage });

const profileAppRoute = createRoute({ getParentRoute: () => profileRoute, path: "/app", component: ProfileAppPage });
const profileSessionsRoute = createRoute({ getParentRoute: () => profileRoute, path: "/sessions", component: ProfileSessionsPage });
const profileAiRoute = createRoute({ getParentRoute: () => profileRoute, path: "/ai", component: ProfileAiPage });
const profileAiEstimateRoute = createRoute({ getParentRoute: () => profileRoute, path: "/ai/estimate", component: ProfileAiEstimatePage });
const profileAiLabelRoute = createRoute({ getParentRoute: () => profileRoute, path: "/ai/label", component: ProfileAiLabelPage });
const profileAiBodyRoute = createRoute({ getParentRoute: () => profileRoute, path: "/ai/body", component: ProfileAiBodyPage });
const profileAiDatesRoute = createRoute({ getParentRoute: () => profileRoute, path: "/ai/dates", component: ProfileAiDatesPage });
const profileAiReceiptRoute = createRoute({ getParentRoute: () => profileRoute, path: "/ai/receipt", component: ProfileAiReceiptPage });
const profileAiVehicleRoute = createRoute({ getParentRoute: () => profileRoute, path: "/ai/vehicle", component: ProfileAiVehiclePage });
const profileAiStatementRoute = createRoute({ getParentRoute: () => profileRoute, path: "/ai/statement", component: ProfileAiStatementPage });
const profileConnectionsRoute = createRoute({ getParentRoute: () => profileRoute, path: "/connections", component: ProfileConnectionsPage });
const profilePaperlessRoute = createRoute({ getParentRoute: () => profileRoute, path: "/connections/paperless", component: ProfilePaperlessPage });
const profileBookingSourceRoute = createRoute({ getParentRoute: () => profileRoute, path: "/connections/booking-source", component: ProfileBookingSourcePage });
const profileOffRoute = createRoute({ getParentRoute: () => profileRoute, path: "/connections/openfoodfacts", component: ProfileOffPage });
const profileImportRoute = createRoute({ getParentRoute: () => profileRoute, path: "/connections/myfitnesspal", component: ProfileImportPage });
/** A page that moved: the old address (bookmarks, links in older app versions) goes to the new one, query kept. */
const moved = (parent: typeof profileRoute | typeof systemRoute, from: string, to: string) =>
  createRoute({
    getParentRoute: () => parent,
    path: from.slice(from.indexOf("/", 1)),
    beforeLoad: ({ location }) => {
      throw redirect({ href: location.href.replace(from, to), replace: true });
    },
  });
const profileTokensRoute = createRoute({ getParentRoute: () => profileRoute, path: "/tokens", component: ProfileTokensPage });
// Polar sends the browser back here with ?connected=1 or ?error=<code>
const profilePolarRoute = createRoute({
  getParentRoute: () => profileRoute,
  path: "/connections/polar",
  component: ProfilePolarPage,
  validateSearch: (search: Record<string, unknown>): { connected?: string; error?: string } => ({
    ...(typeof search.connected === "string" || typeof search.connected === "number" ? { connected: String(search.connected) } : {}),
    ...(typeof search.error === "string" ? { error: search.error } : {}),
  }),
});

const systemRoute = createRoute({ getParentRoute: () => appRoute, path: "/system", component: SystemLayout });
const systemIndexRoute = createRoute({
  getParentRoute: () => systemRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/system/users", replace: true });
  },
});
const systemBackupRoute = createRoute({ getParentRoute: () => systemRoute, path: "/backup", component: SystemBackupPage });
const systemAppRoute = createRoute({ getParentRoute: () => systemRoute, path: "/app", component: SystemAppPage });
const systemConnectionsRoute = createRoute({ getParentRoute: () => systemRoute, path: "/connections", component: SystemConnectionsPage });
const systemMcpRoute = createRoute({ getParentRoute: () => systemRoute, path: "/connections/mcp", component: SystemMcpPage });
const systemPolarRoute = createRoute({ getParentRoute: () => systemRoute, path: "/connections/polar", component: SystemPolarPage });
const systemSecuritiesRoute = createRoute({ getParentRoute: () => systemRoute, path: "/connections/securities", component: SystemSecuritiesPage });
const movedRoutes = [
  moved(profileRoute, "/profile/polar", "/profile/connections/polar"),
  moved(profileRoute, "/profile/paperless", "/profile/connections/paperless"),
  moved(profileRoute, "/profile/openfoodfacts", "/profile/connections/openfoodfacts"),
  moved(profileRoute, "/profile/import", "/profile/connections/myfitnesspal"),
];
const movedSystemRoutes = [moved(systemRoute, "/system/polar", "/system/connections/polar"), moved(systemRoute, "/system/mcp", "/system/connections/mcp")];
const systemUsersRoute = createRoute({ getParentRoute: () => systemRoute, path: "/users", component: SystemUsersPage });
const systemLogRoute = createRoute({ getParentRoute: () => systemRoute, path: "/log", component: SystemLogPage });

const routeTree = rootRoute.addChildren([
  oauthAuthorizeRoute,
  loginRoute,
  appRoute.addChildren([
    dashboardRoute,
    nutritionRoute, weekRoute, monthRoute, foodsRoute, recipeRoute, goalsRoute, bodyRoute, activityRoute,
    insightsRoute,
    calendarRoute, calendarSettingsRoute, contactsRoute, ledgersRoute, shoppingRoute, receiptsRoute, receiptRoute, stockRoute, pricesRoute, vehiclesRoute, vehicleRoute, inventoryRoute, inventoryItemRoute, budgetRoute, budgetBookingsRoute, budgetLimitsRoute, budgetAccountsRoute, budgetAssetsRoute, budgetContractsRoute, budgetPensionsRoute, budgetPortfoliosRoute, budgetCategoriesRoute, budgetRulesRoute, legacyBudgetRootRoute, legacyBudgetRoute,
    profileRoute.addChildren([
      profileIndexRoute, profileAccountRoute, profileAreasRoute, profileBodyRoute, profileSecurityRoute,
      profileSessionsRoute,
    profileAppRoute,
      profileAiRoute, profileAiEstimateRoute, profileAiLabelRoute, profileAiBodyRoute, profileAiDatesRoute, profileAiReceiptRoute, profileAiVehicleRoute, profileAiStatementRoute,
      profileTokensRoute, profileConnectionsRoute, profilePolarRoute, profilePaperlessRoute, profileBookingSourceRoute, profileOffRoute, profileImportRoute, ...movedRoutes,
    ]),
    systemRoute.addChildren([systemIndexRoute, systemBackupRoute, systemAppRoute, systemConnectionsRoute, systemMcpRoute, systemPolarRoute, systemSecuritiesRoute, systemUsersRoute, systemLogRoute, ...movedSystemRoutes]),
  ]),
]);

export const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
