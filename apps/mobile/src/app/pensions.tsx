import { useQuery } from "@tanstack/react-query";
import { isPensionStale, PENSION_FLAGS, PENSION_INFLATION, pensionDeductionsText, pensionYardstickLines, PENSION_LEVELS, PENSION_PILLARS, pensionKey, pensionPaperlessQuery, todaysMoneyExample, type PensionClaimDto, type PensionCoverageDto, type PensionValueDto } from "@trackalizer/shared";
import { Stack } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { money } from "../components/budget/categories.ts";
import { dayText } from "../components/budget/contracts.tsx";
import { usePensions } from "../components/budget/pensions.ts";
import { PAPERLESS_SETTINGS_QUERY, paperlessLink } from "../components/inventory/format.ts";
import { Card, ErrorText, Icon, Muted } from "../components/ui.tsx";
import { errorText, useI18n } from "../i18n/index.ts";
import { today } from "../lib/format.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";

const monthText = (locale: string, day: string) => new Date(`${day}T12:00:00`).toLocaleDateString(locale, { month: "short", year: "numeric" });
/** The reachable monthly pension the history bars show: projected, else guaranteed, else reached. */
const reachable = (v: PensionValueDto) => v.pensionProjectedReachable ?? v.pensionGuaranteedReachable ?? v.pensionGuaranteedReached;

/**
 * Pension entitlements, read only: the monthly sums per level, then one card per entitlement
 * (statutory, occupational, private, in this order, the pillar as a chip) with the newest
 * statement, the linked contract, the facts and the statements behind toggles. Import and entry
 * stay on the web.
 */
