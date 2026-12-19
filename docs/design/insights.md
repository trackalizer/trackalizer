# Insights

Data of several areas side by side ("Zusammenhänge", area key `insights`, web `/insights`, app
tab `insights` with a switch Health · Money: intake, weight, weekdays, activity – or food cost,
cash and fuel). First version: intake and weight.

## Computation

- `GET /api/insights?weeks=8|26|52&today=` (`routes/insights.ts`, `computeInsights` in
  `packages/shared/src/insights.ts`), MCP `get_insights`. The period is whole weeks (Monday to
  Sunday) up to the current one (`insightsRange`); the intake counts up to yesterday (today is
  still open), weighings up to today.
- Per logged day (days with entries): kcal, the goals' energy target and – with automatic goals –
  their expenditure (`targetsFor`, as in the diary).
- Result: average intake and target of the logged days; first and last weighing and the change;
  the maintenance level of the period (`estimateAdaptiveTdee` over its logged days and weighings,
  or why it is missing); `balance` – Σ(intake − the goals' expenditure) ÷ 7,700 kcal/kg over the
  logged days with an expenditure (`expectedKg`) against the scale (`measuredKg`), a mismatch
  from 1.5 kg (`balanceMismatch`); per week the average intake, logged days and last weighing;
  per weekday the average intake.
- Further cards (`InsightExtras`, computed in the same call):
  - `activity`: steps and active kcal per week (daily device values, the highest per day) and
    the week's weight change; the average weight change in weeks above and below the median
    steps (from 4 such weeks).
  - `foodCost`: cents per 1,000 kcal of the logged entries with a price (`entryCost`, as the
    diary), per week and in all, with the share of kcal priced.
  - `cash`: withdrawals (negative bookings of the user's accounts) into the cash category and its
    subcategories (splits not counted) per week, against the days over the target (> 110 %); the
    average days over the target in weeks with and without one. The category: chosen
    (`user_setting` "insights", `GET/PUT /api/insights/settings`, 404 for an unknown category),
    else one named "Bargeld"/"Cash".
  - `fuel`: per vehicle fuel and charging costs and the km driven (highest odometer up to the end
    − highest before the start, else the lowest inside) in the period and per month, cents per
    100 km.

## UI

- Period switch 8 weeks · 6 months · 1 year.
- Tiles: Ø eaten (days, target), weight change (first → last weighing), maintenance from the
  data, "calculation vs. scale" (amber with a hint when they disagree; "automatic goals only"
  without an expenditure).
- "Calories and weight": weekly average intake and the weekly weight as two line charts on the
  same weeks (one scale each, never a second axis; readout with the week's Monday), below a
  sentence how many weeks were more than 150 kcal above the maintenance level.
- "Calories by weekday": horizontal bars, the highest one in the brand colour, a mark at the
  average target.
- Overview tile (web and app): maintenance level and weight change of the last 8 weeks, the
  mismatch hint when it applies. The app screen shows the same cards (chips for the period).
- Below, two per row: "Activity and weight" (weekly steps and active kcal, the sentence on weeks
  with more or fewer steps), "What your food costs" (€ per 1,000 kcal, share priced, weekly line),
  "Cash and days over the target" (category select, weekly withdrawals as bars, the comparison),
  "Fuel cost per km" (per vehicle € per 100 km, cost and km, monthly line). The app shows the
  same cards; its cash category is read-only (chosen on the web).
- Left out: sleep against the next day's intake (sleep is not tracked reliably).
