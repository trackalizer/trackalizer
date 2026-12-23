import { today } from "./nutrition.ts";
import { periodQuery } from "@trackalizer/shared";
import type {
  SecurityDataSettings,
  OffCaseDto,
  OffPhotoInput,
  OffPhotoKind,
  OffSendInput,
  OffSendResultDto,
  OffSettingsDto,
  OffSettingsInput,
  BudgetAccountDto,
  BudgetAccountInput,
  BudgetAssetDto,
  PensionClaimDto,
  PensionClaimInput,
  PensionImportDto,
  PensionsDto,
  PensionDeductions,
  PensionValueInput,
  ContractDto,
  ContractInput,
  ContractsDto,
  BudgetAssetInput,
  BudgetAssetValueInput,
  BudgetNetWorthDto,
  PortfolioDto,
  PortfolioDashboardDto,
  PortfolioTxDto,
  PortfolioImportResult,
  PortfolioInput,
  SecurityPriceInput,
  BookingSourceBankDto,
  BookingSourceFetchDto,
  BookingSourceFetchInput,
  BookingSourceImportDto,
  BookingSourceSettingsDto,
  BookingSourceSettingsInput,
  PaperlessSettingsDto,
  PaperlessSettingsInput,
  PaperlessTestDto,
  BankStatementsDto,
  BankStatementReadDto,
  BankStatementImportInput,
  BankStatementImportDto,
  PendingOrdersSyncDto,
  PortfolioStatementSyncDto,
  PortfolioTaxesDto,
  TaxYearInput,
  ExemptionInput,
  SecurityCategoryInput,
  BudgetBookingDto,
  BudgetBookingInput,
  BudgetBookingUpdate,
  BudgetCategoryDto,
  BudgetImportDto,
  BudgetImportInput,
  BudgetImportResultDto,
  BudgetMonthDto,
  BudgetLimitInput,
  BudgetLimitsDto,
  BudgetPeriodDto,
  BudgetPeriod,
  BudgetRuleDto,
  BudgetRuleInput,
  BudgetRuleSuggestionDto,
  StockCountInput,
  StockCreateInput,
  StockDetailDto,
  StockItemDto,
  StockSettingsInput,
  StockTakeDto,
  StockTakeInput,
  ManualPriceInput,
  PriceHistoryDto,
  PriceItemDto,
  ProductDto,
  ProductInput,
  ReceiptDoneDto,
  ReceiptBookingCandidateDto,
  FuelBookingCandidateDto,
  BookingFuelCandidateDto,
  FuelFromBookingInput,
  BookingReceiptCandidateDto,
  ReceiptDto,
  ReceiptLineInput,
  ReceiptScanInput,
  ReceiptSummaryDto,
  ReceiptUpdateInput,
  AiDatesDto,
  AiDatesInput,
  CalendarDto,
  CalendarFeedDto,
  CalendarInput,
  ContactDto,
  ContactInput,
  LedgerChargeInput,
  TripCancelInput,
  TripInput,
  TripUpdateInput,
  VehicleDetailDto,
  VehicleDto,
  VehicleInput,
  VehicleModeInput,
  VehicleReminderDoneInput,
  InventoryBookingCandidateDto,
  InventoryDetailDto,
  InventoryDocumentInput,
  InventoryDocumentRole,
  InventoryItemDto,
  InventoryItemInput,
  InventoryReceiptDto,
  InventoryTaskDoneInput,
  InventoryTaskInput,
  PaperlessDocumentsDto,
  PaperlessQuery,
  LedgerDetailDto,
  LedgerDto,
  LedgerEntryInput,
  LedgerInput,
  AddShoppingItemDto,
  ShopDto,
  ShopInput,
  ShoppingItemDto,
  ShoppingItemInput,
  ShoppingListDto,
  ShoppingSuggestionDto,
  ShoppingBookInput,
  CreateCalendarInput,
  EventDto,
  EventInput,
  OccurrenceDto,
  WasteNextDto,
  WasteProviderDto,
  SyncStatusDto,
  ExerciseDto,
  MfpImportQuery,
  MfpImportResultDto,
  MfpImportStatusDto,
  PolarClientInput,
  PolarStatusDto,
  PolarSyncResultDto,
  AreaSetting,
  CopyDishInput,
  CreateDishInput,
  DishDto,
  LogDishInput,
  UpdateDishInput,
  AiEstimateDto,
  AiEstimateInput,
  AiFeature,
  AiFeatureSettings,
  AiLabelDto,
  AiLabelInput,
  AiSettingsDto,
  AndroidAppDto,
  ApiTokenDto, OAuthDecisionInput, OAuthRequestDto,
  AppCodeUpdateDto,
  CreateApiTokenInput,
  UpdateApiTokenInput,
  CreatedApiTokenDto,
  McpSettingsInput,
  McpLogEntryDto,
  McpAdminLogDto,
  JobName,
  JobRunDto,
  McpSettingsDto,
  LoginEventDto,
  SessionDto,
  AiSettingsInput,
  AiTestResultDto,
  BackupOverviewDto,
  BackupRunDto,
  BackupSettings,
  CopyEntriesInput,
  CreateEntryInput,
  CreateFoodInput,
  CreateMeasurementInput,
  DiaryDayDto,
  DiaryEntryDto,
  FoodDto,
  FoodList,
  GoalsDto,
  InsightsDto,
  InsightSettings,
  InsightWeeks,
  MeasurementDto,
  MetricKey,
  PeriodSummaryDto,
  Profile,
  ProfileInput,
  QuickEntryInput,
  RecipeDto,
  RecipeInput,
  SaveGoalsInput,
  TargetsDto,
  UpdateEntryInput,
  UserAdminDto,
} from "@trackalizer/shared";

