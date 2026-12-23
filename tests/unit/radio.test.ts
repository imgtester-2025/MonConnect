import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { adminLists, audioProblem, licencesNeeded, maxAudioBytes, tidyStationPage, type RadioTrack } from "@/lib/radio";
import { parseNowPlaying, playable, stationLinks } from "../../supabase/functions/_shared/radio";

const song = (title: string, artist = "Test artist") => ({ duration: 180, song: { text: `${artist} - ${title}`, title, artist } });
const feed = (over = {}) => ({
  station: { name: "Test", listen_url: "https://radio.example/listen/test/radio.mp3" },
  live: { is_live: false, streamer_name: "" },
  now_playing: song("One"), playing_next: song("Two"), song_history: [song("Zero"), { song: {} }], is_online: true, ...over,
});

describe("community radio", () => {
  it("reads what's playing from the station's feed", () => {
    expect(parseNowPlaying(feed(), null)).toEqual({
      status: "on_air", streamUrl: "https://radio.example/listen/test/radio.mp3", live: null,
      now: { title: "One", artist: "Test artist" }, next: { title: "Two", artist: "Test artist" }, recent: [{ title: "Zero", artist: "Test artist" }],
    });
  });
  it("shows a live presenter, and no next track while they are on", () => {
    const now = parseNowPlaying(feed({ live: { is_live: true, streamer_name: " Test Presenter " } }), null);
    expect([now.live, now.next]).toEqual(["Test Presenter", null]);
  });
  it("says off air rather than offering a player that can't work", () => {
    expect(parseNowPlaying(feed({ is_online: false }), null)).toMatchObject({ status: "off_air", streamUrl: null, now: null });
    expect(parseNowPlaying(feed({ station: { listen_url: "http://radio.example/live" } }), null).status).toBe("off_air");
    expect(parseNowPlaying(feed({ station: { listen_url: "http://radio.example/live" } }), "https://radio.example/ok").streamUrl).toBe("https://radio.example/ok");
    expect(() => parseNowPlaying({ error: "Not found" }, null)).toThrow();
    expect(playable("https://radio.example/live.m3u8")).toBe(false);
  });
  it("works out the feed and live desk from the public page only", () => {
    expect(stationLinks("https://radio.example/public/test")).toEqual({ feed: "https://radio.example/api/nowplaying/test", desk: "https://radio.example/public/test/dj" });
    for (const bad of [null, "", "http://radio.example/public/test", "https://radio.example/", "https://a@b.example/public/test", "https://radio.example/public/test/dj"]) expect(stationLinks(bad)).toBeNull();
    expect(stationLinks(tidyStationPage(" https://radio.example/public/test/?theme=dark "))).not.toBeNull();
  });
  it("checks audio files, and treats 'not sure' as a member", () => {
    expect(audioProblem({ type: "audio/mpeg", size: 1000 })).toBeNull();
    expect(audioProblem({ type: "audio/wav", size: 1000 })).toBe("type");
    expect(audioProblem({ type: "audio/mpeg", size: maxAudioBytes + 1 })).toBe("size");
    expect(licencesNeeded({ writers_prs: "unsure", recording_ppl: "no" })).toEqual(["prs"]);
    expect(licencesNeeded({ writers_prs: "no", recording_ppl: "no" })).toEqual([]);
  });
  it("lists anything still on the station without permission", () => {
    const x = (status: RadioTrack["status"], on_station: boolean) => ({ status, on_station });
    const lists = adminLists([x("withdrawn", true), x("rejected", true), x("waiting", false), x("approved", false), x("approved", true)]);
    expect([lists.takeOff.length, lists.waiting.length, lists.toAdd.length, lists.onStation.length]).toEqual([2, 1, 1, 1]);
  });
  it("the site's security policy lets a browser play an https stream", () => {
    expect(readFileSync("public/.htaccess", "utf8")).toMatch(/Content-Security-Policy "[^"]*media-src 'self' https:;/);
  });
});
