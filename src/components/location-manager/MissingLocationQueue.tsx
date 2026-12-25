import { formatDate, parseDate } from "@/helpers/date.helper";
import { IMissingLocationDatesResponse } from "@/handlers/api/asset.handler";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Calendar, Check, GalleryVerticalEnd, Loader2, MapPinX, SortAsc, SortDesc } from "lucide-react";
import { cn } from "@/lib/utils";

export type QueueGroupBy = "date" | "album";
export type QueueSortBy = "date" | "asset_count" | "name";

interface IProps {
  variant: "sidebar" | "bar";
  rows: IMissingLocationDatesResponse[];
  total: number | null;
  loading: boolean;
  groupBy: QueueGroupBy;
  sortBy: QueueSortBy;
  sortOrder: "asc" | "desc";
  active: { gpsStatus?: string; albumId?: string; dateFrom?: string; dateTo?: string };
  onGroupByChange: (value: QueueGroupBy) => void;
  onSortByChange: (value: QueueSortBy) => void;
  onSortOrderChange: (value: "asc" | "desc") => void;
  onSelectAll: () => void;
  onSelectBucket: (row: IMissingLocationDatesResponse) => void;
}

const bucketLabel = (row: IMissingLocationDatesResponse, groupBy: QueueGroupBy) => {
  if (groupBy === "album") return row.label || "Untitled album";
  try {
    return formatDate(parseDate(row.value, "yyyy-MM-dd").toISOString(), "do MMM yyyy");
  } catch {
    return row.label || row.value;
  }
};

export default function MissingLocationQueue({
  variant, rows, total, loading, groupBy, sortBy, sortOrder, active,
  onGroupByChange, onSortByChange, onSortOrderChange, onSelectAll, onSelectBucket,
}: IProps) {
  const allActive = active.gpsStatus === "notSet" && !active.albumId && !active.dateFrom && !active.dateTo;
  const isActive = (row: IMissingLocationDatesResponse) => {
    if (active.gpsStatus !== "notSet") return false;
    if (groupBy === "album") return active.albumId === row.value;
    return active.dateFrom === row.value && active.dateTo === row.value;
  };
  const activeRow = rows.find(isActive) ?? null;
  const sortOptions: { value: QueueSortBy; label: string }[] =
    groupBy === "date"
      ? [{ value: "date", label: "Sort: Date" }, { value: "asset_count", label: "Sort: Count" }]
      : [{ value: "asset_count", label: "Sort: Count" }, { value: "name", label: "Sort: Name" }];

  if (variant === "bar") {
    return (
      <div className="lg:hidden shrink-0 flex flex-wrap items-center gap-2 border-b bg-background px-3 py-2">
        <span className="flex items-center gap-1.5 text-xs font-semibold">
          <MapPinX className="h-3.5 w-3.5" /> Missing queue
          {total != null && <span className="font-normal text-muted-foreground">({total.toLocaleString()})</span>}
        </span>
        <Select value={groupBy} onValueChange={(v) => onGroupByChange(v as QueueGroupBy)}>
          <SelectTrigger className="h-8 w-24 text-xs"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="date">By date</SelectItem>
            <SelectItem value="album">By album</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={allActive ? "__all__" : activeRow?.value ?? ""}
          onValueChange={(v) => {
            if (v === "__all__") onSelectAll();
            else {
              const row = rows.find((r) => r.value === v);
              if (row) onSelectBucket(row);
            }
          }}
        >
          <SelectTrigger className="h-8 min-w-[9rem] max-w-[14rem] text-xs">
            <SelectValue placeholder="Custom filter" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">All missing{total != null ? ` (${total.toLocaleString()})` : ""}</SelectItem>
            {rows.map((row) => (
              <SelectItem key={row.value} value={row.value}>
                {bucketLabel(row, groupBy)} ({row.asset_count})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          variant="outline" size="sm" className="h-8 w-8 shrink-0 p-0"
          title={sortOrder === "asc" ? "Ascending" : "Descending"}
          onClick={() => onSortOrderChange(sortOrder === "asc" ? "desc" : "asc")}
        >
          {sortOrder === "asc" ? <SortAsc className="h-4 w-4" /> : <SortDesc className="h-4 w-4" />}
        </Button>
      </div>
    );
  }

  return (
    <aside className="hidden lg:flex w-56 shrink-0 flex-col border-r bg-background">
      <div className="flex flex-col gap-2 border-b p-3">
        <div className="flex items-center gap-1.5">
          <MapPinX className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-semibold">Missing queue</span>
          {total != null && (
            <span className="ml-auto text-xs tabular-nums text-muted-foreground">{total.toLocaleString()}</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <Select value={groupBy} onValueChange={(v) => onGroupByChange(v as QueueGroupBy)}>
            <SelectTrigger className="h-8 w-[5.5rem] text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="date">By date</SelectItem>
              <SelectItem value="album">By album</SelectItem>
            </SelectContent>
          </Select>
          <Select value={sortBy} onValueChange={(v) => onSortByChange(v as QueueSortBy)}>
            <SelectTrigger className="h-8 flex-1 text-xs"><SelectValue /></SelectTrigger>
            <SelectContent>
              {sortOptions.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button
            variant="outline" size="sm" className="h-8 w-8 shrink-0 p-0"
            title={sortOrder === "asc" ? "Ascending" : "Descending"}
            onClick={() => onSortOrderChange(sortOrder === "asc" ? "desc" : "asc")}
          >
            {sortOrder === "asc" ? <SortAsc className="h-4 w-4" /> : <SortDesc className="h-4 w-4" />}
          </Button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-2">
        <button
          type="button"
          onClick={onSelectAll}
          className={cn(
            "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted",
            allActive && "bg-muted font-medium"
          )}
        >
          <span className="flex items-center gap-1.5">
            {allActive && <Check className="h-3.5 w-3.5" />}
            All missing
          </span>
          {total != null && <span className="text-[11px] text-muted-foreground tabular-nums">{total.toLocaleString()}</span>}
        </button>
        <div className="my-1 border-t" />
        {loading && !rows.length ? (
          <div className="flex justify-center py-6"><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>
        ) : rows.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-muted-foreground">No missing-location photos.</p>
        ) : (
          rows.map((row) => {
            const active = isActive(row);
            return (
              <button
                key={row.value}
                type="button"
                onClick={() => onSelectBucket(row)}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-muted",
                  active && "bg-muted font-medium"
                )}
                title={bucketLabel(row, groupBy)}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {active ? <Check className="h-3.5 w-3.5 shrink-0" />
                    : groupBy === "album" ? <GalleryVerticalEnd className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    : <Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                  <span className="truncate">{bucketLabel(row, groupBy)}</span>
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground tabular-nums">{row.asset_count}</span>
              </button>
            );
          })
        )}
      </div>
    </aside>
  );
}
