import { describe, expect, it } from "vitest";

import manifest from "../app/manifest";
import { config } from "../proxy";

describe("PWA install surface", () => {
  it("opens installed apps on the mobile review deck with PNG icons", () => {
    const value = manifest();
    expect(value.start_url).toBe("/review");
    expect(value.display).toBe("standalone");
    expect(value.icons?.map((icon) => icon.sizes)).toEqual(["192x192", "512x512", "512x512"]);
    expect(value.icons?.some((icon) => icon.purpose === "maskable")).toBe(true);
  });

  it("keeps the manifest and icons outside the login redirect", () => {
    const matcher = new RegExp(`^${config.matcher[0]}$`);
    for (const path of ["/manifest.webmanifest", "/apple-icon", "/pwa-icon/192", "/pwa-icon/512"]) {
      expect(matcher.test(path), path).toBe(false);
    }
    for (const path of ["/dashboard", "/review", "/knowledge"]) {
      expect(matcher.test(path), path).toBe(true);
    }
  });
});
