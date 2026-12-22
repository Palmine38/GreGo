import { useEffect, useMemo, useState } from "react";
import { Layer, Marker, Source, useMap } from "react-map-gl/maplibre";
import LineIcon, { LINE_COLORS } from "./lines-icons.jsx";
import { useTheme } from "../hooks/useTheme.js";
import { isLightMode } from "../utils/lightMode.js";
import { getLegLineName, midpoint } from "../utils/legGeometry.js";
import {
  ROUND_LINE_LAYOUT,
  WALK_LINE_LAYOUT,
  WALK_LINE_PAINT,
  transitCasingPaint,
  transitLinePaint,
} from "../utils/mapLineStyles.js";

// Tracé d'un itinéraire, dessiné comme dans GreLines : halo de la couleur de la
// ligne, marche en tirets gris, pastilles aux seuls points où l'on agit (monter,
// descendre, départ, arrivée), badge de ligne au milieu de chaque tronçon, le
// tout se dessinant du départ vers l'arrivée.

const DRAW_DURATION_MS = 1400;
const BADGE_MIN_ZOOM = 11.5;
const LABELS_LAYER_ID = "Road labels";
const WALK_COLOR = "#94a3b8";
const TRANSIT_CASING_PAINT = transitCasingPaint(["get", "color"]);
const TRANSIT_LINE_PAINT = transitLinePaint(["get", "color"]);

const segmentLength = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

const lineLength = (coords) =>
  coords.reduce(
    (sum, point, i) => (i ? sum + segmentLength(coords[i - 1], point) : 0),
    0,
  );

function trimLine(coords, targetLength) {
  const trimmed = [coords[0]];
  let consumed = 0;
  for (let i = 1; i < coords.length; i += 1) {
    const length = segmentLength(coords[i - 1], coords[i]);
    if (consumed + length > targetLength) {
      const ratio = (targetLength - consumed) / length;
      const [fromLon, fromLat] = coords[i - 1];
      const [toLon, toLat] = coords[i];
      trimmed.push([
        fromLon + (toLon - fromLon) * ratio,
        fromLat + (toLat - fromLat) * ratio,
      ]);
      break;
    }
    trimmed.push(coords[i]);
    consumed += length;
  }
  return trimmed;
}

/** Ne garde que la fraction `progress` de l'itinéraire, tronçons bout à bout. */
function trimSegments(segments, progress) {
  if (progress >= 1) return segments;
  const lengths = segments.map((segment) => lineLength(segment.coords));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) * progress;

  return segments.flatMap((segment, i) => {
    if (remaining <= 0) return [];
    const available = remaining;
    remaining -= lengths[i];
    if (available >= lengths[i]) return [segment];
    return [{ ...segment, coords: trimLine(segment.coords, available) }];
  });
}

/** Pastilles, sans doublon : une extrémité l'emporte sur une correspondance. */
function buildPoints(segments) {
  const points = new Map();
  const add = (coordinates, kind, color) =>
    points.set(coordinates.map((value) => value.toFixed(5)).join(), {
      type: "Feature",
      geometry: { type: "Point", coordinates },
      properties: { kind, color },
    });

  segments
    .filter((segment) => !segment.isWalk)
    .forEach(({ coords, color }) => {
      add(coords[0], "transfer", color);
      add(coords[coords.length - 1], "transfer", color);
    });
  if (segments.length) {
    const lastCoords = segments[segments.length - 1].coords;
    add(segments[0].coords[0], "endpoint", "");
    add(lastCoords[lastCoords.length - 1], "endpoint", "");
  }
  return { type: "FeatureCollection", features: [...points.values()] };
}

/**
 * À placer dans une carte react-map-gl.
 *
 * - id : préfixe unique des couches sur la carte
 * - legs : tronçons OTP de l'itinéraire
 * - getGeometry : fn(leg) → [[lon, lat], …]
 * - lineColors : couleurs de repli par ligne
 * - zoom : zoom courant, les badges disparaissent quand la carte est trop loin
 */
