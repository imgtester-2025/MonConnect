import type { appEn } from "./app-en";

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

// Draft Welsh for the installable app; to be reviewed by a fluent Welsh speaker.
export const appCy: Widen<typeof appEn> = {
  nav: "Cael yr ap",
  prompt: {
    title: "Ychwanegu Cyswllt Môn at eich sgrin gartref",
    body: "Agorwch Cyswllt Môn ar sgrin lawn o'i eicon ei hun. Am ddim, heb lawrlwytho o siop apiau.",
    install: "Ychwanegu at y sgrin gartref",
    iosBody: "Ar iPhone neu iPad: tapiwch y botwm Rhannu, yna Ychwanegu at y Sgrin Gartref.",
    howTo: "Dangos i mi sut",
    notNow: "Dim nawr",
    close: "Cau",
  },
  page: {
    title: "Cael ap Cyswllt Môn",
    intro: "Ychwanegwch Cyswllt Môn at eich sgrin gartref i gael mynediad cyflym ar sgrin lawn. Mae am ddim, does dim angen lawrlwytho o siop apiau ac mae'n diweddaru'n awtomatig.",
    installed: "Mae Cyswllt Môn wedi'i osod ar y ddyfais hon.",
    installNow: "Ychwanegu at y sgrin gartref nawr",
    installedDone: "Mae Cyswllt Môn wedi'i ychwanegu at eich sgrin gartref.",
    iphoneTitle: "iPhone ac iPad",
    iphoneSteps: "Agorwch y dudalen hon yn Safari.|Tapiwch y botwm Rhannu (y sgwâr gyda saeth yn pwyntio i fyny).|Sgroliwch i lawr a thapio Ychwanegu at y Sgrin Gartref.|Tapiwch Ychwanegu.",
    androidTitle: "Android",
    androidSteps: "Agorwch y dudalen hon yn Chrome.|Tapiwch y ddewislen (tri dot) ar y dde ar y brig.|Tapiwch Ychwanegu at y sgrin gartref neu Gosod ap.|Tapiwch Gosod.",
    desktopTitle: "Cyfrifiadur",
    desktopSteps: "Agorwch y dudalen hon yn Chrome neu Edge.|Cliciwch yr eicon gosod ar ochr dde'r bar cyfeiriad.|Cliciwch Gosod.",
    offlineTitle: "Defnydd all-lein",
    offlineBody: "Mae tudalennau a welwyd yn ddiweddar ar gael all-lein. Mae angen cysylltiad ar gyfer amseroedd teithio, rhybuddion a gwybodaeth eich cyfrif.",
  },
  offline: {
    reload: "Adnewyddu am y diweddaraf",
    saved: "Cadwyd {time}.",
    banner: "Rydych chi all-lein. Cafodd y dudalen hon ei chadw'n gynharach a gall fod wedi dyddio.",
    back: "Rydych chi ar-lein eto.",
  },
};
