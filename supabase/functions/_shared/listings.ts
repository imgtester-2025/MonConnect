// Which businesses from open data may be offered for the public directory. Pure helpers, shared with unit tests.
//
// A one-person business's name and address can be personal data, and its owner has to be told before they are
// published. Open data doesn't say who is a sole trader, so this errs on the side of holding a business back:
// an administrator can still list one by hand.

export type Hold = "person" | "home" | "not_business" | "off_island";

const company = /\b(ltd|limited|plc|llp|cyf|cyfyngedig|cbc|cic|cio)\b/i;
/** National names, run as shops whoever holds the franchise. */
const chain = /^(the )?(spar|premier|nisa|londis|co-?op|costcutter|domino|mcdonald|sainsbury|morrison|wetherspoon|levi|subway|greggs)\b/i;
const pubTypes = new Set(["pub", "bar"]);

// First names common in Wales. Left out: names that are also place names or everyday words here (Bryn, Glyn, Mona, Holly).
const firstNames = new Set(`aaron abigail adam adrian aimee alan aled alex alexander alice alison alun alwyn alys amanda amelia amy andrea andrew andy angela
angharad anita ann anna anne annette annie anthony anwen april arfon arthur arwel arwen ashley barbara barry becky ben benjamin bernard beryl beth bethan betty
beverley bill billy bob bobby brenda brian bronwen buddug callum cara carl carol caroline carolyn carwyn carys catherine catrin cathy ceri chloe chris christine
christopher claire clair clare clive colin connor craig dafydd dai daisy damian dan daniel danny darren dave david deborah debbie deiniol delyth denise dennis derek
derfel dewi dilwyn dilys donna doreen dorothy dylan ed eddie eddy edward edwin efa eifion eileen eilir einir eirian eirlys elaine eleanor eleri elfed elin elis eluned
elwyn elen elizabeth ellen ellie elliot elliott emily emlyn emma emyr enid eric erin eryl esyllt ethan euros evan ffion fiona frances francis fred gareth garry gary
gavin gaynor gemma geoff geoffrey geraint gerald gerallt gethin gillian glenys gordon graham greg gregory guto gwen gwenda gwenllian gwenno gwilym gwyn gwyneth hannah harri
harry hayley hazel heather hefin helen heledd henry hilary howard huw hywel ian idris ieuan ifan ifor iestyn iolo ioan irene iwan jac jack jackie jacqueline
jacob jake james jamie jan jane janet janice jason jayne jean jeff jeffrey jen jennifer jenny jeremy jess jessica jill jim jimmy jo joan joanna joanne joe john johnny jon jonathan
jordan joseph josh joshua joy joyce judith judy julia julian julie june karen karl kate katherine kathleen kathryn kathy katie katy keith kelly ken kenneth kerry kevin
kieran kim kirsty kyle laura lauren leah lee len leon lesley leslie lewis liam lily linda lisa liz llinos llyr lloyd lois lorraine louise lowri lucy luke lydia lyn lynda lynn lynne
mair maggie malcolm mandy manon marc marcus margaret mari maria marian marie marilyn mark martin martyn mary matt matthew maureen max megan meinir meirion melanie menna mererid
michael michelle mike mirain molly morgan myfanwy nadine nan nana nancy natalie natasha neil nerys nest nia nicholas nick nicki nicky nicola nigel non norman olive oliver olwen
osian owain owen pam pamela pat patricia patrick paul paula pauline peggy pete peter phil philip phillip phyllis rachel ralph raymond rebecca reg rhian rhiannon rhodri rhys
richard rick ricky rita rob robbie robert roberta robin robyn roger ron ronald rosie ross roy russell ruth ryan sally sam samantha samuel sara sarah scott sean
sharon sheila shirley sian simon sioned sion siwan sophie stacey stan stella stephanie stephen steve steven stewart stuart sue susan suzanne tania tanya tegid terence terry
tesni theresa thomas tim timothy tina toby tom tomos tommy tony tracey tracy trefor trevor tudur valerie vanessa vera vic vicky vincent wendy wil will william wyn yvonne zoe`.split(/\s+/));

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[’`]/g, "'").toLowerCase();

/** The name seems to say who runs it: "Karen's Cuts", "Cegin Catrin", "E Williams", "Mr Jones Plumbing". */
export function namesAPerson(name: string): boolean {
  const n = plain(name);
  if (/\b(mr|mrs|miss|ms)\.? [a-z]/.test(n)) return true;
  if (/^(?!y )[a-z][. ] ?([a-z]\.? )?(& [a-z]\.? )?[a-z]{3,}\b/.test(n)) return true;
  // "Sergio's", but not the chains.
  if (chain.test(n)) return false;
  if (/^[a-z]+'s\b/.test(n)) return true;
  const words = n.split(/[^a-z']+/).filter(Boolean);
  return words.some((w, i) => firstNames.has(w.replace(/'s?$/, "")) && !(i > 0 && /^(st|saint|sant|san|king|queen|prince|lord|lady|sir)$/.test(words[i - 1])));
}

const premises = /\b(industrial|business|trade|retail|enterprise|shopping|holiday|caravan|country) (estate|park|centre|units?)\b|\bprecinct\b|\bunit \w|stad ddiwydiannol|parc (diwydiannol|busnes)/i;
/** Street names used by housing estates here rather than shopping streets. */
const housing = /\b\d+\w?\s+(maes|bro|stad|parc|cae|awel|craig|bryn|llain|tal|erw|cil|trem|gwel|ty'n|tyddyn|lon ty)\b|\b(close|drive|newlands park)\b/i;
const road = /\b(street|road|square|terrace|lane|lon|ffordd|stryd|heol|sgwar|avenue|place|row|quay|buildings|hill|bank|crescent|steps|promenade|front|station)\b/i;

export function looksLikeAHome(address: string | null): boolean {
  return !!address && !premises.test(address) && housing.test(plain(address));
}

/** Anglesey postcodes run from LL58 to LL78. */
export function offIsland(postcode: string | null): boolean {
  const m = /^([A-Z]+)(\d+)/.exec(postcode ?? "");
  return !!m && !(m[1] === "LL" && Number(m[2]) >= 58 && Number(m[2]) <= 78);
}

const notABusiness = /\b(church|chapel|capel|eglwys|ysgol|school|hospital|ysbyty|power station|village hall|community centre|canolfan gymuned|neuadd|memorial|raf|royal air force)\b|^m ?v /i;

interface Listed {
  name: string;
  address: string | null;
  postcode: string | null;
}

function shared(row: Listed): Hold | null {
  if (offIsland(row.postcode)) return "off_island";
  return notABusiness.test(plain(row.name)) ? "not_business" : null;
}

/** Trades and callings that are usually one person, often working from home. */
const oneWorker = new Set(["taxi", "driving_school"]);
const bedAndBreakfast = new Set(["guest_house", "apartment", "chalet"]);

export function holdOsm(tags: Record<string, string>, row: Listed): Hold | null {
  const basic = shared(row);
  if (basic) return basic;
  // Sights are mapped as attractions too: burial chambers, viewpoints, sculptures.
  if (tags.tourism === "attraction" && !tags.website && !tags["contact:website"] && !tags.operator && !tags.fee) return "not_business";
  if (company.test(row.name) || chain.test(row.name)) return null;
  if (tags.craft && !["brewery", "distillery", "winery"].includes(tags.craft)) return "home";
  if (oneWorker.has(tags.amenity) || bedAndBreakfast.has(tags.tourism)) return "home";
  if (!pubTypes.has(tags.amenity) && !tags.brand && namesAPerson(row.name)) return "person";
  return looksLikeAHome(row.address) ? "home" : null;
}

export function holdFsa(type: string, row: Listed): Hold | null {
  const basic = shared(row);
  if (basic) return basic;
  if (/supermarket/i.test(type) || /^pub/i.test(type) || company.test(row.name) || chain.test(row.name)) return null;
  if (namesAPerson(row.name)) return "person";
  if (/^mobile caterer|^other catering|^farmers/i.test(type)) return "home";
  // Food made on a unit is a business with premises; elsewhere it is mostly somebody's kitchen.
  if (/^manufacturers/i.test(type)) return premises.test(row.address ?? "") ? null : "home";
  if (/^hotel/i.test(type) && !/\b(hotel|inn|hostel|motel|travelodge|premier inn)\b/i.test(row.name)) return "home";
  if (/^retailers|^takeaway/i.test(type) && !road.test(plain(row.address ?? "")) && !premises.test(row.address ?? "")) return "home";
  return looksLikeAHome(row.address) ? "home" : null;
}
