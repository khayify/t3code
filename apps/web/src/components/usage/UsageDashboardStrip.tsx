import {
  ProviderDriverKind,
  type ProviderInstanceId,
  type ServerProvider,
  type ServerProviderUsageWindow,
} from "@t3tools/contracts";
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

const DASHBOARD_DRIVERS = [
  ProviderDriverKind.make("claudeAgent"),
  ProviderDriverKind.make("codex"),
];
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

export interface UsageAccountSwitching {
  readonly providers: readonly ServerProvider[];
  readonly activeInstanceId: ProviderInstanceId | null;
  readonly lockedDriver: ProviderDriverKind | null;
  readonly onUse: (instanceId: ProviderInstanceId) => void;
}

type CardUse =
  | { readonly kind: "active" }
  | { readonly kind: "locked" }
  | { readonly kind: "available"; readonly onUse: () => void };

// Accounts are deduped by login, so find this chat's instance signed in to the same one.
function instanceFor(account: LimitAccount, providers: readonly ServerProvider[]) {
  const candidates = providers.filter(
    (provider) => provider.driver === account.driver && provider.usageLimits !== undefined,
  );
  const email = account.email?.toLowerCase();
  return (
    (email ? candidates.find((provider) => provider.auth.email?.toLowerCase() === email) : null) ??
    candidates.find((provider) => (provider.displayName?.trim() || null) === account.displayName) ??
    (candidates.length === 1 ? candidates[0] : undefined)
  );
}

function cardUse(account: LimitAccount, switching: UsageAccountSwitching | undefined) {
  return instanceUse(switching && instanceFor(account, switching.providers), switching);
}

function instanceUse(
  instance: ServerProvider | undefined,
  switching: UsageAccountSwitching | undefined,
): CardUse | null {
  if (!switching || !instance) return null;
  if (instance.instanceId === switching.activeInstanceId) return { kind: "active" } as const;
  if (switching.lockedDriver !== null && switching.lockedDriver !== instance.driver) {
    return { kind: "locked" } as const;
  }
  return { kind: "available", onUse: () => switching.onUse(instance.instanceId) } as const;
}

function UsageAccountCard({
  account,
  now,
  compact,
  use,
}: {
  readonly account: LimitAccount;
  readonly now: number;
  readonly compact: boolean;
  readonly use: CardUse | null;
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
        "flex min-w-0 shrink-0 flex-col gap-2 rounded-2xl border bg-card px-3.5 py-3 shadow-xs/5",
        compact ? "w-48 gap-1.5 py-2" : "w-72",
        use?.kind === "active" && "border-primary/50 ring-1 ring-primary/20",
        exhausted && "border-destructive/40",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-muted">
          <ProviderInstanceIcon
            driverKind={account.driver}
            displayName={title}
            accentColor={account.accentColor}
            size="compact"
            showBadge={false}
          />
        </span>
        <span className="truncate text-sm font-semibold text-foreground">{title}</span>
        {use?.kind === "active" ? (
          <span className="ms-auto shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-3xs font-medium text-primary">
            <T>In this chat</T>
          </span>
        ) : null}
      </div>
      {window ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-baseline gap-2 text-xs">
            <span className="text-muted-foreground">{window.label}</span>
            <span
              className={cn(
                "ms-auto font-semibold tabular-nums",
                exhausted ? "text-destructive" : "text-foreground",
              )}
            >
              {gt`${{ used }}% used`}
            </span>
          </div>
          {!compact && resetsIn ? (
            <span className="text-2xs text-muted-foreground tabular-nums">{resetsIn}</span>
          ) : null}
          <div className="relative h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={cn(
                "absolute inset-y-0 left-0 rounded-full",
                exhausted && "bg-destructive",
              )}
              style={{ width: `${used}%`, backgroundColor: exhausted ? undefined : color }}
            />
          </div>
        </div>
      ) : (
        <span className="text-xs text-muted-foreground">
          <T>No limits reported.</T>
        </span>
      )}
      {compact ? null : (
        <>
          <span className="text-2xs text-muted-foreground">
            <T>Last reported usage · refresh to update</T>
          </span>
          <div className="flex items-center gap-1.5">
            <Button size="xs" variant="outline" render={<Link to="/usage" />}>
              <T>Usage details</T>
            </Button>
            <UseNowButton use={use} />
          </div>
        </>
      )}
    </div>
  );
}

function UseNowButton({ use }: { readonly use: CardUse | null }) {
  const gt = useGT();
  if (!use || use.kind === "active") return null;
  return (
    <Button
      size="xs"
      variant="secondary"
      disabled={use.kind === "locked"}
      title={use.kind === "locked" ? gt`This chat already started on another provider.` : undefined}
      onClick={use.kind === "available" ? use.onUse : undefined}
    >
      <T>Use now</T>
    </Button>
  );
}

// A signed-in provider with no usable plan windows: Codex on an API key, or a failed read.
function connectedNotice(provider: ServerProvider, gt: ReturnType<typeof useGT>): string {
  const limits = provider.usageLimits;
  if (limits?.unavailable?.reason === "unsupported") {
    return limits.unavailable.message ?? gt`This sign-in has no plan limits to show.`;
  }
  if (limits?.unavailable?.reason === "probeFailed") {
    return limits.unavailable.message ?? gt`Could not read plan usage. Refresh to try again.`;
  }
  return gt`No plan usage reported yet. Refresh to check.`;
}

