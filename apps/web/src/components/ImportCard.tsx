import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { MFP_PARTS, type MfpImportResultDto, type MfpPart } from "@trackalizer/shared";
import { useState } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { useDialogs } from "./Confirm.tsx";
import { Icon } from "./Icon.tsx";

const STATUS_QUERY = ["import", "mfp"] as const;

/**
 * Profile → Connections → MyFitnessPal: MyFitnessPal export (ZIP). Choosing the file shows what would be imported
 * (dry run); the import itself runs on request and can be undone as a whole.
 */
export function ImportCard() {
  const { t, locale } = useI18n();
  const m = t.imports;
  const { confirm } = useDialogs();
  const queryClient = useQueryClient();
  const { data: status } = useQuery({ queryKey: STATUS_QUERY, queryFn: api.mfpImportStatus });
  const [file, setFile] = useState<File | null>(null);
  const [parts, setParts] = useState<MfpPart[]>([...MFP_PARTS]);
  const [weightUnit, setWeightUnit] = useState<"kg" | "lb">("kg");
  const [preview, setPreview] = useState<MfpImportResultDto | null>(null);
  const [done, setDone] = useState<MfpImportResultDto | null>(null);

  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const run = (f: File, dryRun: boolean, unit = weightUnit) =>
    api.importMfp(f, { timeZone, weightUnit: unit, parts: (dryRun ? MFP_PARTS : parts).join(","), dryRun: String(dryRun) as "true" | "false" });

  const refresh = () => {
    for (const key of [STATUS_QUERY, ["diary"], ["summary"], ["measurements"], ["exercises"], ["goals"]]) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };
  const check = useMutation({
    mutationFn: ({ f, unit }: { f: File; unit: "kg" | "lb" }) => run(f, true, unit),
    onSuccess: setPreview,
  });
  const start = useMutation({
    mutationFn: () => run(file!, false),
    onSuccess: (result) => {
      setDone(result);
      setPreview(null);
      setFile(null);
    },
    onSettled: refresh,
  });
  const remove = useMutation({ mutationFn: api.deleteMfpImport, onSettled: refresh });

  function choose(f: File | undefined) {
    setDone(null);
    setPreview(null);
    setFile(f ?? null);
    if (f) check.mutate({ f, unit: weightUnit });
  }

  const date = (iso: string) => new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" });
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(locale, { dateStyle: "medium" });
  const error = check.error ?? start.error ?? remove.error;
  const imported = status && status.lastImportAt;

  return (
    <div className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="upload_file" className="size-5 text-brand-700 dark:text-brand-500" />
          {m.mfpTitle}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{m.mfpIntro}</p>
      </div>

      {imported && (
        <div className="space-y-2 rounded-lg bg-stone-50 p-3 text-sm dark:bg-stone-900">
          <p>{m.lastImport(date(status.lastImportAt!))}</p>
          <p className="text-stone-500">{m.imported(status.meals, status.weight, status.steps, status.exercises)}</p>
          <button
            type="button"
            className="btn-secondary text-red-700 dark:text-red-400"
            disabled={remove.isPending}
            onClick={async () => (await confirm(m.confirmRemove, { confirmLabel: m.remove })) && remove.mutate()}
          >
            <Icon name="delete" className="size-4" />
            {m.remove}
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <label className={`btn-secondary cursor-pointer ${check.isPending || start.isPending ? "pointer-events-none opacity-50" : ""}`}>
          <Icon name="upload_file" className="size-4" />
          {file ? m.otherFile : m.chooseFile}
          <input
            type="file"
            accept=".zip,.csv,application/zip,text/csv"
            className="hidden"
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </label>
        {file && <span className="text-sm break-all text-stone-500">{file.name}</span>}
        {check.isPending && <span className="text-sm text-stone-500">{m.checking}</span>}
      </div>

      {error && <p className="text-sm text-red-600">{errorText(t, error)}</p>}

      {preview && file && (
        <div className="space-y-4">
          <p className="text-sm">
            {preview.from && preview.to ? m.range(day(preview.from), day(preview.to), preview.mealDays) : m.nothingFound}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-stone-500">
                <tr>
                  <th className="py-1 pr-3 font-normal">{m.part}</th>
                  <th className="py-1 pr-3 text-right font-normal">{m.found}</th>
                  <th className="py-1 pr-3 text-right font-normal">{m.added}</th>
                  <th className="py-1 pr-3 text-right font-normal">{m.existing}</th>
                  <th className="py-1 text-right font-normal">{m.skipped}</th>
                </tr>
              </thead>
              <tbody>
                {MFP_PARTS.map((part) => {
                  const c = preview[part];
                  return (
                    <tr key={part} className="border-t border-stone-200 dark:border-stone-800">
                      <td className="py-1.5 pr-3">
                        <label className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={parts.includes(part)}
                            disabled={c.found === 0}
                            onChange={(e) => setParts((p) => (e.target.checked ? [...p, part] : p.filter((x) => x !== part)))}
                          />
                          {m.parts[part]}
                        </label>
                      </td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{c.found}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{c.added}</td>
                      <td className="py-1.5 pr-3 text-right tabular-nums">{c.existing}</td>
                      <td className="py-1.5 text-right tabular-nums">{c.skipped}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-stone-500">{m.rules}</p>
          {preview.unknownFiles.length > 0 && <p className="text-xs text-stone-500">{m.unknownFiles(preview.unknownFiles.join(", "))}</p>}
          {preview.weight.found > 0 && (
            <div className="flex items-center gap-2 text-sm">
              <label htmlFor="mfp-weight-unit">{m.weightUnit}</label>
              <select
                id="mfp-weight-unit"
                className="input w-auto"
                value={weightUnit}
                onChange={(e) => {
                  const unit = e.target.value as "kg" | "lb";
                  setWeightUnit(unit);
                  check.mutate({ f: file, unit });
                }}
              >
                <option value="kg">kg</option>
                <option value="lb">lb</option>
              </select>
            </div>
          )}
          <button
            type="button"
            className="btn-primary"
            disabled={start.isPending || parts.every((p) => preview[p].found === 0)}
            onClick={() => start.mutate()}
          >
            {start.isPending ? m.importing : m.start}
          </button>
        </div>
      )}

      {done && (
        <p className="text-sm text-brand-700 dark:text-brand-500">
          {m.done(done.meals.added + done.meals.existing, done.weight.added + done.weight.existing, done.steps.added + done.steps.existing, done.exercises.added + done.exercises.existing)}
        </p>
      )}
    </div>
  );
}
