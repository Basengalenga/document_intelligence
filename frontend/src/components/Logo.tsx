import { useEffect, useId, useState } from "react";

// UPY (Universidad Politécnica de Yucatán) emblem, traced from the official
// logo, drawn in the app's accent (UPY purple). Coordinates: center (50, 50),
// outer radius ~38.
const BODY =
  "M 48.1 12.1 C 46.2 12.3, 45.8 12.3, 44.4 12.5 C 37.1 13.6, 30.1 16.9, 24.5 22 C 19 27, 15 33.6, 13.3 40.6 C 12.5 43.9, 12.1 46.7, 12.1 50 C 12.1 51.5, 12.2 53.3, 12.3 54.2 C 12.4 54.5, 12.4 54.8, 12.4 54.9 C 12.4 55.1, 12.5 55.5, 12.6 55.8 C 14.9 70.5, 25.5 82.4, 39.8 86.4 C 41.8 87, 44.6 87.5, 46.6 87.6 C 46.9 87.7, 47.4 87.7, 47.7 87.7 C 48.7 87.8, 51.7 87.8, 52.6 87.7 C 53.1 87.7, 53.6 87.6, 53.8 87.6 C 55 87.5, 57.5 87.1, 59.3 86.6 C 61.5 86.1, 64.7 85, 66.8 83.9 C 76.1 79.2, 83.2 71, 86.2 61.2 C 86.8 59.4, 87.5 56.4, 87.6 54.9 C 87.6 54.7, 87.7 54.4, 87.7 54.2 C 87.7 53.9, 87.8 53.2, 87.8 52.5 C 88.1 47.2, 87.6 42.6, 85.9 37.8 C 84.9 34.7, 83.1 31.1, 81.3 28.5 C 75.8 20.8, 68.2 15.5, 59.3 13.3 C 57.7 12.9, 56.4 12.6, 54.7 12.4 C 53.9 12.3, 53.5 12.2, 52.1 12.1 C 51.6 12.1, 48.6 12.1, 48.1 12.1 M 47.7 17.8 C 41.3 18.3, 35.5 20.6, 30.7 24.6 C 29.6 25.5, 29.6 25.5, 30.5 26.2 C 32.1 27.6, 33.7 28.7, 35.6 29.8 C 42.6 33.6, 51.5 34.3, 59.2 31.8 C 63 30.6, 66 28.9, 69 26.4 C 70 25.5, 70 25.5, 69 24.6 C 63.3 19.7, 55.4 17.2, 47.7 17.8 M 25.2 29.8 C 25.2 29.8, 25 30.1, 24.7 30.3 C 22.6 32.8, 21.1 35.4, 19.8 38.6 C 19.2 40.1, 18.3 43.3, 18.1 44.5 C 18.1 45.1, 18.2 45.2, 19.7 45.7 C 20.3 46, 21.5 46.4, 22.5 46.8 C 25 47.7, 25.6 48, 26.9 48.4 C 28.3 49, 29.2 49.3, 30.5 49.8 C 33.5 50.9, 33.3 51, 33.3 48.7 C 33.3 46, 32.8 43.6, 31.8 40.5 C 30.3 36.2, 28.4 32.6, 26.1 30.2 C 25.7 29.8, 25.5 29.7, 25.2 29.8 M 74.4 30.3 C 74 30.4, 71.8 33.4, 70.9 35.1 C 69.7 37.1, 69.6 37.4, 70 37.6 C 70.1 37.6, 70.8 37.9, 71.5 38.2 C 72.2 38.4, 73.1 38.8, 73.5 38.9 C 73.9 39.1, 74.5 39.3, 75 39.5 C 75.4 39.6, 76 39.8, 76.2 39.9 C 76.5 40, 77.1 40.2, 77.6 40.4 C 78.1 40.6, 79 41, 79.6 41.2 C 81.2 41.8, 81.2 41.8, 80.7 40.3 C 79.6 37, 77.6 33.5, 75.3 30.8 C 74.8 30.2, 74.7 30.2, 74.4 30.3 M 63.7 35.7 C 62 36.4, 61.1 36.7, 59.4 37.2 C 57.1 37.9, 55.4 38.2, 52.9 38.4 C 51.5 38.6, 48.7 38.6, 47.6 38.5 C 47.3 38.5, 46.8 38.4, 46.5 38.4 C 43.5 38.2, 40.3 37.4, 37.1 36.2 C 35.8 35.7, 35.7 35.7, 36.1 36.8 C 37.4 40.1, 38.1 43.4, 38.4 46.8 C 38.5 48, 38.5 51.5, 38.4 52.6 C 38 56.5, 37.2 59.7, 35.9 63.1 C 35.3 64.6, 35.3 64.6, 36.8 64 C 38.1 63.5, 40 62.8, 41.3 62.5 C 44.5 61.7, 46.8 61.4, 50.2 61.4 C 52.8 61.4, 53.9 61.4, 56.3 61.9 C 58.3 62.2, 61.5 63.1, 63.4 63.8 C 64.2 64.2, 64.3 64, 63.9 62.9 C 63 60.7, 62.2 57.4, 61.9 55.5 C 61.9 55.2, 61.8 54.7, 61.8 54.5 C 61.5 52.9, 61.4 48.9, 61.6 47.2 C 62 43.5, 62.9 40, 64.2 36.8 C 64.5 35.8, 64.6 35.6, 64.4 35.6 C 64.3 35.5, 64.2 35.5, 63.7 35.7 M 67.9 42.7 C 67.7 42.8, 67.6 43.1, 67.4 44 C 67.1 45.3, 67.1 45.3, 68.3 45.8 C 69.2 46.1, 72.6 47.4, 73.3 47.6 C 73.6 47.7, 74.3 48, 75 48.2 C 75.6 48.5, 76.3 48.7, 76.5 48.8 C 76.8 48.9, 77.3 49.1, 77.7 49.3 C 78.1 49.4, 78.9 49.7, 79.4 49.9 C 80.7 50.4, 81.9 50.8, 82 50.8 C 82.3 50.8, 82.4 50.7, 82.4 49.5 C 82.4 47.9, 82.4 47.9, 80.8 47.3 C 80.1 47.1, 77.9 46.3, 76.9 45.9 C 76.7 45.8, 75.8 45.5, 75 45.2 C 74.2 44.9, 73.1 44.5, 72.6 44.3 C 68.6 42.8, 68.1 42.6, 67.9 42.7 M 17.8 51 C 17.7 51.2, 17.7 51.2, 17.8 52.4 C 18.4 58.3, 20.4 63.5, 24 68.1 C 25.3 69.8, 25.4 69.9, 26 69.3 C 28.9 65.9, 31 61.9, 32.2 57.4 C 32.6 56.2, 32.8 56.3, 30.2 55.4 C 27.3 54.3, 26.9 54.1, 26.1 53.9 C 25.7 53.7, 24.6 53.3, 23.7 52.9 C 22.7 52.6, 21.6 52.2, 21.3 52 C 20.9 51.9, 20.3 51.7, 19.8 51.5 C 18 50.8, 18 50.8, 17.8 51 M 67 51.1 C 66.8 51.2, 66.8 51.4, 66.9 52.4 C 67 54.2, 66.9 54.1, 68.8 54.7 C 69.3 54.9, 72.6 56.1, 73.6 56.5 C 73.9 56.6, 74.5 56.8, 74.9 57 C 75.8 57.3, 77.5 57.9, 79.2 58.6 C 81.1 59.3, 81 59.3, 81.4 57.8 C 81.7 56.5, 81.7 56.5, 80.5 56 C 80.1 55.9, 79 55.5, 78 55.1 C 77 54.7, 75.6 54.2, 74.8 53.9 C 74.1 53.6, 72.8 53.2, 72.1 52.9 C 69.3 51.8, 67.3 51.1, 67.1 51.1 C 67.1 51.1, 67 51.1, 67 51.1 M 68.8 60.6 C 68.7 60.8, 68.7 60.9, 69.3 62.3 C 70.4 64.8, 71.9 67.3, 73.8 69.6 C 74.5 70.4, 74.6 70.4, 75.4 69.4 C 76.3 68.4, 77.2 67.1, 78 65.8 C 78.9 64.3, 78.9 64.2, 77.9 63.8 C 77.6 63.7, 77.1 63.5, 76.7 63.3 C 76.3 63.2, 75.7 63, 75.4 62.9 C 74.5 62.6, 73.2 62.1, 71 61.2 C 69.2 60.5, 69 60.5, 68.8 60.6 M 47.6 66.7 C 46 66.8, 44.5 67.1, 43 67.5 C 41 68, 40.9 68, 41.5 69 C 42.8 71.2, 43.3 73, 43.3 75.5 C 43.3 77.2, 43.1 78.5, 42.5 80.1 C 42.2 81, 42.3 81.1, 43.3 81.4 C 47.3 82.4, 51.2 82.5, 55.5 81.7 C 57.3 81.4, 57.5 81.3, 57.2 80.6 C 56 77, 56.3 72.8, 58.1 68.9 C 58.6 67.8, 58.6 67.8, 57.4 67.5 C 54.2 66.7, 50.7 66.4, 47.6 66.7 M 63.5 70.1 C 63.4 70.2, 63 70.9, 62.7 71.7 C 61.6 74.1, 61.5 76.8, 62.3 78.8 C 62.6 79.5, 62.7 79.5, 63.9 78.9 C 65.8 77.9, 68 76.5, 69.5 75.2 C 70.4 74.4, 70.4 74.4, 69.4 73.6 C 68 72.3, 65.9 70.9, 64.5 70.2 C 64 69.9, 63.8 69.9, 63.5 70.1 M 35.4 70.5 C 34.1 71.1, 30.4 73.8, 30.3 74.2 C 30.1 74.5, 30.2 74.6, 30.8 75.1 C 32.1 76.3, 34.7 78, 36.3 78.8 C 37.1 79.2, 37.2 79.1, 37.6 78 C 38.4 75.5, 38 73, 36.5 71 C 36 70.4, 35.8 70.3, 35.4 70.5";
