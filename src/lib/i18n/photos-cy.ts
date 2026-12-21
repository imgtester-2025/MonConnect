import type { photosEn } from "./photos-en";

// Draft Welsh for photo captions and credits; to be reviewed by a fluent Welsh speaker.
export const photosCy: Record<keyof typeof photosEn, string> = {
  photo: "Llun",
  areaPhoto: "Yr ardal: {place}",
  title: "Cydnabyddiaeth lluniau",
  intro: "Daw'r lluniau o Ynys Môn ar y wefan hon o Wikimedia Commons, lle mae ffotograffwyr yn eu rhannu i bawb eu defnyddio. Diolch i bob un ohonynt.",
  changes: "Rydym wedi newid maint y lluniau a'u cadw mewn fformat llai. Gall tudalennau ddangos rhan o lun yn unig. Mae pob un yn cadw ei drwydded wreiddiol.",
  places: "Llefydd a chymunedau",
  pages: "Cefndiroedd tudalennau",
  wrong: "Oes llun anghywir, neu ai chi biau'r llun ac yr hoffech ei newid? Rhowch wybod i ni drwy'r dudalen Help.",
};
