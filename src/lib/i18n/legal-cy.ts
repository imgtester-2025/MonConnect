import { siteNames } from "./config";
import type { legalEn } from "./legal-en";

export const legalCy: typeof legalEn = {
  updated: "Diweddarwyd ddiwethaf 28 Rhagfyr 2026",
  operator: {
    title: `Pwy sy'n rhedeg ${siteNames.cy}`,
    name: "Enw",
    company: "Rhif cwmni",
    address: "Cyfeiriad",
    email: "E-bost",
    ico: "Cofrestriad diogelu data (ICO)",
    pending: "Bydd enw a manylion cyswllt y gweithredwr yn cael eu cyhoeddi yma cyn i'r safle agor i aelodau.",
    failed: "Doedd dim modd llwytho'r manylion cyswllt nawr. Adnewyddwch y dudalen.",
  },
  admin: {
    title: "Pwy sy'n rhedeg y safle",
    intro: "I'w weld gan bawb ar y tudalennau preifatrwydd, telerau a help. Gadewch flwch yn wag i guddio'r llinell honno. Mae angen enw, cyfeiriad ac e-bost cyn i chi agor i aelodau. Os ydych chi'n ei redeg fel unig fasnachwr, defnyddiwch eich enw llawn eich hun, a chyfeiriad lle gall papurau cyfreithiol eich cyrraedd.",
  },
  acceptBefore: "Rwy'n 18 oed neu'n hŷn, ac rwy'n cytuno i'r",
  acceptAnd: "ac wedi darllen yr",
  beforeJoin: {
    title: "Cyn i chi ymuno",
    points: [
      `Rhwng aelodau mae'r cytundebau. Nid ${siteNames.cy} yw'r prynwr na'r gwerthwr, a dydy'r safle ddim yn gwirio eitemau nac aelodau.`,
      "Mae'r arian yn mynd yn syth o'r prynwr i'r gwerthwr, byth drwy'r safle hwn. Allwn ni ddim ei ad-dalu na'i gael yn ôl.",
      "Chi sy'n gyfrifol am yr hyn rydych chi'n ei bostio, ei werthu a'i ddweud.",
      "Gwelwch eitem cyn talu amdani, a chyfarfyddwch mewn lle cyhoeddus.",
    ],
    rights: "Dydy hyn ddim yn cymryd eich hawliau cyfreithiol oddi arnoch.",
    accept: "Rwy'n deall mai rhwng aelodau mae'r cytundebau, ac nad yw'r safle hwn yn trin yr arian nac yn gwirio eitemau",
  },
  privacy: {
    title: "Hysbysiad preifatrwydd",
    intro: "Beth rydyn ni'n ei gasglu, pam, a beth allwch chi ofyn i ni ei wneud. Dydyn ni ddim yn gwerthu eich manylion, nac yn defnyddio cwcis tracio na hysbysebu.",
    sections: {
      collect: {
        title: "Beth rydyn ni'n ei gasglu",
        points: [
          "Eich cyfrif: cyfeiriad e-bost, enw arddangos, tref neu bentref, iaith, a'r dyddiad y cytunoch chi i'n telerau. Mae eich cyfrinair yn cael ei storio ar ffurf gudd, felly all neb ei ddarllen.",
          "Yr hyn rydych chi'n ei bostio: hysbysebion, lluniau, digwyddiadau, adolygiadau a thudalennau busnes. Mae'r rhain yn gyhoeddus, gyda'ch enw arddangos neu enw eich busnes, a gall peiriannau chwilio fel Google eu rhestru. Mae eich tudalen proffil aelod yn cael ei chadw allan o beiriannau chwilio.",
          "Busnesau lleol rydyn ni'n eu rhestru: enw, math, cyfeiriad a gwefan, o OpenStreetMap a'r Asiantaeth Safonau Bwyd, nes i'r busnes ymuno. Os yw eich busnes chi yno, gallwch ei dynnu o'i dudalen heb gyfrif. Rydyn ni'n cadw'r enw a'r lle fel na fyddwn yn ei restru eto.",
          "Swyddi rydych chi'n eu postio: yr hysbyseb, gyda'r cyfeiriad e-bost, y rhif ffôn neu'r cyfeiriad gwe a rowch ar gyfer ceisiadau. Gall unrhyw un weld y rhain nes i'r swydd gau.",
          "Negeseuon rhwng aelodau, a negeseuon i'n tîm. Dim ond ar ôl i rywun roi gwybod am neges rhwng aelodau y gall ein cymedrolwyr ei gweld.",
          "Os ydych chi'n ein talu: Stripe sy'n cymryd manylion eich cerdyn, nid ni. Rydyn ni'n cadw'r swm, y dyddiad a beth oedd y taliad.",
          "Os ydych chi'n cofrestru eich diddordeb: eich e-bost, eich ardal a'ch dewisiadau. Rydyn ni hefyd yn cadw ffurf gudd o'ch cyfeiriad rhyngrwyd i atal camddefnydd.",
          "Os ydych chi'n anfon adborth atom: eich neges, a'ch enw a'ch e-bost os ydych chi'n eu rhoi. Dim ond ni sy'n ei ddarllen. Rydyn ni hefyd yn cadw ffurf gudd o'ch cyfeiriad rhyngrwyd am ddau ddiwrnod i atal camddefnydd. Os gweithredwn ar eich syniad, efallai y byddwn yn dweud hynny ar y safle yn ein geiriau ein hunain, heb eich enw.",
          "Os ydych chi'n anfon cerddoriaeth atom ar gyfer y radio: y recordiad, eich enw, y caniatâd a roesoch a phryd. Gall y teitl, enw'r artist, o ble rydych chi'n dod a'ch dolen fod yn gyhoeddus. Rydyn ni'n cadw cofnod o'r caniatâd ar ôl i drac gael ei dynnu'n ôl.",
          "Ymweliadau: faint sydd, pa adrannau sy'n cael eu hagor, y math o wefan y daeth pobl ohoni (fel Facebook neu Google), y math o ddyfais, yr iaith a'r wlad. Daw'r wlad o'ch cysylltiad rhyngrwyd; dydyn ni ddim yn canfod eich tref. Rydyn ni hefyd yn cyfrif cliciau i wefan neu dudalen archebu pob busnes. Cyfansymiau yw'r rhain. Dydyn ni ddim yn cadw eich cyfeiriad rhyngrwyd nac yn cysylltu ymweliad na chlic â chi na'ch cyfrif.",
          "Cofnodion cymedroli: adroddiadau, gwiriadau awtomatig, penderfyniadau a'r rhesymau drostyn nhw, unrhyw rybuddion ar eich cyfrif, a'r hyn rydych chi'n ei ddweud os ydych chi'n gofyn am adolygiad.",
        ],
        charityPoints: [
          "Os ydych chi'n rhoi i'n helusen: Stripe a'r elusen sy'n cymryd eich manylion, nid ni. Rydyn ni'n cadw'r swm a'r dyddiad, heb eich enw.",
        ],
        cardPoints: [
          "Ceisiadau am Gerdyn Pâl preswylydd: eich enw a'ch cyfeiriad cartref, a sut y gwnaethoch ei brofi. Os ydych chi'n dangos dogfen i ni, rydyn ni'n edrych arni ac yn ei rhoi yn ôl. Dydyn ni byth yn ei chopïo nac yn ei storio.",
          "Archebion Cerdyn Pâl: yr enw ar gyfer y cerdyn a'r cyfeiriad i'w bostio iddo. Pan fydd busnes yn sganio eich cerdyn ac yn cofnodi gostyngiad, rydyn ni'n cadw'r dyddiad a'r busnes.",
          "Os yw eich busnes yn cofrestru diddordeb yn y Cerdyn Pâl: eich syniad am gynnig, y dyddiad, ac a ydyn ni wedi cysylltu â chi. Rydyn ni'n defnyddio manylion eich busnes neu e-bost eich cyfrif i gysylltu â chi amdano. Gallwch dynnu'n ôl unrhyw bryd a byddwn yn ei ddileu.",
        ],
      },
      why: {
        title: "Pam rydyn ni'n ei ddefnyddio",
        points: [
          "I roi'r gwasanaeth y gwnaethoch chi gofrestru ar ei gyfer: eich cyfrif, postiadau, negeseuon ac unrhyw beth rydych chi'n ei archebu (ein contract gyda chi).",
          "I gadw'r safle'n ddiogel, atal twyll a delio ag adroddiadau (ein buddiannau dilys a'n dyletswyddau cyfreithiol).",
          "I weld sut mae'r wefan yn cael ei defnyddio a'i gwella (ein buddiannau dilys). Dim ond cyfansymiau rydyn ni'n eu defnyddio.",
          "I ddarllen adborth a gweithredu arno, ac ateb os gofynnwch i ni (ein buddiannau dilys).",
          "I gadw cofnodion taliadau ar gyfer treth (dyletswydd gyfreithiol).",
          `I anfon newyddion am ${siteNames.cy} atoch, dim ond os gwnaethoch chi ofyn amdano (eich caniatâd, y gallwch ei dynnu'n ôl unrhyw bryd).`,
        ],
      },
      share: {
        title: "Pwy sy'n ein helpu i'w redeg",
        points: [
          "Supabase sy'n storio'r gronfa ddata, y cyfrifon a'r lluniau. Unlimited Web Hosting UK sy'n cynnal y wefan.",
          "Os ydych chi'n ein talu â cherdyn, Stripe sy'n trin y taliad. Resend sy'n anfon ein negeseuon e-bost. Os yw ffurflen yn dangos gwiriad diogelwch, Cloudflare sy'n ei ddarparu, ac mae'n gweld eich cyfeiriad rhyngrwyd a manylion eich porwr i wahaniaethu rhwng pobl a robotiaid.",
          "Daw rhai swyddi o Adzuna. Does dim byd amdanoch chi'n cael ei anfon at Adzuna oni bai eich bod yn agor un, sy'n mynd â chi i'w gwefan.",
          "Mae mapiau'n llwytho o OpenStreetMap, sy'n gweld eich cyfeiriad rhyngrwyd a'r ardal rydych chi'n edrych arni pan fyddwch chi'n agor un. Ar fap byw, gall honno fod yr ardal o'ch cwmpas. Os gofynnwch am gyfarwyddiadau, eich ap mapiau eich hun sy'n eu rhoi.",
          "Os ydych chi'n chwarae'r radio, daw'r sain o'n cwmni ffrydio, sy'n gweld eich cyfeiriad rhyngrwyd tra byddwch chi'n gwrando.",
          "Ar gyfer y tywydd, rydyn ni'n anfon y lle a ddewiswch, neu eich lleoliad o fewn tua chilometr, at MET Norway heb ddim sy'n eich adnabod.",
          "Gall rhai o'r cwmnïau hyn drin data y tu allan i'r DU. Pan fyddan nhw, mae'r gyfraith yn gofyn am fesurau diogelu.",
          "Os bydd cwmni'n cymryd drosodd y gwaith o redeg y safle gennym ni, byddai eich manylion yn mynd iddo er mwyn i'ch cyfrif barhau. Byddem yn dweud wrthych o leiaf 30 diwrnod cyn hynny.",
          "Dim ond pan fydd y gyfraith yn gofyn neu'n caniatáu y byddwn ni'n rhannu manylion gyda'r heddlu neu reoleiddiwr.",
        ],
      },
      automatic: {
        title: "Gwiriadau a phenderfyniadau awtomatig",
        points: [
          "Pan fyddwch chi'n postio hysbyseb, digwyddiad neu adolygiad, mae gwiriad awtomatig yn chwilio am gynnwys rhywiol, rhegi, arfau, cyffuriau a meddyginiaethau, anifeiliaid byw a thwyll. Mae hefyd yn gwirio enwau arddangos a thudalennau busnes.",
          "Gall wrthod postiad, rhoi rhybudd ar eich cyfrif, gwneud i'ch postiadau aros am gymeradwyaeth, neu eich gwahardd, i gyd heb i berson benderfynu. Mae'r telerau'n esbonio sut mae rhybuddion yn gweithio.",
          "Rydyn ni'n dweud wrthych chi bob tro ac yn rhoi'r rheswm. Gallwch ofyn am adolygiad o'ch cyfrif a dweud eich ochr chi, a bydd person yn edrych eto, gyda'r hawl i newid y penderfyniad, ac yn ateb o fewn mis.",
          "Ar gyfer rhai hysbysebion rydyn ni hefyd yn defnyddio Claude, AI a wnaed gan Anthropic, cwmni yn UDA. Rydyn ni'n anfon geiriad, pris, categori a lluniau'r hysbyseb. Dydyn ni ddim yn anfon eich enw, eich e-bost na manylion eich cyfrif.",
          "Dydy gwiriadau awtomatig byth yn darllen negeseuon rhwng aelodau.",
        ],
      },
      device: {
        title: "Beth rydyn ni'n ei gadw ar eich dyfais",
        points: [
          "Eich mewngofnodiad, eich iaith, y llefydd rydych chi'n eu cadw yn Fy nghanllaw, a ydych chi wedi cau'r neges osod, thema dymhorol bresennol y safle, a thudalennau a welwyd yn ddiweddar ar gyfer pan fyddwch chi all-lein.",
          "Y lle a ddewiswch ar gyfer y tywydd. Os ydych chi'n defnyddio eich lleoliad, rydyn ni'n ei gadw o fewn tua chilometr.",
          "Os ydych chi'n agor y map diffibrilwyr: copi o'r rhestr gyhoeddus, fel ei fod yn dal i weithio heb signal. Dydy eich lleoliad ar hwn nac ar unrhyw fap byw arall byth yn cael ei anfon atom ni na'i gadw.",
          "Mae'r rhain yn gwneud i'r safle weithio fel y gofynnoch chi, felly does dim baner cwcis. Gallwch eu clirio yng ngosodiadau eich porwr.",
          "Rydyn ni'n cyfrif ymweliadau, cliciau i wefannau busnesau, a pha mor aml mae hysbysebion yn cael eu gweld a'u clicio, heb storio dim ar eich dyfais na'i gysylltu â chi. Gallwch ofyn i ni beidio â chyfrif eich ymweliadau a'ch cliciau i wefannau, ymhellach i lawr y dudalen hon. Os gwnewch chi, rydyn ni'n cadw'r dewis hwnnw ar eich dyfais.",
        ],
      },
      keep: {
        title: "Am faint rydyn ni'n ei gadw",
        points: [
          "Eich cyfrif, postiadau a negeseuon: nes i chi ofyn i ni eu dileu.",
          "Swyddi rydych chi'n eu postio: wedi'u dileu 90 diwrnod ar ôl iddyn nhw gau.",
          "Cofnodion unrhyw daliadau: chwe blynedd ar ôl diwedd y flwyddyn dreth.",
          "Cofrestriadau diddordeb: nes i chi eu dileu, neu 12 mis ar ôl lansio.",
          "Adborth: 12 mis, neu nes i chi ofyn i ni ei ddileu.",
          "Ymweliadau: mae cod ar hap ar gyfer pob ymweliad yn cael ei ddileu o fewn awr i'r ymweliad ddod i ben. Mae'r cyfansymiau'n cael eu cadw am ddwy flynedd.",
          "Cofnodion penderfyniadau cymedroli a gweithredoedd staff: hyd at chwe blynedd. Gwiriadau awtomatig na ddaeth o hyd i ddim: 90 diwrnod.",
        ],
        cardPoints: [
          "Ceisiadau am gerdyn preswylydd: mae eich cyfeiriad llawn yn cael ei ddileu ar ôl i ni benderfynu. Rydyn ni'n cadw eich cod post fel nad oes rhaid i chi ei brofi eto wrth adnewyddu. Mae ceisiadau heb eu gorffen yn cael eu dileu ar ôl ychydig fisoedd.",
          "Cyfeiriadau danfon cardiau: yn cael eu clirio ar ôl i'ch cerdyn gael ei bostio ac i unrhyw broblem gael ei datrys.",
        ],
      },
      rights: {
        title: "Eich hawliau",
        points: [
          "Gallwch ofyn am gopi o'ch manylion, neu ofyn i ni eu cywiro, eu dileu, eu symud neu roi'r gorau i'w defnyddio. Cysylltwch â ni gan ddefnyddio'r manylion ar y dudalen hon a byddwn ni'n ateb o fewn mis.",
          "I gau eich cyfrif, ysgrifennwch atom o'r cyfeiriad e-bost y gwnaethoch chi gofrestru ag ef, neu anfonwch neges at y tîm o'ch cyfrif.",
          "Os ydych chi'n anhapus â sut rydyn ni wedi trin eich manylion, rhowch wybod i ni yn gyntaf. Gallwch hefyd gwyno i Swyddfa'r Comisiynydd Gwybodaeth yn ico.org.uk neu ar 0303 123 1113.",
        ],
      },
    },
  },
  terms: {
    title: "Telerau defnyddio",
    intro: `Dyma'r rheolau ar gyfer defnyddio ${siteNames.cy}. Nid ydynt yn effeithio ar eich hawliau cyfreithiol. Ystyr “ni” yw'r person neu'r cwmni a enwir ar ddiwedd y dudalen hon.`,
    sections: {
      account: {
        title: "Eich cyfrif",
        points: [
          "Rhaid i chi fod yn 18 oed neu'n hŷn i gael cyfrif.",
          "Rhowch fanylion cywir, cadwch eich cyfrinair i chi'ch hun, a defnyddiwch un cyfrif.",
          "Efallai y bydd angen ein cymeradwyaeth ar gyfrif newydd cyn y gall bostio, anfon neges at aelodau neu archebu unrhyw beth, a gallwn wrthod un. Os gwnawn ni, byddwn yn dweud pam a gallwch ateb. Nid yw cymeradwyo cyfrif yn golygu ein bod wedi gwirio pwy yw'r aelod.",
          "Gallwch gau eich cyfrif unrhyw bryd drwy gysylltu â ni.",
        ],
      },
      post: {
        title: "Yr hyn rydych chi'n ei bostio",
        points: [
          "Chi sy'n gyfrifol am yr hyn rydych chi'n ei bostio. Rhaid iddo fod yn wir, yn gyfreithlon ac yn eiddo i chi ei rannu.",
          `Chi sy'n dal i fod yn berchen arno, ac rydych chi'n gadael i ni ei ddangos ar ${siteNames.cy} tra bydd wedi'i bostio.`,
          "Peidiwch â phostio dim sy'n anghyfreithlon, yn fygythiol, yn atgas, yn sarhaus, yn rhywiol, yn gamarweiniol neu'n dwyllodrus, na manylion preifat rhywun arall. Peidiwch â rhegi, os gwelwch yn dda.",
          "Mae rhai pethau na ellir eu hysbysebu o gwbl, fel arfau, meddyginiaethau, alcohol, tybaco ac anifeiliaid byw.",
          "Rhaid i swyddi fod yn rhai go iawn, talu o leiaf yr isafswm cyflog a dilyn cyfraith cydraddoldeb. Chewch chi ddim codi tâl ar bobl i wneud cais nac i ddechrau. Rydyn ni'n gwirio pob un cyn iddi ymddangos. Rhyngoch chi a'r cyflogwr mae'r cais.",
          "Rhaid i adolygiadau ddisgrifio profiad go iawn a gawsoch chi. All busnesau ddim talu i'w newid na'u tynnu.",
        ],
      },
      members: {
        title: "Prynu, gwerthu a rhoi",
        points: [
          "Rhwng y ddau aelod yn unig mae cytundeb. Nid ni yw'r gwerthwr, y prynwr nac asiant i'r naill na'r llall, a dydyn ni ddim yn gwirio eitemau, na bod aelodau'n bwy maen nhw'n dweud ydyn nhw.",
          `Mae'r arian yn mynd yn syth o'r prynwr i'r gwerthwr, neu drwy gwmni talu neu escrow y mae'r ddau ohonoch yn ei ddewis. Dydy'r arian byth yn mynd drwy ${siteNames.cy}, felly allwn ni ddim ei ddal, ei ad-dalu na'i gael yn ôl.`,
          "Os ydych chi'n defnyddio cwmni escrow, ei delerau a'i ffioedd ei hun sy'n berthnasol. Dydyn ni ddim yn rhedeg nac yn argymell un.",
          "Os ydych chi'n gwerthu neu'n rhoi rhywbeth, rhaid iddo fod yn eiddo i chi, yn ddiogel ac yn gyfreithlon i'w werthu. Disgrifiwch ef yn onest, gan gynnwys unrhyw ddiffygion.",
          "Os yw rhywbeth yn ddiffygiol, yn anniogel, yn hwyr, heb fod fel y disgrifiad neu heb ei dalu amdano, datryswch hynny gyda'r aelod arall. Rhowch wybod i ni hefyd, er mwyn i ni edrych ar ei gyfrif.",
          "Gwelwch eitem cyn talu amdani, a dilynwch ein cyngor ar gyfnewid yn ddiogel.",
          "Os ydych chi'n gwerthu fel busnes, rhaid i chi dicio “Rwy'n gwerthu fel busnes” ar yr hysbyseb a dilyn cyfraith defnyddwyr.",
        ],
      },
      strikes: {
        title: "Gwiriadau awtomatig a rhybuddion",
        points: [
          "Mae postiadau'n cael eu gwirio'n awtomatig pan fyddwch chi'n eu hanfon. Os yw un yn amlwg yn torri ein rheolau ar gynnwys rhywiol, rhegi, arfau, cyffuriau, anifeiliaid byw neu dwyll, dydyn ni ddim yn ei gyhoeddi ac rydyn ni'n rhoi rhybudd ar eich cyfrif. Os nad yw'r gwiriad yn siŵr, person sy'n penderfynu a does dim rhybudd.",
          "Rhybudd yn unig yw'r cyntaf. Ar ôl dau, bydd eich postiadau'n aros am gymeradwyaeth. Ar ôl tri, bydd eich cyfrif yn cael ei wahardd. Mae rhybudd yn para 12 mis.",
          "Gall ein tîm hefyd roi rhybudd, neu gyfyngu ar gyfrif ar unwaith am rywbeth difrifol.",
          "Rydyn ni'n dweud wrthych chi am bob rhybudd a pham. Os ydych chi'n meddwl bod un yn anghywir, dewiswch “Gofyn am adolygiad” yn eich cyfrif. Bydd person yn edrych arno ac yn ateb o fewn mis.",
        ],
      },
      report: {
        title: "Adroddiadau, tynnu cynnwys ac apeliadau",
        points: [
          "Defnyddiwch y botwm Rhoi gwybod ar hysbyseb, swydd neu neges, neu cysylltwch â ni. Does dim angen cyfrif i anfon e-bost atom am gynnwys anghyfreithlon.",
          "Rydyn ni'n edrych ar bob adroddiad. Rydyn ni'n tynnu cynnwys anghyfreithlon cyn gynted ag y gallwn ar ôl dod i wybod amdano, a gallwn ddweud wrth yr heddlu.",
          "Gallwn dynnu postiadau, neu gyfyngu neu gau cyfrifon, sy'n torri'r rheolau hyn.",
          "Os ydyn ni'n tynnu rhywbeth o'ch eiddo, neu os ydych chi'n meddwl bod penderfyniad yn anghywir, dywedwch wrthym pam a byddwn ni'n edrych arno eto ac yn ateb.",
        ],
      },
      plans: {
        title: "Cynlluniau busnes a hysbysebion",
        points: [
          "Os ydych chi'n prynu cynllun, mae'r pris yn cael ei ddangos cyn i chi dalu. Mae cynlluniau misol a blynyddol yn adnewyddu ar eu pen eu hunain nes i chi ganslo.",
          "Gallwch ganslo unrhyw bryd o'ch tudalen fusnes. Rydych chi'n cadw'r cynllun tan ddiwedd y cyfnod rydych chi wedi talu amdano, a dydyn ni ddim yn ad-dalu rhan o gyfnod oni bai mai ni sydd ar fai.",
          "Mae hysbysebion yn cael eu gwirio cyn ymddangos, ac maen nhw bob amser wedi'u nodi fel rhai noddedig. Os byddwn ni'n gwrthod un, byddwn ni'n dweud pam er mwyn i chi ei newid.",
          "Dydy talu byth yn newid sgoriau, adolygiadau na phenderfyniadau cymedroli.",
        ],
      },
      card: {
        title: "Cerdyn Pâl",
        points: [
          "Mae'r cerdyn preswylydd i bobl sydd â'u cartref ar Ynys Môn. Rydyn ni'n gwirio eich cyfeiriad yn gyntaf, a gallwn ganslo cerdyn os oedd y manylion yn anghywir neu os byddwch chi'n symud i ffwrdd.",
          "Mae cerdyn i un person a does dim modd ei fenthyg na'i werthu.",
          "Os oes pris neu ffi, mae'n cael ei ddangos cyn i chi archebu neu wneud cais. Rydych chi'n talu unwaith, a dydy'r cerdyn ddim yn adnewyddu ar ei ben ei hun.",
          "Gallwch ganslo o fewn 14 diwrnod i archebu am ad-daliad llawn, cyn belled nad yw'ch cerdyn wedi'i argraffu eto. Mae cardiau'n cael eu hargraffu gyda'ch enw, felly allwn ni ddim ad-dalu un am newid meddwl ar ôl hynny.",
          "Os yw'ch cerdyn yn ddiffygiol, yn anghywir neu ddim yn cyrraedd, byddwn ni'n ei amnewid neu'n ei ad-dalu.",
          "Mae ad-daliadau'n mynd yn ôl i'r cerdyn y gwnaethoch chi dalu ag ef, o fewn 14 diwrnod i ni gytuno arnyn nhw.",
          "Mae pob busnes yn penderfynu ar ei gynnig ei hun a gall ei newid. Mae tudalen y Cerdyn Pâl yn dangos y cynigion cyfredol.",
        ],
      },
      donations: {
        title: "Rhoddion i'n helusen",
        points: [
          "Mae rhodd yn anrheg gennych chi i'r elusen a enwir ar y dudalen. Mae'n cael ei thalu'n uniongyrchol i'r elusen, heblaw ffi gerdyn Stripe.",
          "Mae rhoddion yn daliadau untro a dydyn nhw ddim yn adnewyddu. Os byddwch chi'n rhoi trwy gamgymeriad, cysylltwch â ni a byddwn ni'n gofyn i'r elusen eich ad-dalu.",
        ],
      },
      info: {
        title: "Gwybodaeth ar y safle",
        points: [
          "Mae amseroedd bysiau a threnau, rhybuddion tywydd, rhybuddion ffyrdd a phontydd, manylion agor, sgoriau hylendid a hysbysebion swyddi Adzuna yn dod gan sefydliadau eraill a gallan nhw newid. Gwiriwch gyda nhw cyn dibynnu arnyn nhw.",
          "Rydyn ni'n gweithio i gadw'r safle i redeg ond allwn ni ddim addo y bydd ar gael bob amser.",
        ],
      },
      law: {
        title: "Cyfrifoldeb a'r gyfraith",
        points: [
          "Rydyn ni'n gyfrifol am golled rydyn ni'n ei hachosi drwy dorri'r telerau hyn neu beidio â chymryd gofal rhesymol, os oedd modd ei rhagweld.",
          "Dydyn ni ddim yn gyfrifol am gytundebau rhwng aelodau, nac am yr hyn y mae aelodau'n ei bostio, ei werthu neu ei wneud, oni bai mai ni achosodd y golled yn un o'r ffyrdd hynny neu fod y gyfraith yn dweud ein bod ni'n gyfrifol.",
          "Os ydych chi'n torri'r telerau hyn neu'r gyfraith a bod hynny'n costio arian i ni, gallwn ofyn i chi dalu swm teg yn ôl am yr hyn rydyn ni wedi'i golli.",
          "Os ydych chi'n defnyddio'r safle ar gyfer busnes, dydyn ni ddim yn gyfrifol am golli elw, gwerthiant na chwsmeriaid.",
          "Does dim byd yma'n cyfyngu ar gyfrifoldeb am farwolaeth neu anaf a achosir gan esgeulustod, am dwyll, nac ar eich hawliau fel defnyddiwr.",
          "Cyfraith Cymru a Lloegr sy'n berthnasol. Os ydych chi'n byw mewn rhan arall o'r DU gallwch hefyd ddefnyddio eich llysoedd lleol.",
          "Gall cwmni neu gwmni buddiannau cymunedol gymryd drosodd y gwaith o redeg y safle gennym ni. Byddem yn dweud wrth aelodau o leiaf 30 diwrnod cyn hynny, byddech yn cadw'r un hawliau, a gallech gau eich cyfrif yn gyntaf.",
          "Os byddwn ni'n newid y telerau hyn mewn ffordd sy'n bwysig, byddwn ni'n dweud wrth aelodau cyn i'r newid ddod i rym.",
        ],
      },
    },
  },
  help: {
    title: "Help a chysylltu",
    intro: "Atebion i gwestiynau cyffredin, a sut i gysylltu â ni.",
    contactTitle: "Cysylltu â ni",
    contactMember: "Anfonwch neges at y tîm o'ch cyfrif",
    contactNote: "Gall aelodau anfon neges at y tîm o'u cyfrif. Gall unrhyw un ddefnyddio'r manylion cyswllt isod.",
    emergency: "Nid gwasanaeth brys ydyn ni. Mewn argyfwng ffoniwch 999.",
    sections: {
      join: {
        title: "Ymuno",
        points: [
          "Gallwch edrych o gwmpas heb gyfrif. Mae angen un arnoch i bostio, anfon neges, adolygu neu gadw chwiliadau.",
          "Heb gael yr e-bost cadarnhau? Edrychwch yn eich ffolder sbam yn gyntaf, yna cysylltwch â ni.",
          "Wedi anghofio'ch cyfrinair? Dewiswch “Anfonwch ddolen mewngofnodi ataf yn lle hynny” ar y dudalen fewngofnodi.",
        ],
      },
      list: {
        title: "Rhoi a gwerthu",
        points: [
          "Mae Am Ddim ar gyfer pethau rydych chi'n eu rhoi. Mae Ar Werth ar gyfer pethau â phris. Mae'r ddau am ddim i'w defnyddio.",
          "Mae hysbysebion yn cael eu gwirio pan fyddwch chi'n eu cyhoeddi. Mae rhai'n aros i berson edrych arnyn nhw, yn aml oherwydd bod ganddyn nhw luniau.",
          "Nodwch fod eitem wedi mynd pan fydd wedi'i chasglu, fel bod pobl yn rhoi'r gorau i holi.",
        ],
      },
      business: {
        title: "Busnesau",
        points: [
          "Mae rhestriad sylfaenol am ddim. Ychwanegwch eich busnes o'ch cyfrif.",
          "Oes manylyn anghywir am eich busnes neu am le? Dywedwch wrthym a byddwn ni'n ei wirio.",
        ],
      },
      wrong: {
        title: "Rhywbeth o'i le?",
        points: [
          "Wedi cael rhybudd nad ydych chi'n cytuno ag ef? Agorwch eich cyfrif a dewis “Gofyn am adolygiad”.",
          "Defnyddiwch Rhoi gwybod ar hysbyseb neu neges. Mae adroddiadau'n breifat.",
          "Os ydych chi wedi colli arian i dwyll, cysylltwch â'ch banc, yna Report Fraud ar 0300 123 2040 neu yn reportfraud.police.uk.",
        ],
      },
    },
  },
};
