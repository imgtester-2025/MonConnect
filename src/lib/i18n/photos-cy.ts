import type { photosEn } from "./photos-en";

// Draft Welsh for photo captions and credits; to be reviewed by a fluent Welsh speaker.
export const photosCy: Record<keyof typeof photosEn, string> = {
  photo: "Llun",
  areaPhoto: "Yr ardal: {place}",
  illustrative: "Llun enghreifftiol",
  title: "Cydnabyddiaeth lluniau",
  intro: "Daw'r lluniau ar y wefan hon o Wikimedia Commons, lle mae ffotograffwyr yn eu rhannu i bawb eu defnyddio. Diolch i bob un ohonynt.",
  changes: "Rydym wedi newid maint y lluniau a'u cadw mewn fformat llai. Gall tudalennau ddangos rhan o lun yn unig. Mae pob un yn cadw ei drwydded wreiddiol.",
  places: "Llefydd a chymunedau",
  illustrations: "Lluniau enghreifftiol",
  illustrationsIntro: "Rydym yn defnyddio'r rhain lle nad oes gennym lun o'r lle, yr eitem neu'r busnes ei hun. Maent yn dangos y math o beth ydyw, ac maent wedi'u labelu bob amser.",
  pages: "Cefndiroedd tudalennau",
  wrong: "Oes llun anghywir, neu ai chi biau'r llun ac yr hoffech ei newid? Rhowch wybod i ni drwy'r dudalen Help.",
};
