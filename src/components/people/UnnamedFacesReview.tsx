import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, Ban, Check, EyeOff, History, Loader2, MoreHorizontal, RefreshCw, Search,
  Undo2, UserCheck, UserPlus, Users,
} from "lucide-react";
import { toast } from "sonner";

import { AvatarFallback, AvatarImage, AvatarRoot } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip } from "@/components/ui/tooltip";
import { PERSON_THUBNAIL_PATH } from "@/config/routes";
import { useConfig } from "@/contexts/ConfigContext";
import { INamedPerson, IReviewFace, IReviewGroup, IReviewLog, IScanProgress } from "@/types/faceReview";
import API from "@/lib/api";
import { cn } from "@/lib/utils";

const errMsg = (e: any) => e?.error || e?.message || "Something went wrong";
const matchPct = (distance: number | null | undefined) =>
  distance == null ? null : Math.max(0, Math.min(100, Math.round((1 - distance) * 100)));
const faceCrop = (faceId: string) => `/api/faces/${faceId}/crop`;
const isTypingTarget = (el: EventTarget | null) => {
  const tag = (el as HTMLElement)?.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (el as HTMLElement)?.isContentEditable;
};

interface PeopleSummary { personId: string; name: string; groups: number; faces: number }
type ActionTarget = { clusterId?: string; faceIds?: string[] };
interface GroupDetail { cluster: { id: string; name: string }; total: number; faces: IReviewFace[] }

function FaceCrop({ faceId, alt = "", className }: { faceId: string; alt?: string; className?: string }) {
  return (
    <img
      src={faceCrop(faceId)}
      alt={alt}
      loading="lazy"
      className={cn("h-full w-full rounded-md bg-muted object-cover", className)}
    />
  );
}

function PersonAvatar({ id, name, className }: { id: string; name: string | null; className?: string }) {
  return (
    <AvatarRoot className={className ?? "h-6 w-6"}>
      <AvatarImage src={PERSON_THUBNAIL_PATH(id)} alt={name ?? ""} className="object-cover" />
      <AvatarFallback className="text-[10px]">{(name ?? "?").slice(0, 1).toUpperCase()}</AvatarFallback>
    </AvatarRoot>
  );
}

