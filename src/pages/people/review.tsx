import { useEffect, useState } from "react";
import API from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Scissors, Undo2 } from "lucide-react";

interface IFace {
  faceId: string;
  assetId: string;
}
interface IPerson {
  id: string;
  name: string;
  assetCount: number;
}

interface IProps {
  immichUrl: string;
}

export default function ReviewFaces({ immichUrl }: IProps) {
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<IPerson[]>([]);
  const [faces, setFaces] = useState<Record<string, IFace[]>>({});
  const [offsets, setOffsets] = useState<Record<string, number>>({});
  const [detached, setDetached] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(false);

  const loadFaces = async (pid: string, offset: number) => {
    const r = await API.get(`/api/people/${pid}/faces`, { offset, limit: 30 });
    const batch: IFace[] = r.faces || [];
    setFaces((prev) => ({
      ...prev,
      [pid]: offset === 0 ? batch : [...(prev[pid] || []), ...batch],
    }));
    setOffsets((prev) => ({ ...prev, [pid]: offset + batch.length }));
  };

  const loadPeople = async (q: string) => {
    setLoading(true);
    try {
      const r = await API.get("/api/people/list", {
        query: q,
        perPage: 60,
        visibility: "all",
        type: "all",
      });
      const list: IPerson[] = r.people || [];
      setPeople(list);
      setFaces({});
      setOffsets({});
      list.forEach((p) => loadFaces(p.id, 0));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const t = setTimeout(() => loadPeople(query), 350);
    return () => clearTimeout(t);
  }, [query]);

  const detach = async (face: IFace) => {
    try {
      await API.post("/api/faces/detach", { faceId: face.faceId });
      setDetached((prev) => ({ ...prev, [face.faceId]: true }));
    } catch (e: any) {
      alert("Не удалось отцепить: " + (e?.message || e?.error || ""));
    }
  };

  const undo = async (face: IFace, pid: string) => {
    try {
      await API.post("/api/faces/attach", {
        faceId: face.faceId,
        personGroupId: pid,
      });
      setDetached((prev) => {
        const next = { ...prev };
        delete next[face.faceId];
        return next;
      });
    } catch (e: any) {
      alert("Не удалось вернуть: " + (e?.message || e?.error || ""));
    }
  };

  return (
    <div className="p-4">
      <div className="sticky top-0 bg-background z-10 pb-3 border-b">
        <h1 className="text-lg font-semibold mb-2">Review Faces — проверка лиц</h1>
        <Input
          placeholder="Имя человека… (пусто = все названные)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="max-w-sm"
        />
        <p className="text-xs text-muted-foreground mt-1">
          Клик по лицу открывает фото в Immich. ✂ отцепляет лицо в отдельного
          человека (не удаляет).
        </p>
      </div>

      {loading && (
        <p className="text-sm text-muted-foreground py-3">Загрузка…</p>
      )}

      {people.map((p) => (
        <div key={p.id} className="border-b py-3">
          <div className="flex items-baseline gap-2 mb-2">
            <b>{p.name || "без имени"}</b>
            <span className="text-xs text-muted-foreground">
              {p.assetCount} лиц
            </span>
          </div>
          <div className="flex gap-2 overflow-x-auto pb-2">
            {(faces[p.id] || []).map((f) => (
              <div
                key={f.faceId}
                className={
                  "relative flex-none" +
                  (detached[f.faceId] ? " opacity-40" : "")
                }
              >
                <a
                  href={`${immichUrl}/photos/${f.assetId}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <img
                    src={`/api/faces/${f.faceId}/crop`}
                    loading="lazy"
                    className="w-24 h-24 object-cover rounded-lg bg-muted"
                    alt=""
                  />
                </a>
                {detached[f.faceId] ? (
                  <button
                    onClick={() => undo(f, p.id)}
                    className="absolute inset-0 flex items-center justify-center bg-black/60 text-white text-xs rounded-lg"
                  >
                    <Undo2 className="h-3 w-3 mr-1" /> вернуть
                  </button>
                ) : (
                  <button
                    onClick={() => detach(f)}
                    title="отцепить это лицо"
                    className="absolute top-1 right-1 w-6 h-6 rounded-full bg-red-600/90 text-white flex items-center justify-center hover:bg-red-600"
                  >
                    <Scissors className="h-3 w-3" />
                  </button>
                )}
              </div>
            ))}
            {(faces[p.id]?.length || 0) > 0 &&
              (faces[p.id]?.length || 0) % 30 === 0 && (
                <button
                  onClick={() => loadFaces(p.id, offsets[p.id] || 0)}
                  className="flex-none text-xs text-primary px-2"
                >
                  → ещё
                </button>
              )}
          </div>
        </div>
      ))}

      {!loading && !people.length && (
        <p className="text-sm text-muted-foreground py-3">Никого не найдено</p>
      )}
    </div>
  );
}

export async function getServerSideProps() {
  return {
    props: {
      immichUrl:
        process.env.EXTERNAL_IMMICH_URL || process.env.IMMICH_URL || "",
    },
  };
}