const DOT = "M 48.7 22.2 C 47.1 22.5, 45.9 23.9, 45.9 25.5 C 45.9 28.5, 49.4 29.9, 51.5 27.8 C 53.8 25.6, 51.8 21.8, 48.7 22.2";
const D = `${BODY} ${DOT}`;

// For the welcome animation the traced shape is split into its parts by
// clipping it with these regions (polygons drawn over the purple gaps, so the
// cuts fall where the parts meet). Everything inside the ring that isn't a bar
// or a leg is the central frame (the square, its arcs and the eye's lower lid).
const INNER_R = 32.1; // inside the ring
const RING_R = 31.8; // the ring (a little overlap hides the seam)
const PARTS = {
  leftBar: "12,40 31.5,46 31.5,58.5 12,53",
  rightBar1: "67.6,37.5 87,40.5 87,50.8 67.6,44.3",
  rightBar2: "67.6,44.3 87,50.8 87,59.5 67.6,52.7",
  rightBar3: "67.6,52.7 87,59.5 87,67.4 67.6,60.5",
  leftLeg: "37.2,69.5 43.3,67.4 43.3,86 37.2,86",
  rightLeg: "56.7,67.4 63.2,69.6 63.2,86 56.7,86",
} as const;
type Part = keyof typeof PARTS;
// Order and direction in which each part arrives (see .logo-reveal in styles.css).
const ORDER: Part[] = ["leftBar", "rightBar1", "rightBar2", "rightBar3", "leftLeg", "rightLeg"];

