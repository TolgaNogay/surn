import { encode } from "uqr";

/** Drawn here in the browser, so the secret inside goes to no other service. */
export function QrCode({ text, label }: { text: string; label: string }) {
  // Scanners need a light margin of four modules, also in dark mode.
  const { data, size } = encode(text, { ecc: "M", border: 4 });
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" className="size-48 rounded-lg border bg-white">
      <path d={path} fill="#000" />
    </svg>
  );
}
