import { withBase } from "@/lib/routes";
/**
 * Photographs of Anglesey used as page backgrounds. Every image is freely licensed
 * on Wikimedia Commons and must be credited where it is shown (see PhotoCredit).
 * Generated from Commons metadata on 2026-12-20; images resized to 1920px and 960px.
 * To swap in your own photography, replace the files and update the entry.
 */
export interface Photo {
  key: string;
  place: { en: string; cy: string };
  author: string;
  license: string;
  licenseUrl: string;
  sourceUrl: string;
  /** CSS object-position to keep the subject in frame when cropped. */
  position: string;
}

export const photos = {
  "south-stack": {
    key: "south-stack",
    place: { en: "South Stack, Holy Island", cy: "Ynys Lawd, Ynys Gybi" },
    author: "Peter Glyn",
    license: "CC BY-SA 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:South_Stack_Lighthouse,_Anglesey.jpg",
    position: "center 40%",
  },
  "south-stack-thrift": {
    key: "south-stack-thrift",
    place: { en: "South Stack, Holy Island", cy: "Ynys Lawd, Ynys Gybi" },
    author: "John H Darch",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:South_Stack_Lighthouse_-_geograph.org.uk_-_4980316.jpg",
    position: "center 45%",
  },
  "cemaes-sunset": {
    key: "cemaes-sunset",
    place: { en: "Cemaes Bay", cy: "Bae Cemaes" },
    author: "Lesbardd",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Cemaes_Bay,_Anglesey.jpg",
    position: "center 55%",
  },
  "cemaes-harbour": {
    key: "cemaes-harbour",
    place: { en: "Cemaes harbour", cy: "Harbwr Cemaes" },
    author: "Ian Greig",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Cemaes_Bay_-_geograph.org.uk_-_3485481.jpg",
    position: "center 50%",
  },
  "beaumaris-castle": {
    key: "beaumaris-castle",
    place: { en: "Beaumaris Castle", cy: "Castell Biwmares" },
    author: "Tilman2007",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:5574_Beaumaris_Castle,_East_Wall_Beaumaris_20240530_0171_DxO.jpg",
    position: "center 50%",
  },
  "menai-bridge": {
    key: "menai-bridge",
    place: { en: "Menai Suspension Bridge from the Belgian Promenade", cy: "Pont Grog y Borth o'r Promenâd Belgaidd" },
    author: "Christine Courtney",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Belgian_Promenade,_House,_%5E_Menai_Suspension_Bridge_-_geograph.org.uk_-_3177399.jpg",
    position: "center 50%",
  },
  "rhosneigr": {
    key: "rhosneigr",
    place: { en: "Rhosneigr", cy: "Rhosneigr" },
    author: "ToeToThaKnee",
    license: "CC BY-SA 4.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Rhosneigr_Braich_Parlwr.jpg",
    position: "center 60%",
  },
  "benllech": {
    key: "benllech",
    place: { en: "Benllech beach", cy: "Traeth Benllech" },
    author: "Hefin Owen from Wales",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:An_empty_beach_(51455852490).jpg",
    position: "center 50%",
  },
  "holyhead-breakwater": {
    key: "holyhead-breakwater",
    place: { en: "Holyhead Breakwater and Holyhead Mountain", cy: "Morglawdd Caergybi a Mynydd Twr" },
    author: "David P Howard",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:Breakwater,_Holyhead_-_geograph.org.uk_-_5138349.jpg",
    position: "center 55%",
  },
  "beaumaris-beach": {
    key: "beaumaris-beach",
    place: { en: "Beaumaris from the pier", cy: "Biwmares o'r pier" },
    author: "habiloid",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:A_view_from_the_pier,_Beaumaris_-_geograph.org.uk_-_7550804.jpg",
    position: "center 50%",
  },
  "beaumaris-moorings": {
    key: "beaumaris-moorings",
    place: { en: "Moorings off Beaumaris", cy: "Angorfeydd ger Biwmares" },
    author: "habiloid",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:A_view_from_the_pier,_Beaumaris_-_geograph.org.uk_-_7550806.jpg",
    position: "center 60%",
  },
  "beaumaris-seafront": {
    key: "beaumaris-seafront",
    place: { en: "Beaumaris seafront", cy: "Glan y môr Biwmares" },
    author: "Chris Gunns",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:A545_Beaumaris_-_geograph.org.uk_-_6124969.jpg",
    position: "center 50%",
  },
  "coast-path-aberffraw": {
    key: "coast-path-aberffraw",
    place: { en: "Anglesey Coast Path near Aberffraw", cy: "Llwybr Arfordir Môn ger Aberffraw" },
    author: "Eirian Evans",
    license: "CC BY-SA 2.0",
    licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/",
    sourceUrl: "https://commons.wikimedia.org/wiki/File:A_picnic_spot_by_the_Anglesey_Coast_Path_-_geograph.org.uk_-_6582985.jpg",
    position: "center 50%",
  },
} satisfies Record<string, Photo>;

export type PhotoKey = keyof typeof photos;

export function photoSrc(key: PhotoKey, width: 960 | 1920): string {
  return withBase(`/images/places/${key}-${width}.jpg`);
}