export default function PensionsScreen() {
  const insets = useSafeAreaInsets();
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const c = useTheme();
  const { serverUrl, api } = useSession();
  const pensions = usePensions();
  const paperless = useQuery({ queryKey: PAPERLESS_SETTINGS_QUERY, queryFn: api.paperlessSettings, staleTime: 10 * 60_000 });
  const paperlessUrl = paperless.data?.url && paperless.data.hasToken ? paperless.data.url : null;
  const [open, setOpen] = useState<Record<string, "flags" | "history" | "documents" | undefined>>({});
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await pensions.refetch();
    setRefreshing(false);
  };
  const day = today();
  const claims = (pensions.data?.claims ?? []).filter((x) => !x.archived);
  const ordered = PENSION_PILLARS.flatMap((pillar) => claims.filter((x) => x.pillar === pillar));
  const totals = pensions.data?.totals;
  const toggle = (id: string, what: "flags" | "history" | "documents") => setOpen({ ...open, [id]: open[id] === what ? undefined : what });

  const history = (x: PensionClaimDto) => {
    const capitalOnly = (v: PensionValueDto) => reachable(v) === null && v.currentCapital !== null;
    const max = Math.max(1, ...x.values.map((v) => reachable(v) ?? 0));
    const maxCapital = Math.max(1, ...x.values.filter(capitalOnly).map((v) => v.currentCapital!));
    return (
      <View style={{ gap: 6 }}>
        {x.values.length > 1 && (
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 3, height: 64 }}>
            {[...x.values].reverse().map((v) => (
              <View key={v.id} style={{ flex: 1, alignItems: "center", justifyContent: "flex-end", height: "100%" }}>
                <View
                  style={{
                    width: "70%",
                    borderTopLeftRadius: 3,
                    borderTopRightRadius: 3,
                    backgroundColor: c.brand,
                    opacity: capitalOnly(v) ? 0.3 : 1,
                    height: `${capitalOnly(v) ? (v.currentCapital! / maxCapital) * 100 : ((reachable(v) ?? 0) / max) * 100}%`,
                  }}
                />
              </View>
            ))}
          </View>
        )}
        {x.values.map((v) => (
          <View key={v.id} style={{ flexDirection: "row", gap: 10, borderTopWidth: 1, borderColor: c.border, paddingTop: 4 }}>
            <Muted style={{ width: 84, fontSize: 13 }}>{dayText(locale, v.asOf)}</Muted>
            <Text style={{ color: c.text, flex: 1, fontSize: 13 }} numberOfLines={1}>
              {capitalOnly(v)
                ? p.historyCapital(money(locale, v.currentCapital!))
                : [v.pensionGuaranteedReached, v.pensionProjectedReachable].map((n) => (n === null ? "–" : money(locale, n))).join(" · ")}
            </Text>
          </View>
        ))}
      </View>
    );
  };

  const card = (x: PensionClaimDto) => {
    const latest = x.values[0];
    const stale = latest ? isPensionStale(latest.asOf, day) : false;
    const flags = x.flags ? PENSION_FLAGS.filter((f) => typeof x.flags![f] === "boolean") : [];
    return (
      <Card key={x.id} style={{ gap: 8 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
          <Icon name="elderly" color={c.brand} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.text, fontSize: 15, fontWeight: "600" }} numberOfLines={1}>{x.product || x.provider}</Text>
            <Text style={{ color: c.muted, fontSize: 12 }} numberOfLines={1}>{[x.product ? x.provider : "", x.reference].filter(Boolean).join(" · ")}</Text>
          </View>
          <View style={{ alignItems: "flex-end", gap: 3 }}>
            <Text style={{ color: c.brand, fontSize: 11, fontWeight: "600", backgroundColor: c.brandSoft, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: "hidden" }}>
              {p.pillars[x.pillar]}
            </Text>
            {x.pensionStart && <Muted style={{ fontSize: 11 }}>{p.start(monthText(locale, x.pensionStart))}</Muted>}
          </View>
        </View>
        {latest ? (
          <>
            <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 6 }}>
              {PENSION_LEVELS.map((l) => {
                const v = latest[pensionKey("pension", l)];
                return (
                  <View key={l} style={{ width: "50%" }}>
                    <Muted style={{ fontSize: 11 }}>{p.levels[l]}</Muted>
                    <Text style={{ color: c.text, fontWeight: "600" }}>{v === null ? "–" : money(locale, v)}</Text>
                  </View>
                );
              })}
            </View>
            {(["lumpSum", "capital"] as const).map((k) => {
              const parts = PENSION_LEVELS.flatMap((l) => {
                const v = latest[pensionKey(k, l)];
                return v === null ? [] : [`${p.levels[l]} ${money(locale, v)}`];
              });
              return parts.length ? (
                <Muted key={k} style={{ fontSize: 12 }}>
                  {p.kinds[k]}: {parts.join(" · ")}
                </Muted>
              ) : null;
            })}
            {latest.currentCapital !== null && (
              <Muted style={{ fontSize: 12 }}>
                {p.currentCapital}: {money(locale, latest.currentCapital)}
              </Muted>
            )}
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              {stale && <Icon name="warning-amber" size={14} color={c.warn} />}
              <Text style={{ color: stale ? c.warn : c.muted, fontSize: 12 }}>{stale ? p.stale(dayText(locale, latest.asOf)) : p.asOf(dayText(locale, latest.asOf))}</Text>
            </View>
          </>
        ) : (
          <Muted>{p.noValues}</Muted>
        )}
        {x.contract && (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Icon name="description" size={16} color={c.muted} />
            <Text style={{ color: c.text, flexShrink: 1, fontSize: 13 }} numberOfLines={1}>
              {p.contract(x.contract.name)}
              {x.contract.monthly !== null && <Text style={{ color: c.muted }}> · {p.perMonth(money(locale, x.contract.monthly))}</Text>}
            </Text>
          </View>
        )}
        {!!x.notes && (
          <Text style={{ color: c.muted, fontSize: 12 }} numberOfLines={2}>
            {x.notes}
          </Text>
        )}
        <View style={{ flexDirection: "row", gap: 16 }}>
          {flags.length > 0 && (
            <Pressable onPress={() => toggle(x.id, "flags")} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 4 }}>
              <Icon name={open[x.id] === "flags" ? "expand-less" : "expand-more"} size={18} color={c.muted} />
              <Muted style={{ fontSize: 13 }}>{p.flagsTitle}</Muted>
            </Pressable>
          )}
          {paperlessUrl && !!pensionPaperlessQuery(x) && (
            <Pressable onPress={() => toggle(x.id, "documents")} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 4 }}>
              <Icon name={open[x.id] === "documents" ? "expand-less" : "expand-more"} size={18} color={c.muted} />
              <Muted style={{ fontSize: 13 }}>{p.documents}</Muted>
            </Pressable>
          )}
          {x.values.length > 0 && (
            <Pressable onPress={() => toggle(x.id, "history")} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 4 }}>
              <Icon name={open[x.id] === "history" ? "expand-less" : "expand-more"} size={18} color={c.muted} />
              <Muted style={{ fontSize: 13 }}>{p.history(x.values.length)}</Muted>
            </Pressable>
          )}
        </View>
        {open[x.id] === "flags" &&
          flags.map((f) => (
            <View key={f} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Icon name={x.flags![f] ? "check-circle-outline" : "block"} size={16} color={x.flags![f] ? c.brand : c.muted} />
              <Text style={{ color: x.flags![f] ? c.text : c.muted, fontSize: 13 }}>{p.flags[f]}</Text>
            </View>
          ))}
        {open[x.id] === "history" && history(x)}
        {open[x.id] === "documents" && paperlessUrl && <Documents claim={x} url={paperlessUrl} />}
      </Card>
    );
  };

  const tile = (label: string, value: number) => (
    <Card key={label} style={{ flexBasis: "47%", flexGrow: 1, gap: 2 }}>
      <Muted style={{ fontSize: 12 }}>{label}</Muted>
      <Text style={{ color: c.text, fontSize: 17, fontWeight: "600" }} numberOfLines={1}>{money(locale, value)}</Text>
    </Card>
  );

  return (
    <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 14 + insets.bottom, gap: 12 }} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} />}>
      <Stack.Screen options={{ title: p.title }} />
      {pensions.isPending ? (
        <ActivityIndicator color={c.brand} />
      ) : pensions.error ? (
        <ErrorText>{errorText(t, pensions.error)}</ErrorText>
      ) : !claims.length ? (
        <Card>
          <Muted>{p.none}</Muted>
        </Card>
      ) : (
        <>
          {totals && (
            <>
              <Text style={{ color: c.text, fontWeight: "600" }}>{p.totalsTitle}</Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{PENSION_LEVELS.map((l) => tile(p.levels[l], totals.pension[l]))}</View>
              <Muted style={{ fontSize: 12 }}>{p.totalsHint}</Muted>
              {pensions.data?.coverage && <Coverage coverage={pensions.data.coverage} claims={pensions.data.claims} guaranteed={totals.pension.guaranteedReachable} projected={totals.pension.projectedReachable} />}
            </>
          )}
          {ordered.map(card)}
        </>
      )}
      <Muted style={{ fontSize: 12 }}>{p.hint}</Muted>
      <Pressable onPress={() => void Linking.openURL(`${serverUrl}/finance/pensions`)} style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}>
        <Icon name="open-in-new" size={18} color={c.brand} />
        <Text style={{ color: c.brand, flexShrink: 1 }}>{p.manageInBrowser}</Text>
      </Pressable>
    </ScrollView>
  );
}

