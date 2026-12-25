import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Ban, Check, EyeOff, History, Loader2, RefreshCw, ScanFace, Search, Trash2, Undo2, UserCheck, UserPlus, Users,
} from "lucide-react";
import { toast } from "sonner";

import { AvatarFallback, AvatarImage, AvatarRoot } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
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

type ActionTarget = { clusterId?: string; faceIds?: string[] };
interface GroupDetail { cluster: { id: string; name: string }; total: number; faces: IReviewFace[] }

export default function UnnamedFacesReview() {
  const { exImmichUrl } = useConfig();
  const [scan, setScan] = useState<IScanProgress | null>(null);
  const [groups, setGroups] = useState<IReviewGroup[]>([]);
  const [groupsTotal, setGroupsTotal] = useState(0);
  const [loose, setLoose] = useState<IReviewFace[]>([]);
  const [looseTotal, setLooseTotal] = useState(0);
  const [sort, setSort] = useState("size");
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState<"groups" | "loose" | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [detailId, setDetailId] = useState<string | null>(null);
  const [detail, setDetail] = useState<GroupDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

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
  const detailIdRef = useRef<string | null>(null);
  detailIdRef.current = detailId;

  const loadGroups = useCallback(async (reset: boolean) => {
    const offset = reset ? 0 : groups.length;
    const data = await API.get("/api/faces/review/groups", {
      limit: 60, offset, sort, dir: sort === "best" ? "asc" : "desc",
    });
    setGroups((prev) => (reset ? data.groups : [...prev, ...data.groups]));
    setGroupsTotal(data.total);
  }, [groups.length, sort]);

  const loadLoose = useCallback(async (reset: boolean) => {
    const offset = reset ? 0 : loose.length;
    const data = await API.get("/api/faces/review/loose", { limit: 100, offset });
    setLoose((prev) => (reset ? data.faces : [...prev, ...data.faces]));
    setLooseTotal(data.total);
  }, [loose.length]);

  const loadDetail = useCallback(async (clusterId: string | null) => {
    if (!clusterId) { setDetail(null); return; }
    setDetailLoading(true);
    try {
      const data = await API.get("/api/faces/review/group", { clusterId });
      setDetail(data);
    } catch (e) {
      setDetail(null);
      if ((e as any)?.status === 404) setDetailId(null);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    await Promise.all([loadGroups(true), loadLoose(true)]);
    if (detailIdRef.current) await loadDetail(detailIdRef.current);
  }, [loadGroups, loadLoose, loadDetail]);

  const pollScan = useCallback(async () => {
    try {
      const p: IScanProgress = await API.get("/api/faces/review/scan");
      setScan(p);
      if (wasRunning.current && !p.running) await refreshAll();
      wasRunning.current = p.running;
    } catch {
      // Surface scan errors through the UI only when the action itself fails.
    }
  }, [refreshAll]);

  useEffect(() => {
    setLoading(true);
    setErrorMessage(null);
    Promise.all([loadGroups(true), loadLoose(true), pollScan()])
      .catch((e) => setErrorMessage(errMsg(e)))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (sort === "size" && groups.length === 0) return;
    setGroups([]);
    loadGroups(true).catch((e) => toast.error(errMsg(e)));
  }, [sort]);

  useEffect(() => {
    if (!scan?.running) return;
    const t = setInterval(pollScan, 1500);
    return () => clearInterval(t);
  }, [scan?.running, pollScan]);

  useEffect(() => {
    if (detailId) {
      setDetail(null);
      loadDetail(detailId);
    } else {
      setDetail(null);
    }
  }, [detailId, loadDetail]);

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

  const startScan = async (reset: boolean) => {
    setBusy("scan");
    try {
      const p: IScanProgress = await API.post("/api/faces/review/scan", { reset });
      if (reset) { setGroups([]); setLoose([]); }
      setScan(p);
      wasRunning.current = true;
      toast.success(reset ? "Scan restarted" : "Scan started");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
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

  const assignGroup = async (clusterId: string, personId?: string, personName?: string) => {
    setBusy(`assign-${clusterId}`);
    try {
      const r = await postAction({ action: "assign_group", clusterId, personId });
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
        toast.error(r.error || "Failed to assign group");
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const assignFaces = async (faceIds: string[], personId?: string, personName?: string) => {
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
        const r = await postAction({ action: "name_group", clusterId: newPerson.clusterId, name });
        if (r.ok) {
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
        const r = await postAction({ action: "delete_group", clusterId: confirmDelete.clusterId });
        toast.success(`Removed ${r.deleted ?? 0} face detection${r.deleted === 1 ? "" : "s"} from Immich`);
        setDetailId(null);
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

  const renderGroupActions = (g: IReviewGroup, compact = false) => (
    <div className="flex flex-wrap items-center gap-1.5">
      {g.majorityPersonId && (
        <Button
          size="sm" className="h-7 px-2 text-xs"
          disabled={busy === `assign-${g.clusterId}`}
          onClick={() => assignGroup(g.clusterId, g.majorityPersonId!, g.majorityName || undefined)}
        >
          <Check className="mr-1 h-3.5 w-3.5" />
          {compact ? "Assign" : `Assign to ${g.majorityName || "suggestion"}`}
        </Button>
      )}
      <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setPicker({ clusterId: g.clusterId })}>
        <UserCheck className="mr-1 h-3.5 w-3.5" /> Assign to…
      </Button>
      <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => { setNewPerson({ clusterId: g.clusterId }); setNewPersonName(""); }}>
        <UserPlus className="mr-1 h-3.5 w-3.5" /> New person
      </Button>
      <Tooltip content="Hide this group in Immich">
        <Button
          size="sm" variant="ghost" className="h-7 px-2 text-xs"
          disabled={busy === `hide-${g.clusterId}`}
          onClick={() => hideGroup(g.clusterId)}
        >
          <EyeOff className="mr-1 h-3.5 w-3.5" /> Stranger
        </Button>
      </Tooltip>
      <Tooltip content="Soft-delete every face detection in this group. Photos stay.">
        <Button
          size="sm" variant="ghost" className="h-7 px-2 text-xs text-destructive hover:text-destructive"
          onClick={() => setConfirmDelete({ clusterId: g.clusterId })}
        >
          <Ban className="mr-1 h-3.5 w-3.5" /> Not a face
        </Button>
      </Tooltip>
    </div>
  );

  const renderLooseFace = (f: IReviewFace) => {
    const pct = matchPct(f.distance);
    return (
      <div key={f.faceId} className="flex flex-col gap-2 rounded-xl border bg-card p-2">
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
        </div>
        <div className="min-h-[2.5rem] text-xs">
          {f.suggestedPersonId ? (
            <div className="flex items-center gap-1.5">
              <PersonAvatar id={f.suggestedPersonId} name={f.suggestedName} className="h-5 w-5" />
              <span className="truncate">
                <span className="font-medium">{f.suggestedName || "Unknown"}</span>
                {pct != null && <span className="text-muted-foreground"> · {pct}%</span>}
              </span>
            </div>
          ) : (
            <span className="text-muted-foreground">No suggestion</span>
          )}
        </div>
        <div className="flex flex-wrap gap-1">
          {f.suggestedPersonId && (
            <Button
              size="sm" className="h-7 px-2 text-xs"
              disabled={busy === "assign-faces"}
              onClick={() => assignFaces([f.faceId], f.suggestedPersonId!, f.suggestedName || undefined)}
            >
              <Check className="mr-1 h-3.5 w-3.5" /> Assign
            </Button>
          )}
          <Button size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setPicker({ faceIds: [f.faceId] })}>
            Assign to…
          </Button>
          <Tooltip content="Mark as stranger (tool only)">
            <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={() => rejectFaces([f.faceId])}>
              <UserPlus className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>
          <Tooltip content="Not a face: delete detection in Immich">
            <Button
              size="sm" variant="ghost" className="h-7 px-2 text-xs text-destructive hover:text-destructive"
              onClick={() => setConfirmDelete({ faceIds: [f.faceId] })}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </Tooltip>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-1 flex-col">
      {/* Toolbar */}
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b bg-background/95 px-4 py-3 backdrop-blur-sm">
        <Button
          size="sm"
          onClick={() => startScan(!!scan?.done)}
          disabled={scan?.running || busy === "scan"}
        >
          {scan?.running ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ScanFace className="mr-1.5 h-4 w-4" />}
          {scan?.running ? "Scanning…" : scan?.done ? "Rescan" : "Scan unnamed faces"}
        </Button>
        {scan?.running && (
          <span className="text-xs text-muted-foreground">
            Checked {scan.scanned.toLocaleString()} faces · {scan.stored.toLocaleString()} suggestions
          </span>
        )}
        {!scan?.running && scan?.done && (
          <span className="text-xs text-muted-foreground">
            Last scan: {scan.scanned.toLocaleString()} faces, {scan.stored.toLocaleString()} suggestions
          </span>
        )}
        {scan?.error && <span className="text-xs text-destructive">{scan.error}</span>}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select value={sort} onValueChange={setSort}>
            <SelectTrigger className="h-8 w-44 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="size">Largest groups</SelectItem>
              <SelectItem value="suggestion">Most suggestions</SelectItem>
              <SelectItem value="best">Best match first</SelectItem>
            </SelectContent>
          </Select>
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
        <div className="h-1 w-full overflow-hidden bg-muted">
          <div className="h-full w-1/3 animate-pulse bg-primary" />
        </div>
      )}

      {loading ? (
        <div className="flex flex-1 items-center justify-center py-20"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      ) : errorMessage ? (
        <div className="p-4 text-sm text-destructive">{errorMessage}</div>
      ) : (
        <div className="flex flex-col gap-6 p-4">
          {!scan?.done && groups.length === 0 && loose.length === 0 && (
            <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
              Run a scan to find unnamed faces that look like your named people.
            </div>
          )}

          <section className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold">Unnamed groups</h2>
              <span className="text-xs text-muted-foreground">{groupsTotal}</span>
            </div>
            {groups.length === 0 ? (
              <p className="text-sm text-muted-foreground">No unnamed groups found.</p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {groups.map((g) => {
                  const pct = matchPct(g.bestDistance);
                  const previews = g.previewFaces?.length ? g.previewFaces : g.rep ? [g.rep] : [];
                  return (
                    <div key={g.clusterId} className="flex flex-col gap-2 rounded-xl border bg-card p-3">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          className="flex items-center gap-1.5 text-sm font-semibold hover:underline"
                          onClick={() => setDetailId(g.clusterId)}
                        >
                          <Users className="h-3.5 w-3.5" />
                          {g.size} face{g.size === 1 ? "" : "s"}
                        </button>
                        <div className="flex items-center gap-1">
                          {g.excluded > 0 && <Badge variant="outline" className="text-[10px]">Excluded {g.excluded}</Badge>}
                          {g.noSuggestion > 0 && <Badge variant="outline" className="text-[10px]">No match {g.noSuggestion}</Badge>}
                        </div>
                      </div>
                      <div className="flex gap-1 overflow-hidden">
                        {previews.slice(0, 6).map((f) => (
                          <button
                            key={f.faceId}
                            type="button"
                            onClick={() => setDetailId(g.clusterId)}
                            className="h-12 w-12 flex-none overflow-hidden rounded-md bg-muted"
                            title="Review group faces"
                          >
                            <FaceCrop faceId={f.faceId} alt="Face" />
                          </button>
                        ))}
                      </div>
                      {g.majorityPersonId ? (
                        <div className="flex flex-col gap-1 text-xs">
                          <div className="flex items-center gap-1.5">
                            <PersonAvatar id={g.majorityPersonId} name={g.majorityName} className="h-5 w-5" />
                            <span className="font-medium">{g.majorityName || "Unknown"}</span>
                            <span className="text-muted-foreground">
                              {g.majority}/{g.withSuggestion} faces{pct != null ? ` · ${pct}%` : ""}
                            </span>
                          </div>
                          {g.breakdown.length > 1 && (
                            <p className="truncate text-[11px] text-muted-foreground">
                              {g.breakdown.slice(0, 3).map((b) => `${b.name} (${b.n})`).join(" · ")}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-muted-foreground">No confident suggestion yet.</p>
                      )}
                      {renderGroupActions(g)}
                      <Button size="sm" variant="ghost" className="h-7 w-fit px-2 text-xs" onClick={() => setDetailId(g.clusterId)}>
                        Review individual faces
                      </Button>
                    </div>
                  );
                })}
              </div>
            )}
            {groups.length > 0 && groups.length < groupsTotal && (
              <Button
                variant="ghost" size="sm"
                disabled={loadingMore === "groups"}
                onClick={async () => {
                  setLoadingMore("groups");
                  try { await loadGroups(false); } catch (e) { toast.error(errMsg(e)); } finally { setLoadingMore(null); }
                }}
              >
                {loadingMore === "groups" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                Load more groups ({groupsTotal - groups.length} left)
              </Button>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <ScanFace className="h-4 w-4 text-muted-foreground" />
              <h2 className="text-sm font-semibold">Loose faces</h2>
              <span className="text-xs text-muted-foreground">{looseTotal}</span>
            </div>
            {loose.length === 0 ? (
              <p className="text-sm text-muted-foreground">No loose faces with suggestions.</p>
            ) : (
              <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))" }}>
                {loose.map(renderLooseFace)}
              </div>
            )}
            {loose.length > 0 && loose.length < looseTotal && (
              <Button
                variant="ghost" size="sm"
                disabled={loadingMore === "loose"}
                onClick={async () => {
                  setLoadingMore("loose");
                  try { await loadLoose(false); } catch (e) { toast.error(errMsg(e)); } finally { setLoadingMore(null); }
                }}
              >
                {loadingMore === "loose" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                Load more faces ({looseTotal - loose.length} left)
              </Button>
            )}
          </section>
        </div>
      )}

      {/* Group detail */}
      <Dialog open={!!detailId} onOpenChange={(open) => { if (!open) setDetailId(null); }}>
        <DialogContent className="max-h-[88vh] max-w-5xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Review unnamed group{detail ? ` · ${detail.total} faces` : ""}</DialogTitle>
            <DialogDescription>
              Assign or remove individual faces, or apply a group-level action. Excluded faces are skipped by group actions.
            </DialogDescription>
          </DialogHeader>
          {detailLoading || !detail ? (
            <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : (
            <div className="flex flex-col gap-3">
              {(() => {
                const g = groups.find((x) => x.clusterId === detail.cluster.id);
                return g ? renderGroupActions(g, true) : null;
              })()}
              <div className="grid gap-2" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(135px, 1fr))" }}>
                {detail.faces.map((f) => {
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
                      <div className="flex flex-wrap gap-1">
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
            </div>
          )}
        </DialogContent>
      </Dialog>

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
                  <p className="font-medium capitalize">{row.action.replace("-", " ")} <span className={row.ok ? "text-emerald-600" : "text-destructive"}>{row.ok ? "" : "failed"}</span></p>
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