const poly = (pts: string) => `M ${pts.split(" ").join(" L ")} Z`;
const circle = (r: number) => `M ${50 - r} 50 a ${r} ${r} 0 1 0 ${2 * r} 0 a ${r} ${r} 0 1 0 ${-2 * r} 0 Z`;
const FRAME_CLIP = `M 0 0 H 100 V 100 H 0 Z ${ORDER.map((k) => poly(PARTS[k])).join(" ")}`;

interface Props {
  size?: number;
  /** "reveal": the parts assemble one by one (welcome screen).
   *  "think": slow turn with a breathing glow (while the agent works). */
  motion?: "none" | "reveal" | "think";
  className?: string;
  title?: string;
}

export function Logo({ size = 24, motion = "none", className = "", title }: Props) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  // Once assembled, draw the logo as one shape again: the clipped parts leave
  // hairline seams where they meet.
  const [assembled, setAssembled] = useState(motion !== "reveal");
  useEffect(() => {
    if (motion !== "reveal") return;
    const t = setTimeout(() => setAssembled(true), 2000);
    return () => clearTimeout(t);
  }, [motion]);
  const id = (name: string) => `logo-${uid}-${name}`;
  return (
    <svg
      className={`logo logo-${motion} ${className}`}
      width={size}
      height={size}
      viewBox="11.5 11.5 77 77"
      role={title ? "img" : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
    >
      {assembled ? (
        <path d={D} fillRule="evenodd" />
      ) : (
        <>
          <defs>
            <clipPath id={id("inner")}>
              <path d={circle(INNER_R)} />
            </clipPath>
            <clipPath id={id("ring")}>
              <path d={`M 0 0 H 100 V 100 H 0 Z ${circle(RING_R)}`} clipRule="evenodd" />
            </clipPath>
            <clipPath id={id("frame")}>
              <path d={FRAME_CLIP} clipRule="evenodd" />
            </clipPath>
            {ORDER.map((k) => (
              <clipPath id={id(k)} key={k}>
                <path d={poly(PARTS[k])} />
              </clipPath>
            ))}
            {/* The ring is uncovered by a stroke that sweeps clockwise from the top. */}
            <mask id={id("sweep")} maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">
              <circle className="sweep" cx="50" cy="50" r="35" pathLength={1} transform="rotate(-90 50 50)" />
            </mask>
          </defs>

          <g className="part ring" mask={`url(#${id("sweep")})`}>
            <path d={BODY} fillRule="evenodd" clipPath={`url(#${id("ring")})`} />
          </g>
          <g className="part frame">
            <g clipPath={`url(#${id("inner")})`}>
              <path d={BODY} fillRule="evenodd" clipPath={`url(#${id("frame")})`} />
            </g>
          </g>
          {ORDER.map((k) => (
            <g className={`part ${k}`} key={k}>
              <g clipPath={`url(#${id("inner")})`}>
                <path d={BODY} fillRule="evenodd" clipPath={`url(#${id(k)})`} />
              </g>
            </g>
          ))}
          <path className="part dot" d={DOT} onAnimationEnd={() => setAssembled(true)} />
        </>
      )}
    </svg>
  );
}
