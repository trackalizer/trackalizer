import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { allowedAddressSchema, MCP_ACCESS } from "@trackalizer/shared";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { errorText } from "../i18n/errors.ts";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { Icon } from "./Icon.tsx";

/**
 * System → Connections → MCP: endpoint address, who may reach it (off, local network, everyone) and fixed
 * addresses outside the local network that count as local and are never blocked.
 */
export function McpCard() {
  const { t } = useI18n();
  const m = t.mcp;
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: ["mcp-settings"], queryFn: api.mcpSettings });
  const save = useMutation({
    mutationFn: api.saveMcpSettings,
    onSuccess: (saved) => {
      queryClient.setQueryData(["mcp-settings"], saved);
      setDraft(null);
    },
  });
  // Allowlist as edited (one address or network per line); null = unchanged
  const [draft, setDraft] = useState<string | null>(null);

  if (!data) return <div className="card text-sm text-stone-500">{t.common.loading}</div>;
  const text = draft ?? data.allowlist.join("\n");
  const entries = text.split(/[\s,]+/).filter(Boolean);
  const invalid = entries.filter((e) => !allowedAddressSchema.safeParse(e).success);

  return (
    <div className="card space-y-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold">
          <Icon name="hub" className="size-5 text-brand-700 dark:text-brand-500" />
          {m.title}
        </h2>
        <p className="mt-1 text-sm text-stone-500">{m.intro}</p>
      </div>

      <div>
        <p className="label">{m.endpoint}</p>
        <code className="block rounded bg-stone-100 px-2 py-1.5 text-xs break-all dark:bg-stone-800">
          {window.location.origin}/api/mcp
        </code>
      </div>

      <fieldset className="space-y-2">
        <legend className="label">{m.access}</legend>
        {MCP_ACCESS.map((access) => (
          <label key={access} className="flex items-start gap-2 text-sm">
            <input
              type="radio"
              name="mcp-access"
              className="mt-0.5 size-4 accent-brand-700"
              checked={data.access === access}
              disabled={save.isPending}
              onChange={() => save.mutate({ access, allowlist: data.allowlist })}
            />
            <span>
              {m.accessOptions[access]}
              <span className="block text-xs text-stone-500">{m.accessHints[access]}</span>
            </span>
          </label>
        ))}
      </fieldset>
      {save.error && <p className="text-sm text-red-600">{errorText(t, save.error)}</p>}

      <p className="text-sm text-stone-500">
        {data.clientIp ? m.yourAddress(data.clientIp, data.clientLocal, data.clientAllowed) : m.unknownAddress}
      </p>

      <div className="space-y-2">
        <label className="label" htmlFor="mcp-allowlist">{m.allowlist}</label>
        <p className="text-xs text-stone-500">{m.allowlistHint}</p>
        <textarea
          id="mcp-allowlist"
          className="input min-h-20 font-mono text-xs"
          value={text}
          placeholder="203.0.113.7&#10;2001:db8::/48"
          onChange={(e) => setDraft(e.target.value)}
        />
        {invalid.length > 0 && <p className="text-sm text-red-600">{m.allowlistInvalid(invalid.join(", "))}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button
            className="btn-primary"
            disabled={draft === null || invalid.length > 0 || save.isPending}
            onClick={() => save.mutate({ access: data.access, allowlist: entries })}
          >
            {t.common.save}
          </button>
          {data.clientIp && !data.clientLocal && !data.clientAllowed && (
            <button type="button" className="btn-secondary" onClick={() => setDraft([...entries, data.clientIp!].join("\n"))}>
              {m.addMine(data.clientIp)}
            </button>
          )}
        </div>
      </div>

      <Link to="/profile/tokens" className="inline-flex items-center gap-1 text-sm font-medium text-brand-700 dark:text-brand-500">
        <Icon name="key" className="size-4" />
        {m.tokensLink}
      </Link>
    </div>
  );
}
