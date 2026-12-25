import { useEffect, useState } from "react";
import { useRouter } from "next/router";
import API from "@/lib/api";
import { IPersonListFilters, listPeople } from "@/handlers/api/people.handler";
import { IPerson } from "@/types/person";
import PeopleFilterContext from "@/contexts/PeopleFilterContext";
import { PeopleFilters } from "@/components/people/PeopleFilters";
import PageLayout from "@/components/layouts/PageLayout";
import Header from "@/components/shared/Header";
import Loader from "@/components/ui/loader";
import { Scissors, Undo2, ScanFace } from "lucide-react";

interface IFace {
  faceId: string;
  assetId: string;
}
interface IProps {
  immichUrl: string;
}

export default function ReviewFaces({ immichUrl }: IProps) {
  const router = useRouter();
  const [people, setPeople] = useState<IPerson[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [faces, setFaces] = useState<Record<string, IFace[]>>({});
  const [offsets, setOffsets] = useState<Record<string, number>>({});
  const [detached, setDetached] = useState<Record<string, boolean>>({});
  const [filters, setFilters] = useState<IPersonListFilters>({
    type: "named",
    ...router.query,
    page: 1,
    perPage: 12,
  });

  const loadFaces = async (pid: string, offset: number) => {
    const r = await API.get(`/api/people/${pid}/faces`, { offset, limit: 30 });
    const batch: IFace[] = r.faces || [];
    setFaces((prev) => ({
      ...prev,
      [pid]: offset === 0 ? batch : [...(prev[pid] || []), ...batch],
    }));
    setOffsets((prev) => ({ ...prev, [pid]: offset + batch.length }));
  };

  const fetchData = async () => {
    setLoading(true);
    setErrorMessage(null);
    try {
      const resp = await listPeople({ ...filters, perPage: filters.perPage || 12 });
      setPeople(resp.people);
      setFaces({});
      setOffsets({});
      resp.people.forEach((p: any) => loadFaces(p.id, 0));
    } catch (e: any) {
      setErrorMessage(e.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!router.isReady) return;
    fetchData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  const detach = async (face: IFace) => {
    try {
      await API.post("/api/faces/detach", { faceId: face.faceId });
      setDetached((prev) => ({ ...prev, [face.faceId]: true }));
    } catch (e: any) {
      alert("Failed to detach: " + (e?.message || e?.error || ""));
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
      alert("Failed to undo: " + (e?.message || e?.error || ""));
    }
  };

  const renderContent = () => {
    if (loading) return <Loader />;
    if (errorMessage)
      return <div className="p-4 text-sm text-destructive">{errorMessage}</div>;
    if (!people.length)
      return (
        <div className="flex flex-col items-center justify-center py-20 gap-3 text-muted-foreground">
          <ScanFace className="h-10 w-10 opacity-30" />
          <p className="text-sm">No people found</p>
        </div>
      );
    return (
      <div className="p-3">
        <p className="text-xs text-muted-foreground mb-3">
          Click a face to open the photo in Immich. The scissors button detaches a face into its own new person (non-destructive; undo re-attaches it).
        </p>
        {people.map((p: any) => (
          <div key={p.id} className="border-b py-3">
            <div className="flex items-baseline gap-2 mb-2">
              <b>{p.name || "unnamed"}</b>
              <span className="text-xs text-muted-foreground">
                {p.assetCount} faces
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
                      <Undo2 className="h-3 w-3 mr-1" /> undo
                    </button>
                  ) : (
                    <button
                      onClick={() => detach(f)}
                      title="Detach this face"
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
                    → more
                  </button>
                )}
            </div>
          </div>
        ))}
      </div>
    );
  };

  return (
    <PeopleFilterContext.Provider
      value={{
        ...filters,
        updateContext: (newConfig) =>
          setFilters((prev) => ({ ...prev, ...newConfig })),
      }}
    >
      <PageLayout className="!p-0 !mb-0 relative">
        <Header leftComponent="Review Faces" rightComponent={<PeopleFilters />} />
        {renderContent()}
      </PageLayout>
    </PeopleFilterContext.Provider>
  );
}

export async function getServerSideProps() {
  return {
    props: {
      immichUrl: process.env.EXTERNAL_IMMICH_URL || process.env.IMMICH_URL || "",
    },
  };
}