function RowMenu({
  target, onAssignTo, onNewPerson, onHide, onDelete,
}: {
  target: ActionTarget;
  onAssignTo: () => void;
  onNewPerson: () => void;
  onHide?: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm" variant="ghost" className="h-7 w-7 shrink-0 p-0"
          onClick={(e) => e.stopPropagation()}
          aria-label="More actions"
        >
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onClick={onAssignTo}>
          <UserCheck className="mr-2 h-3.5 w-3.5" /> Assign to…
        </DropdownMenuItem>
        <DropdownMenuItem onClick={onNewPerson}>
          <UserPlus className="mr-2 h-3.5 w-3.5" /> {target.clusterId ? "Name group" : "New person"}
        </DropdownMenuItem>
        {onHide && (
          <DropdownMenuItem onClick={onHide}>
            <EyeOff className="mr-2 h-3.5 w-3.5" /> Stranger
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onDelete} className="text-destructive focus:text-destructive">
          <Ban className="mr-2 h-3.5 w-3.5" /> Not a face
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export default function UnnamedFacesReview() {
  const { exImmichUrl } = useConfig();
  const [scan, setScan] = useState<IScanProgress | null>(null);
  const [groups, setGroups] = useState<IReviewGroup[]>([]);
  const [groupsTotal, setGroupsTotal] = useState(0);
  const [peopleSummary, setPeopleSummary] = useState<PeopleSummary[]>([]);
  const [loose, setLoose] = useState<IReviewFace[]>([]);
  const [looseTotal, setLooseTotal] = useState(0);

  const [tab, setTab] = useState<"groups" | "loose">("groups");
  const [sort, setSort] = useState("size");
  const [filter, setFilter] = useState("all");
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");

  const [loading, setLoading] = useState(false);
  const [groupsLoading, setGroupsLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState<"groups" | "loose" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailVisible, setDetailVisible] = useState(120);

  const [picker, setPicker] = useState<ActionTarget | null>(null);
  const [persons, setPersons] = useState<INamedPerson[]>([]);
  const [personQuery, setPersonQuery] = useState("");
  const [personsLoading, setPersonsLoading] = useState(false);

  const [newPerson, setNewPerson] = useState<ActionTarget | null>(null);
  const [newPersonName, setNewPersonName] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<ActionTarget | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [logRows, setLogRows] = useState<IReviewLog[]>([]);
  const [logLoading, setLogLoading] = useState(false);

  const wasRunning = useRef(false);
  const autoStarted = useRef(false);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const groupsLengthRef = useRef(0);
  groupsLengthRef.current = groups.length;
  const looseLengthRef = useRef(0);
  looseLengthRef.current = loose.length;

  // Debounce the search input so typing doesn't hit the API on every keystroke.
  useEffect(() => {
    const t = setTimeout(() => setQuery(queryInput), 250);
    return () => clearTimeout(t);
  }, [queryInput]);

  const loadGroups = useCallback(async (reset: boolean) => {
    const offset = reset ? 0 : groupsLengthRef.current;
    const data = await API.get("/api/faces/review/groups", {
      limit: 60,
      offset,
      sort,
      dir: sort === "best" ? "asc" : "desc",
      query: query.trim() || undefined,
      filter: filter === "all" ? undefined : filter,
    });
    setGroups((prev) => (reset ? data.groups : [...prev, ...data.groups]));
    setGroupsTotal(data.total);
    if (reset) setPeopleSummary(data.peopleSummary || []);
  }, [sort, filter, query]);

  const loadLoose = useCallback(async (reset: boolean) => {
    const offset = reset ? 0 : looseLengthRef.current;
    const data = await API.get("/api/faces/review/loose", { limit: 100, offset });
    setLoose((prev) => (reset ? data.faces : [...prev, ...data.faces]));
    setLooseTotal(data.total);
  }, []);

  const loadDetail = useCallback(async (clusterId: string | null) => {
    if (!clusterId) { setDetail(null); return; }
    setDetailLoading(true);
    try {
      const data = await API.get("/api/faces/review/group", { clusterId });
      setDetail(data);
    } catch (e) {
      setDetail(null);
      if ((e as any)?.status === 404) setSelectedId(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadGroups(true), loadLoose(true)]);
    if (selectedIdRef.current) await loadDetail(selectedIdRef.current);
  }, [loadGroups, loadLoose, loadDetail]);

  const pollScan = useCallback(async () => {
    try {
      let p: IScanProgress = await API.get("/api/faces/review/scan");
      // First visit without a completed scan: start it automatically in the background.
      if (!autoStarted.current && !p.running && !p.done) {
        autoStarted.current = true;
        try {
          p = await API.post("/api/faces/review/scan", {});
        } catch {
          // keep the existing progress status if auto-start fails
        }
      }
      setScan(p);
      if (wasRunning.current && !p.running) await refreshAll();
      wasRunning.current = p.running;
    } catch {
      // Scan errors are surfaced through the progress state.
    }
  }, [refreshAll]);

  useEffect(() => {
    setLoading(true);
    setErrorMessage(null);
    Promise.all([loadGroups(true), loadLoose(true), pollScan()])
      .catch((e) => setErrorMessage(errMsg(e)))
      .finally(() => setLoading(false));
  }, []);

  const queryReady = useRef(false);
  useEffect(() => {
    if (!queryReady.current) { queryReady.current = true; return; }
    setGroupsLoading(true);
    loadGroups(true)
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setGroupsLoading(false));
  }, [sort, filter, query]);

  useEffect(() => {
    if (!scan?.running) return;
    const t = setInterval(pollScan, 1500);
    return () => clearInterval(t);
  }, [scan?.running, pollScan]);

  useEffect(() => {
    if (selectedId) {
      setDetail(null);
      setDetailVisible(120);
      loadDetail(selectedId);
    } else {
      setDetail(null);
    }
  }, [selectedId, loadDetail]);

  useEffect(() => {
    if (!picker) return;
    setPersonQuery("");
    setPersonsLoading(true);
    API.get("/api/faces/review/persons")
      .then(setPersons)
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setPersonsLoading(false));
  }, [picker]);

  const loadLog = async () => {
    setLogLoading(true);
    try {
      setLogRows(await API.get("/api/faces/review/log", { limit: 200 }));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLogLoading(false);
    }
  };

  const postAction = (payload: Record<string, any>) => API.post("/api/faces/review/action", payload);

  const undoLogs = async (logIds: number[]) => {
    if (!logIds.length) return;
    try {
      const r = await postAction({ action: "undo", logIds });
      if (r.ok) toast.success("Undone");
      else toast.error(r.error || "Could not undo");
      await refreshAll();
      if (historyOpen) await loadLog();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const closeIfSelected = (clusterId: string) => {
    if (selectedIdRef.current === clusterId) {
      selectedIdRef.current = null;
      setSelectedId(null);
    }
  };

  const assignGroup = async (clusterId: string, personId?: string, personName?: string) => {
    if (busy) return;
    setBusy(`assign-${clusterId}`);
    try {
      const r = await postAction({ action: "assign_group", clusterId, personId });
      const results: any[] = r.results || [];
      const ok = results.filter((x) => x.ok).length;
      const logIds = results.map((x) => x.logId).filter(Boolean);
      if (ok > 0) {
        closeIfSelected(clusterId);
        toast.success(`Assigned ${ok} face${ok === 1 ? "" : "s"}${personName ? ` to ${personName}` : ""}`, {
          action: logIds.length ? { label: "Undo", onClick: () => { void undoLogs(logIds); } } : undefined,
        });
        setPicker(null);
        await refreshAll();
      } else {
        toast.error(r.error || "Failed to assign group");
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const assignFaces = async (faceIds: string[], personId?: string, personName?: string) => {
    if (busy) return;
    setBusy("assign-faces");
    try {
      const r = await postAction({ action: "assign", faceIds, personId });
      const results: any[] = r.results || [];
      const ok = results.filter((x) => x.ok).length;
      const logIds = results.map((x) => x.logId).filter(Boolean);
      if (ok > 0) {
        toast.success(`Assigned ${ok} face${ok === 1 ? "" : "s"}${personName ? ` to ${personName}` : ""}`, {
          action: logIds.length ? { label: "Undo", onClick: () => { void undoLogs(logIds); } } : undefined,
        });
        setPicker(null);
        await refreshAll();
      } else {
        toast.error(results.find((x) => x.error)?.error || "Failed to assign face");
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const createPerson = async () => {
    if (!newPerson) return;
    const name = newPersonName.trim();
    if (!name) return;
    setBusy("new-person");
    try {
      if (newPerson.clusterId) {
        const clusterId = newPerson.clusterId;
        const r = await postAction({ action: "name_group", clusterId, name });
        if (r.ok) {
          closeIfSelected(clusterId);
          toast.success(`Group named "${name}"`, {
            action: r.logId ? { label: "Undo", onClick: () => { void undoLogs([r.logId]); } } : undefined,
          });
          setNewPerson(null);
          setNewPersonName("");
          await refreshAll();
        } else {
          toast.error(r.error || "Failed to name group");
        }
      } else {
        const r = await postAction({ action: "new_person", name, faceIds: newPerson.faceIds });
        const results: any[] = r.results || [];
        const ok = results.filter((x) => x.ok).length;
        const logIds = results.map((x) => x.logId).filter(Boolean);
        if (r.ok && ok > 0) {
          toast.success(`Created "${name}" and assigned ${ok} face${ok === 1 ? "" : "s"}`, {
            action: logIds.length ? { label: "Undo", onClick: () => { void undoLogs(logIds); } } : undefined,
          });
          setNewPerson(null);
          setNewPersonName("");
          await refreshAll();
        } else {
          toast.error(r.error || "Failed to create person");
        }
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const hideGroup = async (clusterId: string) => {
    setBusy(`hide-${clusterId}`);
    try {
      const r = await postAction({ action: "hide_group", clusterId });
      if (r.ok) {
        closeIfSelected(clusterId);
        toast.success("Marked as stranger", {
          action: r.logId ? { label: "Undo", onClick: () => { void undoLogs([r.logId]); } } : undefined,
        });
        await refreshAll();
      } else {
        toast.error(r.error || "Failed to hide group");
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const rejectFaces = async (faceIds: string[]) => {
    if (busy) return;
    setBusy("reject");
    try {
      const r = await postAction({ action: "reject", faceIds });
      if (r.ok) {
        toast.success(`Marked ${faceIds.length} face${faceIds.length === 1 ? "" : "s"} as stranger`, {
          action: r.logIds?.length ? { label: "Undo", onClick: () => { void undoLogs(r.logIds); } } : undefined,
        });
        await refreshAll();
      } else {
        toast.error("Failed to reject face");
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const setExcluded = async (faceIds: string[], include: boolean) => {
    setBusy("exclude");
    try {
      await postAction({ action: "exclude", faceIds, include });
      toast.success(include ? "Face included again" : "Face excluded from group actions");
      await refreshAll();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const confirmDeleteNow = async () => {
    if (!confirmDelete) return;
    setBusy("delete");
    try {
      if (confirmDelete.clusterId) {
        const clusterId = confirmDelete.clusterId;
        const r = await postAction({ action: "delete_group", clusterId });
        toast.success(`Removed ${r.deleted ?? 0} face detection${r.deleted === 1 ? "" : "s"} from Immich`);
        closeIfSelected(clusterId);
      } else if (confirmDelete.faceIds?.length) {
        const r = await postAction({ action: "delete_faces", faceIds: confirmDelete.faceIds });
        const ok = (r.results || []).filter((x: any) => x.ok).length;
        toast.success(`Removed ${ok} face detection${ok === 1 ? "" : "s"} from Immich`);
      }
      setConfirmDelete(null);
      await refreshAll();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const filteredPersons = useMemo(() => {
    const q = personQuery.trim().toLowerCase();
    return q ? persons.filter((p) => p.name.toLowerCase().includes(q)) : persons;
  }, [persons, personQuery]);

  const choosePerson = (p: INamedPerson) => {
    if (!picker) return;
    if (picker.clusterId) void assignGroup(picker.clusterId, p.id, p.name);
    else if (picker.faceIds?.length) void assignFaces(picker.faceIds, p.id, p.name);
  };

  const anyDialogOpen = !!(picker || newPerson || confirmDelete || historyOpen);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (tab !== "groups" || anyDialogOpen || isTypingTarget(e.target)) return;
      if (e.key === "j" || e.key === "k") {
        if (!groups.length) return;
        e.preventDefault();
        const idx = groups.findIndex((g) => g.clusterId === selectedId);
        const nextIdx = idx === -1
          ? (e.key === "j" ? 0 : groups.length - 1)
          : Math.max(0, Math.min(groups.length - 1, idx + (e.key === "j" ? 1 : -1)));
        setSelectedId(groups[nextIdx].clusterId);
      } else if (e.key === "Enter" && selectedId && !busy) {
        const g = groups.find((x) => x.clusterId === selectedId);
        if (g?.majorityPersonId) {
          e.preventDefault();
          void assignGroup(g.clusterId, g.majorityPersonId, g.majorityName || undefined);
        }
      } else if (e.key === "Escape" && selectedId) {
        setSelectedId(null);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [tab, groups, selectedId, anyDialogOpen, busy]);

  const selectedGroup = groups.find((g) => g.clusterId === selectedId) || null;

  const openPicker = (target: ActionTarget) => setPicker(target);
  const openNewPerson = (target: ActionTarget) => { setNewPerson(target); setNewPersonName(""); };

  const groupPrimary = (g: IReviewGroup, compact = false) => (
    g.majorityPersonId ? (
      <Button
        size="sm" className={cn("h-7 px-2 text-xs", compact && "h-8 px-3 text-sm")}
        disabled={busy === `assign-${g.clusterId}`}
        onClick={(e) => {
          e.stopPropagation();
          void assignGroup(g.clusterId, g.majorityPersonId!, g.majorityName || undefined);
        }}
      >
        {busy === `assign-${g.clusterId}`
          ? <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
          : <Check className="mr-1 h-3.5 w-3.5" />}
        {compact ? "Assign all" : "Assign"}
      </Button>
    ) : (
      <Button
        size="sm" variant="outline" className="h-7 px-2 text-xs"
        onClick={(e) => { e.stopPropagation(); openPicker({ clusterId: g.clusterId }); }}
      >
        <UserCheck className="mr-1 h-3.5 w-3.5" /> Assign…
      </Button>
    )
  );

  const renderGroupsPane = () => (
    <div className={cn("flex min-h-0 flex-1 flex-col", scan?.running && "opacity-60")}>
      {peopleSummary.length > 0 && (
        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b px-3 py-2">
          <span className="shrink-0 text-[11px] text-muted-foreground">Suggested people</span>
          {peopleSummary.map((p) => {
            const active = query.trim().toLowerCase() === p.name.toLowerCase();
            return (
              <button
                key={p.personId}
                type="button"
                onClick={() => {
                  const next = active ? "" : p.name;
                  setQueryInput(next);
                  setQuery(next);
                }}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-1 text-xs transition-colors hover:bg-muted",
                  active && "border-primary bg-muted"
                )}
                title={`Filter groups suggesting ${p.name}`}
              >
                <PersonAvatar id={p.personId} name={p.name} className="h-4 w-4" />
                <span className="max-w-[9rem] truncate">{p.name}</span>
                <span className="text-[10px] text-muted-foreground">{p.groups}g · {p.faces}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        {/* left list */}
        <aside className={cn(
          "flex min-w-0 flex-col border-r md:w-[400px] md:flex-none lg:w-[440px]",
          selectedId ? "hidden md:flex" : "flex flex-1 md:flex-none"
        )}>
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-[11px] text-muted-foreground">
            <span>{groupsTotal} group{groupsTotal === 1 ? "" : "s"}</span>
            <span className="hidden md:inline">J/K navigate · Enter assign · Esc close</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {groupsLoading && groups.length === 0 ? (
              <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : groups.length === 0 ? (
              <div className="px-3 py-8 text-center text-sm text-muted-foreground">
                {query || filter !== "all" ? "No unnamed groups match these filters." : "No unnamed groups found."}
              </div>
            ) : (
              <div className={cn("flex flex-col gap-1.5", groupsLoading && "opacity-60")}>
                {groups.map((g) => {
                  const pct = matchPct(g.bestDistance);
                  const previews = g.previewFaces?.length ? g.previewFaces : g.rep ? [g.rep] : [];
                  const selected = g.clusterId === selectedId;
                  return (
                    <div
                      key={g.clusterId}
                      role="button"
                      tabIndex={0}
                      onClick={() => setSelectedId(g.clusterId)}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelectedId(g.clusterId); } }}
                      className={cn(
                        "flex cursor-pointer items-center gap-2.5 rounded-lg border p-2 transition-colors hover:bg-muted/40",
                        selected && "border-primary bg-muted/60 shadow-sm"
                      )}
                    >
                      <div className="flex shrink-0 -space-x-2">
                        {previews.slice(0, 3).map((f) => (
                          <div key={f.faceId} className="h-9 w-9 overflow-hidden rounded-full border-2 border-background bg-muted">
                            <FaceCrop faceId={f.faceId} alt="Face" />
                          </div>
                        ))}
                        {g.size > 3 && (
                          <div className="flex h-9 w-9 items-center justify-center rounded-full border-2 border-background bg-muted text-[10px] font-medium">
                            +{g.size - 3}
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 text-xs">
                          <span className="font-semibold">{g.size} face{g.size === 1 ? "" : "s"}</span>
                          {g.excluded > 0 && <span className="text-[10px] text-muted-foreground">{g.excluded} excluded</span>}
                          {g.noSuggestion > 0 && <span className="text-[10px] text-muted-foreground">{g.noSuggestion} no match</span>}
                        </div>
                        {g.majorityPersonId ? (
                          <div className="flex items-center gap-1.5 text-xs">
                            <PersonAvatar id={g.majorityPersonId} name={g.majorityName} className="h-4 w-4" />
                            <span className="truncate font-medium">{g.majorityName || "Unknown"}</span>
                            <span className="shrink-0 text-[10px] text-muted-foreground">
                              {g.majority}/{g.withSuggestion}{pct != null ? ` · ${pct}%` : ""}
                            </span>
                          </div>
                        ) : (
                          <p className="text-[11px] text-muted-foreground">No confident suggestion</p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                        {groupPrimary(g)}
                        <RowMenu
                          target={{ clusterId: g.clusterId }}
                          onAssignTo={() => openPicker({ clusterId: g.clusterId })}
                          onNewPerson={() => openNewPerson({ clusterId: g.clusterId })}
                          onHide={() => hideGroup(g.clusterId)}
                          onDelete={() => setConfirmDelete({ clusterId: g.clusterId })}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
            {groups.length > 0 && groups.length < groupsTotal && (
              <Button
                variant="ghost" size="sm" className="mt-2 w-full"
                disabled={loadingMore === "groups"}
                onClick={async () => {
                  setLoadingMore("groups");
                  try { await loadGroups(false); } catch (e) { toast.error(errMsg(e)); } finally { setLoadingMore(null); }
                }}
              >
                {loadingMore === "groups" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Load more ({groupsTotal - groups.length} left)
              </Button>
            )}
          </div>
        </aside>

        {/* right detail */}
        <section className={cn(
          "min-w-0 flex-1 flex-col",
          selectedId ? "flex" : "hidden md:flex"
        )}>
          {!selectedId ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-muted-foreground">
              <Users className="h-8 w-8 opacity-30" />
              <p className="text-sm">Select a group to review its faces and suggested person.</p>
            </div>
          ) : detailLoading || !detail ? (
            <div className="flex flex-1 items-center justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex shrink-0 flex-col gap-2 border-b p-3">
                <div className="flex items-start gap-2">
                  <Button size="sm" variant="ghost" className="h-7 w-7 p-0 md:hidden" onClick={() => setSelectedId(null)}>
                    <ArrowLeft className="h-4 w-4" />
                  </Button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      Unnamed group · {detail.total} face{detail.total === 1 ? "" : "s"}
                      {selectedGroup?.excluded ? (
                        <span className="text-xs font-normal text-muted-foreground">{selectedGroup.excluded} excluded</span>
                      ) : null}
                    </div>
                    {selectedGroup?.majorityPersonId ? (
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className="flex items-center gap-1.5">
                          <PersonAvatar id={selectedGroup.majorityPersonId} name={selectedGroup.majorityName} className="h-5 w-5" />
                          <span className="font-medium">{selectedGroup.majorityName || "Unknown"}</span>
                          <span className="text-muted-foreground">
                            {selectedGroup.majority}/{selectedGroup.withSuggestion}
                            {matchPct(selectedGroup.bestDistance) != null ? ` · ${matchPct(selectedGroup.bestDistance)}%` : ""}
                          </span>
                        </span>
                        {selectedGroup.breakdown.length > 1 && (
                          <span className="truncate text-[11px] text-muted-foreground">
                            {selectedGroup.breakdown.slice(0, 4).map((b) => `${b.name} (${b.n})`).join(" · ")}
                          </span>
                        )}
                      </div>
                    ) : (
                      <p className="mt-1 text-xs text-muted-foreground">No confident suggestion.</p>
                    )}
                  </div>
                  {selectedGroup && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      {groupPrimary(selectedGroup, true)}
                      <RowMenu
                        target={{ clusterId: selectedGroup.clusterId }}
                        onAssignTo={() => openPicker({ clusterId: selectedGroup.clusterId })}
                        onNewPerson={() => openNewPerson({ clusterId: selectedGroup.clusterId })}
                        onHide={() => hideGroup(selectedGroup.clusterId)}
                        onDelete={() => setConfirmDelete({ clusterId: selectedGroup.clusterId })}
                      />
                    </div>
                  )}
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto p-3">
                <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))" }}>
                  {detail.faces.slice(0, detailVisible).map((f) => {
                    const pct = matchPct(f.distance);
                    return (
                      <div key={f.faceId} className={cn("flex flex-col gap-1.5 rounded-lg border p-2", f.excluded && "opacity-60")}>
                        <div className="relative aspect-square overflow-hidden rounded-md bg-muted">
                          {exImmichUrl ? (
                            <a href={`${exImmichUrl}/photos/${f.assetId}`} target="_blank" rel="noopener noreferrer" className="block h-full w-full">
                              <FaceCrop faceId={f.faceId} alt={f.suggestedName || "Face"} />
                            </a>
                          ) : (
                            <FaceCrop faceId={f.faceId} alt={f.suggestedName || "Face"} />
                          )}
                          {f.excluded && (
                            <span className="absolute left-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white">Excluded</span>
                          )}
                        </div>
                        <div className="min-h-[1.75rem] text-[11px]">
                          {f.suggestedPersonId ? (
                            <span className="line-clamp-2">
                              <span className="font-medium">{f.suggestedName || "Unknown"}</span>
                              {pct != null && <span className="text-muted-foreground"> · {pct}%</span>}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">No suggestion</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-1">
                          {f.excluded ? (
                            <Button size="sm" variant="outline" className="h-6 px-1.5 text-[10px]" onClick={() => setExcluded([f.faceId], true)}>
                              Include
                            </Button>
                          ) : (
                            <Button size="sm" variant="outline" className="h-6 px-1.5 text-[10px]" onClick={() => setExcluded([f.faceId], false)}>
                              Exclude
                            </Button>
                          )}
                          {f.suggestedPersonId && (
                            <Button
                              size="sm" className="h-6 px-1.5 text-[10px]"
                              disabled={busy === "assign-faces"}
                              onClick={() => assignFaces([f.faceId], f.suggestedPersonId!, f.suggestedName || undefined)}
                            >
                              Assign
                            </Button>
                          )}
                          <Button
                            size="sm" variant="ghost" className="h-6 px-1.5 text-[10px] text-destructive hover:text-destructive"
                            onClick={() => setConfirmDelete({ faceIds: [f.faceId] })}
                          >
                            Not a face
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {detail.faces.length > detailVisible && (
                  <Button
                    variant="ghost" size="sm" className="mt-3 w-full"
                    onClick={() => setDetailVisible((v) => v + 120)}
                  >
                    Show more faces ({detail.faces.length - detailVisible} left)
                  </Button>
                )}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );

  const renderLoosePane = () => (
    <div className={cn("min-h-0 flex-1 overflow-y-auto p-3", scan?.running && "opacity-60")}>
      {loose.length === 0 ? (
        <div className="py-12 text-center text-sm text-muted-foreground">No loose faces with suggestions.</div>
      ) : (
        <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))" }}>
          {loose.map((f) => {
            const pct = matchPct(f.distance);
            return (
              <div key={f.faceId} className={cn("flex flex-col gap-1.5 rounded-xl border bg-card p-2", f.excluded && "opacity-60")}>
                <div className="relative aspect-square overflow-hidden rounded-md bg-muted">
                  {exImmichUrl ? (
                    <a href={`${exImmichUrl}/photos/${f.assetId}`} target="_blank" rel="noopener noreferrer" className="block h-full w-full">
                      <FaceCrop faceId={f.faceId} alt={f.suggestedName || "Unnamed face"} />
                    </a>
                  ) : (
                    <FaceCrop faceId={f.faceId} alt={f.suggestedName || "Unnamed face"} />
                  )}
                  {f.excluded && (
                    <span className="absolute left-1 top-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] text-white">Excluded</span>
                  )}
                  <div className="absolute right-1 top-1 rounded-full bg-black/40 text-white opacity-80 hover:opacity-100">
                    <RowMenu
                      target={{ faceIds: [f.faceId] }}
                      onAssignTo={() => openPicker({ faceIds: [f.faceId] })}
                      onNewPerson={() => openNewPerson({ faceIds: [f.faceId] })}
                      onHide={() => rejectFaces([f.faceId])}
                      onDelete={() => setConfirmDelete({ faceIds: [f.faceId] })}
                    />
                  </div>
                </div>
                <div className="min-h-[2.25rem] text-xs">
                  {f.suggestedPersonId ? (
                    <div className="flex items-center gap-1.5">
                      <PersonAvatar id={f.suggestedPersonId} name={f.suggestedName} className="h-4 w-4" />
                      <span className="truncate">
                        <span className="font-medium">{f.suggestedName || "Unknown"}</span>
                        {pct != null && <span className="text-muted-foreground"> · {pct}%</span>}
                      </span>
                    </div>
                  ) : (
                    <span className="text-muted-foreground">No suggestion</span>
                  )}
                </div>
                {f.suggestedPersonId && (
                  <Button
                    size="sm" className="h-7 px-2 text-xs"
                    disabled={busy === "assign-faces"}
                    onClick={() => assignFaces([f.faceId], f.suggestedPersonId!, f.suggestedName || undefined)}
                  >
                    <Check className="mr-1 h-3.5 w-3.5" /> Assign
                  </Button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {loose.length > 0 && loose.length < looseTotal && (
        <Button
          variant="ghost" size="sm" className="mt-3 w-full"
          disabled={loadingMore === "loose"}
          onClick={async () => {
            setLoadingMore("loose");
            try { await loadLoose(false); } catch (e) { toast.error(errMsg(e)); } finally { setLoadingMore(null); }
          }}
        >
          {loadingMore === "loose" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
          Load more faces ({looseTotal - loose.length} left)
        </Button>
      )}
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* toolbar */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2.5">
        {scan?.running && (
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Scanning faces… {scan.scanned.toLocaleString()} checked · {scan.stored.toLocaleString()} suggestions
          </span>
        )}
        {!scan?.running && scan?.done && (
          <span className="text-xs text-muted-foreground">
            {scan.scanned.toLocaleString()} faces checked · {scan.stored.toLocaleString()} suggestions
          </span>
        )}
        {scan?.error && <span className="text-xs text-destructive">{scan.error}</span>}
        <div className="ml-auto flex items-center gap-1">
          <Tooltip content="Refresh">
            <Button
              size="sm" variant="ghost" className="h-8 w-8 p-0"
              onClick={() => { void refreshAll().catch((e) => toast.error(errMsg(e))); }}
            >
              <RefreshCw className="h-4 w-4" />
            </Button>
          </Tooltip>
          <Tooltip content="Review history">
            <Button
              size="sm" variant="ghost" className="h-8 w-8 p-0"
              onClick={() => { setHistoryOpen(true); void loadLog(); }}
            >
              <History className="h-4 w-4" />
            </Button>
          </Tooltip>
        </div>
      </div>

      {scan?.running && (
        <div className="h-1 w-full shrink-0 overflow-hidden bg-muted">
          <div className="h-full w-1/3 animate-pulse bg-primary" />
        </div>
      )}

      {/* tabs + group filters */}
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2">
        <div className="flex items-center gap-0.5 rounded-md border p-0.5">
          <Button
            size="sm" variant={tab === "groups" ? "secondary" : "ghost"}
            className="h-7 px-2.5 text-xs"
            onClick={() => setTab("groups")}
          >
            Groups <span className="ml-1 text-[10px] text-muted-foreground">{groupsTotal}</span>
          </Button>
          <Button
            size="sm" variant={tab === "loose" ? "secondary" : "ghost"}
            className="h-7 px-2.5 text-xs"
            onClick={() => setTab("loose")}
          >
            Loose faces <span className="ml-1 text-[10px] text-muted-foreground">{looseTotal}</span>
          </Button>
        </div>
        {tab === "groups" && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                className="h-8 w-44 pl-7 text-xs"
                placeholder="Filter suggested person…"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
              />
            </div>
            <Select value={filter} onValueChange={setFilter}>
              <SelectTrigger className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All groups</SelectItem>
                <SelectItem value="suggested">With suggestion</SelectItem>
                <SelectItem value="high">High confidence</SelectItem>
                <SelectItem value="excluded">Has excluded</SelectItem>
                <SelectItem value="no-suggestion">No suggestion</SelectItem>
              </SelectContent>
            </Select>
            <Select value={sort} onValueChange={setSort}>
              <SelectTrigger className="h-8 w-36 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="size">Largest groups</SelectItem>
                <SelectItem value="suggestion">Most suggestions</SelectItem>
                <SelectItem value="best">Best match first</SelectItem>
              </SelectContent>
            </Select>
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex flex-1 items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : errorMessage ? (
        <div className="p-4 text-sm text-destructive">{errorMessage}</div>
      ) : tab === "groups" ? (
        renderGroupsPane()
      ) : (
        renderLoosePane()
      )}

      {/* Person picker */}
      <Dialog open={!!picker} onOpenChange={(open) => { if (!open) setPicker(null); }}>
        <DialogContent className="max-h-[85vh] max-w-md overflow-hidden">
          <DialogHeader>
            <DialogTitle>Assign to person</DialogTitle>
            <DialogDescription>Choose a named person for {picker?.clusterId ? "this group" : "this face"}.</DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              autoFocus
              className="pl-8"
              placeholder="Search people…"
              value={personQuery}
              onChange={(e) => setPersonQuery(e.target.value)}
            />
          </div>
          <div className="flex max-h-[50vh] flex-col gap-1 overflow-y-auto">
            {personsLoading ? (
              <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : filteredPersons.length === 0 ? (
              <p className="py-4 text-center text-sm text-muted-foreground">No people found.</p>
            ) : filteredPersons.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => choosePerson(p)}
                className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
              >
                <PersonAvatar id={p.id} name={p.name} />
                <span className="flex-1 truncate">{p.name}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* New person / name group */}
      <Dialog open={!!newPerson} onOpenChange={(open) => { if (!open) setNewPerson(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{newPerson?.clusterId ? "Name this group" : "Create a new person"}</DialogTitle>
            <DialogDescription>
              {newPerson?.clusterId
                ? "Give this unnamed group a name in Immich."
                : "Create a new named person and assign this face to them."}
            </DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            placeholder="Person name"
            value={newPersonName}
            onChange={(e) => setNewPersonName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") void createPerson(); }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewPerson(null)}>Cancel</Button>
            <Button disabled={!newPersonName.trim() || busy === "new-person"} onClick={createPerson}>
              {busy === "new-person" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              {newPerson?.clusterId ? "Name group" : "Create and assign"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <Dialog open={!!confirmDelete} onOpenChange={(open) => { if (!open) setConfirmDelete(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Mark as not a face?</DialogTitle>
            <DialogDescription>
              This soft-deletes the face detection{confirmDelete?.faceIds?.length === 1 || !confirmDelete?.faceIds?.length ? "" : "s"} in Immich.
              The photo itself stays, but this cannot be undone from Power Tools.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmDelete(null)}>Cancel</Button>
            <Button variant="destructive" disabled={busy === "delete"} onClick={confirmDeleteNow}>
              {busy === "delete" && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
              Delete detection{confirmDelete?.faceIds?.length === 1 ? "" : "s"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* History */}
      <Dialog open={historyOpen} onOpenChange={(open) => { setHistoryOpen(open); }}>
        <DialogContent className="max-h-[85vh] max-w-3xl overflow-hidden">
          <DialogHeader>
            <DialogTitle>Review history</DialogTitle>
            <DialogDescription>Recent face-review actions. Assignments, hidden groups, renames and rejects can be undone.</DialogDescription>
          </DialogHeader>
          <div className="flex max-h-[55vh] flex-col gap-1 overflow-y-auto">
            {logLoading ? (
              <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : logRows.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No actions yet.</p>
            ) : logRows.map((row) => (
              <div key={row.id} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-xs">
                <div className="min-w-0">
                  <p className="font-medium capitalize">
                    {row.action.replace("-", " ")} <span className={row.ok ? "text-emerald-600" : "text-destructive"}>{row.ok ? "" : "failed"}</span>
                  </p>
                  <p className="truncate text-muted-foreground">
                    {new Date(row.ts).toLocaleString()} · {row.fromName || "unnamed"}
                    {row.toName ? ` → ${row.toName}` : ""}
                    {row.error ? ` · ${row.error}` : ""}
                    {row.undoneAt ? " · undone" : ""}
                  </p>
                </div>
                {row.undoable && !row.undoneAt && (
                  <Button size="sm" variant="outline" className="h-7 shrink-0 px-2 text-xs" onClick={() => undoLogs([row.id])}>
                    <Undo2 className="mr-1 h-3.5 w-3.5" /> Undo
                  </Button>
                )}
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
