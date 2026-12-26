import { describe, expect, it } from "vitest";
import { getDictionary } from "@/lib/i18n";
import { closesText, jobProblems, jobState, payText, type JobDraft } from "@/lib/jobs";
import { adzunaLink, adzunaUrl, parseAdzuna, readAdzuna, sameJob, type JobsPlan } from "../../supabase/functions/_shared/jobs";

const en = getDictionary("en");
const cy = getDictionary("cy");

// The shape Adzuna documents at developer.adzuna.com/docs/search, with made-up adverts.
const advert = (id: string, o: Record<string, unknown> = {}) => ({
  id, title: "<strong>Care</strong> Assistant &amp; Driver", description: "Help people at home …", created: "2026-12-20T09:00:00Z",
  redirect_url: `http://www.adzuna.co.uk/jobs/land/ad/${id}?se=abc`, salary_min: 25000, salary_max: 27000, salary_is_predicted: "0",
  contract_type: "permanent", contract_time: "part_time", company: { display_name: `Example Care ${id}` },
  location: { area: ["UK", "Wales", "Isle Of Anglesey", "Holyhead"], display_name: "Holyhead, Isle Of Anglesey" },
  category: { tag: "healthcare-nursing-jobs", label: "Healthcare & Nursing Jobs" }, latitude: 53.3, longitude: -4.63, ...o,
});
const plan: JobsPlan = { started_at: "2026-12-26T00:00:00Z", where: "Anglesey", distance_km: 30, max_days: 45, max_pages: 3 };

describe("reading Adzuna", () => {
  const first = (o = {}) => parseAdzuna({ count: 1, results: [advert("1", o)] })!.jobs[0];

  it("turns an advert into a job", () => {
    expect(first()).toMatchObject({
      ref: "1", title: "Care Assistant & Driver", category: "care", hours: "part_time", contract: "permanent", pay_min: 25000, pay_max: 27000,
      on_island: true, has_town: true, url: "https://www.adzuna.co.uk/jobs/land/ad/1?se=abc",
    });
  });
  it("never shows Adzuna's own guess at the pay, or an hourly rate as a year's", () => {
    expect(first({ salary_is_predicted: "1" })).toMatchObject({ pay_min: null, pay_max: null });
    expect(first({ salary_is_predicted: 1 }).pay_min).toBeNull();
    expect(first({ salary_min: 12.5, salary_max: 13 })).toMatchObject({ pay_min: null, pay_max: null });
  });
  it("knows a town from the island as a whole, and the island from the mainland", () => {
    expect(first({ location: { area: ["UK", "Wales", "Isle Of Anglesey"], display_name: "Isle Of Anglesey, Wales" } })).toMatchObject({ on_island: true, has_town: false });
    expect(first({ location: { area: ["UK", "Wales", "Gwynedd", "Bangor"], display_name: "Bangor, Gwynedd" } })).toMatchObject({ on_island: false, has_town: true });
  });
  it("only accepts Adzuna's own links", () => {
    expect(adzunaLink("https://adzuna.co.uk/x")).toBe("https://adzuna.co.uk/x");
    for (const bad of ["https://adzuna.co.uk.evil.example/x", "https://evil.example/adzuna.co.uk", "javascript:alert(1)", "https://a@adzuna.co.uk/", "", null]) expect(adzunaLink(bad)).toBeNull();
    expect(parseAdzuna({ results: [advert("1", { redirect_url: "https://evil.example/" })] })!.jobs).toEqual([]);
    expect(parseAdzuna({ error: "x" })).toBeNull();
  });
  it("asks for the right search, with the key only in the address to Adzuna", () => {
    const u = new URL(adzunaUrl(plan, 2, "id", "key"));
    expect(u.pathname).toBe("/v1/api/jobs/gb/search/2");
    expect(Object.fromEntries(u.searchParams)).toMatchObject({ app_id: "id", app_key: "key", where: "Anglesey", distance: "30", max_days_old: "45", results_per_page: "50" });
  });

  const pages = (...list: unknown[]) => (page: number) => Promise.resolve({ status: 200, body: list[page - 1] });
  it("counts a read as whole only when every advert was seen", async () => {
    expect(await readAdzuna(plan, pages({ count: 2, results: [advert("1")] }, { count: 2, results: [advert("2")] }))).toMatchObject({ status: "ok", jobs: [{ ref: "1" }, { ref: "2" }] });
    expect((await readAdzuna(plan, pages({ count: 0, results: [] }))).status).toBe("ok");
    const big = { count: 900, results: [advert("1")] };
    expect((await readAdzuna(plan, pages(big, big, big))).status).toBe("partial");
    expect((await readAdzuna(plan, pages({ count: 9, results: [advert("1")] }, { count: 9, results: [] }))).status).toBe("partial");
  });
  it("keeps what it has when a later page fails, and says why when the first one does", async () => {
    const later = await readAdzuna(plan, (n) => (n === 1 ? pages({ count: 9, results: [advert("1")] })(1) : Promise.reject(new Error("down"))));
    expect(later).toMatchObject({ status: "partial", jobs: [{ ref: "1" }] });
    expect(await readAdzuna(plan, () => Promise.resolve({ status: 401, body: null }))).toEqual({ status: "error", error: "Adzuna refused the key" });
    expect(await readAdzuna(plan, () => Promise.reject(new Error("https://api.adzuna.com/?app_key=secret")))).toEqual({ status: "error", error: "Could not reach Adzuna" });
  });
  it("shows a vacancy advertised twice only once", async () => {
    const same = { company: { display_name: "Same Ltd" } };
    const r = await readAdzuna(plan, pages({ count: 2, results: [advert("1", same), advert("2", same)] }));
    expect(r.status === "ok" && r.jobs.length).toBe(1);
  });
});