// Keeps a provider's slot visible when it has no usage to show, so there is a way in from here.
function ProviderStatusCard({
  driver,
  provider,
  compact,
  use,
}: {
  readonly driver: ProviderDriverKind;
  readonly provider: ServerProvider | undefined;
  readonly compact: boolean;
  readonly use: CardUse | null;
}) {
  const gt = useGT();
  const title = providerClients.get(driver)?.label ?? driver;
  return (
    <div
      className={cn(
        "flex min-w-0 shrink-0 flex-col gap-2 rounded-2xl border bg-card/40 px-3.5 py-3",
        compact ? "w-48 gap-1.5 py-2" : "w-72",
        provider ? "bg-card" : "border-dashed",
        use?.kind === "active" && "border-primary/50 ring-1 ring-primary/20",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="inline-flex size-6 shrink-0 items-center justify-center rounded-lg bg-muted">
          <ProviderInstanceIcon
            driverKind={driver}
            displayName={title}
            accentColor={provider?.accentColor}
            size="compact"
            showBadge={false}
          />
        </span>
        <span className="truncate text-sm font-semibold text-foreground">{title}</span>
        {use?.kind === "active" ? (
          <span className="ms-auto shrink-0 rounded-full bg-primary/15 px-2 py-0.5 text-3xs font-medium text-primary">
            <T>In this chat</T>
          </span>
        ) : (
          <span className="ms-auto shrink-0 rounded-full bg-muted px-2 py-0.5 text-3xs text-muted-foreground">
            {provider ? <T>Connected</T> : <T>Not connected</T>}
          </span>
        )}
      </div>
      {compact ? null : (
        <>
          <span className="line-clamp-2 text-xs text-muted-foreground">
            {provider
              ? connectedNotice(provider, gt)
              : gt`Connect this provider to see its plan usage here.`}
          </span>
          <div className="mt-auto flex items-center gap-1.5">
            {provider ? (
              <Button size="xs" variant="outline" render={<Link to="/usage" />}>
                <T>Usage details</T>
              </Button>
            ) : (
              <Button size="xs" variant="outline" render={<Link to="/settings/providers" />}>
                <T>Set up</T>
              </Button>
            )}
            <UseNowButton use={use} />
          </div>
        </>
      )}
    </div>
  );
}

/** Claude and Codex plan limits for every signed-in account, side by side above the chat. */
export function UsageDashboardStrip({ switching }: { readonly switching?: UsageAccountSwitching }) {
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
    DASHBOARD_DRIVERS.some((driver) => driver === account.driver),
  );
  const signedIn = (switching?.providers ?? [])
    .concat([...presentations.values()].flatMap((entry) => entry.serverConfig?.providers ?? []))
    .filter(
      (provider) =>
        provider.enabled && provider.installed && provider.auth.status !== "unauthenticated",
    );
  const withoutUsage = DASHBOARD_DRIVERS.filter(
    (driver) => !accounts.some((account) => account.driver === driver),
  ).map((driver) => ({
    driver,
    provider: signedIn.find((provider) => provider.driver === driver),
  }));
  const sorted = accounts.toSorted(
    (a, b) => a.driver.localeCompare(b.driver) || accountTitle(a).localeCompare(accountTitle(b)),
  );

  const activeAccount = sorted.find((account) => cardUse(account, switching)?.kind === "active");
  const activeProvider = withoutUsage.find(
    ({ provider }) => instanceUse(provider, switching)?.kind === "active",
  );
  const active = activeAccount
    ? {
        driver: activeAccount.driver,
        title: accountTitle(activeAccount),
        accentColor: activeAccount.accentColor,
      }
    : activeProvider
      ? {
          driver: activeProvider.driver,
          title: providerClients.get(activeProvider.driver)?.label ?? activeProvider.driver,
          accentColor: activeProvider.provider?.accentColor,
        }
      : null;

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
      className="flex shrink-0 items-start gap-3 border-b bg-background px-(--workspace-gutter-start) py-3"
    >
      <div className="flex min-w-0 flex-1 gap-3 overflow-x-auto">
        {sorted.map((account) => (
          <UsageAccountCard
            key={account.key}
            account={account}
            now={now}
            compact={collapsed}
            use={cardUse(account, switching)}
          />
        ))}
        {withoutUsage.map(({ driver, provider }) => (
          <ProviderStatusCard
            key={driver}
            driver={driver}
            provider={provider}
            compact={collapsed}
            use={instanceUse(provider, switching)}
          />
        ))}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        {active ? (
          <span className="inline-flex max-w-56 items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-xs font-medium text-foreground">
            <ProviderInstanceIcon
              driverKind={active.driver}
              displayName={active.title}
              accentColor={active.accentColor}
              size="compact"
              showBadge={false}
            />
            <span className="truncate">{active.title}</span>
          </span>
        ) : null}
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
      </div>
    </section>
  );
}
