import { periodQuery } from "@trackalizer/shared";
import type {
  OffCaseDto,
  OffPhotoInput,
  BudgetAccountDto,
  BudgetAssetDto,
  BudgetAssetInput,
  BudgetAssetValueInput,
  ContractsDto,
  PensionsDto,
  BudgetNetWorthDto,
  BudgetBookingDto,
  BudgetBookingInput,
  BudgetBookingUpdate,
  BudgetCategoryDto,
  BudgetMonthDto,
  BudgetLimitsDto,
  BudgetPeriodDto,
  BudgetPeriod,
  BudgetRuleDto,
  BudgetRuleInput,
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
  ReceiptDto,
  ReceiptLineInput,
  ReceiptScanInput,
  ReceiptSummaryDto,
  AiDatesDto,
  AiDatesInput,
  CreateCalendarInput,
  CalendarDto,
  ContactDto,
  ContactInput,
  LedgerDetailDto,
  TripCancelInput,
  TripInput,
  TripUpdateInput,
  VehicleDetailDto,
  InventoryDetailDto,
  InventoryItemDto,
  InventoryItemInput,
  InventoryTaskDoneInput,
  InventoryTaskInput,
  PaperlessDocumentsDto,
  PaperlessSettingsDto,
  VehicleDto,
  VehicleReminderDoneInput,
  LedgerDto,
  LedgerEntryInput,
  AddShoppingItemDto,
  ShoppingItemDto,
  ShoppingItemInput,
  ShoppingListDto,
  ShoppingSuggestionDto,
  ShoppingBookInput,
  EventDto,
  EventInput,
  OccurrenceDto,
  ReminderDto,
  ExerciseDto,
  PolarStatusDto,
  PolarSyncResultDto,
  CopyDishInput,
  CreateDishInput,
  DishDto,
  LogDishInput,
  SyncMeasurementsInput,
  SyncResultDto,
  SyncStatusDto,
  UpdateDishInput,
  AiBodyDto,
  AiBodyInput,
  AiOdometerDto,
  AiOdometerInput,
  AiPumpDto,
  AiPumpInput,
  AiEstimateDto,
  AiEstimateInput,
  AiLabelDto,
  AiLabelInput,
  AiSettingsDto,
  AndroidAppDto,
  AreaSetting,
  CopyEntriesInput,
  CreateEntryInput,
  CreateFoodInput,
  CreateMeasurementsInput,
  DiaryDayDto,
  DiaryEntryDto,
  FoodDto,
  FoodList,
  MeasurementDto,
  MetricKey,
  GoalsDto,
  InsightsDto,
  InsightWeeks,
  PeriodSummaryDto,
  QuickEntryInput,
  UpdateEntryInput,
} from "@trackalizer/shared";
import { USER_AGENT } from "./auth.ts";
import { today } from "./format.ts";

/** The phone's time zone (events are entered in it). */
export const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Error from the server: `code` is translated by the UI (see i18n). */
export class ApiError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function sameOrigin(url: string, serverUrl: string): boolean {
  try {
    return new URL(url).origin === new URL(serverUrl).origin;
  } catch {
    return false;
  }
}

/**
 * API client for the server at `serverUrl`; `cookie` returns the session cookie of the
 * auth client. Same endpoints as the web app (apps/web/src/lib/api.ts).
 */