/** The expected pension against today's costs: a bar per value on one scale, marks for fixed costs and average expenses – as on the web. */
function Coverage({ coverage, claims, guaranteed, projected }: { coverage: PensionCoverageDto; claims: PensionClaimDto[]; guaranteed: number; projected: number }) {
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const c = useTheme();
  const [help, setHelp] = useState(false);
  const { net, deductions, retirement } = coverage;
  // The yardsticks are the costs expected in retirement; today's stand beside them where they differ
  const { fixedCosts, expenses } = retirement;
  // With deductions set (on the web), the bars and shares use the net sums; the gross ones stay beside them.
  const rows = [
    { key: "guaranteed", label: p.levels.guaranteedReachable, gross: guaranteed, value: net ? net.guaranteedReachable : guaranteed, strong: true },
    { key: "today", label: p.coverageProjectedToday, gross: coverage.projectedToday, value: net ? net.projectedToday : coverage.projectedToday, strong: true },
    { key: "projected", label: p.coverageProjectedNominal, gross: projected, value: net ? net.projectedReachable : projected, strong: false },
  ].filter((r) => r.gross > 0);
  if (!rows.length) return null;
  const max = Math.max(1, fixedCosts, expenses ?? 0, ...rows.map((r) => r.value));
  const pct = (n: number) => `${(n / max) * 100}%` as const;
  const share = (value: number, of: number) => (value / of).toLocaleString(locale, { style: "percent", maximumFractionDigits: 0 });
  const marks = [
    { value: fixedCosts, today: coverage.fixedCosts, label: retirement.changes.length ? p.coverageFixedRetirement : p.coverageFixed, color: c.warn },
    ...(expenses !== null ? [{ value: expenses, today: coverage.expenses ?? expenses, label: expenses !== coverage.expenses ? p.coverageExpensesRetirement : p.coverageExpenses, color: c.danger }] : []),
  ].filter((m) => m.value > 0);
  return (
    <Card style={{ gap: 10 }}>
      <View style={{ gap: 2 }}>
        <Pressable onPress={() => setHelp(!help)} accessibilityRole="button" accessibilityLabel={p.coverageHelp} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Text style={{ color: c.text, fontWeight: "600" }}>{p.coverageTitle}</Text>
          <Icon name="help-outline" size={18} color={help ? c.brand : c.muted} />
        </Pressable>
        {net && <Muted style={{ fontSize: 12 }}>{p.coverageDeductions(pensionDeductionsText(deductions, p.pillars, locale))}</Muted>}
      </View>
      {marks.map((m) => (
        <View key={m.label} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <View style={{ width: 3, height: 12, backgroundColor: m.color }} />
          <Muted style={{ fontSize: 12, flex: 1 }}>{m.label}</Muted>
          <Text style={{ color: c.text, fontSize: 13, fontWeight: "500" }}>
            {money(locale, m.value)}
            {m.today !== m.value && <Text style={{ color: c.muted, fontSize: 11, fontWeight: "400" }}>{`  ${p.coverageToday(money(locale, m.today))}`}</Text>}
          </Text>
        </View>
      ))}
      {rows.map((r) => (
        <View key={r.key} style={{ gap: 3 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", gap: 8 }}>
            <Muted style={{ fontSize: 12, flexShrink: 1 }}>{r.label}</Muted>
            <Text style={{ color: c.text, fontWeight: r.strong ? "600" : "400" }}>
              {money(locale, r.value)}
              {net && <Text style={{ color: c.muted, fontSize: 11, fontWeight: "400" }}>{`  ${p.coverageGross(money(locale, r.gross))}`}</Text>}
            </Text>
          </View>
          <View style={{ height: 12, borderRadius: 4, backgroundColor: c.border }}>
            <View style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: pct(r.value), borderRadius: 4, backgroundColor: c.brand, opacity: r.strong ? 1 : 0.35 }} />
            {marks.map((m) => (
              <View key={m.label} style={{ position: "absolute", top: -3, bottom: -3, left: pct(m.value), width: 2, backgroundColor: m.color }} />
            ))}
          </View>
          <Muted style={{ fontSize: 11 }}>
            {[fixedCosts > 0 ? p.coverageOfFixed(share(r.value, fixedCosts)) : "", expenses ? p.coverageOfExpenses(share(r.value, expenses)) : ""].filter(Boolean).join(" · ")}
          </Muted>
        </View>
      ))}
      <Muted style={{ fontSize: 11 }}>{(net ? p.coverageShortNet : p.coverageShortGross)((PENSION_INFLATION * 100).toLocaleString(locale))}</Muted>
      {help && <CoverageHelp coverage={coverage} claims={claims} />}
    </Card>
  );
}

