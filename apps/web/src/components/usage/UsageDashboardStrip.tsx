import type { ServerProviderUsageWindow } from "@t3tools/contracts";
import { useAtomValue } from "@effect/atom-react";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import { normalizeProviderAccentColor } from "@t3tools/client-runtime/state/provider-instance-display";
import {
  collectLimitAccounts,
  type LimitAccount,
  remainingPercent,
} from "@t3tools/shared/usageLimits";
import { formatResetsIn } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { ChevronDownIcon, ChevronUpIcon } from "lucide-react";
import { T, useGT, useMessages } from "gt-react";
import * as Schema from "effect/Schema";
import { useState } from "react";

import { useLocalStorage } from "../../hooks/useLocalStorage";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import { RefreshIcon } from "../ui/refresh-icon";
import { barColor } from "./UsageLimits";

const DASHBOARD_DRIVERS = new Set(["claudeAgent", "codex"]);
const WINDOW_ORDER: Record<ServerProviderUsageWindow["kind"], number> = {
  weekly: 0,
  monthly: 1,
  session: 2,
  other: 3,
};

function accountTitle(account: LimitAccount): string {
  const driver = providerClients.get(account.driver)?.label ?? String(account.driver);
  const name = account.displayName?.trim();
  return name && name.toLowerCase() !== driver.toLowerCase() ? `${driver} · ${name}` : driver;
}

// The card leads with the longest window: the weekly cap is the one that ends a plan's week.
function headlineWindow(account: LimitAccount): ServerProviderUsageWindow | null {
  const model = account.limits.windows.filter((window) => !window.modelIds?.length);
  const pool = model.length > 0 ? model : account.limits.windows;
  return [...pool].toSorted((a, b) => WINDOW_ORDER[a.kind] - WINDOW_ORDER[b.kind])[0] ?? null;
}

function UsageAccountCard({
  account,
  now,
  compact,
}: {
  readonly account: LimitAccount;
  readonly now: number;
  readonly compact: boolean;
}) {
  const gt = useGT();
  const m = useMessages();
  const window = headlineWindow(account);
  const title = accountTitle(account);
  const color = normalizeProviderAccentColor(account.accentColor) ?? barColor(account.driver);
  const used = window ? Math.round(100 - remainingPercent(window)) : null;
  const resetsIn = window ? formatResetsIn(window, now, m) : null;
  const exhausted = used !== null && used >= 100;

  return (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5 rounded-xl border bg-card/60 px-3 py-2",
        compact ? "w-44" : "w-60",
        exhausted && "border-destructive/50",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <ProviderInstanceIcon
          driverKind={account.driver}
          displayName={title}
          accentColor={account.accentColor}
          size="compact"
          showBadge={false}
        />
        <span className="truncate text-xs font-medium text-foreground">{title}</span>
        {account.plan && !compact ? (
          <span className="ms-auto shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-3xs text-muted-foreground">
            {account.plan}
          </span>
        ) : null}
      </div>
      {window ? (
        <>
          <div className="flex items-baseline gap-2 text-xs">
            <span className="text-muted-foreground">{window.label}</span>
            <span
              className={cn(
                "ms-auto font-medium tabular-nums",
                exhausted ? "text-destructive" : "text-foreground",
              )}
            >
              {gt`${{ used }}% used`}
            </span>
          </div>
          <div className="relative h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="absolute inset-y-0 left-0 rounded-full"
              style={{ width: `${used}%`, backgroundColor: color }}
            />
          </div>
          {!compact && resetsIn ? (
            <span className="text-2xs text-muted-foreground tabular-nums">{resetsIn}</span>
          ) : null}
        </>
      ) : (
        <span className="text-xs text-muted-foreground">
          <T>No limits reported.</T>
        </span>
      )}
    </div>
  );
}

/** Claude and Codex plan limits for every signed-in account, side by side above the chat. */
export function UsageDashboardStrip() {
  const gt = useGT();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const connections = useAtomValue(environmentPresentations.presentationsAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });
  const [collapsed, setCollapsed] = useLocalStorage(
    "t3code:usage-dashboard-collapsed:v1",
    false,
    Schema.Boolean,
  );
  // Advanced only on refresh, so the strip never repaints on a timer.
  const [now, setNow] = useState(() => Date.now());
  const [refreshing, setRefreshing] = useState(false);

  const accounts = collectLimitAccounts(presentations).filter((account) =>
    DASHBOARD_DRIVERS.has(account.driver),
  );
  if (accounts.length === 0) return null;
  const sorted = accounts.toSorted(
    (a, b) => a.driver.localeCompare(b.driver) || accountTitle(a).localeCompare(accountTitle(b)),
  );

  const refresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    void Promise.allSettled(
      Array.from(connections, ([environmentId, presentation]) =>
        presentation.connection.phase === "connected" && presentation.serverConfig !== null
          ? refreshUsageLimits(environmentId, () =>
              refreshProviders({ environmentId, input: { limitsOnly: true } }),
            )
          : undefined,
      ),
    ).finally(() => {
      setNow(Date.now());
      setRefreshing(false);
    });
  };

  return (
    <section
      aria-label={gt`Plan usage`}
      data-usage-dashboard
      className="flex shrink-0 items-start gap-2 border-b bg-background px-(--workspace-gutter-start) py-2"
    >
      <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto">
        {sorted.map((account) => (
          <UsageAccountCard key={account.key} account={account} now={now} compact={collapsed} />
        ))}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <div className="flex items-center gap-0.5">
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={gt`Refresh plan usage`}
            disabled={refreshing}
            onClick={refresh}
          >
            <RefreshIcon refreshing={refreshing} />
          </Button>
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={collapsed ? gt`Expand plan usage` : gt`Collapse plan usage`}
            aria-expanded={!collapsed}
            onClick={() => setCollapsed(!collapsed)}
          >
            {collapsed ? <ChevronDownIcon /> : <ChevronUpIcon />}
          </Button>
        </div>
        {collapsed ? null : (
          <Button size="xs" variant="link" render={<Link to="/usage" />}>
            <T>Usage details</T>
          </Button>
        )}
      </div>
    </section>
  );
}
