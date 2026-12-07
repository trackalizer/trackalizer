# Vehicles

Vehicles with odometer readings, fuel stops, costs, reminders and the tax logbook. Linking fuel stops to bank bookings: `finances.md`.

## Data model

- **Vehicles** (`apps/server/src/vehicles.ts`, `routes/vehicles.ts`, `packages/shared/src/vehicles.ts`):
  `vehicle` per account (name, plate, model, fuel, `mode` `private` or `tax`, `logbookStart`/
  `logbookStartKm`, archived). `vehicle_reading` (odometer), `vehicle_cost` (kind, cents, optional
  km; fuel and charging with litres/kWh and `fullTank`); expenses in the owner's household budget
  whose purpose or a split's note names the plate (`plateMatcher`: any spacing or hyphens, not as
  part of a longer number; SQL first narrows to texts containing every part of a plate) join the
  costs at load time, read-only with `bookingId` – a split booking by the parts
  whose note names the plate, an unsplit one only when its purpose names a single vehicle (kind from the text: Kfz-Steuer
  → tax, Versicherung/Kasko → insurance, TÜV/DEKRA → inspection, else other); `vehicle_reminder` (HU, service, tyres:
  `dueDate` and/or `dueKm`, repetition in months and/or km; done ones keep `doneAt`/`doneKm`, a
  repeating one is followed by a new row from the day and km it was done). The odometer is the
  highest km of readings, costs with km and trips; km per day over the last year (14 days at
  least) dates km reminders (`due` = the earlier of date and expected day). Consumption per 100 km
  goes from full tank to full tank (partial stops in between count). Statistics per year: km
  (from the highest km before the year), costs per kind, cents per km, consumption, trip km per
  kind.
- **Tax logbook** (German Finanzamt rules for a "Fahrtenbuch"): only `tax` vehicles have
  `vehicle_trip` (day, start/end km, `business`/`commute`/`private`, destination and purpose –
  required for business –, business partner, remark). Trips are never deleted or edited
  silently: `PUT …/trips/:id` needs a reason and stores the previous state in
  `vehicle_trip_revision`; a wrong entry is cancelled (`cancelledAt`, reason) and stays visible;
  `createdAt` is the time of entry, trips entered more than 7 days after their day are marked
  `late`. Refused (409): trips in the future, before the logbook's start, overlapping another
  trip's km (`trip_overlap`) or out of date order with their neighbours by km (`trip_order`).
  Gaps in the km chain from the start km are reported (not refused, so a forgotten trip can be
  added later). With trips a vehicle can neither go back to private nor be deleted (archive
  only). Export (CSV with BOM and `;`, print view → PDF) is built in the web client per year,
  with time of entry, changes and cancellations.

## UI (web `/vehicles`, `/vehicles/$id`)

- List of cards (name, plate · model, odometer with its day, "Logbook (tax office)" badge, the next
  due reminder, gaps); archived ones folded. A vehicle has the tabs Overview (due reminders, table
  per year: km, costs, per km, consumption, business share) · Logbook (tax mode) or Odometer
  (private) · Costs · Reminders · Settings (`?tab=`).
- Logbook: the trip form on top (kind chips, day, start km from the chain, end km or km driven,
  destination/purpose/business partner for business trips, remark), gaps as a warning, then the
  year's trips with late/cancelled/changed marks; edit asks for a reason, cancel for one, "changed
  n×" opens the history (time of entry, each change with reason and previous state). CSV and
  print/PDF per year.
- Costs: a fuel stop paid by card shows "paid: account, day"; its dialog has "Paid" with the
  booking (unlink) or the matching bookings ("sure"/"possible", "Link").
- Reminders: kind (HU, service, tyre change, other) fills title and usual repetition (HU 24
  months, service 12 months / 15,000 km, tyres 6 months); due date and/or km; "done" with day and
  km plans the next one. They appear in the calendar "Vehicles" (car icon, opens the vehicle).
- Settings: name, plate, model, drive, notes; switching to the tax logbook (start day and km,
  confirmed) and back while there are no trips; archive; delete only without trips.