export function makeApi(serverUrl: string, cookie: () => Promise<string>) {
  async function request<T>(path: string, init?: RequestInit): Promise<T> {
    let res: Response;
    const sessionCookie = await cookie();
    try {
      res = await fetch(`${serverUrl}/api${path}`, {
        ...init,
        // The session travels in our header, not in the platform's cookie jar.
        credentials: "omit",
        // expo-origin: the server accepts changes made with the session cookie only from known origins
        headers: { "content-type": "application/json", "user-agent": USER_AGENT, "expo-origin": "trackalizer://", cookie: sessionCookie, ...init?.headers },
      });
    } catch {
      throw new ApiError(0, "offline");
    }
    // A redirect to another origin (e.g. a captive portal) is not our server: ignore its answer
    if (res.url && !sameOrigin(res.url, serverUrl)) throw new ApiError(0, "unexpected_origin");
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { error?: string; issues?: { message: string }[] };
      const issue = body.issues?.[0];
      if (issue && /^[a-z_]+$/.test(issue.message)) throw new ApiError(res.status, issue.message);
      throw new ApiError(res.status, body.error ?? (res.status === 401 ? "unauthorized" : "unknown"));
    }
    return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
  }
  const json = (method: string, body: unknown): RequestInit => ({ method, body: JSON.stringify(body) });

  return {
    diary: (date: string) => request<DiaryDayDto>(`/diary?date=${date}&today=${today()}`),
    createEntry: (input: CreateEntryInput) => request<DiaryEntryDto>("/diary", json("POST", input)),
    summary: (from: string, to: string) => request<PeriodSummaryDto>(`/diary/summary?from=${from}&to=${to}&today=${today()}`),
    goals: (date: string) => request<GoalsDto>(`/goals?date=${date}`),
    insights: (weeks: InsightWeeks) => request<InsightsDto>(`/insights?weeks=${weeks}&today=${today()}`),
    quickEntry: (input: QuickEntryInput) => request<DiaryEntryDto>("/diary/quick", json("POST", input)),
    deleteEntry: (id: string) => request<void>(`/diary/${encodeURIComponent(id)}`, { method: "DELETE" }),
    deleteEntryGroup: (groupId: string) => request<void>(`/diary/groups/${encodeURIComponent(groupId)}`, { method: "DELETE" }),
    updateEntry: (id: string, input: UpdateEntryInput) => request<DiaryEntryDto>(`/diary/${encodeURIComponent(id)}`, json("PATCH", input)),
    copyEntries: (input: CopyEntriesInput) => request<DiaryEntryDto[]>("/diary/copy", json("POST", input)),
    food: (id: string) => request<FoodDto>(`/foods/${encodeURIComponent(id)}`),
    setFavorite: (id: string, favorite: boolean) =>
      request<void>(`/foods/${encodeURIComponent(id)}/favorite`, { method: favorite ? "PUT" : "DELETE" }),
    searchFoods: (q: string, list: FoodList = "recent") =>
      request<FoodDto[]>(`/foods?q=${encodeURIComponent(q)}&list=${list}`),
    searchOpenFoodFacts: (q: string, lang: string) =>
      request<FoodDto[]>(`/foods/off?q=${encodeURIComponent(q)}&lang=${lang}`),
    offCases: () => request<OffCaseDto[]>("/off/cases"),
    saveOffPhoto: (foodId: string, input: OffPhotoInput) => request<OffCaseDto>(`/off/cases/${encodeURIComponent(foodId)}/photos`, json("POST", input)),
    foodByBarcode: (code: string, lang: string) =>
      request<FoodDto>(`/foods/barcode/${encodeURIComponent(code)}?lang=${lang}`),
    aiSettings: () => request<AiSettingsDto>("/ai/settings"),
    androidApp: () => request<AndroidAppDto>("/android"),
    aiEstimate: (input: AiEstimateInput) => request<AiEstimateDto>("/ai/estimate", json("POST", input)),
    aiLabel: (input: AiLabelInput) => request<AiLabelDto>("/ai/label", json("POST", input)),
    aiBody: (input: AiBodyInput) => request<AiBodyDto>("/ai/body", json("POST", input)),
    aiOdometer: (input: AiOdometerInput) => request<AiOdometerDto>("/ai/odometer", json("POST", input)),
    aiPump: (input: AiPumpInput) => request<AiPumpDto>("/ai/pump", json("POST", input)),
    areas: () => request<AreaSetting[]>("/profile/areas"),
    saveAreas: (areas: AreaSetting[]) => request<AreaSetting[]>("/profile/areas", json("PUT", areas)),
    /** `daily`: true = only daily device values (activity), false = only weighing values. */
    measurements: (limit = 200, metric?: MetricKey, categories?: string, daily?: boolean) =>
      request<MeasurementDto[]>(
        `/measurements?limit=${limit}${metric ? `&metric=${metric}` : ""}${categories ? `&categories=${categories}` : ""}${daily === undefined ? "" : `&daily=${daily}`}`,
      ),
    polar: () => request<PolarStatusDto>("/polar"),
    syncPolar: () => request<PolarSyncResultDto>("/polar/sync", json("POST", {})),
    exercises: (limit = 20) => request<ExerciseDto[]>(`/exercises?limit=${limit}`),
    deleteMeasurement: (id: string) => request<void>(`/measurements/${encodeURIComponent(id)}`, { method: "DELETE" }),
    createMeasurements: (input: CreateMeasurementsInput) => request<MeasurementDto[]>("/measurements/batch", json("POST", input)),
    createFood: (input: CreateFoodInput) => request<FoodDto>("/foods", json("POST", input)),
    updateFood: (id: string, input: CreateFoodInput) => request<FoodDto>(`/foods/${encodeURIComponent(id)}`, json("PUT", input)),
    deleteFood: (id: string) => request<void>(`/foods/${encodeURIComponent(id)}`, { method: "DELETE" }),
    syncStatus: (connector: string) => request<SyncStatusDto>(`/measurements/sync/${encodeURIComponent(connector)}`),
    syncMeasurements: (input: SyncMeasurementsInput) => request<SyncResultDto>("/measurements/sync", json("POST", input)),
    dishes: (q = "") => request<DishDto[]>(`/dishes?q=${encodeURIComponent(q)}`),
    createDish: (input: CreateDishInput) => request<DishDto>("/dishes", json("POST", input)),
    dish: (id: string) => request<DishDto>(`/dishes/${encodeURIComponent(id)}`),
    updateDish: (id: string, input: UpdateDishInput) => request<DishDto>(`/dishes/${encodeURIComponent(id)}`, json("PUT", input)),
    copyDish: (id: string, input: CopyDishInput) => request<DishDto>(`/dishes/${encodeURIComponent(id)}/copy`, json("POST", input)),
    deleteDish: (id: string) => request<void>(`/dishes/${encodeURIComponent(id)}`, { method: "DELETE" }),
    logDish: (id: string, input: LogDishInput) => request<DiaryEntryDto[]>(`/dishes/${encodeURIComponent(id)}/log`, json("POST", input)),
    contacts: () => request<ContactDto[]>("/contacts"),
    contact: (id: string) => request<ContactDto>(`/contacts/${encodeURIComponent(id)}`),
    createContact: (input: ContactInput) => request<ContactDto>("/contacts", json("POST", input)),
    updateContact: (id: string, input: ContactInput) => request<ContactDto>(`/contacts/${encodeURIComponent(id)}`, json("PUT", input)),
    deleteContact: (id: string) => request<void>(`/contacts/${encodeURIComponent(id)}`, { method: "DELETE" }),
    ledgers: () => request<LedgerDto[]>(`/ledgers?today=${today()}`),
    ledger: (id: string) => request<LedgerDetailDto>(`/ledgers/${encodeURIComponent(id)}?today=${today()}`),
    createLedgerEntry: (id: string, input: LedgerEntryInput) => request<{ id: string }>(`/ledgers/${encodeURIComponent(id)}/entries`, json("POST", input)),
    updateLedgerEntry: (id: string, entryId: string, input: LedgerEntryInput) =>
      request<{ id: string }>(`/ledgers/${encodeURIComponent(id)}/entries/${encodeURIComponent(entryId)}`, json("PUT", input)),
    deleteLedgerEntry: (id: string, entryId: string) =>
      request<void>(`/ledgers/${encodeURIComponent(id)}/entries/${encodeURIComponent(entryId)}`, { method: "DELETE" }),
    shopping: () => request<ShoppingListDto>(`/shopping?today=${today()}`),
    shoppingSuggestions: (q = "") => request<ShoppingSuggestionDto[]>(`/shopping/suggestions${q ? `?q=${encodeURIComponent(q)}` : ""}`),
    addShoppingItem: (input: ShoppingItemInput) => request<AddShoppingItemDto>("/shopping/items", json("POST", input)),
    updateShoppingItem: (id: string, input: ShoppingItemInput) => request<ShoppingItemDto>(`/shopping/items/${encodeURIComponent(id)}`, json("PUT", input)),
    checkShoppingItem: (id: string, checked: boolean) => request<ShoppingItemDto>(`/shopping/items/${encodeURIComponent(id)}/check`, json("POST", { checked })),
    deleteShoppingItem: (id: string) => request<void>(`/shopping/items/${encodeURIComponent(id)}`, { method: "DELETE" }),
    bookShopping: (input: ShoppingBookInput) => request<{ entryId: string }>("/shopping/book", json("POST", input)),
    clearCheckedShoppingItems: () => request<void>("/shopping/items/checked", { method: "DELETE" }),
    receipts: (status: "open" | "done" = "open") => request<ReceiptSummaryDto[]>(`/receipts?status=${status}`),
    receipt: (id: string) => request<ReceiptDto>(`/receipts/${encodeURIComponent(id)}`),
    scanReceipt: (input: ReceiptScanInput) => request<ReceiptDto>("/receipts/scan", json("POST", input)),
    deleteReceipt: (id: string) => request<void>(`/receipts/${encodeURIComponent(id)}`, { method: "DELETE" }),
    addReceiptLine: (id: string, input: ReceiptLineInput) => request<ReceiptDto>(`/receipts/${encodeURIComponent(id)}/lines`, json("POST", input)),
    updateReceiptLine: (id: string, lineId: string, input: ReceiptLineInput) =>
      request<ReceiptDto>(`/receipts/${encodeURIComponent(id)}/lines/${encodeURIComponent(lineId)}`, json("PUT", input)),
    deleteReceiptLine: (id: string, lineId: string) =>
      request<ReceiptDto>(`/receipts/${encodeURIComponent(id)}/lines/${encodeURIComponent(lineId)}`, { method: "DELETE" }),
    finishReceipt: (id: string) => request<ReceiptDoneDto>(`/receipts/${encodeURIComponent(id)}/done`, json("POST", {})),
    prices: () => request<PriceItemDto[]>(`/receipts/prices?today=${today()}`),
    priceHistory: (kind: "food" | "product", id: string) =>
      request<PriceHistoryDto>(`/receipts/prices?${kind === "food" ? "foodId" : "productId"}=${encodeURIComponent(id)}&today=${today()}`),
    addPrice: (input: ManualPriceInput) => request<{ id: string }>("/receipts/prices", { method: "POST", body: JSON.stringify(input) }),
    deletePrice: (id: string) => request<void>(`/receipts/prices/${encodeURIComponent(id)}`, { method: "DELETE" }),
    products: () => request<ProductDto[]>("/products"),
    createProduct: (input: ProductInput) => request<ProductDto>("/products", json("POST", input)),
    updateProduct: (id: string, input: ProductInput) => request<ProductDto>(`/products/${encodeURIComponent(id)}`, json("PUT", input)),
    stock: () => request<StockItemDto[]>(`/stock?today=${today()}`),
    stockItem: (id: string) => request<StockDetailDto>(`/stock/${encodeURIComponent(id)}?today=${today()}`),
    createStock: (input: StockCreateInput) => request<StockDetailDto>("/stock", json("POST", input)),
    countStock: (id: string, input: StockCountInput) => request<StockDetailDto>(`/stock/${encodeURIComponent(id)}`, json("PUT", input)),
    takeStock: (id: string, input: StockTakeInput) => request<StockTakeDto>(`/stock/${encodeURIComponent(id)}/take`, json("POST", input)),
    deleteStock: (id: string) => request<void>(`/stock/${encodeURIComponent(id)}`, { method: "DELETE" }),
    stockSettings: (id: string, input: StockSettingsInput) => request<StockDetailDto>(`/stock/${encodeURIComponent(id)}/settings`, json("PUT", input)),
    budgetMonth: (month: string) => request<BudgetMonthDto>(`/budget/month?month=${month}`),
    budgetLimits: (month: string) => request<BudgetLimitsDto>(`/budget/limits?month=${month}`),
    budgetPeriod: (period: BudgetPeriod) => request<BudgetPeriodDto>(`/budget/period?${periodQuery(period)}`),
    budgetBookings: (filter: { month?: string; categoryId?: string }) =>
      request<BudgetBookingDto[]>(`/budget/bookings?${Object.entries(filter).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join("&")}`),
    budgetAccounts: () => request<BudgetAccountDto[]>("/budget/accounts"),
    budgetAssets: () => request<BudgetAssetDto[]>("/budget/assets"),
    saveBudgetAsset: (id: string | null, input: BudgetAssetInput) =>
      request<BudgetAssetDto>(id ? `/budget/assets/${encodeURIComponent(id)}` : "/budget/assets", json(id ? "PUT" : "POST", input)),
    addBudgetAssetValue: (id: string, input: BudgetAssetValueInput) => request<BudgetAssetDto>(`/budget/assets/${encodeURIComponent(id)}/values`, json("POST", input)),
    budgetContracts: () => request<ContractsDto>("/budget/contracts"),
    budgetPensions: () => request<PensionsDto>("/budget/pensions"),
    budgetNetWorth: (month: string, months = 1) => request<BudgetNetWorthDto>(`/budget/networth?month=${month}&months=${months}`),
    budgetCategories: () => request<BudgetCategoryDto[]>("/budget/categories"),
    createBudgetBooking: (input: BudgetBookingInput) => request<BudgetBookingDto>("/budget/bookings", json("POST", input)),
    updateBudgetBooking: (id: string, input: BudgetBookingUpdate) => request<BudgetBookingDto>(`/budget/bookings/${encodeURIComponent(id)}`, json("PATCH", input)),
    deleteBudgetBooking: (id: string) => request<void>(`/budget/bookings/${encodeURIComponent(id)}`, { method: "DELETE" }),
    createBudgetRule: (input: BudgetRuleInput) => request<{ rule: BudgetRuleDto; changed: number }>("/budget/rules", json("POST", input)),
    vehicles: () => request<VehicleDto[]>(`/vehicles?today=${today()}`),
    vehicle: (id: string) => request<VehicleDetailDto>(`/vehicles/${encodeURIComponent(id)}?today=${today()}`),
    /** Readings and costs: create (no `itemId`), update, delete (`input` null); each returns the vehicle. */
    vehicleItem: <T>(id: string, kind: "readings" | "costs", itemId: string | null, input: T | null) =>
      request<VehicleDetailDto>(
        `/vehicles/${encodeURIComponent(id)}/${kind}${itemId ? `/${encodeURIComponent(itemId)}` : ""}?today=${today()}`,
        input === null ? { method: "DELETE" } : json(itemId ? "PUT" : "POST", input),
      ),
    reminderDone: (id: string, reminderId: string, input: VehicleReminderDoneInput) =>
      request<VehicleDetailDto>(`/vehicles/${encodeURIComponent(id)}/reminders/${encodeURIComponent(reminderId)}/done?today=${today()}`, json("POST", input)),
    createTrip: (id: string, input: TripInput) => request<VehicleDetailDto>(`/vehicles/${encodeURIComponent(id)}/trips?today=${today()}`, json("POST", input)),
    updateTrip: (id: string, tripId: string, input: TripUpdateInput) =>
      request<VehicleDetailDto>(`/vehicles/${encodeURIComponent(id)}/trips/${encodeURIComponent(tripId)}?today=${today()}`, json("PUT", input)),
    cancelTrip: (id: string, tripId: string, input: TripCancelInput) =>
      request<VehicleDetailDto>(`/vehicles/${encodeURIComponent(id)}/trips/${encodeURIComponent(tripId)}/cancel?today=${today()}`, json("POST", input)),
    inventory: () => request<InventoryItemDto[]>(`/inventory?today=${today()}`),
    inventoryItem: (id: string) => request<InventoryDetailDto>(`/inventory/${encodeURIComponent(id)}?today=${today()}`),
    createInventoryItem: (input: InventoryItemInput) => request<InventoryDetailDto>(`/inventory?today=${today()}`, json("POST", input)),
    updateInventoryItem: (id: string, input: InventoryItemInput) => request<InventoryDetailDto>(`/inventory/${encodeURIComponent(id)}?today=${today()}`, json("PUT", input)),
    deleteInventoryItem: (id: string) => request<void>(`/inventory/${encodeURIComponent(id)}`, { method: "DELETE" }),
    /** Tasks and history entries: create (no `taskId`), update, delete (`input` null); each returns the item. */
    inventoryTask: (id: string, taskId: string | null, input: InventoryTaskInput | null) =>
      request<InventoryDetailDto>(
        `/inventory/${encodeURIComponent(id)}/tasks${taskId ? `/${encodeURIComponent(taskId)}` : ""}?today=${today()}`,
        input === null ? { method: "DELETE" } : json(taskId ? "PUT" : "POST", input),
      ),
    inventoryTaskDone: (id: string, taskId: string, input: InventoryTaskDoneInput) =>
      request<InventoryDetailDto>(`/inventory/${encodeURIComponent(id)}/tasks/${encodeURIComponent(taskId)}/done?today=${today()}`, json("POST", input)),
    paperlessSettings: () => request<PaperlessSettingsDto>("/paperless/settings"),
    paperlessDocuments: (q: string, limit = 20) => request<PaperlessDocumentsDto>(`/paperless/documents?${new URLSearchParams({ q, limit: String(limit), contentChars: "0" })}`),
    setFoodPackage: (id: string, packageAmount: number | null) => request<FoodDto>(`/foods/${encodeURIComponent(id)}/package`, json("PUT", { packageAmount })),
    calendars: () => request<CalendarDto[]>(`/calendar/calendars?timeZone=${encodeURIComponent(timeZone())}`),
    occurrences: (from: string, to: string) =>
      request<OccurrenceDto[]>(`/calendar/occurrences?from=${from}&to=${to}&timeZone=${encodeURIComponent(timeZone())}`),
    reminders: (from: string, to: string) =>
      request<ReminderDto[]>(`/calendar/reminders?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}&timeZone=${encodeURIComponent(timeZone())}`),
    event: (id: string) => request<EventDto>(`/calendar/events/${encodeURIComponent(id)}`),
    createEvent: (input: EventInput) => request<EventDto>("/calendar/events", json("POST", input)),
    createEvents: (input: EventInput[]) => request<EventDto[]>("/calendar/events/batch", json("POST", input)),
    createCalendar: (input: CreateCalendarInput) => request<CalendarDto>("/calendar/calendars", json("POST", input)),
    aiDates: (input: AiDatesInput) => request<AiDatesDto>("/ai/dates", json("POST", input)),
    updateEvent: (id: string, input: EventInput) => request<EventDto>(`/calendar/events/${encodeURIComponent(id)}`, json("PUT", input)),
    deleteEvent: (id: string, occurrence?: string) =>
      request<void>(`/calendar/events/${encodeURIComponent(id)}${occurrence ? `?occurrence=${encodeURIComponent(occurrence)}` : ""}`, { method: "DELETE" }),
  };
}

export type Api = ReturnType<typeof makeApi>;
