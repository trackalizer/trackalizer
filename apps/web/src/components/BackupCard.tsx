import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDialogs } from "./Confirm.tsx";
import type { BackupRunDto, BackupSettings } from "@trackalizer/shared";
import { useEffect, useState, type FormEvent } from "react";
import type { Messages } from "../i18n/de.ts";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { Icon } from "./Icon.tsx";
import { api } from "../lib/api.ts";

function formatSize(bytes: number, locale: string): string {
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${fmt.format(bytes / 1024)} KB`;
  return `${fmt.format(bytes / 1024 / 1024)} MB`;
}

function runError(t: Messages, run: BackupRunDto): string | undefined {
  const p = run.errorParams;
  if (p && run.errorCode === "not_writable") return t.errors.backupNotWritable(p.directory, p.uid);
  if (p && run.errorCode === "no_space") return t.errors.backupNoSpace(p.directory);
  if (p && run.errorCode === "missing") return t.errors.backupMissing(p.directory);
  if (p && run.errorCode === "unreachable") return t.errors.backupUnreachable(p.directory);
  return run.error;
}

export function BackupCard() {

  const { confirm } = useDialogs();  const queryClient = useQueryClient();
  const { t, locale } = useI18n();
  const dateTime = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const { data } = useQuery({ queryKey: ["backups"], queryFn: api.backups });
  const [form, setForm] = useState<BackupSettings | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (data && !form) setForm(data.settings);
  }, [data, form]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["backups"] });
  const save = useMutation({
    mutationFn: api.updateBackupSettings,
    onSuccess: () => {
      setSaved(true);
      refresh();
    },
  });
  const create = useMutation({ mutationFn: api.createBackup, onSettled: refresh });
  const remove = useMutation({ mutationFn: api.deleteBackup, onSettled: refresh });

  if (!data || !form) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaved(false);
    save.mutate(form!);
  }

  const last = data.lastRun;

  return (
    <div className="card space-y-5">
      <div>
        <h2 className="font-semibold">{t.backup.title}</h2>
        <p className="mt-1 text-sm text-stone-500">
          {t.backup.intro} <code className="text-xs">{data.directory}</code>. {t.backup.warning}
        </p>
      </div>

      {last && (
        <div
          className={`rounded-lg px-3 py-2 text-sm ${
            last.ok
              ? "bg-brand-50 text-brand-700 dark:bg-brand-700/15 dark:text-brand-500"
              : "bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-400"
          }`}
        >
          {last.ok ? t.backup.lastOk : t.backup.lastFailed}: {dateTime.format(new Date(last.at))}
          {last.trigger === "manual" ? ` ${t.backup.manual}` : ""}
          {!last.ok && <span className="block">{runError(t, last)}</span>}
        </div>
      )}

      <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-[auto_1fr_1fr] sm:items-end">
        <label className="flex items-center gap-2 text-sm sm:pb-2">
          <input
            type="checkbox"
            className="size-4 accent-brand-700"
            checked={form.enabled}
            onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
          />
          {t.backup.daily}
        </label>
        <div>
          <label className="label" htmlFor="backup-time">
            {t.backup.time} <span className="font-normal text-stone-400">({data.timeZone})</span>
          </label>
          <input
            id="backup-time"
            type="time"
            className="input"
            value={form.time}
            disabled={!form.enabled}
            onChange={(e) => setForm({ ...form, time: e.target.value })}
            required
          />
        </div>
        <div>
          <label className="label" htmlFor="backup-keep">{t.backup.keep}</label>
          <input
            id="backup-keep"
            type="number"
            min={1}
            max={365}
            className="input"
            value={form.keep}
            onChange={(e) => setForm({ ...form, keep: Number(e.target.value) })}
            required
          />
        </div>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-3">
          <button className="btn-primary" disabled={save.isPending}>{t.common.save}</button>
          <button
            type="button"
            className="btn-secondary"
            disabled={create.isPending}
            onClick={() => create.mutate()}
          >
            {create.isPending ? t.backup.backingUp : t.backup.backupNow}
          </button>
          {save.error && <span className="text-sm text-red-600">{errorText(t, save.error)}</span>}
          {saved && !save.isPending && <span className="text-sm text-stone-500">{t.common.saved}</span>}
          {data.nextRun && (
            <span className="text-sm text-stone-500 sm:ml-auto">
              {t.backup.next}: {dateTime.format(new Date(data.nextRun))}
            </span>
          )}
        </div>
      </form>

      {data.storageUnreachable && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/15 dark:text-red-400">
          {t.errors.backupUnreachable(data.directory)}
        </p>
      )}
      {remove.error && <p className="text-sm text-red-600">{errorText(t, remove.error)}</p>}
      {data.backups.length === 0 ? (
        <p className="text-sm text-stone-500">{t.backup.none}</p>
      ) : (
        <ul className="divide-y divide-stone-200 text-sm dark:divide-stone-800">
          {data.backups.map((b) => (
            <li key={b.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="font-mono text-xs">{b.name}</span>
              <span className="flex items-center gap-4">
                <span className="tabular-nums text-stone-500">{formatSize(b.size, locale)}</span>
                <a
                  className="inline-flex items-center gap-1 text-brand-700 hover:underline dark:text-brand-500"
                  href={api.backupDownloadUrl(b.name)}
                >
                  <Icon name="download" className="size-4" />
                  {t.common.download}
                </a>
                <button
                  className="inline-flex items-center gap-1 text-stone-400 hover:text-red-600"
                  onClick={async () => {
                    if (await confirm(t.backup.confirmDelete(b.name))) remove.mutate(b.name);
                  }}
                >
                  <Icon name="delete" className="size-4" />
                  {t.common.delete}
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
