import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { NUTRIENTS, type OffCaseDto, type OffField, type OffFieldDiff, type OffPhotoKind, type OffPhotoStateDto } from "@trackalizer/shared";
import { useState } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { imageForAi } from "../lib/image.ts";
import { PhotoButton } from "./AiEstimateForm.tsx";
import { useDialogs } from "./Confirm.tsx";
import { Icon } from "./Icon.tsx";
import { Modal } from "./Modal.tsx";

export const OFF_CASES_QUERY = ["off", "cases"] as const;

/** Open cases of the user (for marks next to own foods). */
export function useOffCases() {
  return useQuery({ queryKey: OFF_CASES_QUERY, queryFn: api.offCases });
}

/** Photos kept for OFF: long side 2000 px, JPEG. */
export const offPhoto = (file: File) => imageForAi(file, 2000);

/** One photo's state as a tick, an open box or a dash. */
function PhotoMark({ p }: { p: OffPhotoStateDto }) {
  const { t } = useI18n();
  const o = t.off;
  const have = p.ours || p.atOff;
  const text = `${o.photoKinds[p.kind]}: ${have ? (p.ours ? o.photoOurs : o.photoAtOff) : p.need === "not_needed" ? o.needs.not_needed : `${o.missing} (${o.needs[p.need]})`}`;
  return (
    <span className="inline-flex items-center gap-1" title={text}>
      {have ? (
        <Icon name="check_circle" className="size-4 text-brand-700 dark:text-brand-500" />
      ) : p.need === "not_needed" ? (
        <span className="inline-block w-4 text-center text-stone-400">–</span>
      ) : (
        <Icon name="radio_button_unchecked" className={`size-4 ${p.need === "required" ? "text-red-600" : p.need === "recommended" ? "text-amber-600" : "text-stone-400"}`} />
      )}
      <span className={have || p.need === "not_needed" || p.need === "optional" ? "text-stone-500" : ""}>{o.photoKinds[p.kind]}</span>
    </span>
  );
}

