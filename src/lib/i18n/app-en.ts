// Strings for the installable app: the install prompt, the "Get the app" page and the offline notice.
import { siteNames } from "./config";

export const appEn = {
  nav: "Get the app",
  prompt: {
    title: `Add ${siteNames.en} to your home screen`,
    body: `Open ${siteNames.en} full screen from its own icon. Free, with no app store download.`,
    install: "Add to home screen",
    iosBody: "On iPhone or iPad: tap the Share button, then Add to Home Screen.",
    howTo: "Show me how",
    notNow: "Not now",
    close: "Close",
  },
  page: {
    title: `Get the ${siteNames.en} app`,
    intro: `Add ${siteNames.en} to your home screen for quick, full-screen access. It is free, needs no app store download and updates automatically.`,
    installed: `${siteNames.en} is installed on this device.`,
    installNow: "Add to home screen now",
    installedDone: `${siteNames.en} has been added to your home screen.`,
    iphoneTitle: "iPhone and iPad",
    iphoneSteps: "Open this page in Safari.|Tap the Share button (the square with an arrow pointing up).|Scroll down and tap Add to Home Screen.|Tap Add.",
    androidTitle: "Android",
    androidSteps: "Open this page in Chrome.|Tap the menu (three dots) at the top right.|Tap Add to Home screen or Install app.|Tap Install.",
    desktopTitle: "Computer",
    desktopSteps: "Open this page in Chrome or Edge.|Click the install icon at the right of the address bar.|Click Install.",
    offlineTitle: "Offline use",
    offlineBody: "Recently viewed pages remain available offline. Travel times, alerts and account information require a connection.",
  },
  offline: {
    reload: "Refresh for the latest",
    saved: "Saved {time}.",
    banner: "You're offline. This page was saved earlier and may be out of date.",
    back: "You're back online.",
  },
};
