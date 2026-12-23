import { siteNames } from "./config";
import type { supportEn } from "./support-en";

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

// Draft Welsh for team messages; to be reviewed by a fluent Welsh speaker.
export const supportCy: Widen<typeof supportEn> = {
  headerLink: "Negeseuon",
  headerUnread: "Negeseuon, {count} heb eu darllen",
  tabs: {
    market: "Prynu a gwerthu",
    team: `Tîm ${siteNames.cy}`,
  },
  team: `Tîm ${siteNames.cy}`,
  you: "Chi",
  intro: "Cysylltwch â'r tîm am eich cyfrif, hysbyseb, tudalen busnes neu eich Cerdyn Pâl.",
  newConversation: "Anfon neges at y tîm",
  subject: "Pwnc",
  subjectHint: "Er enghraifft, \"Newid cyfeiriad fy Ngherdyn Pâl\".",
  message: "Neges",
  send: "Anfon at y tîm",
  cancel: "Canslo",
  empty: "Dydych chi ddim wedi anfon neges at y tîm eto.",
  choose: "Dewiswch sgwrs, neu anfonwch neges at y tîm.",
  newReply: "Ateb newydd",
  fromTeam: "Gan y tîm",
  closedNote: "Mae'r sgwrs hon wedi cau. Atebwch i'w hailagor.",
  placeholder: "Ysgrifennwch ateb",
  reply: "Anfon",
  back: "Pob sgwrs",
  sentNote: "Neges wedi'i hanfon. Rydym fel arfer yn ateb o fewn dau ddiwrnod gwaith.",
  privacy: "Peidiwch ag anfon cyfrineiriau na manylion banc. Fydd y tîm byth yn gofyn amdanynt.",
  loadFailed: "Doedd dim modd llwytho eich negeseuon. Gwiriwch eich cysylltiad a rhowch gynnig arall arni.",
  contactLink: `Cysylltu â thîm ${siteNames.cy}`,
  admin: {
    intro: `Negeseuon gan aelodau i dîm ${siteNames.cy}. Mae aelodau'n gweld atebion fel rhai gan y tîm, nid gennych chi wrth eich enw.`,
    open: "Ar agor",
    closed: "Wedi cau",
    all: "Pob un",
    empty: "Dim sgyrsiau yma.",
    unread: "Heb ei ddarllen",
    choose: "Dewiswch sgwrs.",
    member: "Aelod: {name}",
    memberStatus: "Statws y cyfrif: {status}",
    reply: `Ateb fel tîm ${siteNames.cy}`,
    send: "Anfon ateb",
    close: "Cau'r sgwrs",
    reopen: "Ailagor",
    staffName: "{name}, ar ran y tîm",
    startedByTeam: "Dechreuwyd gan y tîm",
    messageMember: "Anfon neges at yr aelod hwn",
    sent: "Wedi'i anfon. Bydd yr aelod yn ei gweld yn ei negeseuon.",
  },
};