export function JourneyTrace({ id, legs, getGeometry, lineColors, zoom }) {
  const { current: map } = useMap();
  const theme = useTheme();
  const [progress, setProgress] = useState(0);

  // Mémoïsé : l'animation provoque un rendu par image.
  const segments = useMemo(() => legs.flatMap((leg, index) => {
    const coords = getGeometry(leg);
    if (coords.length < 2) return [];
    const isWalk = leg.mode === "WALK";
    const lineName = isWalk ? "" : getLegLineName(leg);
    const color = isWalk
      ? WALK_COLOR
      : LINE_COLORS[lineName] || lineColors?.[lineName] || WALK_COLOR;
    return [{ index, coords, isWalk, lineName, color }];
  }), [legs, getGeometry, lineColors]);

  // Le dessin ne repart que pour un autre itinéraire : ni un nouveau rendu du
  // parent, ni l'arrivée du tracé exact d'une ligne ne doivent le relancer.
  const journeyKey = legs
    .map((leg) => `${leg.startTime}|${getLegLineName(leg)}|${leg.to?.name}`)
    .join(";");
  const transitLayerId = `${id}-transit`;

  useEffect(() => {
    const instant =
      isLightMode() ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let start = null;
    let frame = 0;

    const tick = (now) => {
      // À l'ouverture, le style de la carte charge encore : on attend que la
      // couche existe, sinon l'animation se jouerait sans être vue.
      if (start === null && map?.getMap().getLayer(transitLayerId)) start = now;
      const linear =
        start === null ? 0 : Math.min(1, (now - start) / DRAW_DURATION_MS);
      setProgress(instant ? 1 : 1 - (1 - linear) ** 3);
      if (!instant && linear < 1) frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [journeyKey, map, transitLayerId]);

  const lines = {
    type: "FeatureCollection",
    features: trimSegments(segments, progress).map((segment) => ({
      type: "Feature",
      geometry: { type: "LineString", coordinates: segment.coords },
      properties: { isWalk: segment.isWalk, color: segment.color },
    })),
  };
  const points = useMemo(() => buildPoints(segments), [segments]);

  const isDark = theme !== "light";
  const pointFill = !isDark ? "#ffffff" : theme === "gray" ? "#252526" : "#0f172a";
  const endpointFill = isDark ? "#e2e8f0" : "#ffffff";
  const endpointStroke = isDark ? "#e2e8f0" : "#0f172a";

  return (
    <>
      <Source id={`${id}-lines`} type="geojson" data={lines}>
        <Layer
          id={`${id}-walk`}
          type="line"
          beforeId={LABELS_LAYER_ID}
          filter={["==", ["get", "isWalk"], true]}
          layout={WALK_LINE_LAYOUT}
          paint={WALK_LINE_PAINT}
        />
        <Layer
          id={`${id}-transit-casing`}
          type="line"
          beforeId={LABELS_LAYER_ID}
          filter={["==", ["get", "isWalk"], false]}
          layout={ROUND_LINE_LAYOUT}
          paint={TRANSIT_CASING_PAINT}
        />
        <Layer
          id={transitLayerId}
          type="line"
          beforeId={LABELS_LAYER_ID}
          filter={["==", ["get", "isWalk"], false]}
          layout={ROUND_LINE_LAYOUT}
          paint={TRANSIT_LINE_PAINT}
        />
      </Source>

      <Source id={`${id}-points`} type="geojson" data={points}>
        <Layer
          id={`${id}-transfers`}
          type="circle"
          filter={["==", ["get", "kind"], "transfer"]}
          paint={{
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 4, 14, 6, 17, 8],
            "circle-color": pointFill,
            "circle-stroke-color": ["get", "color"],
            "circle-stroke-width": 3,
            "circle-opacity": progress,
            "circle-stroke-opacity": progress,
          }}
        />
        <Layer
          id={`${id}-endpoints`}
          type="circle"
          filter={["==", ["get", "kind"], "endpoint"]}
          paint={{
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 5, 14, 7.5, 17, 9.5],
            "circle-color": endpointFill,
            "circle-stroke-color": endpointStroke,
            "circle-stroke-width": 3.5,
            "circle-opacity": progress,
            "circle-stroke-opacity": progress,
          }}
        />
      </Source>

      {zoom >= BADGE_MIN_ZOOM &&
        segments
          .filter((segment) => segment.lineName)
          .map((segment) => {
            const [lon, lat] = midpoint(segment.coords);
            return (
              <Marker
                key={`${id}-badge-${segment.index}`}
                longitude={lon}
                latitude={lat}
                anchor="center"
              >
                <div
                  style={{
                    filter: "drop-shadow(0 2px 6px rgba(0,0,0,0.45))",
                    opacity: progress,
                    pointerEvents: "none",
                  }}
                >
                  <LineIcon lineKey={segment.lineName} size="w-6 h-6" />
                </div>
              </Marker>
            );
          })}
    </>
  );
}
