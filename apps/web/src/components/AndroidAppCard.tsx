import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useDialogs } from "./Confirm.tsx";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { Icon } from "./Icon.tsx";

/**
 * The Android app: download for every account (Profile → Android app); with `manage` (System →
 * Android app, admins) also the code update state, upload of a new build and removal.
 */
export function AndroidAppCard({ manage = false }: { manage?: boolean }) {
  const { t, locale } = useI18n();
  const { confirm } = useDialogs();
  const a = t.android;
  const queryClient = useQueryClient();
  const info = useQuery({ queryKey: ["android"], queryFn: api.androidApp });
  const code = useQuery({ queryKey: ["android", "code"], queryFn: api.codeUpdate });
  const upload = useMutation({
    mutationFn: api.uploadAndroidApp,
    onSuccess: (data) => queryClient.setQueryData(["android"], data),
  });
  const remove = useMutation({
    mutationFn: api.deleteAndroidApp,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["android"] }),
  });
  const mb = (bytes: number) => `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(bytes / 1024 / 1024)} MB`;
  const date = (iso: string) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso));
  const data = info.data;

  return (
    <section className="card space-y-4">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="mobile" className="size-5 text-brand-700 dark:text-brand-500" />
          {a.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{manage ? a.introManage : a.intro}</p>
      </div>

      {info.isPending ? (
        <p className="text-sm text-stone-500">{t.common.loading}</p>
      ) : !data?.available ? (
        <p className="text-sm text-stone-500">{a.none}</p>
      ) : (
        <div className="space-y-3">
          <a className="btn-primary w-full sm:w-auto" href="/api/android/download" download="trackalizer.apk">
            <Icon name="download" className="size-4" />
            {a.download}
          </a>
          <p className="text-sm text-stone-500">
            {data.version && <>{a.version(data.version, String(data.versionCode ?? "?"))} · </>}
            {a.details(mb(data.size ?? 0), date(data.uploadedAt!))}
          </p>
          <p className="break-all font-mono text-xs text-stone-400">SHA-256 {data.sha256}</p>
          <p className="text-xs text-stone-500">{a.installHint}</p>
        </div>
      )}

      {manage && (
        <>
          <div className="space-y-1 border-t border-stone-200 pt-4 text-sm dark:border-stone-800">
            <p className="font-medium">{a.codeUpdate}</p>
            <p className="text-stone-500">
              {code.data ? a.codeUpdateInfo(code.data.runtimeVersion, date(code.data.createdAt)) : code.isSuccess && a.codeUpdateNone}
            </p>
            {code.data && data?.version && data.version !== code.data.runtimeVersion && (
              <p className="text-amber-700 dark:text-amber-400">{a.codeUpdateMismatch(data.version, code.data.runtimeVersion)}</p>
            )}
            {data?.updatesOriginMismatch && (
              <p className="text-amber-700 dark:text-amber-400">{a.updatesOriginMismatch(data.updatesUrl ?? "?")}</p>
            )}
          </div>

          {(upload.error || remove.error) && <p className="text-sm text-red-600">{errorText(t, upload.error ?? remove.error)}</p>}
          <div className="flex flex-wrap items-center gap-3 border-t border-stone-200 pt-4 dark:border-stone-800">
            <label className={`btn-secondary cursor-pointer ${upload.isPending ? "pointer-events-none opacity-50" : ""}`}>
              <Icon name="add" className="size-4" />
              {upload.isPending ? a.uploading : data?.available ? a.replace : a.upload}
              <input
                type="file"
                accept=".apk,application/vnd.android.package-archive"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) upload.mutate(file);
                }}
              />
            </label>
            {data?.available && (
              <button
                className="inline-flex items-center gap-1 text-sm text-stone-400 hover:text-red-600"
                disabled={remove.isPending}
                onClick={async () => (await confirm(a.confirmRemove, { confirmLabel: t.common.remove })) && remove.mutate()}
              >
                <Icon name="delete" className="size-4" />
                {a.remove}
              </button>
            )}
          </div>
          <p className="text-xs text-stone-500">{a.buildHint}</p>
        </>
      )}
    </section>
  );
}