/** Error from our API: `code` is an error code that the UI translates (see i18n/errors.ts). */
export class ApiError extends Error {
  status: number;
  code: string;
  params: Record<string, unknown>;
  constructor(status: number, code: string, params: Record<string, unknown> = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.params = params;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    credentials: "include",
    headers: { "content-type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {
      error?: string;
      issues?: { message: string; params?: Record<string, unknown> }[];
    };
    // Validation issues carry their own code (e.g. "out_of_range") when the schema defines one.
    const issue = body.issues?.[0];
    if (issue && /^[a-z_]+$/.test(issue.message)) throw new ApiError(res.status, issue.message, issue.params);
    throw new ApiError(res.status, body.error ?? "unknown");
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

export const api = {
  /** `categories`: e.g. "body" or "activity,vitals,sleep" (daily device values). */
  /** `daily`: true = only daily device values (activity), false = only weighing values. */
  listMeasurements: (metric?: MetricKey, limit = 500, categories?: string, daily?: boolean) =>
    request<MeasurementDto[]>(
      `/measurements?limit=${limit}${metric ? `&metric=${encodeURIComponent(metric)}` : ""}${categories ? `&categories=${categories}` : ""}${daily === undefined ? "" : `&daily=${daily}`}`,
    ),
  createMeasurement: (input: CreateMeasurementInput) =>
    request<MeasurementDto>("/measurements", { method: "POST", body: JSON.stringify(input) }),
  deleteMeasurement: (id: string) => request<void>(`/measurements/${id}`, { method: "DELETE" }),

  /** Own foods and cached products; empty query = recently used. */
  searchFoods: (q: string, list: FoodList = "recent") =>
    request<FoodDto[]>(`/foods?q=${encodeURIComponent(q)}&list=${list}`),
  searchOpenFoodFacts: (q: string, lang: string) =>
    request<FoodDto[]>(`/foods/off?q=${encodeURIComponent(q)}&lang=${lang}`),
  foodByBarcode: (code: string, lang: string) =>
    request<FoodDto>(`/foods/barcode/${encodeURIComponent(code)}?lang=${lang}`),
  createFood: (input: CreateFoodInput) => request<FoodDto>("/foods", { method: "POST", body: JSON.stringify(input) }),
  updateFood: (id: string, input: CreateFoodInput) =>
    request<FoodDto>(`/foods/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  food: (id: string) => request<FoodDto>(`/foods/${encodeURIComponent(id)}`),
  deleteFood: (id: string) => request<void>(`/foods/${id}`, { method: "DELETE" }),
  setFavorite: (id: string, favorite: boolean) =>
    request<void>(`/foods/${id}/favorite`, { method: favorite ? "PUT" : "DELETE" }),

  summary: (from: string, to: string) => request<PeriodSummaryDto>(`/diary/summary?from=${from}&to=${to}&today=${today()}`),
  diary: (date: string) => request<DiaryDayDto>(`/diary?date=${date}&today=${today()}`),
  createEntry: (input: CreateEntryInput) =>
    request<DiaryEntryDto>("/diary", { method: "POST", body: JSON.stringify(input) }),
  quickEntry: (input: QuickEntryInput) =>
    request<DiaryEntryDto>("/diary/quick", { method: "POST", body: JSON.stringify(input) }),
  copyEntries: (input: CopyEntriesInput) =>
    request<DiaryEntryDto[]>("/diary/copy", { method: "POST", body: JSON.stringify(input) }),
  updateEntry: (id: string, input: UpdateEntryInput) =>
    request<DiaryEntryDto>(`/diary/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteEntry: (id: string) => request<void>(`/diary/${id}`, { method: "DELETE" }),
  deleteEntryGroup: (groupId: string) => request<void>(`/diary/groups/${groupId}`, { method: "DELETE" }),

  bodyProfile: () => request<Profile | null>("/profile/body"),
  areas: () => request<AreaSetting[]>("/profile/areas"),
  saveAreas: (areas: AreaSetting[]) => request<AreaSetting[]>("/profile/areas", { method: "PUT", body: JSON.stringify(areas) }),
  saveBodyProfile: (input: ProfileInput) =>
    request<Profile>("/profile/body", { method: "PUT", body: JSON.stringify(input) }),
  recipe: (id: string) => request<RecipeDto>(`/recipes/${id}`),
  createRecipe: (input: RecipeInput) => request<RecipeDto>("/recipes", { method: "POST", body: JSON.stringify(input) }),
  updateRecipe: (id: string, input: RecipeInput) =>
    request<RecipeDto>(`/recipes/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteRecipe: (id: string) => request<void>(`/recipes/${id}`, { method: "DELETE" }),

  dishes: (q = "") => request<DishDto[]>(`/dishes?q=${encodeURIComponent(q)}`),
  createDish: (input: CreateDishInput) => request<DishDto>("/dishes", { method: "POST", body: JSON.stringify(input) }),
  updateDish: (id: string, input: UpdateDishInput) =>
    request<DishDto>(`/dishes/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  copyDish: (id: string, input: CopyDishInput) =>
    request<DishDto>(`/dishes/${id}/copy`, { method: "POST", body: JSON.stringify(input) }),
  deleteDish: (id: string) => request<void>(`/dishes/${id}`, { method: "DELETE" }),
  logDish: (id: string, input: LogDishInput) =>
    request<DiaryEntryDto[]>(`/dishes/${id}/log`, { method: "POST", body: JSON.stringify(input) }),

  logins: () => request<LoginEventDto[]>("/profile/logins"),
  sessions: () => request<SessionDto[]>("/profile/sessions"),
  deleteSession: (id: string) => request<void>(`/profile/sessions/${id}`, { method: "DELETE" }),
  /** Public: whether a new account can be created (only the first one) and the configured address (PUBLIC_URL). */
  /** System → Users (admins). */
  users: () => request<UserAdminDto[]>("/users"),
  resetTwoFactor: (userId: string) => request<void>(`/users/${userId}/two-factor/reset`, { method: "POST" }),
  deleteUserTokens: (userId: string) => request<void>(`/users/${userId}/tokens`, { method: "DELETE" }),
  signupStatus: () => request<{ open: boolean; origin: string }>("/signup"),

  aiSettings: () => request<AiSettingsDto>("/ai/settings"),
  saveAiSettings: (input: AiSettingsInput) =>
    request<AiSettingsDto>("/ai/settings", { method: "PUT", body: JSON.stringify(input) }),
  saveAiFeature: (feature: AiFeature, input: AiFeatureSettings) =>
    request<AiSettingsDto>(`/ai/features/${feature}`, { method: "PUT", body: JSON.stringify(input) }),
  testAi: () => request<AiTestResultDto>("/ai/test", { method: "POST" }),
  aiEstimate: (input: AiEstimateInput) =>
    request<AiEstimateDto>("/ai/estimate", { method: "POST", body: JSON.stringify(input) }),
  aiLabel: (input: AiLabelInput) => request<AiLabelDto>("/ai/label", { method: "POST", body: JSON.stringify(input) }),
  aiDates: (input: AiDatesInput) => request<AiDatesDto>("/ai/dates", { method: "POST", body: JSON.stringify(input) }),

  goals: (date: string) => request<GoalsDto>(`/goals?date=${date}`),
  insights: (weeks: InsightWeeks) => request<InsightsDto>(`/insights?weeks=${weeks}&today=${today()}`),
  saveInsightSettings: (body: InsightSettings) => request<InsightSettings>("/insights/settings", { method: "PUT", body: JSON.stringify(body) }),
  saveGoals: (input: SaveGoalsInput) =>
    request<{ ok: true; targets: TargetsDto }>("/goals", { method: "PUT", body: JSON.stringify(input) }),

  /** Upload the (already resized) profile photo; returns the new `user.image` URL. */
  uploadPhoto: async (image: Blob) => {
    const res = await fetch("/api/profile/photo", {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": image.type },
      body: image,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(res.status, body.error ?? "unknown");
    }
    return (await res.json()) as { image: string };
  },
  deletePhoto: () => request<void>("/profile/photo", { method: "DELETE" }),

  androidApp: () => request<AndroidAppDto>("/android"),
  codeUpdate: () => request<AppCodeUpdateDto | null>("/updates/status"),
  uploadAndroidApp: async (file: File) => {
    const res = await fetch("/api/android", {
      method: "PUT",
      credentials: "include",
      headers: { "content-type": "application/octet-stream" },
      body: file,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(res.status, body.error ?? "unknown");
    }
    return (await res.json()) as AndroidAppDto;
  },
  deleteAndroidApp: () => request<void>("/android", { method: "DELETE" }),

  mfpImportStatus: () => request<MfpImportStatusDto>("/import/mfp"),
  /** Sends the export (ZIP or CSV); with `dryRun` only counts. */
  importMfp: async (file: File, query: MfpImportQuery) => {
    const params = new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)]));
    const res = await fetch(`/api/import/mfp?${params}`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/octet-stream" },
      body: file,
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      throw new ApiError(res.status, body.error ?? "unknown");
    }
    return (await res.json()) as MfpImportResultDto;
  },
  deleteMfpImport: () => request<void>("/import/mfp", { method: "DELETE" }),

  tokens: () => request<ApiTokenDto[]>("/tokens"),
  createToken: (input: CreateApiTokenInput) =>
    request<CreatedApiTokenDto>("/tokens", { method: "POST", body: JSON.stringify(input) }),
  updateToken: (id: string, input: UpdateApiTokenInput) =>
    request<ApiTokenDto>(`/tokens/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteToken: (id: string) => request<void>(`/tokens/${id}`, { method: "DELETE" }),
  /** OAuth consent page: what the app asks for, then the answer (where the browser goes next). */
  oauthRequest: (query: string) => request<OAuthRequestDto>(`/oauth/authorize?${query}`),
  oauthDecide: (input: OAuthDecisionInput) => request<{ redirect: string }>("/oauth/authorize", { method: "POST", body: JSON.stringify(input) }),
  syncStatus: (connector: string) => request<SyncStatusDto>(`/measurements/sync/${connector}`),
  offSettings: () => request<OffSettingsDto>("/off/settings"),
  saveOffSettings: (input: OffSettingsInput) => request<OffSettingsDto>("/off/settings", { method: "PUT", body: JSON.stringify(input) }),
  testOff: () => request<{ ok: true }>("/off/settings/test", { method: "POST" }),
  offCases: () => request<OffCaseDto[]>("/off/cases"),
  checkOffCase: (foodId: string, lang: string) => request<OffCaseDto>(`/off/cases/${foodId}/check?lang=${lang}`, { method: "POST" }),
  saveOffPhoto: (foodId: string, input: OffPhotoInput) => request<OffCaseDto>(`/off/cases/${foodId}/photos`, { method: "POST", body: JSON.stringify(input) }),
  deleteOffPhoto: (foodId: string, kind: OffPhotoKind) => request<OffCaseDto>(`/off/cases/${foodId}/photos/${kind}`, { method: "DELETE" }),
  sendOffCase: (foodId: string, input: OffSendInput) => request<OffSendResultDto>(`/off/cases/${foodId}/send`, { method: "POST", body: JSON.stringify(input) }),
  dismissOffCase: (foodId: string) => request<OffCaseDto>(`/off/cases/${foodId}/dismiss`, { method: "POST" }),
  reopenOffCase: (foodId: string) => request<OffCaseDto>(`/off/cases/${foodId}/reopen`, { method: "POST" }),
  /** Address of one of our photos (`v` changes when it is replaced). */
  offPhotoUrl: (foodId: string, kind: OffPhotoKind, v: string) => `/api/off/cases/${foodId}/photos/${kind}?v=${encodeURIComponent(v)}`,
  paperlessSettings: () => request<PaperlessSettingsDto>("/paperless/settings"),
  savePaperlessSettings: (input: PaperlessSettingsInput) => request<PaperlessSettingsDto>("/paperless/settings", { method: "PUT", body: JSON.stringify(input) }),
  testPaperless: () => request<PaperlessTestDto>("/paperless/test", { method: "POST" }),
  bookingSourceSettings: () => request<BookingSourceSettingsDto>("/booking-source/settings"),
  saveBookingSourceSettings: (input: BookingSourceSettingsInput) => request<BookingSourceSettingsDto>("/booking-source/settings", { method: "PUT", body: JSON.stringify(input) }),
  bookingSourceBanks: () => request<BookingSourceBankDto[]>("/booking-source/banks"),
  startBookingSourceFetch: (input: BookingSourceFetchInput) => request<{ id: string }>("/booking-source/fetches", { method: "POST", body: JSON.stringify(input) }),
  bookingSourceFetch: (id: string) => request<BookingSourceFetchDto>(`/booking-source/fetches/${id}`),
  importBookingSourceFetch: (id: string) => request<BookingSourceImportDto>(`/booking-source/fetches/${id}/import`, { method: "POST" }),
  cancelBookingSourceFetch: (id: string) => request<void>(`/booking-source/fetches/${id}`, { method: "DELETE" }),
  bankStatements: (accountId: string) => request<BankStatementsDto>(`/paperless/bank-statements/${accountId}`),
  readBankStatement: (accountId: string, documentId: number) => request<BankStatementReadDto>(`/paperless/bank-statements/${accountId}/${documentId}/read`, { method: "POST" }),
  importBankStatement: (accountId: string, input: BankStatementImportInput) =>
    request<BankStatementImportDto>(`/paperless/bank-statements/${accountId}/import`, { method: "POST", body: JSON.stringify(input) }),
  syncPendingOrders: () => request<PendingOrdersSyncDto>("/paperless/orders/sync", { method: "POST" }),
  syncPortfolioStatements: () => request<PortfolioStatementSyncDto>("/paperless/statements/sync", { method: "POST" }),
  securityDataSettings: () => request<SecurityDataSettings>("/budget/portfolios/price-fetch/settings"),
  saveSecurityDataSettings: (input: SecurityDataSettings) => request<SecurityDataSettings>("/budget/portfolios/price-fetch/settings", { method: "PUT", body: JSON.stringify(input) }),
  polar: () => request<PolarStatusDto>("/polar"),
  savePolarClient: (input: PolarClientInput) => request<PolarStatusDto>("/polar/client", { method: "PUT", body: JSON.stringify(input) }),
  syncPolar: () => request<PolarSyncResultDto>("/polar/sync", { method: "POST" }),
  disconnectPolar: () => request<void>("/polar/connection", { method: "DELETE" }),
  exercises: (limit = 20) => request<ExerciseDto[]>(`/exercises?limit=${limit}`),
  mcpSettings: () => request<McpSettingsDto>("/mcp/settings"),
  saveMcpSettings: (settings: McpSettingsInput) =>
    request<McpSettingsDto>("/mcp/settings", { method: "PUT", body: JSON.stringify(settings) }),
  /** Requests made with the own tokens. */
  mcpLog: () => request<McpLogEntryDto[]>("/tokens/log"),
  /** All MCP requests (admins), optionally only refused ones, plus blocked addresses. */
  jobLog: (q: { job?: JobName; failed?: boolean }) =>
    request<JobRunDto[]>(`/jobs?${new URLSearchParams({ ...(q.job ? { job: q.job } : {}), ...(q.failed ? { failed: "true" } : {}), limit: "200" })}`),
  mcpAdminLog: (refusedOnly: boolean) => request<McpAdminLogDto>(`/mcp/settings/log${refusedOnly ? "?refused=1" : ""}`),

  backups: () => request<BackupOverviewDto>("/backups"),
  updateBackupSettings: (settings: BackupSettings) =>
    request<BackupSettings>("/backups/settings", { method: "PUT", body: JSON.stringify(settings) }),
  /** Resolves with the run result, also when the backup failed (HTTP 500). */
  createBackup: async () => {
    const res = await fetch("/api/backups", { method: "POST", credentials: "include" });
    return (await res.json()) as BackupRunDto;
  },
  deleteBackup: (name: string) => request<void>(`/backups/${encodeURIComponent(name)}`, { method: "DELETE" }),
  backupDownloadUrl: (name: string) => `/api/backups/${encodeURIComponent(name)}/download`,
  contacts: (q = "") => request<ContactDto[]>(`/contacts${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  contact: (id: string) => request<ContactDto>(`/contacts/${id}`),
  createContact: (input: ContactInput) => request<ContactDto>("/contacts", { method: "POST", body: JSON.stringify(input) }),
  updateContact: (id: string, input: ContactInput) =>
    request<ContactDto>(`/contacts/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteContact: (id: string) => request<void>(`/contacts/${id}`, { method: "DELETE" }),

  ledgers: () => request<LedgerDto[]>(`/ledgers?today=${today()}`),
  ledger: (id: string) => request<LedgerDetailDto>(`/ledgers/${id}?today=${today()}`),
  createLedger: (input: LedgerInput) => request<LedgerDetailDto>("/ledgers", { method: "POST", body: JSON.stringify(input) }),
  updateLedger: (id: string, input: LedgerInput) => request<LedgerDto>(`/ledgers/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteLedger: (id: string) => request<void>(`/ledgers/${id}`, { method: "DELETE" }),
  createLedgerEntry: (id: string, input: LedgerEntryInput) =>
    request<{ id: string }>(`/ledgers/${id}/entries`, { method: "POST", body: JSON.stringify(input) }),
  updateLedgerEntry: (id: string, entryId: string, input: LedgerEntryInput) =>
    request<{ id: string }>(`/ledgers/${id}/entries/${entryId}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteLedgerEntry: (id: string, entryId: string) => request<void>(`/ledgers/${id}/entries/${entryId}`, { method: "DELETE" }),
  createLedgerCharge: (id: string, input: LedgerChargeInput) =>
    request<{ id: string }>(`/ledgers/${id}/charges`, { method: "POST", body: JSON.stringify(input) }),
  updateLedgerCharge: (id: string, chargeId: string, input: LedgerChargeInput) =>
    request<{ id: string }>(`/ledgers/${id}/charges/${chargeId}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteLedgerCharge: (id: string, chargeId: string) => request<void>(`/ledgers/${id}/charges/${chargeId}`, { method: "DELETE" }),

  shopping: () => request<ShoppingListDto>(`/shopping?today=${today()}`),
  shoppingSuggestions: (q = "") => request<ShoppingSuggestionDto[]>(`/shopping/suggestions${q ? `?q=${encodeURIComponent(q)}` : ""}`),
  forgetShoppingSuggestion: (id: string) => request<void>(`/shopping/suggestions/${id}`, { method: "DELETE" }),
  addShoppingItem: (input: ShoppingItemInput) => request<AddShoppingItemDto>("/shopping/items", { method: "POST", body: JSON.stringify(input) }),
  updateShoppingItem: (id: string, input: ShoppingItemInput) =>
    request<ShoppingItemDto>(`/shopping/items/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  checkShoppingItem: (id: string, checked: boolean) =>
    request<ShoppingItemDto>(`/shopping/items/${id}/check`, { method: "POST", body: JSON.stringify({ checked }) }),
  deleteShoppingItem: (id: string) => request<void>(`/shopping/items/${id}`, { method: "DELETE" }),
  bookShopping: (input: ShoppingBookInput) => request<{ entryId: string }>("/shopping/book", { method: "POST", body: JSON.stringify(input) }),
  clearCheckedShoppingItems: () => request<void>("/shopping/items/checked", { method: "DELETE" }),
  createShop: (input: ShopInput) => request<ShopDto>("/shopping/shops", { method: "POST", body: JSON.stringify(input) }),
  updateShop: (id: string, input: ShopInput) => request<ShopDto>(`/shopping/shops/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  orderShops: (ids: string[]) => request<ShopDto[]>("/shopping/shops/order", { method: "PUT", body: JSON.stringify(ids) }),
  deleteShop: (id: string) => request<void>(`/shopping/shops/${id}`, { method: "DELETE" }),

  receipts: (status: "open" | "done" = "open") => request<ReceiptSummaryDto[]>(`/receipts?status=${status}`),
  receipt: (id: string) => request<ReceiptDto>(`/receipts/${id}`),
  scanReceipt: (input: ReceiptScanInput) => request<ReceiptDto>("/receipts/scan", { method: "POST", body: JSON.stringify(input) }),
  updateReceipt: (id: string, input: ReceiptUpdateInput) => request<ReceiptDto>(`/receipts/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteReceipt: (id: string) => request<void>(`/receipts/${id}`, { method: "DELETE" }),
  addReceiptLine: (id: string, input: ReceiptLineInput) => request<ReceiptDto>(`/receipts/${id}/lines`, { method: "POST", body: JSON.stringify(input) }),
  updateReceiptLine: (id: string, lineId: string, input: ReceiptLineInput) =>
    request<ReceiptDto>(`/receipts/${id}/lines/${lineId}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteReceiptLine: (id: string, lineId: string) => request<ReceiptDto>(`/receipts/${id}/lines/${lineId}`, { method: "DELETE" }),
  finishReceipt: (id: string) => request<ReceiptDoneDto>(`/receipts/${id}/done`, { method: "POST" }),
  receiptBookingCandidates: (id: string) => request<ReceiptBookingCandidateDto[]>(`/receipts/${id}/bookings`),
  linkReceiptBooking: (id: string, bookingId: string | null) => request<ReceiptDto>(`/receipts/${id}/booking`, { method: "PUT", body: JSON.stringify({ bookingId }) }),
  bookingReceiptCandidates: (id: string) => request<BookingReceiptCandidateDto[]>(`/budget/bookings/${id}/receipts`),
  costBookingCandidates: (vehicleId: string, costId: string) => request<FuelBookingCandidateDto[]>(`/vehicles/${vehicleId}/costs/${costId}/bookings`),
  linkCostBooking: (vehicleId: string, costId: string, bookingId: string | null) =>
    request<VehicleDetailDto>(`/vehicles/${vehicleId}/costs/${costId}/booking?today=${today()}`, { method: "PUT", body: JSON.stringify({ bookingId }) }),
  bookingFuelCandidates: (id: string) => request<BookingFuelCandidateDto[]>(`/budget/bookings/${id}/fuel`),
  fuelFromBooking: (id: string, input: FuelFromBookingInput) => request<BudgetBookingDto>(`/budget/bookings/${id}/fuel`, { method: "POST", body: JSON.stringify(input) }),
  splitBookingByReceipts: (id: string) => request<BudgetBookingDto>(`/budget/bookings/${id}/receipt-split`, { method: "POST" }),
  prices: () => request<PriceItemDto[]>(`/receipts/prices?today=${today()}`),
  priceHistory: (kind: "food" | "product", id: string) =>
    request<PriceHistoryDto>(`/receipts/prices?${kind === "food" ? "foodId" : "productId"}=${encodeURIComponent(id)}&today=${today()}`),
  addPrice: (input: ManualPriceInput) => request<{ id: string }>("/receipts/prices", { method: "POST", body: JSON.stringify(input) }),
  deletePrice: (id: string) => request<void>(`/receipts/prices/${id}`, { method: "DELETE" }),
  products: () => request<ProductDto[]>("/products"),
  createProduct: (input: ProductInput) => request<ProductDto>("/products", { method: "POST", body: JSON.stringify(input) }),
  updateProduct: (id: string, input: ProductInput) => request<ProductDto>(`/products/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteProduct: (id: string) => request<void>(`/products/${id}`, { method: "DELETE" }),
  stock: () => request<StockItemDto[]>(`/stock?today=${today()}`),
  stockItem: (id: string) => request<StockDetailDto>(`/stock/${id}?today=${today()}`),
  createStock: (input: StockCreateInput) => request<StockDetailDto>("/stock", { method: "POST", body: JSON.stringify(input) }),
  countStock: (id: string, input: StockCountInput) => request<StockDetailDto>(`/stock/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  takeStock: (id: string, input: StockTakeInput) => request<StockTakeDto>(`/stock/${id}/take`, { method: "POST", body: JSON.stringify(input) }),
  deleteStock: (id: string) => request<void>(`/stock/${id}`, { method: "DELETE" }),
  stockSettings: (id: string, input: StockSettingsInput) => request<StockDetailDto>(`/stock/${id}/settings`, { method: "PUT", body: JSON.stringify(input) }),
  vehicles: () => request<VehicleDto[]>(`/vehicles?today=${today()}`),
  vehicle: (id: string) => request<VehicleDetailDto>(`/vehicles/${id}?today=${today()}`),
  createVehicle: (input: VehicleInput) => request<VehicleDetailDto>("/vehicles", { method: "POST", body: JSON.stringify(input) }),
  updateVehicle: (id: string, input: VehicleInput) => request<VehicleDetailDto>(`/vehicles/${id}?today=${today()}`, { method: "PUT", body: JSON.stringify(input) }),
  vehicleMode: (id: string, input: VehicleModeInput) => request<VehicleDetailDto>(`/vehicles/${id}/mode?today=${today()}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteVehicle: (id: string) => request<void>(`/vehicles/${id}`, { method: "DELETE" }),
  /** Readings, costs and reminders: create (no `itemId`), update, delete; each returns the vehicle. */
  vehicleItem: <T>(id: string, kind: "readings" | "costs" | "reminders", itemId: string | null, input: T | null) =>
    request<VehicleDetailDto>(`/vehicles/${id}/${kind}${itemId ? `/${itemId}` : ""}?today=${today()}`, {
      method: input === null ? "DELETE" : itemId ? "PUT" : "POST",
      body: input === null ? undefined : JSON.stringify(input),
    }),
  reminderDone: (id: string, reminderId: string, input: VehicleReminderDoneInput) =>
    request<VehicleDetailDto>(`/vehicles/${id}/reminders/${reminderId}/done?today=${today()}`, { method: "POST", body: JSON.stringify(input) }),
  createTrip: (id: string, input: TripInput) => request<VehicleDetailDto>(`/vehicles/${id}/trips?today=${today()}`, { method: "POST", body: JSON.stringify(input) }),
  updateTrip: (id: string, tripId: string, input: TripUpdateInput) =>
    request<VehicleDetailDto>(`/vehicles/${id}/trips/${tripId}?today=${today()}`, { method: "PUT", body: JSON.stringify(input) }),
  cancelTrip: (id: string, tripId: string, input: TripCancelInput) =>
    request<VehicleDetailDto>(`/vehicles/${id}/trips/${tripId}/cancel?today=${today()}`, { method: "POST", body: JSON.stringify(input) }),
  inventory: () => request<InventoryItemDto[]>(`/inventory?today=${today()}`),
  inventoryItem: (id: string) => request<InventoryDetailDto>(`/inventory/${id}?today=${today()}`),
  createInventoryItem: (input: InventoryItemInput) => request<InventoryDetailDto>(`/inventory?today=${today()}`, { method: "POST", body: JSON.stringify(input) }),
  updateInventoryItem: (id: string, input: InventoryItemInput) =>
    request<InventoryDetailDto>(`/inventory/${id}?today=${today()}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteInventoryItem: (id: string) => request<void>(`/inventory/${id}`, { method: "DELETE" }),
  linkInventoryDocument: (id: string, input: InventoryDocumentInput) =>
    request<InventoryDetailDto>(`/inventory/${id}/documents?today=${today()}`, { method: "POST", body: JSON.stringify(input) }),
  setInventoryDocumentRole: (id: string, documentId: string, role: InventoryDocumentRole) =>
    request<InventoryDetailDto>(`/inventory/${id}/documents/${documentId}?today=${today()}`, { method: "PUT", body: JSON.stringify({ role }) }),
  unlinkInventoryDocument: (id: string, documentId: string) => request<InventoryDetailDto>(`/inventory/${id}/documents/${documentId}?today=${today()}`, { method: "DELETE" }),
  inventoryReceiptCandidates: (id: string) => request<InventoryReceiptDto[]>(`/inventory/${id}/receipts`),
  linkInventoryReceipt: (id: string, receiptId: string | null) =>
    request<InventoryDetailDto>(`/inventory/${id}/receipt?today=${today()}`, { method: "PUT", body: JSON.stringify({ receiptId }) }),
  inventoryBookingCandidates: (id: string) => request<InventoryBookingCandidateDto[]>(`/inventory/${id}/bookings`),
  linkInventoryBooking: (id: string, bookingId: string | null) =>
    request<InventoryDetailDto>(`/inventory/${id}/booking?today=${today()}`, { method: "PUT", body: JSON.stringify({ bookingId }) }),
  setInventoryAsset: (id: string, counted: boolean) =>
    request<InventoryDetailDto>(`/inventory/${id}/asset?today=${today()}`, { method: "PUT", body: JSON.stringify({ counted }) }),
  /** Tasks and history entries: create (no `taskId`), update, delete; each returns the item. */
  inventoryTask: (id: string, taskId: string | null, input: InventoryTaskInput | null) =>
    request<InventoryDetailDto>(`/inventory/${id}/tasks${taskId ? `/${taskId}` : ""}?today=${today()}`, {
      method: input === null ? "DELETE" : taskId ? "PUT" : "POST",
      body: input === null ? undefined : JSON.stringify(input),
    }),
  inventoryTaskDone: (id: string, taskId: string, input: InventoryTaskDoneInput) =>
    request<InventoryDetailDto>(`/inventory/${id}/tasks/${taskId}/done?today=${today()}`, { method: "POST", body: JSON.stringify(input) }),
  paperlessDocuments: (query: PaperlessQuery) => {
    const params = new URLSearchParams(Object.entries(query).flatMap(([k, v]) => (v === undefined || v === "" ? [] : [[k, String(v)]])));
    return request<PaperlessDocumentsDto>(`/paperless/documents?${params.toString()}`);
  },
  budgetAccounts: () => request<BudgetAccountDto[]>("/budget/accounts"),
  saveBudgetAccount: (id: string | null, input: BudgetAccountInput) =>
    request<BudgetAccountDto>(id ? `/budget/accounts/${id}` : "/budget/accounts", { method: id ? "PUT" : "POST", body: JSON.stringify(input) }),
  deleteBudgetAccount: (id: string) => request<void>(`/budget/accounts/${id}`, { method: "DELETE" }),
  budgetImport: (accountId: string, input: BudgetImportInput) =>
    request<BudgetImportResultDto>(`/budget/accounts/${accountId}/import`, { method: "POST", body: JSON.stringify(input) }),
  budgetImports: (accountId: string) => request<BudgetImportDto[]>(`/budget/accounts/${accountId}/imports`),
  deleteBudgetImport: (id: string) => request<void>(`/budget/imports/${id}`, { method: "DELETE" }),
  budgetCategories: () => request<BudgetCategoryDto[]>("/budget/categories"),
  createBudgetCategory: (name: string, parentId: string | null) =>
    request<BudgetCategoryDto>("/budget/categories", { method: "POST", body: JSON.stringify({ name, parentId }) }),
  renameBudgetCategory: (id: string, name: string | null) => request<BudgetCategoryDto>(`/budget/categories/${id}`, { method: "PUT", body: JSON.stringify({ name }) }),
  moveBudgetCategory: (c: BudgetCategoryDto, parentId: string | null) =>
    request<BudgetCategoryDto>(`/budget/categories/${c.id}`, { method: "PUT", body: JSON.stringify({ name: c.name, parentId }) }),
  setBudgetCategoryNeutral: (c: BudgetCategoryDto, neutral: boolean) => request<BudgetCategoryDto>(`/budget/categories/${c.id}`, { method: "PUT", body: JSON.stringify({ name: c.name, neutral }) }),
  deleteBudgetCategory: (id: string) => request<void>(`/budget/categories/${id}`, { method: "DELETE" }),
  budgetRules: () => request<BudgetRuleDto[]>("/budget/rules"),
  saveBudgetRule: (id: string | null, input: BudgetRuleInput) =>
    request<{ rule: BudgetRuleDto; changed: number }>(id ? `/budget/rules/${id}` : "/budget/rules", { method: id ? "PUT" : "POST", body: JSON.stringify(input) }),
  moveBudgetRule: (id: string, direction: "up" | "down") => request<BudgetRuleDto[]>(`/budget/rules/${id}/move`, { method: "POST", body: JSON.stringify({ direction }) }),
  deleteBudgetRule: (id: string) => request<void>(`/budget/rules/${id}`, { method: "DELETE" }),
  budgetRuleSuggestions: () => request<BudgetRuleSuggestionDto[]>("/budget/rules/suggestions"),
  applyBudgetRules: () => request<{ changed: number }>("/budget/rules/apply", { method: "POST" }),
  budgetBookings: (filter: { month?: string; quarter?: string; year?: string; accountId?: string; categoryId?: string; q?: string; contractId?: string; limit?: string }) =>
    request<BudgetBookingDto[]>(`/budget/bookings?${new URLSearchParams(Object.entries(filter).filter(([, v]) => v) as [string, string][])}`),
  createBudgetBooking: (input: BudgetBookingInput) => request<BudgetBookingDto>("/budget/bookings", { method: "POST", body: JSON.stringify(input) }),
  updateBudgetBooking: (id: string, input: BudgetBookingUpdate) => request<BudgetBookingDto>(`/budget/bookings/${id}`, { method: "PATCH", body: JSON.stringify(input) }),
  deleteBudgetBooking: (id: string) => request<void>(`/budget/bookings/${id}`, { method: "DELETE" }),
  budgetAssets: () => request<BudgetAssetDto[]>("/budget/assets"),
  saveBudgetAsset: (id: string | null, input: BudgetAssetInput) =>
    request<BudgetAssetDto>(id ? `/budget/assets/${id}` : "/budget/assets", { method: id ? "PUT" : "POST", body: JSON.stringify(input) }),
  deleteBudgetAsset: (id: string) => request<void>(`/budget/assets/${id}`, { method: "DELETE" }),
  addBudgetAssetValue: (id: string, input: BudgetAssetValueInput) => request<BudgetAssetDto>(`/budget/assets/${id}/values`, { method: "POST", body: JSON.stringify(input) }),
  deleteBudgetAssetValue: (id: string, valueId: string) => request<BudgetAssetDto>(`/budget/assets/${id}/values/${valueId}`, { method: "DELETE" }),
  pensions: () => request<PensionsDto>("/budget/pensions"),
  savePensionDeductions: (body: PensionDeductions) => request<PensionDeductions>("/budget/pensions/deductions", { method: "PUT", body: JSON.stringify(body) }),
  importPensions: (csv: string, dryRun: boolean) => request<PensionImportDto>("/budget/pensions/import", { method: "POST", body: JSON.stringify({ csv, dryRun }) }),
  savePensionClaim: (id: string | null, input: PensionClaimInput) =>
    request<PensionClaimDto>(id ? `/budget/pensions/${id}` : "/budget/pensions", { method: id ? "PUT" : "POST", body: JSON.stringify(input) }),
  deletePensionClaim: (id: string) => request<void>(`/budget/pensions/${id}`, { method: "DELETE" }),
  addPensionValues: (id: string, input: PensionValueInput) => request<PensionClaimDto>(`/budget/pensions/${id}/values`, { method: "POST", body: JSON.stringify(input) }),
  deletePensionValues: (id: string, valueId: string) => request<PensionClaimDto>(`/budget/pensions/${id}/values/${valueId}`, { method: "DELETE" }),
  contracts: () => request<ContractsDto>("/budget/contracts"),
  saveContract: (id: string | null, input: ContractInput) =>
    request<ContractDto>(id ? `/budget/contracts/${id}` : "/budget/contracts", { method: id ? "PUT" : "POST", body: JSON.stringify(input) }),
  deleteContract: (id: string) => request<void>(`/budget/contracts/${id}`, { method: "DELETE" }),
  confirmContractPrice: (id: string, input: { date: string; amount: number; fromBooking?: boolean }) => request<ContractDto>(`/budget/contracts/${id}/price`, { method: "POST", body: JSON.stringify(input) }),
  rebuildContractPrices: (id: string) => request<ContractDto>(`/budget/contracts/${id}/prices/rebuild`, { method: "POST" }),
  deleteContractPrice: (id: string, priceId: string) => request<ContractDto>(`/budget/contracts/${id}/prices/${priceId}`, { method: "DELETE" }),
  restoreContractSuggestion: (key: string) => request<void>("/budget/contracts/restore", { method: "POST", body: JSON.stringify({ key }) }),
  dismissContractSuggestion: (key: string) => request<void>("/budget/contracts/dismiss", { method: "POST", body: JSON.stringify({ key }) }),
  linkBookingContract: (bookingId: string, input: { contractId: string | null; auto?: boolean }) =>
    request<{ contractId: string | null; contractSource: string | null }>(`/budget/contracts/bookings/${bookingId}`, { method: "PUT", body: JSON.stringify(input) }),
  portfolios: () => request<PortfolioDto[]>("/budget/portfolios"),
  savePortfolio: (id: string | null, input: PortfolioInput) =>
    request<PortfolioDto>(id ? `/budget/portfolios/${id}` : "/budget/portfolios", { method: id ? "PUT" : "POST", body: JSON.stringify(input) }),
  deletePortfolio: (id: string) => request<void>(`/budget/portfolios/${id}`, { method: "DELETE" }),
  portfolioImport: (id: string, input: { fileName: string; data: string; dryRun: boolean }) =>
    request<PortfolioImportResult>(`/budget/portfolios/${id}/import`, { method: "POST", body: JSON.stringify(input) }),
  deletePortfolioImport: (id: string, importId: string) => request<void>(`/budget/portfolios/${id}/imports/${importId}`, { method: "DELETE" }),
  portfolioDashboard: (portfolio: string) => request<PortfolioDashboardDto>(`/budget/portfolios/dashboard?portfolio=${encodeURIComponent(portfolio)}`),
  portfolioTransactions: (portfolio: string) => request<PortfolioTxDto[]>(`/budget/portfolios/transactions?portfolio=${encodeURIComponent(portfolio)}`),
  portfolioTaxes: (portfolio: string, year: number) => request<PortfolioTaxesDto>(`/budget/portfolios/taxes?portfolio=${encodeURIComponent(portfolio)}&year=${year}`),
  saveTaxYear: (year: number, input: TaxYearInput) => request<void>(`/budget/portfolios/taxes/${year}`, { method: "PUT", body: JSON.stringify(input) }),
  saveExemption: (id: string, year: number, input: ExemptionInput) => request<void>(`/budget/portfolios/${id}/exemptions/${year}`, { method: "PUT", body: JSON.stringify(input) }),
  saveSecurityCategory: (input: SecurityCategoryInput) => request<void>("/budget/portfolios/categories", { method: "PUT", body: JSON.stringify(input) }),
  setSecurityPrice: (input: SecurityPriceInput) => request<void>("/budget/portfolios/prices", { method: "PUT", body: JSON.stringify(input) }),
  budgetNetWorth: (month: string, months: number) => request<BudgetNetWorthDto>(`/budget/networth?month=${month}&months=${months}`),
  budgetMonth: (month: string, months = 6) => request<BudgetMonthDto>(`/budget/month?month=${month}&months=${months}`),
  budgetLimits: (month: string, months = 6) => request<BudgetLimitsDto>(`/budget/limits?month=${month}&months=${months}`),
  saveBudgetLimit: (input: BudgetLimitInput) => request<void>("/budget/limits", { method: "PUT", body: JSON.stringify(input) }),
  deleteBudgetLimit: (categoryId: string, household: boolean) =>
    request<void>(`/budget/limits?${new URLSearchParams({ categoryId, household: String(household) })}`, { method: "DELETE" }),
  budgetPeriod: (period: BudgetPeriod) => request<BudgetPeriodDto>(`/budget/period?${periodQuery(period)}`),
  setFoodPackage: (id: string, packageAmount: number | null) =>
    request<FoodDto>(`/foods/${id}/package`, { method: "PUT", body: JSON.stringify({ packageAmount }) }),

  calendars: () => request<CalendarDto[]>(`/calendar/calendars?timeZone=${encodeURIComponent(timeZone())}`),
  createCalendar: (input: CreateCalendarInput) =>
    request<CalendarDto>("/calendar/calendars", { method: "POST", body: JSON.stringify(input) }),
  updateCalendar: (id: string, input: CalendarInput) =>
    request<CalendarDto>(`/calendar/calendars/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  deleteCalendar: (id: string) => request<void>(`/calendar/calendars/${id}`, { method: "DELETE" }),
  syncCalendar: (id: string) => request<CalendarDto>(`/calendar/calendars/${id}/sync`, { method: "POST" }),
  occurrences: (from: string, to: string) =>
    request<OccurrenceDto[]>(`/calendar/occurrences?from=${from}&to=${to}&timeZone=${encodeURIComponent(timeZone())}`),
  event: (id: string) => request<EventDto>(`/calendar/events/${id}`),
  createEvent: (input: EventInput) => request<EventDto>("/calendar/events", { method: "POST", body: JSON.stringify(input) }),
  updateEvent: (id: string, input: EventInput) =>
    request<EventDto>(`/calendar/events/${id}`, { method: "PUT", body: JSON.stringify(input) }),
  createEvents: (input: EventInput[]) => request<EventDto[]>("/calendar/events/batch", { method: "POST", body: JSON.stringify(input) }),
  /** With `occurrence`: only that occurrence of a series. */
  deleteEvent: (id: string, occurrence?: string) =>
    request<void>(`/calendar/events/${id}${occurrence ? `?occurrence=${encodeURIComponent(occurrence)}` : ""}`, { method: "DELETE" }),
  calendarFeed: () => request<CalendarFeedDto>("/calendar/feed"),
  createCalendarFeed: () => request<CalendarFeedDto>("/calendar/feed", { method: "POST" }),
  deleteCalendarFeed: () => request<void>("/calendar/feed", { method: "DELETE" }),
  wasteProviders: () => request<WasteProviderDto[]>("/calendar/waste/providers"),
  wasteNext: (provider: string, path: string[]) =>
    request<WasteNextDto>("/calendar/waste/next", { method: "POST", body: JSON.stringify({ provider, path }) }),
};

/** The browser's time zone (events are entered in it). */
export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

