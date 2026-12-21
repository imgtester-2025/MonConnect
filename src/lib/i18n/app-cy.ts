import type { appEn } from "./app-en";

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

// Draft Welsh for the installable app; to be reviewed by a fluent Welsh speaker.
export const appCy: Widen<typeof appEn> = {
  nav: "Cael yr ap",
  prompt: {
    title: "Ychwanegu Môn Connect at eich sgrin gartref",
    body: "Mae'n agor ar sgrin lawn gyda'i eicon ei hun, fel ap. Mae'n rhad ac am ddim a does dim angen lawrlwytho dim o siop apiau.",
    install: "Ychwanegu at y sgrin gartref",
    iosBody: "Ar iPhone neu iPad: tapiwch y botwm Rhannu, yna Ychwanegu at y Sgrin Gartref.",
    howTo: "Dangos i mi sut",
    notNow: "Dim nawr",
    close: "Cau",
  },
  page: {
    title: "Cael ap Môn Connect",
    intro: "Mae Môn Connect yn gweithio fel ap ar eich ffôn. Ychwanegwch ef at eich sgrin gartref unwaith ac mae'n agor ar sgrin lawn gyda'i eicon ei hun. Mae'n rhad ac am ddim, does dim angen lawrlwytho dim o siop apiau, ac mae'n diweddaru ei hun.",
    installed: "Rydych chi eisoes yn defnyddio'r ap. Diolch!",
    installNow: "Ychwanegu at y sgrin gartref nawr",
    installedDone: "Wedi'i wneud. Chwiliwch am Môn Connect ar eich sgrin gartref.",
    iphoneTitle: "iPhone ac iPad",
    iphoneSteps: "Agorwch y dudalen hon yn Safari.|Tapiwch y botwm Rhannu (y sgwâr gyda saeth yn pwyntio i fyny).|Sgroliwch i lawr a thapio Ychwanegu at y Sgrin Gartref.|Tapiwch Ychwanegu.",
    androidTitle: "Android",
    androidSteps: "Agorwch y dudalen hon yn Chrome.|Tapiwch y ddewislen (tri dot) ar y dde ar y brig.|Tapiwch Ychwanegu at y sgrin gartref neu Gosod ap.|Tapiwch Gosod.",
    desktopTitle: "Cyfrifiadur",
    desktopSteps: "Agorwch y dudalen hon yn Chrome neu Edge.|Cliciwch yr eicon gosod ar ochr dde'r bar cyfeiriad.|Cliciwch Gosod.",
    offlineTitle: "Heb signal",
    offlineBody: "Gallwch weld tudalennau rydych wedi'u hagor yn ddiweddar heb signal, wedi'u marcio fel rhai a gadwyd yn gynharach. Mae amseroedd teithio, rhybuddion ac unrhyw beth o'ch cyfrif bob amser angen cysylltiad, felly ni chânt eu dangos o'r cof.",
  },
  offline: {
    reload: "Adnewyddu am y diweddaraf",
    saved: "Cadwyd {time}.",
    banner: "Rydych chi all-lein. Cafodd y dudalen hon ei chadw'n gynharach a gall fod wedi dyddio. Mae angen cysylltiad ar gyfer gwybodaeth fyw, fel amseroedd teithio.",
    back: "Rydych chi ar-lein eto.",
  },
};
