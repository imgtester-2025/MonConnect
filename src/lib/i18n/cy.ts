import { communityCy } from "./community-cy";
import { defibCy } from "./defib-cy";
import { liveMapCy } from "./live-map-cy";
import { helpNearCy } from "./help-near-cy";
import { historyCy } from "./history-cy";
import { exploreCy } from "./explore-cy";
import { spotsCy } from "./spots-cy";
import { searchCy } from "./search-cy";
import { welshCy } from "./welsh-cy";
import { feedbackCy } from "./feedback-cy";
import { legalCy } from "./legal-cy";
import { newsCy } from "./news-cy";
import { travelCy } from "./travel-cy";
import { reviewsCy } from "./reviews-cy";
import { appCy } from "./app-cy";
import { supportCy } from "./support-cy";
import { passCy } from "./pass-cy";
import { photosCy } from "./photos-cy";
import { placesCy } from "./places-cy";
import { bookingsCy } from "./bookings-cy";
import { donationsCy } from "./donations-cy";
import { jobsCy } from "./jobs-cy";
import { listingsCy } from "./listings-cy";
import { visitorsCy } from "./visitors-cy";
import { radioCy } from "./radio-cy";
import { moderationCy } from "./moderation-cy";
import { marketCy } from "./market-cy";
import { adminCy } from "./admin-cy";
import { businessCy } from "./business-cy";
import { advertsCy } from "./adverts-cy";
import { foundingCy } from "./founding-cy";
import { siteNames } from "./config";
import type { Dictionary } from "./en";

