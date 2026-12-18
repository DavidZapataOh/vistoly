import { chromium } from "/workspace/approdio-landing-src/shot/node_modules/playwright-core/index.mjs";
const out = "/workspace/vistoly-landing/previews-v4/";
const base = "http://127.0.0.1:3101";
const names = ["01-hero","02-recorrido","03-termometro","04-pasaporte","05-entrevista","06-radar","07-caso","08-comparativa","09-precios","10-preguntas","11-cierre","12-agencias-band"];
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
const report = [];
for (const [tag, w, h] of [["desktop", 1440, 900], ["mobile", 390, 844]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, reducedMotion: "reduce", isMobile: w < 500, hasTouch: w < 500 });
  const p = await ctx.newPage();
  for (const route of ["/", "/privacidad", "/terminos", "/agencias"]) {
    await p.goto(base + route, { waitUntil: "networkidle" });
    await p.evaluate(() => document.fonts.ready);
    const H = await p.evaluate(() => document.body.scrollHeight);
    for (let y = 0; y < H; y += 700) { await p.evaluate((y) => window.scrollTo(0, y), y); await p.waitForTimeout(60); }
    await p.evaluate(() => window.scrollTo(0, 0)); await p.waitForTimeout(400);
    const ov = await p.evaluate(() => { const o=[]; const W=document.documentElement.clientWidth; document.querySelectorAll('body *').forEach(e=>{const r=e.getBoundingClientRect(); if(r.right>W+1 && getComputedStyle(e).position!=='fixed' && !e.closest('.no-scrollbar') && getComputedStyle(e).overflow!=='hidden' && !e.closest('[class*=overflow-hidden]')) o.push(e.tagName+'.'+(e.className||'').toString().slice(0,40)+' '+Math.round(r.right));}); return {sw: document.documentElement.scrollWidth, cw: W, items: o.slice(0,5)}; });
    report.push(tag + " " + route + " scrollW=" + ov.sw + " clientW=" + ov.cw + " " + JSON.stringify(ov.items));
    await p.addStyleTag({ content: "header{position:static!important}" });
    if (route === "/") {
      const secs = p.locator("main > section");
      const n = await secs.count();
      for (let i = 0; i < n; i++) await secs.nth(i).screenshot({ path: out + tag + "-" + (names[i] ?? ("s" + i)) + ".png" });
      await p.locator("footer").screenshot({ path: out + tag + "-13-footer.png" });
    } else {
      await p.screenshot({ path: out + tag + "-page" + route.replace("/", "-") + ".png", fullPage: true });
    }
  }
  await ctx.close();
}
await browser.close();
console.log(report.join("\n"));
