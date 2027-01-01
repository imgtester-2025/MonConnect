import type { adminToolsEn } from "./admin-tools-en";

type Widen<T> = { [K in keyof T]: T[K] extends string ? string : Widen<T[K]> };

// Draft Welsh for the admin centre; to be reviewed by a fluent Welsh speaker.
export const adminToolsCy: Widen<typeof adminToolsEn> = {
  menuOpen: "Agor y ddewislen weinyddu",
  menuClose: "Cau'r ddewislen weinyddu",
  parts: "Rhannau'r dudalen hon",
  viewSite: "Gweld y wefan",
  find: {
    open: "Dod o hyd i dudalen neu osodiad",
    label: "Beth hoffech chi ei wneud?",
    example: "Rhowch gynnig ar “prisiau”, “fferi” neu “Google”",
    none: "Does dim yn cyfateb i “{query}”. Rhowch gynnig ar air byrrach.",
    close: "Cau",
    words: {
      pages: {
        members: "pobl cyfrifon defnyddwyr e-bost gwahardd atal rolau staff",
        messages: "mewnflwch cymorth ateb cysylltu",
        reviews: "sgôr sêr",
        interest: "cofrestru cylchlythyr mynediad cynnar",
        themes: "tymor Nadolig Pasg lliwiau golwg",
        menu: "llywio dolenni trefn aildrefnu ailenwi cuddio grwpiau",
        audit: "hanes newidiadau pwy",
      },
      members: { all: "chwilio gwahardd atal rolau dileu tynnu cyfrif cau", waiting: "cymeradwyo cofrestru newydd ymuno", welcome: "croeso cyfarch neges awtomatig aelodau newydd" },
      moderation: { reports: "cwynion", queue: "cymeradwyo hysbysebion aros" },
      visitors: { visits: "ystadegau traffig gwlad", clicks: "ystadegau gwefan dolenni math o fusnes archebu" },
      feedback: { inbox: "syniadau problemau awgrymiadau cysylltu ffurflen captcha botiau", said: "syniadau cyhoeddus rhestr" },
      bot: { appeals: "rhybuddion adolygiad", decisions: "log dal rhwystro", rules: "rhybuddion gwahardd lluniau AI", words: "rhegi gwaharddedig" },
      commercial: {
        claims: "perchennog dilysu", adverts: "ymgyrchoedd baneri noddwyr", founding: "50 cyntaf misoedd am ddim", prices: "cost haenau ffioedd",
        codes: "hyrwyddo taleb", plans: "am ddim tanysgrifiad", charity: "rhoddion refeniw", businesses: "dyblyg gwahardd dileu tynnu camgymeriad",
      },
      prospects: { directory: "data agored heb eu hawlio tynnu", prospects: "gwahodd cysylltu statws", add: "newydd" },
      communities: {
        services: "ysgolion meddygfeydd mewnforio", helplines: "ffôn Samariaid", advice: "Cyngor ar Bopeth",
        stories: "treftadaeth hanesion", links: "treftadaeth archifau", welsh: "iaith cyrsiau YouTube dosbarthiadau geiriadur", councillors: "cyngor", councils: "clerc",
      },
      news: {
        events: "cymeradwyo beth sydd ymlaen", notices: "rhybuddion ysgrifennu cyhoeddi", live: "cuddio tynnu diweddariadau", upcoming: "beth sydd ymlaen amlygu", posters: "beth sydd ymlaen lluniau delweddau caniatâd", magazine: "Islander Ynyswr cloriau siopau Instagram",
        feeds: "ffynonellau RSS botiau caniatâd", schedule: "amserydd awtomatig",
      },
      jobs: { list: "swyddi gwag cau", feed: "mewnforio" },
      places: { list: "bwytai caffis traethau atyniadau cuddio golygu", explore: "trysorau cudd cymeradwyo parcio prisiau mynediad", bookings: "bwytai archebion", import: "data agored adnewyddu" },
      travel: { ferries: "Caergybi Dulyn cychod amserlen", links: "gwe-gamerâu camerâu parcio tacsis llanw", boards: "trenau gorsafoedd", stops: "bws mewnforio" },
      radio: { tracks: "cerddoriaeth caneuon artistiaid", station: "AzuraCast chwaraewr", switch: "ymlaen i ffwrdd" },
      pass: {
        orders: "argraffu postio", residents: "ceisiadau ffi llythyrau", partners: "cysylltu", options: "prisiau",
        designs: "lluniau", discount: "hysbysebion", visits: "defnydd sganiau",
      },
      settings: {
        switches: "cymeradwyo aelodau Ar Werth Am Ddim cynhyrchion siopau Google peiriannau chwilio Pâl elusen radio ymlaen i ffwrdd", operator: "cwmni cyfreithiol cyfeiriad ICO e-bost", social: "Facebook Instagram TikTok troedyn",
        features: "modiwlau ymlaen i ffwrdd", categories: "gwaharddedig cymeradwyaeth", site: "terfynau uwch", wording: "testun cyfieithiadau Cymraeg",
        alerts: "hysbysu adrodd anghyfreithlon brys e-bost",
      },
      launch: { live: "demo mynd yn fyw", invitations: "gwahodd dolenni busnesau", stage: "cynnal a chadw lansio meddal", readiness: "barod" },
    },
  },
  tools: {
    members: { all: "Pob aelod", waiting: "Yn aros i ymuno", welcome: "Neges groeso" },
    moderation: { reports: "Adroddiadau", queue: "Ciw cymeradwyo" },
    visitors: { visits: "Ymweliadau", clicks: "Cliciau i fusnesau" },
    feedback: { inbox: "Negeseuon", said: "Dywedoch chi, gwnaethon ni" },
    bot: { appeals: "Ceisiadau am adolygiad", decisions: "Beth wnaeth y bot", rules: "Sut mae'n gweithio", words: "Geiriau" },
    commercial: {
      claims: "Hawliadau", adverts: "Hysbysebion", founding: "Cynnig sefydlu", prices: "Prisiau", codes: "Codau disgownt",
      plans: "Cynlluniau am ddim", charity: "Elusen", businesses: "Atal, cyfuno neu dynnu",
    },
    prospects: { directory: "Cyfeiriadur", prospects: "Darpar fusnesau", add: "Ychwanegu busnes" },
    communities: {
      services: "Gwasanaethau", helplines: "Llinellau cymorth", advice: "Banciau bwyd a chyngor", stories: "Hanes",
      links: "Dolenni hanes", welsh: "Dysgu Cymraeg", councillors: "Cynghorwyr", councils: "Cynghorau cymuned",
    },
    news: {
      events: "Digwyddiadau i'w cymeradwyo", notices: "Ysgrifennu hysbysiad", live: "Yn fyw nawr", upcoming: "Digwyddiadau i ddod", posters: "Posteri digwyddiadau", magazine: "Cylchgrawn The Islander", feeds: "Ffrydiau", schedule: "Diweddaru awtomatig",
    },
    jobs: { list: "Pob swydd", feed: "Adzuna" },
    places: { list: "Dod o hyd i le", explore: "Crwydro Môn", bookings: "Archebu bwrdd", import: "Mewnforio" },
    travel: { ferries: "Amseroedd fferi", links: "Dolenni teithio", boards: "Byrddau trenau", stops: "Safleoedd" },
    radio: { tracks: "Traciau", station: "Gorsaf", switch: "Ymlaen neu i ffwrdd" },
    pass: {
      orders: "Archebion", residents: "Preswylwyr", partners: "Busnesau â diddordeb", options: "Cardiau a phrisiau",
      designs: "Cynlluniau", discount: "Gostyngiad partner", visits: "Ymweliadau cerdyn",
    },
    settings: {
      switches: "Prif switshis", operator: "Pwy sy'n rhedeg y safle", alerts: "Rhybuddion e-bost", social: "Dolenni cymdeithasol", features: "Nodweddion",
      categories: "Categorïau", site: "Gosodiadau'r safle", wording: "Geiriad",
    },
    launch: { live: "Demo neu fyw", invitations: "Gwahoddiadau", stage: "Cam a chynnal a chadw", readiness: "Parodrwydd" },
  },
};