// Welsh interface wording. Draft translations: every string must be reviewed by a
// fluent Welsh speaker before launch (spec §1.1). Admins can override any key.
export const cy: Dictionary = {
  meta: {
    siteName: siteNames.cy,
    tagline: "Teithio, bywyd lleol a hysbysebion cymunedol i Ynys Môn",
    description:
      "Teithio byw, llefydd i fwyta ac ymweld â nhw, beth sydd ymlaen, Am Ddim, Ar Werth a busnesau lleol Ynys Môn, yn Gymraeg ac yn Saesneg.",
  },
  nav: {
    home: "Hafan",
    explore: "Crwydro",
    buySell: "Prynu a Gwerthu",
    localInfo: "Gwybodaeth Leol",
    directory: "Cyfeiriadur busnesau",
    travel: "Teithio",
    eatDrink: "Bwyta ac Yfed",
    places: "Llefydd i Ymweld â Nhw",
    sport: "Chwaraeon a Hamdden",
    exploreMap: "Crwydro Môn",
    cameras: "Camerâu Byw",
    freebay: "Am Ddim",
    forSale: "Ar Werth",
    businesses: "Busnesau",
    communities: "Cymunedau",
    whatsOn: "Beth Sydd Ymlaen",
    updates: "Newyddion yr Ynys",
    jobs: "Swyddi",
    defibrillators: "Dod o hyd i ddiffibriliwr",
    learnWelsh: "Dysgu Cymraeg",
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
  search: searchCy,
  language: {
    switchTo: "English",
    switchLabel: "Switch to English",
    current: "Cymraeg",
  },
  demo: {
    badge: "Demo",
  },
  status: {
    notConnected: "Ddim ar gael ar hyn o bryd",
    comingSoon: "Bydd yr adran hon ar gael yn fuan.",
    unavailable: "Ddim ar gael",
    lastUpdated: "Diweddarwyd {time}",
    maintenance: `Mae gwaith cynnal a chadw ar ${siteNames.cy}. Efallai na fydd rhai nodweddion ar gael.`,
  },
  home: {
    heroTitle: "Popeth am Ynys Môn, mewn un lle",
    heroBody:
      "Newyddion teithio, llefydd i fwyta ac ymweld â nhw, digwyddiadau, eitemau am ddim ac ar werth, a busnesau lleol dibynadwy, yn Gymraeg ac yn Saesneg.",
    quick: {
      label: "Adrannau poblogaidd",
      travel: { title: "Teithio Byw", body: "Bysiau, trenau a fferïau" },
      whatsOn: { title: "Beth Sydd Ymlaen", body: "Digwyddiadau'r ynys" },
      freebay: { title: "Am Ddim", body: "Eitemau i'w casglu" },
      business: { title: "Canfod Busnes", body: "Siopau a gwasanaethau" },
    },
    alertsTitle: "Rhybuddion a hysbysiadau",
    alertsEmpty: "Dydy rhybuddion ddim ar gael ar hyn o bryd.",
    slideshow: "Lluniau o Ynys Môn",
    slideOf: "{n} o {total}",
    slidePrevious: "Llun blaenorol",
    slideNext: "Llun nesaf",
    slidePause: "Oedi'r lluniau",
    slidePlay: "Chwarae'r lluniau",
    outTitle: "Darganfod Ynys Môn",
    outBody: "Llefydd i ymweld â nhw, ble i fwyta, beth sydd ymlaen a sut i gyrraedd.",
    ideasTitle: "Syniadau am ddiwrnod allan",
    lifeTitle: "Cymuned a gwasanaethau lleol",
    lifeBody: "Prynwch, gwerthwch a rhowch eitemau, dewch o hyd i fusnesau lleol a darllenwch newyddion diweddaraf yr ynys.",
    communitiesTitle: "Dod o hyd i'ch cymuned",
    communitiesBody: "Gwasanaethau lleol, llwybrau bws a chynghorwyr ar gyfer pob cymuned ar yr ynys.",
    communitiesAll: "Pob cymuned",
    photoCredits: "Lluniau",
    latestListings: "Am Ddim ac Ar Werth diweddaraf",
    latestListingsEmpty: "Dim hysbysebion ar hyn o bryd.",
    featuredEvents: "Beth sydd ymlaen cyn bo hir",
    featuredEventsEmpty: "Dim digwyddiadau i ddod ar hyn o bryd.",
    registerInterestTitle: "Cofrestrwch eich diddordeb",
    registerInterestBody: `Cewch wybod pan fydd ${siteNames.cy} yn agor, neu hawliwch restriad sefydlu am ddim i'ch busnes.`,
    registerInterestCta: "Cofrestru diddordeb",
    followTitle: `Dilynwch ${siteNames.cy}`,
    followBody: "Ffeithiau am yr ynys, cwisiau ac enwau lleoedd, yn Gymraeg a Saesneg.",
    joinTitle: `Ymunwch â ${siteNames.cy}`,
    joinBody: "Crëwch gyfrif am ddim i hysbysebu ar Am Ddim ac Ar Werth, anfon neges at aelodau eraill a rhestru eich busnes.",
    joinCta: "Creu cyfrif",
  },
  modules: {
    travel: { title: "Teithio", body: "Bysiau, trenau, fferïau, ffyrdd, pontydd, parcio a gwefru cerbydau trydan ar draws Ynys Môn ac i Fangor." },
    eatDrink: { title: "Bwyta ac Yfed", body: "Bwytai, tafarndai, caffis, bwyd i fynd a mwy ar draws yr ynys." },
    places: { title: "Llefydd i Ymweld â Nhw", body: "Traethau, cestyll, llwybrau, gwarchodfeydd natur ac atyniadau." },
    sport: { title: "Chwaraeon a Hamdden", body: "Canolfannau hamdden, lawntiau bowlio, golff, clybiau a neuaddau." },
    freebay: { title: "Am Ddim", body: "Rhoi a chasglu eitemau am ddim yn lleol." },
    forSale: { title: "Ar Werth", body: "Prynu a gwerthu'n lleol. Trefnir taliadau'n breifat rhwng aelodau." },
    businesses: { title: "Busnesau", body: "Crefftau, gwasanaethau a siopau ar Ynys Môn ac yn gwasanaethu'r ynys." },
    communities: { title: "Cymunedau", body: "Eich meddygfa, fferyllfa, tîm heddlu, bysiau a chynghorwyr agosaf, ar gyfer pob cymuned ar yr ynys." },
    whatsOn: { title: "Beth Sydd Ymlaen", body: "Sioeau, gwyliau, cerddoriaeth, marchnadoedd, chwaraeon a digwyddiadau diwylliant Cymreig." },
    jobs: { title: "Swyddi", body: "Swyddi gwag lleol, a lle i hysbysebu eich rhai chi." },
    updates: { title: "Newyddion yr Ynys", body: "Hysbysiadau, rhybuddion tywydd swyddogol a phenawdau newyddion lleol." },
    help: { title: "Help", body: `Sut mae ${siteNames.cy} yn gweithio, cyfnewid yn ddiogel a chysylltu â ni.` },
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
    signInSubmit: "Mewngofnodi",
    signUpSubmit: "Creu cyfrif",
    magicLink: "Anfonwch ddolen mewngofnodi ataf yn lle hynny",
    noAccount: "Newydd yma? Crëwch gyfrif",
    haveAccount: "Wedi cofrestru'n barod? Mewngofnodwch",
    checkEmail: "Gwiriwch eich e-bost i gadarnhau eich cyfeiriad, yna mewngofnodwch.",
    approval: {
      before: "Mae angen ein cymeradwyaeth ar gyfrifon newydd cyn y gallant bostio, anfon neges at aelodau neu archebu unrhyw beth. Gallwch fewngofnodi ac edrych o gwmpas wrth aros.",
      beforeEmail: "Byddwn yn anfon cod atoch drwy e-bost. Teipiwch y cod ar y dudalen nesaf a chaiff eich cyfrif ei gymeradwyo'n syth.",
      after: "Gwiriwch eich e-bost i gadarnhau eich cyfeiriad, yna mewngofnodwch. Yna bydd angen ein cymeradwyaeth ar eich cyfrif, a bydd neges ar y safle yn dweud wrthych pan fydd wedi'i gymeradwyo.",
      waiting: "Mae eich cyfrif yn aros am gymeradwyaeth. Gallwch edrych o gwmpas, ond ni allwch bostio, anfon neges at aelodau nac archebu unrhyw beth eto.",
      declined: "Ni chafodd eich cyfrif ei gymeradwyo, felly ni allwch bostio, anfon neges at aelodau nac archebu unrhyw beth.",
      declinedLink: "Darllenwch pam, neu atebwch",
      status: { waiting: "yn aros am gymeradwyaeth", declined: "heb ei gymeradwyo" },
    },
    code: {
      sent: "Rydym wedi anfon cod i {email}. Teipiwch y cod isod i orffen ymuno.",
      needed: "Dydych chi ddim wedi gorffen ymuno eto. Teipiwch y cod a anfonwyd i {email} pan wnaethoch chi gofrestru, neu gofynnwch am un newydd.",
      label: "Cod o'r e-bost",
      submit: "Gorffen ymuno",
      wrong: "Wnaeth y cod hwnnw ddim gweithio. Gwiriwch y cod, neu gofynnwch am un newydd os yw wedi dod i ben.",
      tooMany: "Gormod o geisiadau. Arhoswch bum munud, yna rhowch gynnig arall arni.",
      missing: "Dim e-bost? Edrychwch yn eich ffolder sbam. Os oes gennych gyfrif gyda'r cyfeiriad hwn yn barod, ni chaiff cod ei anfon, felly mewngofnodwch yn lle hynny.",
      resend: "Anfonwch god newydd ataf",
      resent: "Os oes angen cod ar y cyfeiriad hwnnw o hyd, mae un newydd ar ei ffordd. Dim ond y cod diweddaraf sy'n gweithio.",
      wait: "Allwn ni ddim anfon cod arall eto. Arhoswch funud a rhowch gynnig arall arni. Os nad yw hynny'n gweithio, rhowch gynnig arall arni ymhen awr.",
    },
    listingCode: {
      title: "Un cam arall",
      sent: "Rydym wedi anfon cod atoch drwy e-bost ar gyfer yr hysbyseb hon. Teipiwch y cod i gyhoeddi.",
      tooSoon: "Rydym newydd anfon cod atoch ar gyfer yr hysbyseb hon. Teipiwch y cod i gyhoeddi.",
      tooMany: "Allwn ni ddim anfon rhagor o godau heddiw. Mae eich hysbyseb wedi'i chadw fel drafft, felly rhowch gynnig arall arni yfory.",
      failed: "Doedd dim modd anfon y cod. Mae eich hysbyseb wedi'i chadw fel drafft, felly rhowch gynnig arall arni ymhen ychydig funudau.",
      why: "Mae angen cod ar aelodau newydd ar gyfer pob hysbyseb nes i'n tîm ddilysu eu cyfrif.",
      submit: "Cyhoeddi'r hysbyseb",
    },
    magicLinkSent: "Os yw'r cyfeiriad hwnnw wedi'i gofrestru, mae dolen mewngofnodi ar ei ffordd.",
    invalidCredentials: "Nid oedd yr e-bost a'r cyfrinair yn cyfateb. Rhowch gynnig arall arni.",
    notConfigured: "Nid yw cyfrifon ar gael ar hyn o bryd.",
    signupsClosed: "Nid yw cofrestru aelodau ar agor eto. Cofrestrwch eich diddordeb i gael gwybod pan fydd ar agor.",
    invitation: {
      only: `Mae ymuno drwy wahoddiad tra bydd busnesau lleol yn ymuno. Gallwch chi edrych o gwmpas ${siteNames.cy} heb gyfrif. Cofrestrwch eich diddordeb i gael gwybod pan fydd ar agor i bawb.`,
      invalid: "Mae'r ddolen wahoddiad hon wedi'i defnyddio, ei chanslo neu wedi dod i ben. Gofynnwch i ni am un newydd.",
      forBusiness: "Eich gwahoddiad ar gyfer {name}",
      clock: `Os cymerwch chi le busnes sefydlu, fydd eich misoedd am ddim ddim yn dechrau tan y diwrnod y bydd ${siteNames.cy} yn lansio i bawb.`,
    },
    signedInAs: "Wedi mewngofnodi fel {name}",
    genericError: "Aeth rhywbeth o'i le. Rhowch gynnig arall arni.",
    captchaPending: "Arhoswch i'r gwiriad diogelwch orffen, yna rhowch gynnig arall arni.",
    emailLimit: "Ni allwn anfon e-bost arall ar hyn o bryd. Rhowch gynnig arall arni ymhen awr.",
  },
  account: {
    title: "Eich cyfrif",
    roles: "Rolau",
    status: "Statws postio",
  },
  footer: {
    monutsLink: "Gwefan Mônuts (yn agor mewn tab newydd)",
    about: "Gwefan gymunedol Ynys Môn.",
    follow: "Dilynwch ni",
    privacy: "Preifatrwydd",
    terms: "Telerau",
    accessibility: "Hygyrchedd",
    contact: "Cysylltu",
  },
  admin: adminCy,
  market: marketCy,
  moderation: moderationCy,
  business: businessCy,
  adverts: advertsCy,
  founding: foundingCy,
  community: communityCy,
  helpNear: helpNearCy,
  history: historyCy,
  defibs: defibCy,
  liveMap: liveMapCy,
  donations: donationsCy,
  jobs: jobsCy,
  listings: listingsCy,
  visitors: visitorsCy,
  radio: radioCy,
  news: newsCy,
  travel: travelCy,
  reviews: reviewsCy,
  pass: passCy,
  app: appCy,
  photos: photosCy,
  explore: exploreCy,
  spots: spotsCy,
  welsh: welshCy,
  feedback: feedbackCy,
  legal: legalCy,
  support: supportCy,
  places: placesCy,
  bookings: bookingsCy,
  interest: {
    title: "Cofrestrwch eich diddordeb",
    intro: `Gadewch eich cyfeiriad e-bost i gael gwybod pan fydd ${siteNames.cy} yn agor. Nid yw cofrestru'n creu cyfrif.`,
    email: "Cyfeiriad e-bost",
    locality: "Eich tref neu bentref",
    interestType: "Mae gen i ddiddordeb fel",
    types: { resident: "Preswylydd neu ymwelydd", business: "Busnes", both: "Y ddau", organisation: "Elusen neu grŵp cymunedol" },
    topics: "Beth fyddech chi'n ei ddefnyddio? (dewisol)",
    earlyAccess: `Gwahoddwch fi i roi cynnig ar ${siteNames.cy} yn gynnar (beta preifat)`,
    marketing: `Anfonwch ddiweddariadau achlysurol am ${siteNames.cy} ataf`,
    privacy: "Rwy'n deall sut y bydd fy manylion yn cael eu defnyddio, fel y disgrifir uchod",
    privacyNote:
      `Rydym yn cadw eich e-bost, eich ardal, eich dewisiadau a'r dyddiad y gwnaethoch gofrestru er mwyn rhoi gwybod i chi am lansiad ${siteNames.cy}. Nid ydym byth yn eu rhannu na'u gwerthu. Mae gan bob e-bost ddolen i ddad-danysgrifio neu ddileu eich manylion.`,
    submit: "Cofrestru diddordeb",
    sent: "Gwiriwch eich e-bost a dewiswch y ddolen i gadarnhau eich cofrestriad. Gall gymryd ychydig funudau i gyrraedd.",
    unavailable: "Nid yw cofrestru ar gael ar hyn o bryd. Rhowch gynnig arall arni yn nes ymlaen.",
    rateLimited: "Gormod o ymdrechion. Arhoswch am ychydig a rhowch gynnig arall arni.",
    invalid: "Gwiriwch eich cyfeiriad e-bost a'ch bod wedi ticio'r blwch preifatrwydd.",
    verifyTitle: "Yn cadarnhau eich e-bost",
    verified: `Diolch, mae eich e-bost wedi'i gadarnhau. Byddwn mewn cysylltiad pan fydd ${siteNames.cy} yn agor.`,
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
    body: "Nid yw'r dudalen hon ar gael heb gysylltiad. Gall amseroedd teithio a rhybuddion a ddangoswyd yn gynharach fod wedi newid.",
    retry: "Rhoi cynnig arall",
  },
  errors: {
    notFoundTitle: "Heb ddod o hyd i'r dudalen",
    notFoundBody: "Doedden ni ddim yn gallu dod o hyd i'r dudalen honno.",
    backHome: "Yn ôl i'r hafan",
  },
};
