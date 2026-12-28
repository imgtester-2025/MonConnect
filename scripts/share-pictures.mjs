// Draws the pictures shown when a page is shared (public/images/share), from the titles and photos in src/lib/share.ts.
// The words in each picture are recorded in src/lib/share-pictures.json, so a unit test can say when one is out of date.
// Usage: npm run build && npm run share-pictures        (the build supplies the site's fonts)
//        npm run share-pictures -- travel whats-on      (only those pages)
//        Uses installed Chrome; set CHROME_PATH for another Chromium.
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";
import { createServer } from "vite";

const root = new URL("..", import.meta.url).pathname;
const record = `${root}src/lib/share-pictures.json`;
const vite = await createServer({ configFile: `${root}vitest.config.ts`, root, logLevel: "error", server: { middlewareMode: true, ws: false }, appType: "custom" });
const { sharePages, shareTitle, shareFile, SHARE_SIZE } = await vite.ssrLoadModule("/src/lib/share.ts");
const { photos } = await vite.ssrLoadModule("/src/lib/photos.ts");
const { siteNames, locales } = await vite.ssrLoadModule("/src/lib/i18n/config.ts");
await vite.close();

const wanted = process.argv.slice(2);
const unknown = wanted.filter((k) => !(k in sharePages));
if (unknown.length) throw new Error(`Not in src/lib/share.ts: ${unknown.join(", ")}`);

const dataUrl = async (file, type) => `data:${type};base64,${(await readFile(file)).toString("base64")}`;
const escape = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

// next/font keeps the site's own Fredoka and Nunito in the build, one file per alphabet.
async function fontFaces() {
  const dir = `${root}out/_next/static/css/`;
  const css = (await Promise.all((await readdir(dir)).filter((f) => f.endsWith(".css")).map((f) => readFile(dir + f, "utf8")))).join("");
  const faces = [...new Set(css.match(/@font-face\{[^}]*font-family:(?:Fredoka|Nunito);[^}]*\}/g) ?? [])];
  if (!faces.length) throw new Error("No fonts in out/. Run npm run build first.");
  return (await Promise.all(faces.map(async (face) => {
    const file = face.match(/\/_next\/static\/media\/([\w.-]+)/)[1];
    return face.replace(/url\([^)]*\)/, `url(${await dataUrl(`${root}out/_next/static/media/${file}`, "font/woff2")})`);
  }))).join("");
}

const style = `${await fontFaces()}
  * { box-sizing: border-box; margin: 0 }
  body { width: ${SHARE_SIZE.width}px; height: ${SHARE_SIZE.height}px; position: relative; overflow: hidden; background: #0b3954; color: #fff; font-family: Nunito }
  .photo { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover }
  .shade { position: absolute; inset: 0; background: linear-gradient(to top, #082a40f2 14%, #082a40b8 42%, #082a4000 82%) }
  .credit { position: absolute; top: 22px; right: 28px; padding: 4px 12px; border-radius: 99px; background: #082a4099; font-size: 17px }
  .words { position: absolute; left: 64px; right: 64px; bottom: 164px }
  h1 { font: 600 104px/1.02 Fredoka; text-wrap: balance; text-shadow: 0 3px 14px #082a4080 }
  .wave { position: absolute; left: 0; bottom: 0; width: 100%; height: 146px }
  .brand { position: absolute; left: 64px; bottom: 26px; display: flex; align-items: center; gap: 20px; font: 600 46px/1 Fredoka; color: #0b3954 }
  .brand img { width: 74px; height: 74px }
  .brand span { color: #17608a; font-weight: 500 }`;

const browser = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
const page = await browser.newPage({ viewport: SHARE_SIZE });
await page.setContent(`<style>${style}</style><img class="photo"><div class="shade"></div><p class="credit"></p><div class="words"><h1></h1></div>
  <svg class="wave" viewBox="0 0 1200 146" preserveAspectRatio="none"><path fill="#ffc93c" d="M0 40C200 0 380 6 600 30S1010 62 1200 18V146H0Z"/><path fill="#f1f9fc" d="M0 54C200 14 380 20 600 44S1010 76 1200 32V146H0Z"/></svg>
  <div class="brand"><img src="${await dataUrl(`${root}public/icon.svg`, "image/svg+xml")}"><b></b><span></span></div>`);

const words = JSON.parse(await readFile(record, "utf8").catch(() => "{}"));
await mkdir(`${root}public/images/share`, { recursive: true });
for (const key of wanted.length ? wanted : Object.keys(sharePages)) {
  const photo = photos[sharePages[key].photo];
  const src = await dataUrl(`${root}public/images/places/${photo.key}-1920.jpg`, "image/jpeg");
  words[key] = { photo: photo.key };
  for (const locale of locales) {
    const title = shareTitle(key, locale);
    const other = locales.find((l) => l !== locale);
    await page.evaluate(async ({ src, position, credit, title, name, otherName, max }) => {
      const $ = (s) => document.querySelector(s);
      $(".photo").src = src;
      $(".photo").style.objectPosition = position;
      $(".credit").innerHTML = credit;
      $("h1").innerHTML = title;
      $(".brand b").innerHTML = name;
      $(".brand span").innerHTML = otherName;
      await Promise.all([document.fonts.ready, $(".photo").decode(), $(".brand img").decode()]);
      // Long titles get smaller until they take two lines at most.
      for (let size = 104; size >= 56; size -= 4) {
        $("h1").style.fontSize = `${size}px`;
        if ($("h1").offsetHeight <= size * 1.02 * 2 + 2 && $("h1").scrollWidth <= max) break;
      }
      await document.fonts.ready;
    }, {
      src, position: photo.position, title: escape(title), name: escape(siteNames[locale]), otherName: escape(siteNames[other]), max: SHARE_SIZE.width - 128,
      credit: escape(`${locale === "cy" ? "Llun" : "Photo"}: ${photo.author} · ${photo.license}`),
    });
    await page.screenshot({ path: `${root}public${shareFile(key, locale)}`, type: "jpeg", quality: 82 });
    words[key][locale] = title;
  }
}
await browser.close();
const kept = Object.keys(sharePages).filter((k) => words[k]).map((k) => [k, words[k]]);
await writeFile(record, `${JSON.stringify(Object.fromEntries(kept), null, 2)}\n`);
console.log(`Share pictures: ${wanted.length || Object.keys(sharePages).length} pages, in both languages`);
