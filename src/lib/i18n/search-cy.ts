import type { searchEn } from "./search-en";

// Draft Welsh; to be reviewed by a fluent Welsh speaker.
export const searchCy: typeof searchEn = {
  label: "Chwilio Ynys Môn",
  placeholder: "Busnes, lle, digwyddiad neu eitem",
  submit: "Chwilio",
  resultsFor: "Canlyniadau ar gyfer “{query}”",
  intro: "Chwiliwch drwy drefi, llefydd i fwyta ac ymweld â nhw, chwaraeon, digwyddiadau, busnesau, Am Ddim, Ar Werth a swyddi, yn Gymraeg neu Saesneg.",
  tooShort: "Teipiwch o leiaf ddwy lythyren.",
  searching: "Wrthi'n chwilio…",
  towns: "Trefi a phentrefi",
  jumpTo: "Neidio i",
  pages: "Ewch yn syth i",
  community: "Cymuned: {community}",
  showMore: "Dangos rhagor",
  showMoreOf: "Dangos rhagor: {section}",
  nothing: "Does dim byd ar y wefan yn cyfateb i “{query}”.",
  nothingHint: "Rhowch gynnig ar lai o eiriau, neu enw tref neu fath o fusnes yn unig.",
  didYouMean: "Oeddech chi'n meddwl:",
  failed: "Wnaeth y chwiliad ddim gweithio y tro hwn. Rhowch gynnig arall arni.",
};
