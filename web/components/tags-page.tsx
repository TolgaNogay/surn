"use client";

import { DIconPlus, DIconTag } from "@dokedu/icons/react";
import { useState } from "react";
import { FormError } from "@/components/auth-shell";
import { EmptyPage } from "@/components/empty-page";
import { Field } from "@/components/field";
import { FormDialog } from "@/components/form-dialog";
import { LoadError } from "@/components/load-error";
import { PageSkeleton } from "@/components/page-skeleton";
import { SettingsCard } from "@/components/settings-card";
import { Button } from "@/components/ui/button";
import { ChoiceMenu } from "@/components/ui/choice-menu";
import { Input } from "@/components/ui/input";
import { api, ApiError, TagItem, TagResource, TagsOverview, toApiError } from "@/lib/api";
import { useText } from "@/lib/language";
import { useLoaded } from "@/lib/loaded";

const COLORS = ["slate", "blue", "emerald", "amber", "rose", "violet"] as const;
const COLOR_LABELS = {
  slate: "tags.color.slate",
  blue: "tags.color.blue",
  emerald: "tags.color.emerald",
  amber: "tags.color.amber",
  rose: "tags.color.rose",
  violet: "tags.color.violet",
} as const;
const TYPE_LABELS = {
  project: "tags.type.project",
  app: "tags.type.app",
  server: "tags.type.server",
} as const;
const COLOR_DOTS: Record<(typeof COLORS)[number], string> = {
  slate: "bg-slate-500",
  blue: "bg-blue-500",
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  rose: "bg-rose-500",
  violet: "bg-violet-500",
};
const PLACEHOLDER_TAG = "production";

