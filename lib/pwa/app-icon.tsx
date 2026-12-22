import { ImageResponse } from "next/og";

/** Square OfferPilot mark rendered at build time; maskable-safe (content within the inner 80%). */
export function renderAppIcon(size: number) {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0f172a",
          color: "#f8fafc",
          fontSize: size * 0.36,
          fontWeight: 700,
          letterSpacing: -size * 0.01,
        }}
      >
        OP
      </div>
    ),
    { width: size, height: size },
  );
}
