"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import maplibregl from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { IPlace } from "@/types/common";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useMapStyle } from "@/hooks/useMapStyle";
import { useMapContainerResize } from "@/hooks/useMapContainerResize";

interface MapComponentProps {
  location: IPlace;
  onLocationChange: (place: IPlace) => void;
}


export default function Map({ location, onLocationChange }: MapComponentProps) {
  const styleUrl = useMapStyle();
  const containerRef = useRef<HTMLDivElement>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [locationName, setLocationName] = useState(location.name || "");

  // The map and its click handler outlive renders, so they read the latest
  // pin position, typed name and callback through refs instead of closures.
  const positionRef = useRef<[number, number]>([location.longitude, location.latitude]);
  const locationNameRef = useRef(locationName);
  locationNameRef.current = locationName;
  const onLocationChangeRef = useRef(onLocationChange);
  onLocationChangeRef.current = onLocationChange;

  useEffect(() => {
    if (!containerRef.current) return;
    const instance = new maplibregl.Map({
      container: containerRef.current,
      style: styleUrl,
      // Recreated on style change (e.g. theme toggle): keep the placed pin.
      center: positionRef.current,
      zoom: 14,
      attributionControl: false,
    });
    instance.addControl(new maplibregl.AttributionControl({
      customAttribution: "Basemap © Protomaps, © OpenStreetMap contributors",
    }));
    instance.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-left");
    instance.on("load", () => setMap(instance));
    return () => {
      instance.remove();
      setMap(null);
      markerRef.current = null;
    };
  }, [styleUrl]);

  useMapContainerResize(map);

  useEffect(() => {
    if (!map) return;
    markerRef.current = new maplibregl.Marker()
      .setLngLat(positionRef.current)
      .addTo(map);
    // "click" fires for mouse and touch taps, and not at the start of a pan.
    const handler = (e: maplibregl.MapMouseEvent) => {
      const { lat, lng } = e.lngLat;
      positionRef.current = [lng, lat];
      markerRef.current?.setLngLat([lng, lat]);
      onLocationChangeRef.current({ latitude: lat, longitude: lng, name: locationNameRef.current });
    };
    map.on("click", handler);
    return () => {
      map.off("click", handler);
      markerRef.current?.remove();
    };
  }, [map]);

  const handleNameChange = (name: string) => {
    setLocationName(name);
    onLocationChange({
      latitude: location.latitude,
      longitude: location.longitude,
      name,
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Label>Location Name</Label>
        <Input
          placeholder="Enter location name"
          value={locationName}
          onChange={(e) => handleNameChange(e.target.value)}
        />
      </div>
      {/* w-full instead of a fixed 500px, which overflowed the dialog on phones */}
      <div ref={containerRef} className="w-full h-[400px] max-h-[55vh]" />
    </div>
  );
}
