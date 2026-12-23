import type { photosEn } from "./photos-en";

// Draft Welsh for photo captions and credits; to be reviewed by a fluent Welsh speaker.
export const photosCy: Record<keyof typeof photosEn, string> = {
  photo: "Llun",
  areaPhoto: "Yr ardal: {place}",
  illustrative: "Llun enghreifftiol",
  title: "Cydnabyddiaeth lluniau",
  intro: "Daw'r lluniau ar y wefan hon o Wikimedia Commons ac fe'u defnyddir o dan y trwyddedau a ddangosir. Diolch i'r ffotograffwyr.",
  changes: "Mae'r lluniau wedi'u newid maint, eu cywasgu ac, mewn rhai achosion, eu tocio. Mae pob un yn cadw ei drwydded wreiddiol.",
  places: "Llefydd a chymunedau",
  illustrations: "Lluniau enghreifftiol",
  illustrationsIntro: "Defnyddir y rhain lle nad oes llun o'r lle, yr eitem neu'r busnes ei hun. Maent wedi'u labelu bob amser.",
  pages: "Cefndiroedd tudalennau",
  wrong: "I roi gwybod am wall neu ofyn am newid llun, cysylltwch â ni drwy'r dudalen Help.",
};
