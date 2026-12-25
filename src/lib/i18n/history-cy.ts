import type { historyEn } from "./history-en";

// Draft Welsh for the local history pages; to be reviewed by a fluent Welsh speaker.
export const historyCy: { [K in keyof typeof historyEn]: string } = {
  title: "Hanes lleol",
  intro: "Yr hanesion y tu ôl i drefi a phentrefi Môn, a ble i ddysgu mwy.",
  cardBody: "Beddrodau, seintiau, llongddrylliadau a chopr: tudalen hanes i bob cymuned.",
  open: "Darganfod hanes lleol",
  chooseTitle: "Dewiswch gymuned",
  chooseIntro: "Mae ychydig o hanesion byr ar bob tudalen, a dolenni i wefannau a chofnodion lleol.",
  areaTitle: "Hanes {name}",
  areaDescription: "Hanesion byr o'r gorffennol a dolenni i wefannau a chofnodion hanes lleol.",
  teaserMore: "Mwy o hanes {name}",
  toCommunity: "Gwasanaethau a chysylltiadau {name}",
  allHistory: "Pob hanes lleol",
  linksTitle: "Gwefannau a chofnodion lleol",
  islandTitle: "Ymchwilio i unrhyw ran o'r ynys",
  islandIntro: "Amgueddfeydd, archifau a chofnodion ar-lein am ddim sy'n ymwneud ag Ynys Môn gyfan.",
  source: "Ffynhonnell: {source}. Gwiriwyd {date}.",
  none: "Does dim hanes wedi'i ychwanegu ar gyfer y gymuned hon eto.",
  loading: "Yn llwytho…",
  unavailable: "Does dim modd llwytho'r hanes lleol ar hyn o bryd. Rhowch gynnig arall arni yn nes ymlaen.",
  notFound: "Doedden ni ddim yn gallu dod o hyd i'r gymuned honno.",
  about: "Crynodebau byr yw'r rhain, pob un gyda'i ffynhonnell. Wyddoch chi am rywbeth y dylem ei ychwanegu neu ei gywiro?",
  tell: "Rhowch wybod i ni",
};
