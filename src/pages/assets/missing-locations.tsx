import type { GetServerSideProps } from "next";

// Legacy Missing Locations entry point — now merged into the unified
// Locations workspace (GPS Manager). Keep the URL working for bookmarks.
export default function MissingLocationsRedirect() {
  return null;
}

export const getServerSideProps: GetServerSideProps = async ({ query }) => {
  const params = new URLSearchParams();
  params.set("gpsStatus", "notSet");
  if (typeof query.albumId === "string" && query.albumId) params.set("albumId", query.albumId);
  if (typeof query.startDate === "string" && query.startDate) {
    params.set("dateFrom", query.startDate);
    params.set("dateTo", query.startDate);
  }
  return {
    redirect: {
      destination: `/assets/location-manager?${params.toString()}`,
      permanent: false,
    },
  };
};