/** The claim's letters in Paperless (searched by the query entered or the reference); each opens in the browser. */
function Documents({ claim, url }: { claim: PensionClaimDto; url: string }) {
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const c = useTheme();
  const { api } = useSession();
  const query = pensionPaperlessQuery(claim);
  const docs = useQuery({ queryKey: ["paperless", "documents", "pension", query], queryFn: () => api.paperlessDocuments(query), staleTime: 5 * 60_000 });
  if (docs.isPending) return <ActivityIndicator color={c.brand} />;
  if (docs.error) return <ErrorText>{errorText(t, docs.error)}</ErrorText>;
  if (!docs.data.documents.length) return <Muted style={{ fontSize: 13 }}>{p.documentsNone(query)}</Muted>;
  return (
    <View style={{ gap: 2 }}>
      {[...docs.data.documents].sort((a, b) => b.created.localeCompare(a.created)).map((d) => (
        <Pressable key={d.id} onPress={() => void Linking.openURL(paperlessLink(url, d.id))} style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 5 }, pressed && { opacity: 0.5 }]}>
          <Icon name="description" size={16} color={c.muted} />
          <Text style={{ color: c.text, flex: 1, fontSize: 13 }} numberOfLines={1}>{d.title || `#${d.id}`}</Text>
          <Muted style={{ fontSize: 12 }}>{dayText(locale, d.created.slice(0, 10))}</Muted>
          <Icon name="open-in-new" size={14} color={c.muted} />
        </Pressable>
      ))}
      {docs.data.count > docs.data.documents.length && <Muted style={{ fontSize: 12 }}>{p.documentsMore(docs.data.documents.length, docs.data.count)}</Muted>}
    </View>
  );
}