export function TagsPage() {
  const t = useText();
  const { data, error, reload } = useLoaded(api.tagsOverview);
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<TagItem | "new" | null>(null);
  const [assigning, setAssigning] = useState<TagItem | null>(null);
  const [asking, setAsking] = useState<number>();
  const [busyId, setBusyId] = useState<number>();
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (error && !data) return <LoadError problem={error} onRetry={reload} />;
  if (!data) return <PageSkeleton rows={2} />;

  const resourceName = (res: TagResource) => {
    const list =
      res.resourceType === "project"
        ? data.projects
        : res.resourceType === "app"
          ? data.apps
          : data.servers;
    return list.find((item) => item.id === res.resourceId)?.name ?? `#${res.resourceId}`;
  };

  const filtered = data.tags.filter((tag) =>
    tag.name.toLowerCase().includes(query.trim().toLowerCase()),
  );

  async function remove(id: number) {
    if (asking !== id) {
      setAsking(id);
      return;
    }
    setBusyId(id);
    setFailure(null);
    try {
      await api.deleteTag(id);
      setAsking(undefined);
      await reload();
    } catch (e) {
      setAsking(undefined);
      setFailure(toApiError(e));
    } finally {
      setBusyId(undefined);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">{t("tags.description")}</p>
        <Button size="lg" onClick={() => setEditing("new")}>
          <DIconPlus />
          {t("tags.add")}
        </Button>
      </div>

      {data.tags.length > 0 && (
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("tags.searchPlaceholder")}
          className="max-w-xs"
        />
      )}

      <FormError problem={failure} />

      {data.tags.length === 0 ? (
        <EmptyPage icon={DIconTag} title={t("tags.emptyTitle")} text={t("tags.emptyText")} />
      ) : filtered.length === 0 ? (
        <EmptyPage icon={DIconTag} title={t("tags.noMatchTitle")} text={t("tags.noMatchText")} />
      ) : (
        <SettingsCard title={t("menu.tags")}>
          {filtered.map((tag) => (
            <div key={tag.id} className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className={`size-2.5 rounded-full ${COLOR_DOTS[tag.color]}`} />
                  <p className="text-sm font-semibold">{tag.name}</p>
                  <span className="rounded-md border bg-muted/60 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                    {t("tags.assignedCount", { count: tag.resources.length })}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" disabled={busyId === tag.id} onClick={() => setAssigning(tag)}>
                    {t("tags.assign")}
                  </Button>
                  <Button variant="outline" size="sm" disabled={busyId === tag.id} onClick={() => setEditing(tag)}>
                    {t("githubInt.edit")}
                  </Button>
                  {asking === tag.id && (
                    <Button variant="outline" size="sm" disabled={busyId === tag.id} onClick={() => setAsking(undefined)}>
                      {t("action.cancel")}
                    </Button>
                  )}
                  <Button variant="destructive" size="sm" disabled={busyId === tag.id} onClick={() => void remove(tag.id)}>
                    {t(asking === tag.id ? "action.confirmDelete" : "profile.remove")}
                  </Button>
                </div>
              </div>
              {tag.resources.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {tag.resources.map((res) => (
                    <span
                      key={`${res.resourceType}:${res.resourceId}`}
                      className="rounded-md border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground"
                    >
                      {`${t(TYPE_LABELS[res.resourceType])}: ${resourceName(res)}`}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </SettingsCard>
      )}

      {editing && (
        <TagDialog
          initial={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await reload();
          }}
        />
      )}

      {assigning && (
        <AssignResourcesDialog
          tag={assigning}
          overview={data}
          onClose={() => setAssigning(null)}
          onSaved={async () => {
            setAssigning(null);
            await reload();
          }}
        />
      )}
    </div>
  );
}

function TagDialog({
  initial,
  onClose,
  onSaved,
}: {
  initial: TagItem | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useText();
  const [name, setName] = useState(initial?.name ?? "");
  const [color, setColor] = useState<(typeof COLORS)[number]>(initial?.color ?? "emerald");

  async function submit() {
    if (initial) {
      await api.updateTag(initial.id, name, color);
    } else {
      await api.createTag(name, color);
    }
    await onSaved();
  }

  return (
    <FormDialog
      icon={DIconTag}
      title={t(initial ? "tags.editTitle" : "tags.addTitle")}
      text={t("tags.addHint")}
      submitLabel={t(initial ? "action.save" : "action.create")}
      onClose={onClose}
      onSubmit={submit}
    >
      {(errors) => (
        <>
          <Field
            name="name"
            label={t("tags.name")}
            placeholder={PLACEHOLDER_TAG}
            required
            autoFocus
            error={errors.name}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <div className="space-y-2">
            <label className="text-sm font-medium">{t("tags.color")}</label>
            <ChoiceMenu
              label={t("tags.color")}
              value={color}
              onChange={(v) => setColor(v as (typeof COLORS)[number])}
              options={COLORS.map((c) => [c, t(COLOR_LABELS[c])] as const)}
              className="w-full"
            />
          </div>
        </>
      )}
    </FormDialog>
  );
}

function AssignResourcesDialog({
  tag,
  overview,
  onClose,
  onSaved,
}: {
  tag: TagItem;
  overview: TagsOverview;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = useText();
  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(tag.resources.map((r) => `${r.resourceType}:${r.resourceId}`)),
  );

  function toggle(type: "project" | "app" | "server", id: number) {
    const key = `${type}:${id}`;
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  async function submit() {
    const resources: TagResource[] = Array.from(selected).map((entry) => {
      const [resourceType, rawId] = entry.split(":");
      return {
        resourceType: resourceType as TagResource["resourceType"],
        resourceId: Number(rawId),
      };
    });
    await api.setTagResources(tag.id, resources);
    await onSaved();
  }

  const groups: { type: "project" | "app" | "server"; title: string; items: { id: number; name: string }[] }[] = [
    { type: "project", title: t("tags.type.project"), items: overview.projects },
    { type: "app", title: t("tags.type.app"), items: overview.apps },
    { type: "server", title: t("tags.type.server"), items: overview.servers },
  ];

  return (
    <FormDialog
      icon={DIconTag}
      title={t("tags.assignTitle", { name: tag.name })}
      text={t("tags.assignHint")}
      submitLabel={t("action.save")}
      onClose={onClose}
      onSubmit={submit}
    >
      {() => (
        <div className="max-h-72 space-y-4 overflow-y-auto pr-1">
          {groups.every((g) => g.items.length === 0) ? (
            <p className="text-sm text-muted-foreground">{t("tags.noResources")}</p>
          ) : (
            groups.map(
              (group) =>
                group.items.length > 0 && (
                  <div key={group.type} className="space-y-1.5">
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {group.title}
                    </p>
                    <div className="space-y-1">
                      {group.items.map((item) => {
                        const checked = selected.has(`${group.type}:${item.id}`);
                        return (
                          <label
                            key={item.id}
                            className="flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-sm hover:bg-muted/40"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggle(group.type, item.id)}
                              className="size-4 rounded border-input"
                            />
                            <span className="truncate">{item.name}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ),
            )
          )}
        </div>
      )}
    </FormDialog>
  );
}
