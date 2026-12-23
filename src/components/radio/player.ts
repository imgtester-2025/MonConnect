"use client";

import { useSyncExternalStore } from "react";

export type PlayerStatus = "stopped" | "connecting" | "playing" | "failed";
export interface Player {
  status: PlayerStatus;
  station: string;
  url: string | null;
}

const idle: Player = { status: "stopped", station: "", url: null };
/** How long to wait for sound before saying the stream can't be played. */
const PATIENCE_MS = 20_000;

let state = idle;
let audio: HTMLAudioElement | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const listeners = new Set<() => void>();

function set(next: Partial<Player>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

/** Lets go of the stream completely: pausing live radio would come back minutes behind. */
function release() {
  clearTimeout(timer);
  const old = audio;
  audio = null;
  if (!old) return;
  old.pause();
  old.removeAttribute("src");
  old.load();
}

function fail(from: HTMLAudioElement) {
  if (from !== audio) return;
  release();
  set({ status: "failed" });
}

function waitForSound(from: HTMLAudioElement) {
  if (from !== audio) return;
  clearTimeout(timer);
  timer = setTimeout(() => fail(from), PATIENCE_MS);
  set({ status: "connecting" });
}

/**
 * Plays live radio. The audio lives outside React, so it carries on while people move between pages.
 * Call it from a click: browsers refuse to start sound by themselves.
 */
export function playRadio(url: string, station: string) {
  release();
  const el = new Audio();
  audio = el;
  set({ url, station });
  waitForSound(el);
  el.addEventListener("playing", () => {
    if (el !== audio) return;
    clearTimeout(timer);
    set({ status: "playing" });
  });
  el.addEventListener("waiting", () => waitForSound(el));
  // Paused by the phone (a call, headphones unplugged) or the lock screen.
  el.addEventListener("pause", () => el === audio && !el.ended && stopRadio());
  // A live stream never ends by itself, so an end means it went off air.
  el.addEventListener("ended", () => fail(el));
  el.addEventListener("error", () => fail(el));
  el.src = url;
  el.play().catch(() => fail(el));
  if ("mediaSession" in navigator) {
    navigator.mediaSession.metadata = new MediaMetadata({ title: station });
    navigator.mediaSession.setActionHandler("play", () => playRadio(url, station));
    navigator.mediaSession.setActionHandler("pause", stopRadio);
    navigator.mediaSession.setActionHandler("stop", stopRadio);
  }
}

export function stopRadio() {
  release();
  set({ status: "stopped" });
}

export function usePlayer(): Player {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
    () => idle,
  );
}
