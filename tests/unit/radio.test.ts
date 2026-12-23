import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { draftOf, stationToSave, streamProblem, type RadioStation } from "@/lib/radio";

const station: RadioStation = {
  name: "Radio Enghraifft", about_en: "", about_cy: "", stream_url: null, listen_url: "https://radio.example/listen",
  schedule_url: null, website: null, frequencies: null, telephone: null, email: null,
};

describe("radio", () => {
  it("accepts only a direct https stream", () => {
    expect(streamProblem("https://radio.example/live")).toBeNull();
    expect(streamProblem("https://radio.example:8443/live.mp3?id=1")).toBeNull();
    expect(streamProblem("http://radio.example/live")).toBe("https");
    expect(streamProblem("https://user:pw@radio.example/live")).toBe("https");
    for (const file of ["live.m3u8", "listen.pls", "listen.m3u?x=1", "player.html"]) {
      expect(streamProblem(`https://radio.example/${file}`), file).toBe("playlist");
    }
  });
  it("stores cleared boxes as empty, so the page falls back to the station's own player", () => {
    expect(stationToSave({ ...draftOf(station), stream_url: "  ", website: " https://radio.example/ " }))
      .toEqual({ ...station, website: "https://radio.example/" });
  });
  it("the site's security policy lets a browser play an https stream", () => {
    expect(readFileSync("public/.htaccess", "utf8")).toMatch(/Content-Security-Policy "[^"]*media-src 'self' https:;/);
  });
});
