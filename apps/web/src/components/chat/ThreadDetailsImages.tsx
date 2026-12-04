import type { AssetResource, EnvironmentId, ThreadId } from "@t3tools/contracts";
import {
  branchChangesStatusRevision,
  revisionedQuery,
} from "@t3tools/client-runtime/state/revisionedQuery";
import { useGT } from "gt-react";
import { useId } from "react";

import { useAssetUrls } from "../../assets/assetUrls";
import { selectThreadBranchBaseRef, useDiffPanelStore } from "../../diffPanelStore";
import { useFilesystemReadAccess } from "../../state/filesystem";
import { useEnvironmentQuery } from "../../state/query";
import { reviewEnvironment } from "../../state/review";
import { vcsEnvironment } from "../../state/vcs";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

const IMAGE_PATH = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
const MAX_THUMBNAILS = 8;

function ImageGrid({
  environmentId,
  resources,
  labels,
}: {
  readonly environmentId: EnvironmentId;
  readonly resources: ReadonlyArray<AssetResource>;
  readonly labels: ReadonlyArray<string>;
}) {
  const shown = resources.slice(0, MAX_THUMBNAILS);
  const urls = useAssetUrls(environmentId, shown);
  const extra = resources.length - shown.length;
  return (
    <div className="grid grid-cols-4 gap-1.5 px-2.5">
      {shown.map((resource, index) => {
        const url = urls[index];
        return url ? (
          <a
            key={JSON.stringify(resource)}
            href={url}
            target="_blank"
            rel="noreferrer"
            aria-label={labels[index]}
            className="aspect-square overflow-hidden rounded-lg border bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <img src={url} alt={labels[index] ?? ""} className="size-full object-cover" />
          </a>
        ) : (
          <span
            key={JSON.stringify(resource)}
            className="aspect-square rounded-lg border bg-muted"
            aria-hidden
          />
        );
      })}
      {extra > 0 ? (
        <span className="flex aspect-square items-center justify-center rounded-lg border bg-muted text-2xs font-medium text-muted-foreground tabular-nums">
          +{extra}
        </span>
      ) : null}
    </div>
  );
}

/** Images attached to this chat's messages, newest first. */
export function ThreadDetailsChatImages({
  environmentId,
  resources,
}: {
  readonly environmentId: EnvironmentId;
  readonly resources: ReadonlyArray<Extract<AssetResource, { _tag: "attachment" }>>;
}) {
  const gt = useGT();
  const headingId = useId();
  if (resources.length === 0) return null;
  const newestFirst = resources.toReversed();
  return (
    <ThreadDetailsSection
      headingId={headingId}
      title={gt`Chat images · ${{ count: resources.length }}`}
    >
      <ImageGrid
        environmentId={environmentId}
        resources={newestFirst}
        labels={newestFirst.map((resource) => resource.fileName ?? gt`Chat image`)}
      />
    </ThreadDetailsSection>
  );
}

function workspaceRelative(path: string, repoRoot: string | undefined, cwd: string) {
  if (!repoRoot) return path;
  const normalize = (value: string) => value.replaceAll("\\", "/").replace(/\/+$/, "");
  const absolute = `${normalize(repoRoot)}/${path}`;
  const base = `${normalize(cwd)}/`;
  return absolute.toLowerCase().startsWith(base.toLowerCase()) ? absolute.slice(base.length) : null;
}

/** Images added or changed on this thread's branch, read from the same diff the Changes row uses. */
export function ThreadDetailsBranchImages({
  environmentId,
  threadId,
  gitCwd,
  workspaceMutationId,
}: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly gitCwd: string;
  readonly workspaceMutationId: string | null;
}) {
  const gt = useGT();
  const headingId = useId();
  const { canReadFiles } = useFilesystemReadAccess(environmentId);
  const baseRef = useDiffPanelStore((state) =>
    selectThreadBranchBaseRef(state, { environmentId, threadId }),
  );
  const { data: status } = useEnvironmentQuery(
    vcsEnvironment.status({ environmentId, input: { cwd: gitCwd } }),
  );
  const revision = branchChangesStatusRevision(status) ?? null;
  const preview = useEnvironmentQuery(
    canReadFiles && status?.isRepo && revision !== null
      ? revisionedQuery(
          reviewEnvironment.diffPreview({
            environmentId,
            input: {
              cwd: gitCwd,
              ...(baseRef ? { baseRef } : {}),
              ignoreWhitespace: false,
              metadataOnly: true,
              sourceKind: "branch-range",
            },
          }),
          workspaceMutationId,
          { detail: revision },
        )
      : null,
  );
  const paths = new Set(
    (preview.data?.sources ?? [])
      .filter((source) => source.kind !== "commit")
      .flatMap((source) => source.files ?? [])
      .filter((file) => file.changeType !== "deleted" && IMAGE_PATH.test(file.path))
      .map((file) => file.path),
  );
  const files = [...paths].map((path) => ({ path }));
  const entries = files.flatMap((file) => {
    const path = workspaceRelative(file.path, status?.workingTree.rootPath, gitCwd);
    return path ? [{ path, resource: { _tag: "workspace-file", threadId, path } as const }] : [];
  });
  if (entries.length === 0) return null;
  return (
    <ThreadDetailsSection
      headingId={headingId}
      title={gt`Branch images · ${{ count: entries.length }}`}
    >
      <ImageGrid
        environmentId={environmentId}
        resources={entries.map((entry) => entry.resource)}
        labels={entries.map((entry) => entry.path)}
      />
    </ThreadDetailsSection>
  );
}
