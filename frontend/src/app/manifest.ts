import type { MetadataRoute } from "next";

/**
 * Makes "Add to Home Screen" install a standalone web app. iOS delivers web
 * push only to such an app (iOS 16.4+); a Safari tab never receives push.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "MarketLens",
    short_name: "MarketLens",
    description: "Trading terminal with charts, alerts and push notifications.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#070a12",
    theme_color: "#070a12",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
