import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const cardsOnly = process.argv.includes("--cards-only");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");
const write = (name, value) => fs.writeFileSync(path.join(root, name), value, "utf8");
const programs = JSON.parse(read("scripts/programs.json"));
const sources = new Map(JSON.parse(read("scripts/asset-sources.json")).map((item) => [item.id, item]));
const groups = { edtech: "에듀테크·피지컬 AI", genai: "생성형 AI 활용 프로젝트", camp: "프로젝트 캠프" };
const shortGroups = { edtech: "에듀테크·피지컬 AI", genai: "생성형 AI 활용", camp: "프로젝트 캠프" };
const escape = (value) => String(value).replace(/[&<>"']/g, (char) => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char]));
const pad = (number) => String(number).padStart(2, "0");
const originalProgram = read("program.html");
const sharedHeader = originalProgram.match(/<header class="header">[\s\S]*?<\/header>/)?.[0];
const sharedFooter = originalProgram.match(/<footer class="footer">[\s\S]*?<\/footer>/)?.[0];
if (!sharedHeader || !sharedFooter) throw new Error("Shared site header/footer not found");
for (const item of programs) {
  if (!/^[a-z0-9-]+$/.test(item.id) || !groups[item.group]) throw new Error(`Invalid program: ${item.id}`);
  if (item.goals.length !== 3 || !item.contents.length || !item.sessions.length) throw new Error(`Incomplete program: ${item.id}`);
  if (!sources.has(item.id)) throw new Error(`No source asset for ${item.id}`);
  if (!cardsOnly) {
    const binary = fs.readFileSync(path.join(root, `images/programs/${item.id}.webp`));
    item.imageVersion = crypto.createHash("sha256").update(binary).digest("hex").slice(0, 10);
  }
  item.imageKind = sources.get(item.id).kind;
  if (!item.cardSummary) throw new Error(`Missing card summary: ${item.id}`);
  const sticker = fs.readFileSync(path.join(root, `images/program-icons/${item.id}.webp`));
  item.cardIconVersion = crypto.createHash("sha256").update(sticker).digest("hex").slice(0, 10);
}
if (new Set(programs.map((item) => item.id)).size !== programs.length) throw new Error("Duplicate program IDs");

const site = { preview:false, catalog:"program", home:"/", image:(p) => `images/programs/${p.id}.webp?v=${p.imageVersion}`, cardImage:(p) => `images/program-icons/${p.id}.webp?v=${p.cardIconVersion}`, detail:(p) => `program-${p.id}`, header:sharedHeader, footer:sharedFooter };
function card(p, profile, index = 0) {
  const sticker = profile.catalog === "program"
    ? `\n  <div class="edu-card-image" data-kind="sticker" aria-hidden="true"><img src="${profile.cardImage(p)}" alt="" width="160" height="160" loading="${index < 4 ? "eager" : "lazy"}" decoding="async"></div>`
    : "";
  return `<a class="edu-card" data-program-id="${p.id}" data-group="${p.group}" href="${profile.detail(p)}" aria-label="${escape(p.title)} 교육 자세히 보기">${sticker}
  <div class="edu-card-copy"><p class="edu-card-category">${shortGroups[p.group]}</p><h3>${escape(p.shortTitle)}</h3><p class="edu-card-description">${escape(p.cardSummary)}</p><p class="edu-card-meta">${p.sessions.length}차시 구성 예시 · ${p.group === "camp" ? "집중 캠프" : "프로젝트 수업"}</p><div class="edu-card-bottom">교육 자세히 보기 <span aria-hidden="true">↗</span></div></div>
</a>`;
}
function scripts(profile, withCatalog) {
  const prefix = profile.preview ? "" : "js/";
  return `${withCatalog ? `<script src="${prefix}program-data.js?v=20261216" defer></script>\n<script src="${prefix}program-rotation.js?v=20261216" defer></script>\n<script src="${prefix}program-catalog.js?v=20261216" defer></script>` : ""}${profile.preview ? "" : '\n<script src="js/main.js?v=20261216-nocarousel"></script>'}`;
}
function page(title, description, body, profile, { pathname="program", withCatalog=false, bodyClass="" } = {}) {
  const styles = profile.preview ? '<link rel="stylesheet" href="styles.css">\n<link rel="stylesheet" href="programs.css">' : '<link rel="stylesheet" href="css/style.css?v=20261216-nocarousel">\n<link rel="stylesheet" href="css/programs.css?v=20261223-icons">';
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escape(title)} | 온코드랩</title><meta name="description" content="${escape(description)}">
${profile.preview ? "" : `<link rel="canonical" href="https://www.oncodelab.co.kr/${pathname}"><meta property="og:title" content="${escape(title)} | 온코드랩"><meta property="og:description" content="${escape(description)}"><meta property="og:type" content="website"><meta property="og:url" content="https://www.oncodelab.co.kr/${pathname}"><link rel="icon" type="image/png" href="favicon.png">`}
<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin><link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard-dynamic-subset.min.css">
${styles}</head><body class="${bodyClass}">${profile.header}
${body}
${profile.footer}
${scripts(profile, withCatalog)}
</body></html>\n`;
}
function catalog(profile) {
  const body = `<main class="edu-surface edu-shell edu-catalog">
<div class="edu-intro"><p class="edu-kicker">ONCODELAB PROGRAM</p><h1>생각을 경험으로, 경험을 나의 힘으로.</h1><p>직접 만들고 완성하는 온코드랩의 위탁교육 프로그램을 만나보세요.</p></div>
<section class="edu-panel" aria-labelledby="program-list-title"><div class="edu-heading"><div><h2 id="program-list-title">위탁교육 프로그램</h2><p>교육목표부터 차시별 활동까지, 관심 있는 교육을 자세히 살펴보세요.</p></div><span class="edu-count">총 <span data-program-count>${programs.length}</span>개 과정</span></div>
<div class="edu-filters" role="group" aria-label="교육 분야"><button type="button" data-program-filter="all" aria-pressed="true">전체 ${programs.length}</button>${Object.keys(groups).map((group) => `<button type="button" data-program-filter="${group}" aria-pressed="false">${shortGroups[group]} ${programs.filter((p) => p.group === group).length}</button>`).join("")}</div>
<div class="edu-grid" data-program-grid>${programs.map((p, i) => card(p, profile, i)).join("\n")}</div><p class="edu-sr-only" role="status" aria-live="polite" data-program-status></p></section>
<p class="edu-catalog-note">모든 교육은 기관의 일정과 학습자 수준에 맞춰 맞춤형으로 운영합니다.</p></main>`;
  return page("위탁교육 프로그램", "에듀테크·피지컬 AI 10개, 생성형 AI 13개, 프로젝트 캠프 4개의 교육목표·교육내용·차시별 진행 예시를 살펴보세요.", body, profile, {withCatalog:true,bodyClass:"program-catalog-page"});
}
function detail(p, profile) {
  const audience = p.group === "camp" ? "초등 고학년~대학생" : p.group === "edtech" ? "학생 · 교원·강사 · 학부모" : "학생 · 교원·강사 · 성인·재직자";
  const intro = p.group === "camp" ? "팀의 탐구와 제작 과정을 쌓아, 문제 해결 프로젝트로 완성합니다." : "매 차시 작은 결과물을 쌓아, 나만의 프로젝트로 완성합니다.";
  const body = `<main class="edu-surface edu-shell edu-detail" data-group="${p.group}" data-program-detail="${p.id}">
<nav class="edu-breadcrumb" aria-label="현재 위치"><a href="${profile.catalog}">위탁교육 프로그램</a><span aria-hidden="true">›</span><span>${groups[p.group]}</span></nav>
<article><section class="edu-hero" aria-labelledby="program-title"><div class="edu-hero-copy"><p class="edu-hero-category"><span aria-hidden="true">✦</span>${groups[p.group]}</p><h1 id="program-title">${escape(p.headline[0])}<br><span>${escape(p.headline[1])}</span></h1><h2 class="edu-program-title">${escape(p.title)}</h2><p class="edu-hero-description">${escape(p.summary)}</p><div class="edu-tags">${p.tools.map((tool) => `<span>${escape(tool)}</span>`).join("")}</div></div><div class="edu-hero-art" data-kind="${p.imageKind}"><img src="${profile.image(p)}" alt="${escape(p.shortTitle)} 교육 이미지" width="1672" height="941" decoding="async"></div></section>
<dl class="edu-facts"><div><dt>교육 대상</dt><dd>${audience}</dd></div><div><dt>진행 방식</dt><dd>${p.group === "camp" ? "팀별 집중 프로젝트 캠프" : "실습 중심 프로젝트 수업"}</dd></div><div><dt>차시 구성</dt><dd>${p.sessions.length}차시 예시 <span>· 협의 조정</span></dd></div><div><dt>완성 결과물</dt><dd>${escape(p.result)}</dd></div></dl>
<div class="edu-section-pair"><section aria-labelledby="goals-title"><div class="edu-subheading"><span>01</span><h2 id="goals-title">교육목표</h2></div><p class="edu-goal-lead">${escape(p.goalLead)}</p><ol class="edu-goals">${p.goals.map((goal) => `<li><span class="edu-check" aria-hidden="true">✓</span><p>${escape(goal)}</p></li>`).join("")}</ol></section>
<section class="edu-contents" aria-labelledby="contents-title"><div class="edu-subheading"><span>02</span><h2 id="contents-title">교육내용</h2></div><p class="edu-content-intro">이해하고, 직접 만들고, 함께 점검하는 프로젝트 수업</p><ol class="edu-content-grid">${p.contents.map(([title, text], i) => `<li><span>${pad(i+1)}</span><div><h3>${escape(title)}</h3><p>${escape(text)}</p></div></li>`).join("")}</ol></section></div>
<section class="edu-sessions" aria-labelledby="sessions-title"><div class="edu-session-heading"><div class="edu-subheading"><span>03</span><h2 id="sessions-title">차시별 진행 예시</h2></div><span class="edu-example-tag">${p.sessions.length}차시 ${p.group === "camp" ? "캠프형" : "프로젝트형"}</span></div><p class="edu-session-intro">${intro}</p>
<table class="edu-session-table"><caption class="edu-sr-only">${escape(p.title)} ${p.sessions.length}차시 진행 예시</caption><thead><tr><th scope="col">차시</th><th scope="col">주제</th><th scope="col">주요 활동 예시</th><th scope="col">차시별 결과물</th></tr></thead><tbody>${p.sessions.map(([topic, activity, output], i) => `<tr><th scope="row"><span class="edu-session-no">${pad(i+1)}</span><span class="edu-sr-only">차시</span></th><td><strong>${escape(topic)}</strong></td><td>${escape(activity)}</td><td><span class="edu-output">${escape(output)}</span></td></tr>`).join("\n")}</tbody></table><p class="edu-curriculum-note">위 차시는 교육계획안을 바탕으로 재구성한 진행 예시입니다. 교육 대상·수준·기관 일정과 보유 도구에 따라 차시와 활동을 조정합니다.</p></section>
<section class="edu-closing"><div><h2>우리 기관에 맞는 수업을 함께 설계해 보세요.</h2><p>대상과 교육 목적을 알려주시면, 적합한 커리큘럼을 제안합니다.</p></div><a class="edu-closing-link" href="${profile.preview ? "https://www.oncodelab.co.kr/contact" : "contact"}">교육 문의하기 <span aria-hidden="true">↗</span></a></section></article>
<div class="edu-bottom"><a href="${profile.catalog}">← 위탁교육 프로그램 목록</a><p>자료 기준: 온코드랩 교육계획안 · ${p.code} (${p.page}쪽)</p></div></main>`;
  return page(p.title, p.summary, body, profile, {pathname:`program-${p.id}`,bodyClass:"program-detail-page"});
}
function featured(profile) {
  return `<!-- education-programs:start -->
<section class="home-panel home-programs-section edu-surface${profile.preview ? " edu-panel" : ""}" aria-labelledby="home-programs-title"><div class="edu-heading"><div><p class="edu-kicker">ONCODELAB PROGRAM</p><h2 id="home-programs-title">위탁교육 프로그램</h2><p>만들고 경험하며 성장하는 AI·코딩 교육을 만나보세요.</p></div><a class="edu-all-link" data-program-all-link href="${profile.catalog}">전체 보기 →</a></div>
<div class="edu-grid" data-program-grid data-program-limit="4">${programs.slice(0,4).map((p,i) => card(p,profile,i)).join("\n")}</div>
${programs.map((p,i) => `<template data-program-template="${p.id}">${card(p,profile,i)}</template>`).join("\n")}
<p class="edu-sr-only" role="status" aria-live="polite" data-program-status></p></section>
<!-- education-programs:end -->`;
}

write("program.html", catalog(site));
if (!cardsOnly) {
  for (const p of programs) write(`program-${p.id}.html`, detail(p, site));
  write("server/program-pages.js", `// Generated by scripts/build-programs.js.\nexport const programPages = ${JSON.stringify(programs.map((p) => `program-${p.id}`),null,2)};\n`);
}
const cardData = programs.map(({id,group,title,shortTitle,tools}) => ({id,group,title,shortTitle,tools,href:`program-${id}`}));
write("js/program-data.js", `// Generated by scripts/build-programs.js.\nwindow.ONCODELAB_PROGRAMS = ${JSON.stringify(cardData)};\n`);
let home = read("index.html");
const feature = featured(site);
home = home.includes("<!-- education-programs:start -->") ? home.replace(/<!-- education-programs:start -->[\s\S]*?<!-- education-programs:end -->/, feature) : home.replace('<main class="home-main">', '<main class="home-main">\n'+feature);
home = home.replace(/href="css\/programs\.css\?v=[^"]+"/, 'href="css/programs.css?v=20261221-text"');
if (!home.includes('href="css/programs.css')) home = home.replace('</head>', '<link rel="stylesheet" href="css/programs.css?v=20261221-text">\n</head>');
home = home.replace(/<!-- program-scripts:start -->[\s\S]*?<!-- program-scripts:end -->\n?/, "");
home = home.replace('</body>', `<!-- program-scripts:start -->\n${scripts({...site,preview:true},true).replaceAll('src="program-', 'src="js/program-')}\n<!-- program-scripts:end -->\n</body>`);
write("index.html", home);
if (cardsOnly) {
  console.log(`Built ${programs.length} lightweight cards and home templates.`);
  process.exit(0);
}

const config = JSON.parse(read("vercel.json"));
config.redirects = config.redirects.filter((item) => !item.source.startsWith("/program-"));
config.rewrites = config.rewrites.filter((item) => !item.source.startsWith("/program-"));
for (const p of programs) {
  config.redirects.push({source:`/program-${p.id}.html`,destination:`/program-${p.id}`,permanent:true});
  config.rewrites.push({source:`/program-${p.id}`,destination:`/program-${p.id}.html`});
}
write("vercel.json", JSON.stringify(config,null,2)+"\n");
let sitemap = read("sitemap.xml").replace(/\s*<url><loc>https:\/\/www\.oncodelab\.co\.kr\/program-[\s\S]*?<\/url>/g, "");
const entries = programs.map((p) => `  <url><loc>https://www.oncodelab.co.kr/program-${p.id}</loc><lastmod>2026-12-16</lastmod><changefreq>monthly</changefreq><priority>0.7</priority></url>`).join("\n");
sitemap = sitemap.replace('</urlset>', `${entries}\n</urlset>`);
write("sitemap.xml", sitemap);

// Keep the preview links from the conversation usable without a server.
const previewRoot = path.resolve(root, "../preview");
if (fs.existsSync(path.join(previewRoot, "index.html"))) {
  const previous = fs.readFileSync(path.join(previewRoot,"index.html"),"utf8");
  let header = previous.match(/<header class="site-header">[\s\S]*?<\/header>/)?.[0];
  const footer = previous.match(/<footer class="site-footer">[\s\S]*?<\/footer>/)?.[0];
  if (!header || !footer) throw new Error("Preview header/footer missing");
  header = header.replace('href="https://www.oncodelab.co.kr/"', 'href="main.html"').replace('src="https://www.oncodelab.co.kr/images/logo-wordmark.png"','src="assets/logo-wordmark.png"');
  const profile = {preview:true,catalog:"index.html",home:"main.html",image:(p)=>`assets/${p.id}.webp?v=${p.imageVersion}`,cardImage:(p)=>`assets/icons/${p.id}.webp?v=${p.cardIconVersion}`,detail:(p)=>`${p.id}.html`,header,footer};
  const previewWrite = (name, value) => fs.writeFileSync(path.join(previewRoot,name),value,"utf8");
  previewWrite("index.html",catalog(profile));
  for (const p of programs) previewWrite(`${p.id}.html`,detail(p,profile));
  const homeHeader = header.replace('class="active" href="index.html" aria-current="page"','href="index.html"');
  const homeBody = `<main class="edu-surface edu-shell edu-catalog"><div class="edu-intro"><p class="edu-kicker">ONCODELAB</p><h1>배우고, 만들고,<br>스스로 해결하는 힘.</h1><p>나의 생각을 직접 표현하고 완성하는 온코드랩의 AI·코딩 교육.</p></div>${featured(profile)}</main>`;
  previewWrite("main.html",page("온코드랩", "맞춤형 AI·코딩 교육 프로그램을 만나보세요.",homeBody,{...profile,header:homeHeader},{withCatalog:true,bodyClass:"home-page"}));
  for (const name of ["program-data.js","program-rotation.js","program-catalog.js"]) fs.copyFileSync(path.join(root,"js",name),path.join(previewRoot,name));
  fs.copyFileSync(path.join(root,"css/programs.css"),path.join(previewRoot,"programs.css"));
  fs.mkdirSync(path.join(previewRoot,"assets"),{recursive:true});
  fs.copyFileSync(path.join(root,"images/logo-wordmark.png"),path.join(previewRoot,"assets/logo-wordmark.png"));
  fs.mkdirSync(path.join(previewRoot,"assets/icons"),{recursive:true});
  for (const p of programs) {
    fs.copyFileSync(path.join(root,`images/programs/${p.id}.webp`),path.join(previewRoot,`assets/${p.id}.webp`));
    fs.copyFileSync(path.join(root,`images/program-icons/${p.id}.webp`),path.join(previewRoot,`assets/icons/${p.id}.webp`));
  }
}
console.log(`Built ${programs.length} detail pages, full catalog, and 4-card homepage module.`);

