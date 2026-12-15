import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, runMigrations } from "@trackalizer/db";
import type { BookingFuelCandidateDto, BudgetAccountDto, BudgetBookingDto, CalendarDto, FuelBookingCandidateDto, OccurrenceDto, VehicleDetailDto, VehicleDto } from "@trackalizer/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.ts";
import { loadEnv } from "./env.ts";

/** The server's day as the routes see it (null = the real one); tests move it with their `?today=`. */
const clock = vi.hoisted(() => ({ day: null as string | null }));
vi.mock("./routes/goals.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./routes/goals.ts")>();
  return { ...actual, serverToday: () => clock.day ?? actual.serverToday() };
});
afterEach(() => {
  clock.day = null;
});

const env = loadEnv({
  SETUP_TOKEN: "test-setup-code-0001",
  WEB_DIST: "/nonexistent",
  DATABASE_PATH: ":memory:",
  BACKUP_PATH: mkdtempSync(join(tmpdir(), "trackalizer-test-")),
  PUBLIC_URL: "https://track.example.org",
});

async function setup() {
  const db = createDb(":memory:");
  runMigrations(db);
  const { app } = createApp(db, env);
  const signUp = await app.request("/api/auth/sign-up/email", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://track.example.org" },
    body: JSON.stringify({ email: "car@example.com", password: "a-very-secure-password", name: "Test", setupCode: "test-setup-code-0001" }),
  });
  const headers = { cookie: signUp.headers.get("set-cookie")!.split(";")[0]!, "content-type": "application/json", origin: "https://track.example.org" };
  const get = async <T>(path: string) => (await (await app.request(path, { headers })).json()) as T;
  const send = (method: string, path: string, body?: unknown) => app.request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = async <T>(res: Response | Promise<Response>) => (await (await res).json()) as T;
  return { get, send, json };
}

const T = "?today=2026-11-12";
const trip = (date: string, startKm: number, endKm: number, extra: Record<string, unknown> = {}) => ({ date, startKm, endKm, kind: "private", ...extra });