describe("the same job advertised twice", () => {
  const text = "We are looking for a clerk to join us at our head office. If you've ever tackled a home improvement project, you've probably heard of us.";
  const job = (id: string, o: Record<string, unknown> = {}) => parseAdzuna({ results: [advert(id, { description: text, company: { display_name: "Example Builders Limited" }, ...o })] })!.jobs[0];
  const at = (town: string, latitude: number, longitude: number) => ({ location: { area: ["UK", "Wales", "Isle Of Anglesey", town], display_name: `${town}, Llangefni` }, latitude, longitude });
  const llangefni = job("1", at("Llangefni", 53.256, -4.311));

  it("is one job when only the village, company ending or punctuation differs", () => {
    expect(sameJob(llangefni, job("2", { ...at("Rhosmeirch", 53.274, -4.311), description: text.replaceAll("'", "’"), company: { display_name: "Example Builders Group" }, salary_min: null, salary_max: null }))).toBe(true);
  });
  it("is two jobs when the towns, pay, title, employer or wording differ", () => {
    const near = at("Rhosmeirch", 53.274, -4.311);
    expect(sameJob(llangefni, job("2", at("Holyhead", 53.309, -4.633)))).toBe(false);
    expect(sameJob(llangefni, job("2", { ...near, salary_min: 30000 }))).toBe(false);
    expect(sameJob(llangefni, job("2", { ...near, title: "Senior Care Assistant & Driver" }))).toBe(false);
    expect(sameJob(llangefni, job("2", { ...near, company: { display_name: "Another Firm" } }))).toBe(false);
    expect(sameJob(llangefni, job("2", { ...near, description: `Night shifts. ${text}` }))).toBe(false);
    expect(sameJob(llangefni, job("2", { ...near, latitude: null, longitude: null }))).toBe(false);
  });
  it("is two jobs in the same place when the pay or wording differs", () => {
    expect(sameJob(llangefni, job("2", at("Llangefni", 53.256, -4.311)))).toBe(true);
    expect(sameJob(llangefni, job("2", { ...at("Llangefni", 53.256, -4.311), salary_min: 30000 }))).toBe(false);
    expect(sameJob(llangefni, job("2", { ...at("Llangefni", 53.256, -4.311), description: `Night shifts. ${text}` }))).toBe(false);
  });
  it("is one job further apart when both quote the job number", () => {
    const quoted = { description: `Position: Marine Electrician Job ID: 3459/2 ${text}` };
    expect(sameJob(job("1", { ...quoted, ...at("Holyhead", 53.309, -4.633) }), job("2", { ...quoted, ...at("Gorad", 53.292, -4.56) }))).toBe(true);
  });
  it("never lets a mainland advert hide one on the island", () => {
    const bangor = job("1", { location: { area: ["UK", "Wales", "Gwynedd", "Bangor"], display_name: "Bangor, Gwynedd" }, latitude: 53.228, longitude: -4.14 });
    expect(sameJob(bangor, job("2", at("Menai Bridge", 53.226, -4.165)))).toBe(false);
  });
});

describe("jobs board wording", () => {
  it("writes pay in both languages", () => {
    expect(payText({ pay_min: 13, pay_max: null, pay_period: "hour" }, en)).toBe("£13 an hour");
    expect(payText({ pay_min: 12.5, pay_max: 13, pay_period: "hour" }, cy)).toBe("£12.50 i £13 yr awr");
    expect(payText({ pay_min: 25000, pay_max: 28000, pay_period: "year" }, en)).toBe("£25,000 to £28,000 a year");
    expect(payText({ pay_min: null, pay_max: null, pay_period: null }, en)).toBeNull();
  });
  it("says when a job closes, and that it has", () => {
    expect(closesText("2027-01-09", en, "en", "2026-12-26")).toBe("Closes 9 January");
    expect(closesText("2027-01-09", cy, "cy", "2026-12-26")).toBe("Yn cau 9 Ionawr");
    expect(closesText("2026-12-26", en, "en", "2026-12-26")).toBe("Closes today");
    expect(jobState({ moderation: "published", closes_on: "2026-12-25" }, "2026-12-26")).toBe("ended");
    expect(jobState({ moderation: "published", closes_on: "2026-12-26" }, "2026-12-26")).toBe("published");
    expect(jobState({ moderation: "removed", closes_on: "2026-12-25" }, "2026-12-26")).toBe("removed");
  });
  it("finds problems before a job is sent", () => {
    const good: JobDraft = {
      title: "Chef", employer: "Caffi", description: "Cooking lunches, five days a week.", category: "hospitality", hours: "", contract: "", welsh: "", pay_min: "13", pay_max: "14.50",
      pay_period: "hour", pay_note: "", location_text: "", community: "", apply_url: "", apply_email: "jobs@example.test", apply_phone: "", closes_on: "2027-01-20",
    };
    const p = en.jobs.form.problems;
    const problems = (o: Partial<JobDraft>) => jobProblems({ ...good, ...o }, en, 60, "2026-12-26");
    expect(problems({})).toEqual([]);
    expect(problems({ pay_max: "12" })).toEqual([p.pay]);
    expect(problems({ pay_min: "", pay_max: "12" })).toEqual([p.pay]);
    expect(problems({ pay_min: "£13" })).toEqual([p.pay]);
    expect(problems({ apply_email: "" })).toEqual([p.apply]);
    expect(problems({ apply_url: "http://example.test" })).toEqual([p.url]);
    expect(problems({ closes_on: "2026-12-25" })).toHaveLength(1);
    expect(problems({ closes_on: "2027-02-25" })).toHaveLength(1);
    expect(problems({ title: "", employer: "", description: "Short" })).toEqual([p.title, p.employer, p.description]);
  });
});