/** Foods → Open Food Facts: the cases with a checklist each, sent and dismissed ones below. */
export function OffCasesList() {
  const { t } = useI18n();
  const o = t.off;
  const { data: cases = [], isLoading } = useOffCases();
  const { data: settings } = useQuery({ queryKey: ["off", "settings"], queryFn: api.offSettings });
  const [opened, setOpened] = useState<string | null>(null);
  const current = cases.find((c) => c.foodId === opened) ?? null;
  const groups = [
    { key: "open", title: o.sections.open, items: cases.filter((c) => c.status === "open") },
    { key: "sent", title: o.sections.sent, items: cases.filter((c) => c.status === "sent") },
    { key: "dismissed", title: o.sections.dismissed, items: cases.filter((c) => c.status === "dismissed") },
  ];

  if (isLoading) return <p className="text-sm text-stone-500">{t.common.loading}</p>;
  return (
    <div className="space-y-4">
      {settings && (!settings.username || !settings.hasPassword) && (
        <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">
          {o.noAccount}{" "}
          <Link to="/profile/connections/openfoodfacts" className="font-medium underline">
            {o.toProfile}
          </Link>
        </p>
      )}
      {cases.length === 0 && <p className="py-2 text-sm text-stone-500">{o.empty}</p>}
      {groups.map(
        (g) =>
          g.items.length > 0 && (
            <div key={g.key} className="space-y-1">
              <h3 className="text-xs font-semibold tracking-wide text-stone-500 uppercase">{g.title}</h3>
              <ul className="divide-y divide-stone-200 dark:divide-stone-800">
                {g.items.map((c) => (
                  <li key={c.foodId}>
                    <button className="flex w-full flex-wrap items-start gap-x-3 gap-y-1 py-2 text-left text-sm hover:bg-stone-50 dark:hover:bg-stone-900" onClick={() => setOpened(c.foodId)}>
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="truncate font-medium">{c.name}</p>
                        <p className="truncate text-xs text-stone-500">{[c.brand, c.barcode, c.kind === "new" ? o.kinds.new : o.kinds.correction].filter(Boolean).join(" · ")}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                        <span className="inline-flex items-center gap-1" title={o.valuesTitle}>
                          {c.kind === "new" && !c.checkedAt ? (
                            <>
                              <Icon name="radio_button_unchecked" className="size-4 text-red-600" />
                              {o.notChecked}
                            </>
                          ) : (
                            <>
                              <Icon name="check_circle" className="size-4 text-brand-700 dark:text-brand-500" />
                              <span className="text-stone-500">{o.differing(c.diffs.length)}</span>
                            </>
                          )}
                        </span>
                        {c.photos.map((p) => (
                          <PhotoMark key={p.kind} p={p} />
                        ))}
                        <StateBadge c={c} />
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ),
      )}
      {current && <OffCaseDialog key={current.foodId} c={current} onClose={() => setOpened(null)} />}
    </div>
  );
}

function StateBadge({ c }: { c: OffCaseDto }) {
  const { t, locale } = useI18n();
  const o = t.off;
  if (c.status === "sent") return <span className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-700 dark:bg-brand-700/15 dark:text-brand-500">{o.sentOn(new Date(c.sentAt!).toLocaleDateString(locale))}</span>;
  if (c.status === "dismissed") return <span className="rounded bg-stone-100 px-1.5 py-0.5 text-stone-600 dark:bg-stone-800 dark:text-stone-400">{o.states.dismissed}</span>;
  if (c.changedAtOff) return <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">{o.changedAtOff}</span>;
  return c.ready ? (
    <span className="rounded bg-brand-50 px-1.5 py-0.5 text-brand-700 dark:bg-brand-700/15 dark:text-brand-500">{o.states.ready}</span>
  ) : (
    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">{c.kind === "new" && !c.checkedAt ? o.states.check : o.states.photos}</span>
  );
}

/** Value of a field for the comparison table. */
function useFieldText() {
  const { t, locale } = useI18n();
  return (d: OffFieldDiff, side: "ours" | "theirs", unit: string) => {
    const v = d[side];
    if (v === null) return "–";
    if (typeof v === "string") return d.field === "unit" ? t.off.per100(v === "ml" ? "ml" : "g") : v;
    const nutrient = NUTRIENTS.find((n) => n.key === d.field);
    const text = `${new Intl.NumberFormat(locale, { maximumFractionDigits: nutrient?.precision ?? 1 }).format(v)} ${nutrient ? nutrient.unit : unit}`;
    return side === "ours" && d.oursLabel ? `${text} (${d.oursLabel})` : text;
  };
}

/** One case: values side by side with ticks, photos, licence note, send or not report. */
function OffCaseDialog({ c, onClose }: { c: OffCaseDto; onClose: () => void }) {
  const { t } = useI18n();
  const o = t.off;
  const { confirm } = useDialogs();
  const qc = useQueryClient();
  const fieldText = useFieldText();
  /** Language of the name and the photos at OFF (the numbers count for all languages). */
  const [sendLang, setSendLang] = useState<"de" | "en">("de");
  const unitRow = c.fields.find((f) => f.field === "unit");
  const theirUnit = typeof unitRow?.theirs === "string" ? unitRow.theirs : c.unit;
  const otherBase = c.kind === "correction" && !!unitRow?.differs;
  // The serving is often one's own amount, not the maker's – sent only when ticked by hand
  const [fields, setFields] = useState<Set<OffField>>(() => new Set(c.diffs.map((d) => d.field).filter((f) => f !== "serving")));
  const [version, setVersion] = useState(() => String(Date.now()));
  const [result, setResult] = useState<{ matches: boolean } | null>(null);
  const update = (next: OffCaseDto) => {
    qc.setQueryData<OffCaseDto[]>(OFF_CASES_QUERY, (all) => (all ?? []).map((x) => (x.foodId === next.foodId ? next : x)));
    setVersion(String(Date.now()));
  };
  const check = useMutation({ mutationFn: () => api.checkOffCase(c.foodId, sendLang), onSuccess: update });
  /** The photo just saved, for a short "saved" tick on its card. */
  const [savedKind, setSavedKind] = useState<OffPhotoKind | null>(null);
  const upload = useMutation({
    mutationFn: async ({ kind, file }: { kind: OffPhotoKind; file: File }) => api.saveOffPhoto(c.foodId, { kind, image: await offPhoto(file) }),
    onSuccess: (next, { kind }) => {
      update(next);
      setSavedKind(kind);
      setTimeout(() => setSavedKind((k) => (k === kind ? null : k)), 2500);
    },
  });
  const removePhoto = useMutation({ mutationFn: (kind: OffPhotoKind) => api.deleteOffPhoto(c.foodId, kind), onSuccess: update });
  const dismiss = useMutation({ mutationFn: () => api.dismissOffCase(c.foodId), onSuccess: update });
  const reopen = useMutation({ mutationFn: () => api.reopenOffCase(c.foodId), onSuccess: update });
  const send = useMutation({
    mutationFn: () => api.sendOffCase(c.foodId, { fields: [...fields], photos: c.photos.filter((p) => p.ours).map((p) => p.kind), lang: sendLang }),
    onSuccess: (r) => {
      if (r.case) update(r.case);
      void qc.invalidateQueries({ queryKey: ["foods"] });
      setResult({ matches: r.matches });
    },
  });
  const deleteFood = useMutation({
    mutationFn: () => api.deleteFood(c.foodId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["foods"] });
      void qc.invalidateQueries({ queryKey: OFF_CASES_QUERY });
      onClose();
    },
  });
  const error = check.error ?? upload.error ?? removePhoto.error ?? dismiss.error ?? reopen.error ?? send.error ?? deleteFood.error;
  const open = c.status === "open";
  const toggle = (f: OffField) => setFields((s) => (s.has(f) ? new Set([...s].filter((x) => x !== f)) : new Set([...s, f])));

  return (
    <Modal title={c.name} onClose={onClose}>
      <div className="space-y-5 text-sm">
        <p className="text-stone-500">
          {[c.brand, c.barcode].filter(Boolean).join(" · ")} ·{" "}
          <a href={c.offUrl} target="_blank" rel="noreferrer" className="underline">
            {o.offPage}
          </a>
        </p>
        {open && c.changedAtOff && (
          <p className="rounded-lg bg-amber-50 p-3 text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">{o.changedAtOffText(new Date(c.changedAtOff).toLocaleDateString())}</p>
        )}
        <p>{c.kind === "new" ? o.newIntro : o.correctionIntro}</p>

        {open && (
          <div>
            <label className="label" htmlFor="off-lang">{o.language}</label>
            <select id="off-lang" className="input w-auto" value={sendLang} onChange={(e) => setSendLang(e.target.value as "de" | "en")}>
              <option value="de">{o.languages.de}</option>
              <option value="en">{o.languages.en}</option>
            </select>
            <p className="mt-1 text-xs text-stone-500">{o.languageHint}</p>
          </div>
        )}

        {open && (
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-secondary" disabled={check.isPending} onClick={() => check.mutate()}>
              <Icon name="search" className="size-4" />
              {c.checkedAt ? o.checkAgain : o.check}
            </button>
            <span className="text-xs text-stone-500">{c.checkedAt ? o.checked(new Date(c.checkedAt).toLocaleString()) : c.kind === "new" ? o.checkHint : o.checkHintCorrection}</span>
          </div>
        )}

        {c.fields.length > 0 && (
          <div className="space-y-2 overflow-x-auto">
            <table className="w-full text-left">
              <thead className="text-xs text-stone-500">
                <tr>
                  <th className="w-8 py-1"></th>
                  <th className="py-1 pr-3">{o.field}</th>
                  <th className="py-1 pr-3">{o.atOff}</th>
                  <th className="py-1">{o.ours}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-200 dark:divide-stone-800">
                {c.fields.map((d) => (
                  <tr key={d.field} className={d.differs ? "" : "text-stone-500"}>
                    <td className="py-1.5">
                      {d.differs ? (
                        <input type="checkbox" className="size-4 accent-brand-700" checked={fields.has(d.field)} disabled={!open} onChange={() => toggle(d.field)} aria-label={o.fields[d.field]} />
                      ) : (
                        <span className="text-xs" title={d.ours === null ? o.oursMissing : o.same}>{d.ours === null ? "" : "="}</span>
                      )}
                    </td>
                    <td className="py-1.5 pr-3">
                      {o.fields[d.field]}
                      {d.field === "serving" && d.differs && <span className="block text-xs text-stone-500">{o.servingHint}</span>}
                    </td>
                    <td className="py-1.5 pr-3 text-stone-500 tabular-nums">{fieldText(d, "theirs", theirUnit)}</td>
                    <td className={`py-1.5 tabular-nums ${d.differs ? "font-medium" : ""}`}>{fieldText(d, "ours", c.unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-stone-500">{o.tableHint}</p>
            {otherBase && <p className="rounded-lg bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-900/20 dark:text-amber-200">{o.otherBase(o.per100(theirUnit === "ml" ? "ml" : "g"), o.per100(c.unit))}</p>}
          </div>
        )}

        <div className="space-y-2">
          <h3 className="font-medium">{o.photos}</h3>
          <ul className="grid gap-3 sm:grid-cols-3">
            {c.photos.map((p) => (
              <li key={p.kind} className="space-y-2 rounded-lg border border-stone-200 p-2 dark:border-stone-800">
                <p className="flex items-center justify-between gap-2">
                  <span className="font-medium">{o.photoKinds[p.kind]}</span>
                  <span className={`text-xs ${p.need === "required" && !p.ours && !p.atOff ? "text-red-600" : "text-stone-500"}`}>{o.needs[p.need]}</span>
                </p>
                {upload.isPending && upload.variables?.kind === p.kind ? (
                  <p className="flex h-28 flex-col items-center justify-center gap-2 rounded bg-stone-50 text-xs text-stone-600 dark:bg-stone-900 dark:text-stone-300" role="status">
                    <Icon name="progress_activity" className="size-6 animate-spin text-brand-700 dark:text-brand-500" />
                    {o.uploading}
                  </p>
                ) : p.ours ? (
                  <div className="relative">
                    <img src={api.offPhotoUrl(c.foodId, p.kind, version)} alt={o.photoKinds[p.kind]} className="h-28 w-full rounded object-cover" />
                    {savedKind === p.kind && (
                      <span className="absolute inset-x-1 bottom-1 flex items-center justify-center gap-1 rounded bg-brand-700/90 py-0.5 text-xs text-white" role="status">
                        <Icon name="check_circle" className="size-4" />
                        {o.uploaded}
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="flex h-28 items-center justify-center rounded bg-stone-50 text-center text-xs text-stone-500 dark:bg-stone-900">{p.atOff ? o.photoAtOff : p.need === "not_needed" ? "–" : o.missing}</p>
                )}
                {open && (
                  <div className="flex flex-wrap gap-1">
                    <PhotoButton label={p.ours ? o.replace : o.take} disabled={upload.isPending} onFile={(file) => upload.mutate({ kind: p.kind, file })} />
                    {p.ours && (
                      <button className="btn-secondary px-2" aria-label={t.common.remove} title={t.common.remove} onClick={() => removePhoto.mutate(p.kind)}>
                        <Icon name="delete" className="size-4" />
                      </button>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>

        {open && <p className="text-xs text-stone-500">{o.licence}</p>}
        {c.error && open && <p className="text-red-600">{o.lastError(o.errors[c.error as keyof typeof o.errors] ?? c.error)}</p>}
        {error && <p className="text-red-600">{errorText(t, error)}</p>}
        {result && (
          <div className="space-y-2 rounded-lg bg-brand-50 p-3 text-brand-800 dark:bg-brand-700/15 dark:text-brand-300">
            <p className="flex items-center gap-2">
              <Icon name="check_circle" className="size-4" />
              {o.sentOk}
            </p>
            {result.matches && (
              <>
                <p>{o.matches}</p>
                <button className="btn-secondary" disabled={deleteFood.isPending} onClick={async () => (await confirm(o.confirmDeleteOwn(c.name))) && deleteFood.mutate()}>
                  <Icon name="delete" className="size-4" />
                  {o.deleteOwn}
                </button>
              </>
            )}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {open ? (
            <>
              <button className="btn-primary" disabled={!c.ready || send.isPending || (fields.size === 0 && !c.photos.some((p) => p.ours))} onClick={() => send.mutate()}>
                <Icon name="send" className="size-4" />
                {send.isPending ? o.sending : o.send}
              </button>
              <button className="btn-secondary" disabled={dismiss.isPending} onClick={async () => (await confirm(o.confirmDismiss, { confirmLabel: o.dismiss })) && dismiss.mutate()}>
                {o.dismiss}
              </button>
            </>
          ) : (
            <button className="btn-secondary" disabled={reopen.isPending} onClick={() => reopen.mutate()}>
              {o.reopen}
            </button>
          )}
        </div>
        {open && !c.ready && <p className="text-xs text-stone-500">{c.kind === "new" && !c.checkedAt ? o.notReadyCheck : o.notReadyPhotos}</p>}
      </div>
    </Modal>
  );
}