/** "How the card reckons", folded out under the card: the same sections as on the web, with the user's own numbers. */
function CoverageHelp({ coverage, claims }: { coverage: PensionCoverageDto; claims: PensionClaimDto[] }) {
  const { t, locale } = useI18n();
  const p = t.budget.pensions;
  const h = p.help;
  const c = useTheme();
  const rate = (PENSION_INFLATION * 100).toLocaleString(locale);
  const example = todaysMoneyExample(claims, today());
  const sections: [string, string[]][] = [
    [h.compareTitle, h.compare],
    [h.yardsticksTitle, pensionYardstickLines(coverage, h, (n) => money(locale, n), (d) => dayText(locale, d))],
    [h.moneyTitle, [h.money(rate), ...(example ? [h.moneyExample(money(locale, example.nominal), example.year, money(locale, example.today))] : [])]],
    [h.netTitle, [coverage.net ? h.net(pensionDeductionsText(coverage.deductions, p.pillars, locale)) : h.gross]],
    [h.missingTitle, h.missing],
  ];
  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: c.border, paddingTop: 10 }}>
      <Text style={{ color: c.text, fontWeight: "600" }}>{p.coverageHelp}</Text>
      {sections.map(([title, lines]) => (
        <View key={title} style={{ gap: 4 }}>
          <Text style={{ color: c.text, fontSize: 13, fontWeight: "600" }}>{title}</Text>
          {lines.map((l) => (
            <View key={l} style={{ flexDirection: "row", gap: 6 }}>
              <Muted style={{ fontSize: 13 }}>•</Muted>
              <Muted style={{ fontSize: 13, flex: 1 }}>{l}</Muted>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
