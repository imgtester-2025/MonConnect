import type { feedbackEn } from "./feedback-en";

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

// Draft Welsh; to be reviewed by a fluent Welsh speaker.
export const feedbackCy: Widen<typeof feedbackEn> = {
  title: "Dywedwch eich barn",
  intro: "Oes gennych chi syniad, wedi dod o hyd i broblem, neu eisiau dweud rhywbeth arall? Does dim angen cyfrif.",
  formTitle: "Anfonwch neges atom",
  kind: "Am beth mae'r neges?",
  kinds: { idea: "Syniad", problem: "Problem", other: "Rhywbeth arall" },
  message: "Eich neges",
  messageHint: "Os nad yw rhywbeth yn gweithio, dywedwch ar ba dudalen oeddech chi.",
  replyTitle: "Hoffech chi gael ateb?",
  replyHint: "Os felly, gadewch eich cyfeiriad e-bost. Gallwch adael y ddau yma'n wag.",
  name: "Eich enw",
  email: "Eich cyfeiriad e-bost",
  privacy: "Dim ond y tîm sy'n darllen eich neges. Nid yw'n cael ei dangos ar y safle, ac rydyn ni'n ei dileu ar ôl 12 mis.",
  notHere: "I adrodd hysbyseb neu neges, defnyddiwch y botwm adrodd wrth ei hymyl. Mewn argyfwng, ffoniwch 999.",
  submit: "Anfon",
  sending: "Yn anfon…",
  sent: "Diolch. Mae eich neges wedi ein cyrraedd.",
  another: "Anfon un arall",
  closed: "Nid yw'r ffurflen adborth ar agor ar hyn o bryd.",
  closedMember: "Gall aelodau anfon neges at y tîm o'u cyfrif",
  invalid: "Gwiriwch eich neges a'ch cyfeiriad e-bost, yna rhowch gynnig arall arni.",
  checkFailed: "Ni lwyddodd y gwiriad diogelwch. Rhowch gynnig arall arno, yna pwyswch Anfon.",
  rateLimited: "Rydyn ni wedi cael llawer o negeseuon nawr. Rhowch gynnig arall arni'n nes ymlaen.",
  error: "Ni chafodd eich neges ei hanfon. Rhowch gynnig arall arni.",
  saidTitle: "Dywedoch chi, gwnaethon ni",
  saidIntro: "Newidiadau rydyn ni wedi'u gwneud oherwydd yr hyn a ddywedodd pobl wrthym.",
  said: "Dywedoch chi",
  did: "Gwnaethon ni",
  saidNone: "Dim byd yma eto. Gallai eich syniad chi fod y cyntaf.",
  saidFailed: "Doedd dim modd llwytho'r rhestr hon. Rhowch gynnig arall arni'n nes ymlaen.",
};
