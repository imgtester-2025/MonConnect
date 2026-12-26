import type { defibEn } from "./defib-en";

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

// Draft Welsh for the defibrillator map; to be reviewed by a fluent Welsh speaker.
export const defibCy: Widen<typeof defibEn> = {
  title: "Dod o hyd i ddiffibriliwr",
  description: "Map byw o ddiffibrilwyr Ynys Môn, yn dangos ble rydych chi, pa mor bell yw'r agosaf a chyfarwyddiadau i'w gyrraedd.",
  call: "Ffonio 999",
  callFirst: "Rhywun wedi llewygu a ddim yn anadlu'n normal? Ffoniwch 999 yn gyntaf. Maen nhw'n gwybod pa ddiffibrilwyr sy'n barod i'w defnyddio a sut i agor y cabinet.",
  alone: "Os ydych chi ar eich pen eich hun, arhoswch a dechrau CPR. Os oes rhywun gyda chi, anfonwch nhw i nôl y diffibriliwr.",
  start: "Dod o hyd i'r agosaf ataf",
  mapLabel: "Map o ddiffibrilwyr",
  savedList: "Dim cysylltiad â'n rhestr. Dyma'r copi a gadwyd ar y ddyfais hon ar {date}.",
  unavailable: "Nid oes modd llwytho'r rhestr o ddiffibrilwyr. Ffoniwch 999 a byddan nhw'n dweud wrthych ble mae'r agosaf.",
  retry: "Rhoi cynnig arall arni",
  nearest: "Yr agosaf ar ein map",
  pick: "Defnyddiwch eich lleoliad, neu tapiwch ddiffibriliwr ar y map.",
  far: "Mae hwn yn bell oddi wrthych chi. Efallai bod eraill nad ydyn ni'n eu rhestru, felly gofynnwch i 999 am yr agosaf.",
  arrived: "Dylech fod yn agos. Chwiliwch am gabinet ar wal neu mewn blwch ffôn, neu arwydd gwyrdd gyda chalon wen.",
  hoursUnknown: "Dydyn ni ddim yn gwybod a oes modd ei gyrraedd bob awr o'r dydd.",
  others: "Diffibrilwyr eraill",
  all: "Pob diffibriliwr",
  partial: "Gwirfoddolwyr sy'n mapio'r rhain ar OpenStreetMap. Gall rhai fod ar goll, wedi symud neu allan o ddefnydd, ac allwn ni ddim dweud a yw un yn barod i'w ddefnyddio.",
  noSignal: "Heb signal, mae'r dudalen hon yn gweithio o'r copi a gadwyd pan agoroch chi hi ddiwethaf, heb luniau'r map. Efallai na fydd eich ap mapiau'n gallu rhoi cyfarwyddiadau.",
  openMap: "Agor y map byw",
};
