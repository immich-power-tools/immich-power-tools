import { useTheme } from "next-themes";

// Vector tiles built from OpenStreetMap, the same source Immich's web app uses
// (served from Immich's infrastructure, no API key). Light/dark follows the
// Power Tools theme toggle.
const LIGHT_STYLE = "https://tiles.immich.cloud/v1/style/light.json";
const DARK_STYLE = "https://tiles.immich.cloud/v1/style/dark.json";

export function useMapStyle(): string {
  const { resolvedTheme } = useTheme();
  return resolvedTheme === "dark" ? DARK_STYLE : LIGHT_STYLE;
}