describe("vehicles", () => {
  it("counts budget bookings that name the plate as costs of the vehicle", async () => {
    const { get, send, json } = await setup();
    const passat = await json<VehicleDetailDto>(send("POST", "/api/vehicles", { name: "Passat", plate: "KA-XY 107" }));
    const van = await json<VehicleDetailDto>(send("POST", "/api/vehicles", { name: "Transporter", plate: "KA-XY 7" }));
    const account = await json<{ id: string }>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const book = (date: string, amount: number, counterparty: string, purpose: string) =>
      send("POST", "/api/budget/bookings", { accountId: account.id, date, amount, counterparty, purpose });
    await book("2026-11-06", -13200, "Bundeskasse", "Kfz-Steuer fuer KA XY 107 fuer die Zeit vom 06.11.2026 bis zum 05.11.2027");
    await book("2026-02-04", -61000, "Bundeskasse", "Kfz-Steuer fuer KA XY 7 fuer die Zeit vom 04.02.2026");
    await book("2026-01-15", -31000, "HUK-Coburg", "Beitrag Kfz-Versicherung KAXY107 2026");
    await book("2026-03-01", -500, "Shop", "Bestellung KA XY 1070"); // another number
    await book("2026-03-02", 13200, "Bundeskasse", "Erstattung Kfz-Steuer KA XY 107"); // money in
    // One insurance debit for both cars (and a pension), split by hand with the plate in the notes
    await send("POST", "/api/budget/bookings", {
      accountId: account.id,
      date: "2026-01-02",
      amount: -197090,
      counterparty: "WUERTT.VERSICHERG.AG",
      purpose: "05-1234567-01 Fonds-Rente 120.00E /40-2345678-02 KA XY 107 600.50E /40-3456789-03 KA XY 7 1250.40E",
      splits: [
        { categoryId: null, amount: -12000, note: "Fonds-Rente" },
        { categoryId: null, amount: -60050, note: "40-2345678-02 KA XY 107" },
        { categoryId: null, amount: -125040, note: "40-3456789-03 KA XY 7" },
      ],
    });
    // Not split but naming both: belongs to neither
    await book("2026-04-01", -1000, "Garage", "Waesche KA XY 107 und KA XY 7");
    // The plate only in a split's note (the purpose names the contract): found through the note
    await send("POST", "/api/budget/bookings", {
      accountId: account.id,
      date: "2026-05-02",
      amount: -5000,
      counterparty: "WUERTT.VERSICHERG.AG",
      purpose: "Sammelbeitrag Schutzbrief",
      splits: [
        { categoryId: null, amount: -2000, note: "Hausrat" },
        { categoryId: null, amount: -3000, note: "Schutzbrief KA-XY 7" },
      ],
    });

    const t = await get<VehicleDetailDto>(`/api/vehicles/${passat.id}`);
    expect(t.costs.map((c) => [c.date, c.kind, c.amount, c.note, c.bookingId !== null])).toEqual([
      ["2026-11-06", "tax", 13200, "Bundeskasse", true],
      ["2026-01-15", "insurance", 31000, "HUK-Coburg", true],
      ["2026-01-02", "insurance", 60050, "WUERTT.VERSICHERG.AG", true],
    ]);
    expect(t.years[0]).toMatchObject({ year: 2026, costs: 104250, costsByKind: { tax: 13200, insurance: 91050 } });
    const d = await get<VehicleDetailDto>(`/api/vehicles/${van.id}`);
    expect(d.costs.map((c) => [c.kind, c.amount])).toEqual([
      ["insurance", 3000],
      ["tax", 61000],
      ["insurance", 125040],
    ]);
    // Read-only on the vehicle
    expect((await send("DELETE", `/api/vehicles/${passat.id}/costs/${t.costs[0]!.id}`)).status).toBe(404);
  });

  it("keeps odometer, fuel stops and costs with consumption and yearly statistics (private mode)", async () => {
    const { get, send, json } = await setup();
    const car = await json<VehicleDetailDto>(send("POST", "/api/vehicles", { name: "Golf", plate: "KA-AB 123", model: "VW Golf 8", fuel: "petrol" }));
    expect(car).toMatchObject({ mode: "private", km: null, reminders: [], trips: [] });

    await send("POST", `/api/vehicles/${car.id}/readings${T}`, { date: "2026-01-02", km: 40_000 });
    // Full tank, a partial stop, full again: 20 + 30 litres over 800 km = 6.25 l/100 km
    await send("POST", `/api/vehicles/${car.id}/costs${T}`, { date: "2026-03-01", kind: "fuel", amount: 7000, km: 41_000, quantity: 40, fullTank: true });
    await send("POST", `/api/vehicles/${car.id}/costs${T}`, { date: "2026-03-10", kind: "fuel", amount: 3500, km: 41_400, quantity: 20, fullTank: false });
    await send("POST", `/api/vehicles/${car.id}/costs${T}`, { date: "2026-03-20", kind: "fuel", amount: 5200, km: 41_800, quantity: 30, fullTank: true });
    await send("POST", `/api/vehicles/${car.id}/costs${T}`, { date: "2026-05-05", kind: "insurance", amount: 48_000 });
    const d = await json<VehicleDetailDto>(send("POST", `/api/vehicles/${car.id}/readings${T}`, { date: "2026-11-01", km: 50_000 }));
    expect(d).toMatchObject({ km: 50_000, kmDate: "2026-11-01" });
    expect(d.years[0]).toMatchObject({ year: 2026, km: 10_000, costs: 63_700, costsByKind: { fuel: 15_700, insurance: 48_000 }, consumption: 6.25, tripKm: null });
    expect(d.years[0]!.costPerKm).toBe(6.4);

    // Trips need tax mode
    expect((await send("POST", `/api/vehicles/${car.id}/trips${T}`, trip("2026-11-10", 50_000, 50_020))).status).toBe(409);
    const list = await get<VehicleDto[]>(`/api/vehicles${T}`);
    expect(list.map((v) => [v.name, v.km])).toEqual([["Golf", 50_000]]);
    expect((await send("DELETE", `/api/vehicles/${car.id}`)).status).toBe(204);
  });

  it("keeps a tax logbook: closed chain, revisions with reasons, cancelled instead of deleted", async () => {
    clock.day = "2026-11-12";
    const { send, json } = await setup();
    const car = await json<VehicleDetailDto>(send("POST", "/api/vehicles", { name: "Firmenwagen", plate: "KA-CD 9" }));
    // Tax mode needs the logbook's start
    expect((await send("PUT", `/api/vehicles/${car.id}/mode`, { mode: "tax" })).status).toBe(400);
    await send("PUT", `/api/vehicles/${car.id}/mode`, { mode: "tax", start: "2026-11-01", startKm: 10_000 });

    const business = { kind: "business", destination: "Ulm, Kunde GmbH", purpose: "Projektbesprechung", partner: "Frau Muster" };
    // Business trips need destination and purpose
    expect((await send("POST", `/api/vehicles/${car.id}/trips${T}`, trip("2026-11-02", 10_000, 10_040, { kind: "business" }))).status).toBe(400);
    let d = await json<VehicleDetailDto>(send("POST", `/api/vehicles/${car.id}/trips${T}`, trip("2026-11-02", 10_000, 10_040, business)));
    await send("POST", `/api/vehicles/${car.id}/trips${T}`, trip("2026-11-03", 10_040, 10_055, { kind: "commute" }));
    // Refused: in the future, before the start, overlapping, or out of date order
    for (const [t, error] of [
      [trip("2026-11-13", 10_055, 10_060), "trip_future"],
      [trip("2026-10-31", 9_990, 10_000), "trip_before_start"],
      [trip("2026-11-04", 10_050, 10_070), "trip_overlap"],
      [trip("2026-11-01", 10_100, 10_120), "trip_order"],
    ] as const) {
      const res = await send("POST", `/api/vehicles/${car.id}/trips${T}`, t);
      expect([res.status, ((await res.json()) as { error: string }).error]).toEqual([409, error]);
    }
    // A gap from 10 055 to 10 080 is shown until it is filled
    d = await json<VehicleDetailDto>(send("POST", `/api/vehicles/${car.id}/trips${T}`, trip("2026-11-10", 10_080, 10_100)));
    expect(d.tripGaps).toEqual([{ fromKm: 10_055, toKm: 10_080 }]);
    expect(d.gaps).toBe(1);
    d = await json<VehicleDetailDto>(send("POST", `/api/vehicles/${car.id}/trips${T}`, trip("2026-11-05", 10_055, 10_080)));
    expect(d.tripGaps).toEqual([]);

    // A change needs a reason and keeps the state before
    const first = d.trips.find((t) => t.startKm === 10_000)!;
    expect((await send("PUT", `/api/vehicles/${car.id}/trips/${first.id}${T}`, { trip: { ...business, date: "2026-11-02", startKm: 10_000, endKm: 10_040 } })).status).toBe(400);
    d = await json<VehicleDetailDto>(
      send("PUT", `/api/vehicles/${car.id}/trips/${first.id}${T}`, { trip: { ...business, purpose: "Angebot besprechen", date: "2026-11-02", startKm: 10_000, endKm: 10_040 }, reason: "Zweck präzisiert" }),
    );
    const changed = d.trips.find((t) => t.id === first.id)!;
    expect(changed).toMatchObject({ purpose: "Angebot besprechen" });
    expect(changed.revisions).toMatchObject([{ reason: "Zweck präzisiert", before: { purpose: "Projektbesprechung" } }]);

    // Cancelled: stays visible with its reason, opens its km as a gap again, cannot be changed
    const last = d.trips.find((t) => t.startKm === 10_080)!;
    d = await json<VehicleDetailDto>(send("POST", `/api/vehicles/${car.id}/trips/${last.id}/cancel${T}`, { reason: "Doppelt erfasst" }));
    expect(d.trips.find((t) => t.id === last.id)).toMatchObject({ cancelReason: "Doppelt erfasst" });
    expect(d.trips).toHaveLength(4);
    expect(d.km).toBe(10_080);
    expect((await send("PUT", `/api/vehicles/${car.id}/trips/${last.id}${T}`, { trip: trip("2026-11-10", 10_080, 10_100), reason: "zurück" })).status).toBe(409);
    expect(d.years[0]!.tripKm).toEqual({ business: 40, commute: 15, private: 25 });

    // With trips: no way back to private, no deletion (archive only)
    expect((await send("PUT", `/api/vehicles/${car.id}/mode`, { mode: "private" })).status).toBe(409);
    expect((await send("DELETE", `/api/vehicles/${car.id}`)).status).toBe(409);
  });

  it("marks trips entered late", async () => {
    const { send, json } = await setup();
    const car = await json<VehicleDetailDto>(send("POST", "/api/vehicles", { name: "Auto" }));
    await send("PUT", `/api/vehicles/${car.id}/mode`, { mode: "tax", start: "2020-01-01", startKm: 0 });
    const d = await json<VehicleDetailDto>(send("POST", `/api/vehicles/${car.id}/trips${T}`, trip("2020-01-02", 0, 10)));
    expect(d.trips[0]!.late).toBe(true);
  });

  it("shows reminders in the calendar and follows a done one with the next", async () => {
    clock.day = "2026-11-12";
    const { get, send, json } = await setup();
    const car = await json<VehicleDetailDto>(send("POST", "/api/vehicles", { name: "Golf" }));
    await send("POST", `/api/vehicles/${car.id}/readings${T}`, { date: "2026-11-01", km: 50_000 });
    let d = await json<VehicleDetailDto>(send("POST", `/api/vehicles/${car.id}/reminders${T}`, { kind: "hu", title: "HU", dueDate: "2027-03-31", intervalMonths: 24 }));
    // Due by km: without a pace no date yet; at or above the km it is overdue
    d = await json<VehicleDetailDto>(send("POST", `/api/vehicles/${car.id}/reminders${T}`, { kind: "service", title: "Inspektion", dueKm: 49_000 }));
    expect(d.reminders.map((r) => [r.title, r.due, r.overdue])).toEqual([
      ["Inspektion", "2026-11-12", true],
      ["HU", "2027-03-31", false],
    ]);

    const calendars = await get<CalendarDto[]>("/api/calendar/calendars");
    expect(calendars.find((c) => c.kind === "vehicles")).toMatchObject({ icon: "car" });
    const occ = await get<OccurrenceDto[]>("/api/calendar/occurrences?from=2027-03-01&to=2027-03-31");
    expect(occ.map((o) => [o.kind, o.title, o.label, o.start, o.vehicleId])).toEqual([["vehicle", "HU", "Golf", "2027-03-31", car.id]]);

    const hu = d.reminders.find((r) => r.kind === "hu")!;
    d = await json<VehicleDetailDto>(send("POST", `/api/vehicles/${car.id}/reminders/${hu.id}/done${T}`, { date: "2027-03-15", km: 55_000 }));
    expect(d.doneReminders.map((r) => [r.title, r.doneAt])).toEqual([["HU", "2027-03-15"]]);
    expect(d.reminders.find((r) => r.kind === "hu")).toMatchObject({ dueDate: "2029-03-15", intervalMonths: 24 });
    expect((await send("POST", `/api/vehicles/${car.id}/reminders/${hu.id}/done${T}`, { date: "2027-03-15" })).status).toBe(409);
  });

  it("links fuel stops to the card payment at the station and enters one from a booking", async () => {
    const { get, send, json } = await setup();
    const giro = await json<BudgetAccountDto>(send("POST", "/api/budget/accounts", { name: "Giro" }));
    const car = await json<VehicleDetailDto>(send("POST", "/api/vehicles", { name: "Passat", plate: "KA-AB 1" }));
    const van = await json<VehicleDetailDto>(send("POST", "/api/vehicles", { name: "Bulli" }));
    const book = (date: string, amount: number, counterparty: string, purpose = "") =>
      json<BudgetBookingDto>(send("POST", "/api/budget/bookings", { accountId: giro.id, date, amount, counterparty, purpose }));
    const bookingOf = async (id: string) => (await get<BudgetBookingDto[]>("/api/budget/bookings")).find((b) => b.id === id)!;

    // Booked first, the fuel stop entered later: linked, the booking gets the fuel category
    const aral = await book("2026-11-09", -7210, "ARAL AG", "ARAL Station 123 Ulm 07.11.2026 um 17:31:02 Uhr");
    let detail = await json<VehicleDetailDto>(send("POST", `/api/vehicles/${car.id}/costs`, { date: "2026-11-07", kind: "fuel", amount: 7210, km: 12000, quantity: 40 }));
    const stop = detail.costs.find((c) => c.kind === "fuel")!;
    expect(stop.payment).toMatchObject({ id: aral.id, accountName: "Giro", amount: -7210 });
    expect(await bookingOf(aral.id)).toMatchObject({ categoryId: "preset-fuel", categorySource: "fuel", fuelStops: [{ id: stop.id, vehicleName: "Passat", kind: "fuel", quantity: 40 }] });

    // A station not named: only suggested; linked by hand
    const unnamed = await book("2026-11-16", -5000, "Autohof Mustermann");
    detail = await json<VehicleDetailDto>(send("POST", `/api/vehicles/${car.id}/costs`, { date: "2026-11-15", kind: "fuel", amount: 5000, km: 12500, quantity: 28 }));
    const second = detail.costs.find((c) => c.amount === 5000)!;
    expect(second.payment).toBeNull();
    expect(await get<FuelBookingCandidateDto[]>(`/api/vehicles/${car.id}/costs/${second.id}/bookings`)).toMatchObject([{ id: unnamed.id, strength: "likely" }]);
    expect(await get<BookingFuelCandidateDto[]>(`/api/budget/bookings/${unnamed.id}/fuel`)).toMatchObject([{ id: second.id, vehicleName: "Passat", strength: "likely" }]);
    detail = await json<VehicleDetailDto>(send("PUT", `/api/vehicles/${car.id}/costs/${second.id}/booking`, { bookingId: unnamed.id }));
    expect(detail.costs.find((c) => c.id === second.id)!.payment?.id).toBe(unnamed.id);
    expect((await bookingOf(unnamed.id)).categorySource).toBe("fuel");
    // Not a fuel stop any more: the link goes and the booking back to the rules
    await send("PUT", `/api/vehicles/${car.id}/costs/${second.id}`, { date: "2026-11-15", kind: "wash", amount: 5000 });
    expect(await bookingOf(unnamed.id)).toMatchObject({ categoryId: null, categorySource: null, fuelStops: [] });

    // A station payment without a fuel stop: entered from the booking (day from the card, amount)
    const shell = await book("2026-11-20", -6400, "Shell Deutschland", "SHELL 4711 18.11.2026 um 08:02:11 Uhr");
    const entered = await json<BudgetBookingDto>(send("POST", `/api/budget/bookings/${shell.id}/fuel`, { vehicleId: van.id, km: 80000, quantity: 35.5 }));
    expect(entered).toMatchObject({ categoryId: "preset-fuel", categorySource: "fuel", fuelStops: [{ vehicleId: van.id, date: "2026-11-18", quantity: 35.5 }] });
    expect((await get<VehicleDetailDto>(`/api/vehicles/${van.id}`)).costs).toMatchObject([{ date: "2026-11-18", kind: "fuel", amount: 6400, km: 80000, payment: { id: shell.id } }]);
    expect((await send("POST", `/api/budget/bookings/${shell.id}/fuel`, { vehicleId: "nope" })).status).toBe(404);

    // Deleting the fuel stop hands the booking back
    await send("DELETE", `/api/vehicles/${car.id}/costs/${stop.id}`);
    expect(await bookingOf(aral.id)).toMatchObject({ categorySource: null, fuelStops: [] });
  });
});
