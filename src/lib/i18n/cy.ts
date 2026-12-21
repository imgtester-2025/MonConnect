import { communityCy } from "./community-cy";
import { newsCy } from "./news-cy";
import { travelCy } from "./travel-cy";
import { reviewsCy } from "./reviews-cy";
import { appCy } from "./app-cy";
import { supportCy } from "./support-cy";
import { passCy } from "./pass-cy";
import { photosCy } from "./photos-cy";
import { placesCy } from "./places-cy";
import { marketCy } from "./market-cy";
import { adminCy } from "./admin-cy";
import { businessCy } from "./business-cy";
import type { Dictionary } from "./en";

// Welsh interface wording. Draft translations: every string must be reviewed by a
// fluent Welsh speaker before launch (spec §1.1). Admins can override any key.
export const cy: Dictionary = {
  meta: {
    siteName: "Môn Connect",
    tagline: "Teithio, bywyd lleol a hysbysebion cymunedol i Ynys Môn",
    description:
      "Teithio byw, llefydd i fwyta ac ymweld â nhw, beth sydd ymlaen, Am Ddim, Ar Werth a busnesau lleol Ynys Môn, yn Gymraeg ac yn Saesneg.",
  },
  nav: {
    home: "Hafan",
    travel: "Teithio",
    eatDrink: "Bwyta ac Yfed",
    places: "Llefydd i Ymweld â Nhw",
    freebay: "Am Ddim",
    forSale: "Ar Werth",
    businesses: "Busnesau",
    communities: "Cymunedau",
    whatsOn: "Beth Sydd Ymlaen",
    updates: "Newyddion yr Ynys",
    help: "Help",
    advertise: "Hysbysebu",
    account: "Cyfrif",
    signIn: "Mewngofnodi",
    signOut: "Allgofnodi",
    postListing: "Rhoi hysbyseb",
    menu: "Dewislen",
    closeMenu: "Cau'r ddewislen",
    primary: "Prif lywio",
    skipToContent: "Neidio i'r prif gynnwys",
  },
  search: {
    label: "Chwilio Ynys Môn",
    placeholder: "Chwilio llefydd, hysbysebion, digwyddiadau, busnesau…",
    submit: "Chwilio",
    resultsFor: "Canlyniadau ar gyfer “{query}”",
    noQuery: "Teipiwch enw lle, eitem, digwyddiad neu fusnes. Mae enwau lleoedd Cymraeg a Saesneg yn gweithio.",
    unavailable: "Bydd chwilio hysbysebion, llefydd a busnesau ar gael wrth i bob adran fynd yn fyw.",
    matchingLocalities: "Llefydd sy'n cyfateb",
  },
  language: {
    switchTo: "English",
    switchLabel: "Switch to English",
    current: "Cymraeg",
  },
  demo: {
    banner: "Safle arddangos: nid yw Môn Connect yn fyw eto. Mae cynnwys enghreifftiol wedi'i farcio'n Demo ac mae'n ffuglen.",
    learnMore: "Beth mae hyn yn ei olygu",
    badge: "Demo",
  },
  status: {
    notConnected: "Heb ei gysylltu eto",
    comingInPhase: "Yn dod yng ngham adeiladu {phase}",
    unavailable: "Ddim ar gael",
    noDataYet: "Dim byd yma eto",
    lastUpdated: "Diweddarwyd {time}",
    maintenance: "Mae gwaith cynnal a chadw ar Môn Connect. Efallai na fydd rhai nodweddion ar gael.",
  },
  home: {
    heroTitle: "Popeth am Ynys Môn, mewn un lle",
    heroBody:
      "Newyddion teithio, llefydd i fwyta ac ymweld â nhw, digwyddiadau, eitemau am ddim ac ar werth, a busnesau lleol dibynadwy, yn Gymraeg ac yn Saesneg.",
    alertsTitle: "Tywydd, ffyrdd a phontydd",
    alertsEmpty:
      "Bydd rhybuddion tywydd a rhybuddion ffyrdd a phontydd byw yn ymddangos yma unwaith y bydd ffrydiau swyddogol wedi'u cysylltu. Ni fyddwn yn dangos rhybuddion na allwn eu cyrchu.",
    quickAccess: "Archwilio",
    latestListings: "Am Ddim ac Ar Werth diweddaraf",
    latestListingsEmpty: "Dim hysbysebion eto. Byddwch y cyntaf i roi un.",
    featuredEvents: "Beth sydd ymlaen cyn bo hir",
    featuredEventsEmpty: "Dim digwyddiadau eto.",
    registerInterestTitle: "Helpwch i adeiladu Môn Connect",
    registerInterestBody:
      "Cofrestrwch eich diddordeb i glywed pan fydd Môn Connect yn agor, neu i hawlio rhestriad sefydlu am ddim i'ch busnes.",
    registerInterestCta: "Cofrestru diddordeb",
  },
  modules: {
    travel: { title: "Teithio", body: "Bysiau, trenau, fferïau, ffyrdd, pontydd, parcio a gwefru cerbydau trydan ar draws Ynys Môn ac i Fangor." },
    eatDrink: { title: "Bwyta ac Yfed", body: "Bwytai, tafarndai, caffis, bwyd i fynd a mwy ar draws yr ynys." },
    places: { title: "Llefydd i Ymweld â Nhw", body: "Traethau, cestyll, llwybrau, gwarchodfeydd natur a syniadau ar gyfer diwrnod glawog." },
    freebay: { title: "Am Ddim", body: "Rhoi a chasglu eitemau am ddim yn lleol." },
    forSale: { title: "Ar Werth", body: "Prynu a gwerthu'n lleol. Trefnir taliadau'n breifat rhwng aelodau." },
    businesses: { title: "Busnesau", body: "Crefftau, gwasanaethau a siopau ar Ynys Môn ac yn gwasanaethu'r ynys." },
    communities: { title: "Cymunedau", body: "Eich meddygfa, fferyllfa, tîm heddlu, bysiau a chynghorwyr agosaf, ar gyfer pob cymuned ar yr ynys." },
    whatsOn: { title: "Beth Sydd Ymlaen", body: "Sioeau, gwyliau, cerddoriaeth, marchnadoedd, chwaraeon a digwyddiadau diwylliant Cymreig." },
    updates: { title: "Newyddion yr Ynys", body: "Hysbysiadau, rhybuddion tywydd swyddogol a phenawdau newyddion lleol, pob un gyda'i ffynhonnell." },
    help: { title: "Help", body: "Sut mae Môn Connect yn gweithio, cyfnewid yn ddiogel a chysylltu â ni." },
    advertise: { title: "Hysbysebu", body: "Cynlluniau busnes a hysbysebu i fusnesau Ynys Môn." },
  },
  auth: {
    signInTitle: "Mewngofnodi",
    signUpTitle: "Creu cyfrif",
    email: "Cyfeiriad e-bost",
    password: "Cyfrinair",
    passwordHint: "O leiaf 10 nod.",
    displayName: "Enw arddangos",
    displayNameHint: "Yn cael ei ddangos ar eich hysbysebion a'ch adolygiadau. Peidiwch â defnyddio'ch cyfeiriad llawn.",
    locality: "Tref neu bentref",
    chooseLocality: "Dewiswch eich ardal",
    acceptTerms: "Rwy'n cytuno i'r telerau defnyddio a'r hysbysiad preifatrwydd",
    signInSubmit: "Mewngofnodi",
    signUpSubmit: "Creu cyfrif",
    magicLink: "Anfonwch ddolen mewngofnodi ataf yn lle hynny",
    noAccount: "Newydd yma? Crëwch gyfrif",
    haveAccount: "Wedi cofrestru'n barod? Mewngofnodwch",
    checkEmail: "Gwiriwch eich e-bost i gadarnhau eich cyfeiriad, yna mewngofnodwch.",
    magicLinkSent: "Os yw'r cyfeiriad hwnnw wedi'i gofrestru, mae dolen mewngofnodi ar ei ffordd.",
    invalidCredentials: "Nid oedd yr e-bost a'r cyfrinair yn cyfateb. Rhowch gynnig arall arni.",
    notConfigured: "Nid yw cyfrifon wedi'u troi ymlaen yn yr amgylchedd hwn eto.",
    signupsClosedDemo:
      "Bydd cyfrifon aelodau'n agor ar ôl y cam arddangos. Cofrestrwch eich diddordeb a byddwn yn rhoi gwybod i chi pan allwch ymuno.",
    signedInAs: "Wedi mewngofnodi fel {name}",
    genericError: "Aeth rhywbeth o'i le. Rhowch gynnig arall arni.",
  },
  account: {
    title: "Eich cyfrif",
    roles: "Rolau",
    status: "Statws postio",
  },
  footer: {
    about: "Enw gweithredol yw Môn Connect ar gyfer platfform cymunedol i Ynys Môn.",
    privacy: "Preifatrwydd",
    terms: "Telerau",
    accessibility: "Hygyrchedd",
    contact: "Cysylltu",
    translationNote: "Mae'r geiriad Cymraeg yn aros i gael ei adolygu gan siaradwr Cymraeg rhugl.",
  },
  aboutDemo: {
    title: "Am yr arddangosiad hwn",
    intro:
      "Mae Môn Connect yn cael ei adeiladu ar gyfer Ynys Môn. Arddangosiad cynnar yw'r safle hwn er mwyn i drigolion, sefydliadau a busnesau weld i ble mae'n mynd a helpu i'w siapio.",
    pointsTitle: "Beth ddylech chi ei wybod",
    point1: "Nid yw'r platfform yn fyw. Ni allwch brynu, gwerthu, anfon neges at bobl go iawn na gadael adolygiadau cyhoeddus yma.",
    point2: "Mae aelodau, hysbysebion, busnesau, adolygiadau a hysbysebion enghreifftiol yn ffuglen ac wedi'u marcio'n Demo. Nid yw adolygiadau ffuglennol byth yn defnyddio enwau busnesau go iawn.",
    point3: "Gall enwau lleoedd go iawn a gwybodaeth deithio swyddogol ymddangos lle mae gennym ganiatâd, bob amser gyda'u ffynhonnell a phryd y cawsant eu diweddaru ddiwethaf.",
    point4: "Nid oes dim a roddwch gynnig arno yn yr arddangosiad yn cael ei gario i'r gwasanaeth byw, ac eithrio cofrestriad diddordeb go iawn y byddwch yn dewis ei wneud.",
    cta: "Cofrestrwch eich diddordeb",
  },
  admin: adminCy,
  market: marketCy,
  business: businessCy,
  community: communityCy,
  news: newsCy,
  travel: travelCy,
  reviews: reviewsCy,
  pass: passCy,
  app: appCy,
  photos: photosCy,
  support: supportCy,
  places: placesCy,
  interest: {
    title: "Cofrestrwch eich diddordeb",
    intro:
      "Nid yw Môn Connect yn fyw eto. Gadewch eich e-bost a byddwn yn rhoi gwybod i chi pan fydd yn agor. Nid yw cofrestru'n creu cyfrif.",
    email: "Cyfeiriad e-bost",
    locality: "Eich tref neu bentref",
    interestType: "Mae gen i ddiddordeb fel",
    types: { resident: "Preswylydd neu ymwelydd", business: "Busnes", both: "Y ddau", organisation: "Elusen neu grŵp cymunedol" },
    topics: "Beth fyddech chi'n ei ddefnyddio? (dewisol)",
    earlyAccess: "Gwahoddwch fi i roi cynnig ar Môn Connect yn gynnar (beta preifat)",
    marketing: "Anfonwch ddiweddariadau achlysurol am Môn Connect ataf",
    privacy: "Rwy'n deall sut y bydd fy manylion yn cael eu defnyddio, fel y disgrifir uchod",
    privacyNote:
      "Rydym yn cadw eich e-bost, eich ardal, eich dewisiadau a'r dyddiad y gwnaethoch gofrestru er mwyn rhoi gwybod i chi am lansiad Môn Connect. Nid ydym byth yn eu rhannu na'u gwerthu. Mae gan bob e-bost ddolen i ddad-danysgrifio neu ddileu eich manylion.",
    submit: "Cofrestru diddordeb",
    sent: "Bron yno: gwiriwch eich e-bost a chliciwch y ddolen i gadarnhau. Gall gymryd ychydig funudau i gyrraedd.",
    unavailable:
      "Bydd cofrestru'n agor cyn gynted ag y bydd ein gwasanaeth e-bost wedi'i gysylltu. Dewch yn ôl yn fuan.",
    rateLimited: "Gormod o ymdrechion. Arhoswch am ychydig a rhowch gynnig arall arni.",
    invalid: "Gwiriwch eich cyfeiriad e-bost a'ch bod wedi ticio'r blwch preifatrwydd.",
    verifyTitle: "Yn cadarnhau eich e-bost",
    verified: "Diolch, mae eich e-bost wedi'i gadarnhau. Byddwn mewn cysylltiad pan fydd Môn Connect yn agor.",
    expired: "Mae'r ddolen hon wedi dod i ben. Cofrestrwch eto i gael un newydd.",
    invalidLink: "Nid yw'r ddolen hon yn ddilys, neu mae wedi'i defnyddio'n barod.",
    manageTitle: "Eich cofrestriad diddordeb",
    manageIntro: "Gallwch atal e-byst, neu ddileu popeth sydd gennym am eich cofrestriad.",
    unsubscribe: "Dad-danysgrifio o e-byst",
    delete: "Dileu fy manylion",
    unsubscribed: "Rydych wedi dad-danysgrifio. Ni fyddwn yn anfon e-bost atoch eto oni bai eich bod yn cofrestru eto.",
    deleted: "Mae eich manylion wedi'u dileu.",
    manageFailed: "Doedden ni ddim yn gallu dod o hyd i gofrestriad ar gyfer y ddolen hon. Efallai ei bod wedi'i dileu'n barod.",
  },
  offline: {
    title: "Rydych all-lein",
    body: "Nid yw'r dudalen hon ar gael heb gysylltiad. Nid yw unrhyw beth a ddangosir o'r blaen yn gyfredol: gall amseroedd teithio a rhybuddion yn enwedig fod wedi newid.",
    retry: "Rhoi cynnig arall",
  },
  errors: {
    notFoundTitle: "Heb ddod o hyd i'r dudalen",
    notFoundBody: "Doedden ni ddim yn gallu dod o hyd i'r dudalen honno.",
    backHome: "Yn ôl i'r hafan",
  },
};
