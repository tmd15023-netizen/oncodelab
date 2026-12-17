import "dotenv/config";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import cors from "cors";
import express from "express";
import multer from "multer";
import bcrypt from "bcryptjs";
import { XMLParser } from "fast-xml-parser";
import { connectDb, getDb, publicApplication, publicClass, publicTest, publicUser, publicNotice, publicPost, publicApplyField } from "./db.js";
import { isSiteOrigin, readVisitStats, recordVisit } from "./visits.js";
import { programPages } from "./program-pages.js";

const isServerless = Boolean(process.env.VERCEL);
const app = express();
const port = Number(process.env.PORT || 3000);
const LOGIN_MAX_FAILED_ATTEMPTS = 5;
const LOGIN_LOCK_MS = 15 * 60 * 1000;
app.use(cors());
// Class poster images are stored as data URLs so they persist on serverless hosts.
app.use(express.json({ limit: "5mb" }));
app.get("/api/health", (_req, res) => res.json({ ok: true }));
if (!isServerless) {
  const siteRoot = process.cwd();
  const pages = new Set([
    "index", "about", "admin", "class", "class-detail", "community",
    "contact", "diagnosis", "greeting", "history", "instructor",
    "mypage", "notice", "program", "student", "teacher",
    ...programPages,
  ]);
  for (const directory of ["css", "js", "images", "downloads"]) {
    app.use(`/${directory}`, express.static(path.join(siteRoot, directory)));
  }
  for (const file of ["favicon.png", "favicon.svg", "apple-touch-icon.png", "robots.txt", "sitemap.xml"]) {
    app.get(`/${file}`, (_req, res) => res.sendFile(path.join(siteRoot, file)));
  }
  app.get("/", (_req, res) => res.sendFile(path.join(siteRoot, "index.html")));
  app.get("/:page", (req, res, next) => {
    const page = req.params.page.replace(/\.html$/, "");
    if (!pages.has(page)) return next();
    if (page === "index" || req.params.page.endsWith(".html")) {
      const query = req.originalUrl.slice(req.path.length);
      return res.redirect(308, `${page === "index" ? "/" : `/${page}`}${query}`);
    }
    res.sendFile(path.join(siteRoot, `${page}.html`));
  });
}
app.use(async (_req, res, next) => {
  try {
    await connectDb();
    next();
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: "데이터베이스에 연결할 수 없습니다." });
  }
});

// Vercel's deployed filesystem is read-only except /tmp, and /tmp does not persist
// between invocations, so uploaded TEST files won't survive on that host — fine for
// local/traditional hosting, but production file attachments need real object storage
// (e.g. Vercel Blob or S3) if this ever runs on Vercel long-term.
const uploadsDir = isServerless ? path.join(os.tmpdir(), "uploads") : path.join(process.cwd(), "server", "uploads");
fs.mkdirSync(uploadsDir, { recursive: true });
app.use("/uploads", express.static(uploadsDir));
const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadsDir),
    filename: (_req, file, cb) => cb(null, `${crypto.randomBytes(16).toString("hex")}${path.extname(file.originalname)}`),
  }),
  limits: { fileSize: 20 * 1024 * 1024 },
});

const col = (name) => getDb().collection(name);
const isAdmin = (user) => (user?.role || "user") === "admin";
const makeId = (prefix) => `${prefix}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
const unwrap = (doc) => (doc?.id || doc?.email ? doc : doc?.value || null);
const bearer = (req) => (req.headers.authorization || "").replace(/^Bearer\s/, "");
const classListProjection = {
  id: 1, label: 1, tone: 1, status: 1, title: 1, summary: 1, order: 1,
  linkUrl: 1, fileUrl: 1, fileName: 1, password: 1,
  // MongoDB returns only a marker for embedded posters, never the large data URL.
  posterUrl: { $cond: [
    { $eq: [{ $substrBytes: [{ $ifNull: ["$posterUrl", ""] }, 0, 11] }, "data:image/"] },
    "data:image/",
    { $ifNull: ["$posterUrl", ""] },
  ] },
  posterVersion: 1,
};

function sortClasses(items) {
  return items.sort((a, b) => {
    const aOrder = Number.isFinite(Number(a.order)) ? Number(a.order) : Number.MAX_SAFE_INTEGER;
    const bOrder = Number.isFinite(Number(b.order)) ? Number(b.order) : Number.MAX_SAFE_INTEGER;
    return aOrder - bOrder;
  });
}

function validPhone(phone) {
  return /^01[016789]\d{7,8}$/.test(String(phone || "").replace(/\D/g, ""));
}

function validPassword(password) {
  return String(password || "").length >= 8 && /[A-Za-z]/.test(password) && /[0-9]/.test(password);
}

async function createSession(email) {
  const token = crypto.randomBytes(32).toString("hex");
  await col("sessions").insertOne({
    token,
    email,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
  });
  return token;
}

async function userFromReq(req) {
  const token = bearer(req);
  if (!token) return null;
  const session = await col("sessions").findOne({ token });
  if (!session || session.expiresAt < new Date()) return null;
  return col("users").findOne({ email: session.email });
}

async function requireAdmin(req, res, next) {
  req.user = await userFromReq(req);
  if (!req.user) return res.status(401).json({ error: "로그인이 필요합니다." });
  if (!isAdmin(req.user)) return res.status(403).json({ error: "관리자만 이용할 수 있습니다." });
  next();
}

async function requireAuth(req, res, next) {
  req.user = await userFromReq(req);
  if (!req.user) return res.status(401).json({ error: "로그인이 필요합니다." });
  next();
}

async function saveDoc(res, name, id, data, mapFn, missing) {
  if (id) {
    const updated = unwrap(await col(name).findOneAndUpdate({ id }, { $set: data }, { returnDocument: "after" }));
    if (!updated) return res.status(404).json({ error: missing });
    clearPublicCache();
    return res.json(mapFn(updated));
  }
  await col(name).insertOne(data);
  clearPublicCache();
  res.json(mapFn(data));
}

function isKeptPosterReference(posterUrl, classId) {
  const value = String(posterUrl || "").trim();
  if (!value || value.startsWith("data:image/")) return false;
  const path = value.replace(/^https?:\/\/[^/]+/i, "").split("?")[0];
  return path === `/api/classes/${encodeURIComponent(classId)}/poster`
    || path === `/api/classes/${classId}/poster`;
}

function shouldPreserveClassPoster(body, classId) {
  if (body?.removePoster === true || body?.removePoster === "true") return false;
  const posterUrl = body?.posterUrl;
  if (posterUrl == null || String(posterUrl).trim() === "") return true;
  if (String(posterUrl).trim().startsWith("data:image/")) return false;
  return isKeptPosterReference(posterUrl, classId);
}

function classApplicationClosed(status) {
  return String(status || "").split("·").map((part) => part.trim()).some((part) => /마감(?!임박)/.test(part) || /종료|종강/.test(part));
}

function classPayload(body, id) {
  const posterUrl = String(body.posterUrl || "").trim();
  const item = {
    id: id || String(body.id || makeId("class")),
    label: String(body.label || "CLASS").trim(),
    tone: ["live", "vod", "off"].includes(body.tone) ? body.tone : "live",
    status: String(body.status || "온라인 · 진행중").trim(),
    title: String(body.title || "").trim(),
    summary: String(body.summary || "").trim(),
    posterUrl,
    linkUrl: String(body.linkUrl || "").trim(),
    fileUrl: String(body.fileUrl || "").trim(),
    fileName: String(body.fileName || "").trim(),
    password: String(body.password || "").trim(),
  };
  if (posterUrl.startsWith("data:image/")) item.posterVersion = crypto.randomBytes(6).toString("hex");
  return item;
}

function testPayload(body, id, existing = {}) {
  const pinned = body.pinned === true || body.pinned === "true";
  return {
    id: id || String(body.id || makeId("test")),
    title: String(body.title || "").trim(),
    summary: String(body.summary || "").trim(),
    password: String(body.password || "").trim(),
    body: String(body.body || "").trim(),
    linkUrl: String(body.linkUrl || "").trim(),
    fileUrl: String(body.fileUrl || "").trim(),
    fileName: String(body.fileName || "").trim(),
    pinned,
    pinnedAt: pinned ? existing.pinnedAt || new Date() : null,
  };
}

function noticePayload(body, id) {
  return {
    id: id || String(body.id || makeId("notice")),
    tag: String(body.tag || "공지").trim(),
    title: String(body.title || "").trim(),
    body: String(body.body || "").trim(),
    createdAt: body.createdAt || new Date(),
  };
}

function postPayload(body, id, existing) {
  return {
    id: id || String(body.id || makeId("post")),
    tag: String(body.tag || existing?.tag || "질문").trim(),
    name: String(body.name || existing?.name || "").trim(),
    title: String(body.title || "").trim(),
    body: String(body.body || "").trim(),
    createdAt: body.createdAt || existing?.createdAt || new Date(),
  };
}

function applyFieldPayload(body, id, existingOrder) {
  return {
    id: id || String(body.id || makeId("field")),
    label: String(body.label || "").trim(),
    type: ["text", "email", "tel", "textarea", "select"].includes(body.type) ? body.type : "text",
    required: Boolean(body.required),
    options: Array.isArray(body.options)
      ? body.options.map((opt) => String(opt).trim()).filter(Boolean)
      : String(body.options || "")
          .split(",")
          .map((opt) => opt.trim())
          .filter(Boolean),
    order: Number.isFinite(Number(body.order)) ? Number(body.order) : existingOrder ?? 0,
  };
}

function applyPayload(body, id, fields) {
  const status = ["pending", "confirmed", "counseling", "done"].includes(body.status) ? body.status : "pending";
  const values = {};
  for (const field of fields) values[field.id] = String(body[field.id] || "").trim();
  return {
    id: id || String(body.id || makeId("apply")),
    classId: String(body.classId || "").trim(),
    type: String(body.type || "").trim(),
    values,
    status,
    createdAt: body.createdAt || new Date(),
  };
}

function instructorApplyPayload(body, id, current) {
  const status = ["pending", "confirmed", "counseling", "done"].includes(body.status) ? body.status : current?.status || "pending";
  const source = body.instructor || body;
  return {
    id: id || String(body.id || makeId("instructor")),
    kind: "instructor",
    classId: "",
    type: "강사 신청",
    values: {},
    instructor: {
      name: String(source.name || current?.instructor?.name || "").trim(),
      email: String(source.email || current?.instructor?.email || "").trim().toLowerCase(),
      phone: String(source.phone || current?.instructor?.phone || "").trim(),
      field: String(source.field || current?.instructor?.field || "").trim(),
      message: String(source.message || current?.instructor?.message || "").trim(),
    },
    note: String(body.note || current?.note || "").trim(),
    status,
    createdAt: body.createdAt || current?.createdAt || new Date(),
    viewedAt: body.viewedAt || current?.viewedAt || null,
  };
}

const BLOG_IDS = ["smartjula", "qortmd1502"];
const blogReviewCache = { data: null, at: 0 };
const latestBlogReviewCache = { data: null, at: 0 };
const BLOG_CACHE_MS = 10 * 60 * 1000;

function stripHtml(html) {
  return String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function firstImage(html) {
  const match = String(html || "").match(/<img[^>]+src="([^"]+)"/);
  return match ? match[1] : "";
}

function logNoFromLink(link) {
  return String(link || "").match(/\/(\d+)(?:\?|$)/)?.[1] || "";
}

function parseNaverListDate(value) {
  const m = String(value || "").match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!m) return "";
  const [, y, mo, d] = m;
  return new Date(`${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`).toISOString();
}

// Naver blog RSS only ever returns the ~50 most recent posts per blog, so it can't
// surface a blog's full archive. PostTitleListAsync is the (undocumented, but
// publicly used) JSON endpoint the blog's own post-list page paginates through —
// we use it to pull older post titles/links beyond what RSS exposes. It doesn't
// include a thumbnail/excerpt, so those posts fall back to a plain badge in the UI.
async function fetchOlderPostTitles(blogId, skipLogNos) {
  const older = [];
  for (let page = 1; page <= 10; page++) {
    try {
      const res = await fetch(
        `https://blog.naver.com/PostTitleListAsync.naver?blogId=${encodeURIComponent(blogId)}&currentPage=${page}&categoryNo=&parentCategoryNo=&countPerPage=30`,
        { headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(4000) },
      );
      const raw = await res.text();
      const data = JSON.parse(raw.replace(/\\'/g, "'"));
      const posts = data?.postList || [];
      if (!posts.length) break;
      for (const post of posts) {
        if (skipLogNos.has(post.logNo)) continue;
        skipLogNos.add(post.logNo);
        older.push({
          title: decodeURIComponent(String(post.title || "").replace(/\+/g, " ")),
          link: `https://blog.naver.com/${blogId}/${post.logNo}`,
          image: "",
          excerpt: "",
          pubDate: parseNaverListDate(post.addDate),
          blogId,
        });
      }
      if (posts.length < 30) break;
    } catch (error) {
      console.error(`블로그(${blogId}) 글 목록(${page}p)을 불러오지 못했습니다:`, error.message);
      break;
    }
  }
  return older;
}

async function fetchBlogReviews({ latest = false } = {}) {
  const cache = latest ? latestBlogReviewCache : blogReviewCache;
  if (cache.data && Date.now() - cache.at < BLOG_CACHE_MS) {
    return cache.data;
  }
  const parser = new XMLParser();
  const all = [];
  await Promise.all(BLOG_IDS.map(async (blogId) => {
    const seenLogNos = new Set();
    try {
      const res = await fetch(`https://rss.blog.naver.com/${blogId}.xml`, {
        headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(4000),
      });
      const xml = await res.text();
      const items = parser.parse(xml)?.rss?.channel?.item;
      const list = Array.isArray(items) ? items : items ? [items] : [];
      for (const item of list) {
        const logNo = logNoFromLink(item.link);
        if (logNo) seenLogNos.add(logNo);
        all.push({
          title: String(item.title || "").trim(),
          link: String(item.link || "").trim(),
          image: firstImage(item.description),
          excerpt: stripHtml(item.description).slice(0, 90),
          pubDate: item.pubDate || "",
          blogId,
        });
      }
    } catch (error) {
      console.error(`블로그(${blogId}) RSS를 불러오지 못했습니다:`, error.message);
    }
    if (!latest) all.push(...(await fetchOlderPostTitles(blogId, seenLogNos)));
  }));
  all.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));
  cache.data = all.slice(0, 600);
  cache.at = Date.now();
  return cache.data;
}

app.get("/api/blog-reviews", async (req, res) => {
  res.set("Cache-Control", "public, max-age=0, s-maxage=600, stale-while-revalidate=3600");
  res.json(await fetchBlogReviews({ latest: req.query.latest === "1" }));
});

// RSS만으로는 블로그당 최근 ~50개 글에만 썸네일이 딸려 오고, 그 이전 글은
// PostTitleListAsync에 썸네일 필드 자체가 없다. 화면에 실제로 보여지는 카드에
// 한해서만, 그 글의 실제 본문 페이지(og:image)를 요청 시점에 가져와 보완한다.
// 글 썸네일은 발행 후 바뀌지 않으므로 logNo 기준으로 영구 캐시한다.
const thumbnailCache = new Map();

app.get("/api/blog-reviews/thumbnail", async (req, res) => {
  const link = String(req.query.link || "");
  const match = link.match(/^https:\/\/blog\.naver\.com\/([a-zA-Z0-9_-]+)\/(\d+)/);
  if (!match || !BLOG_IDS.includes(match[1])) return res.status(400).json({ error: "잘못된 링크입니다." });
  const [, blogId, logNo] = match;
  if (thumbnailCache.has(logNo)) return res.json({ image: thumbnailCache.get(logNo) });
  try {
    const url = `https://blog.naver.com/PostView.naver?blogId=${encodeURIComponent(blogId)}&logNo=${encodeURIComponent(logNo)}&redirect=Dlog&widgetTypeCall=true`;
    const html = await (await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } })).text();
    const image = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1] || "";
    thumbnailCache.set(logNo, image);
    res.json({ image });
  } catch (error) {
    console.error(`블로그 글(${logNo}) 썸네일을 불러오지 못했습니다:`, error.message);
    res.json({ image: "" });
  }
});

app.get("/api/classes", async (req, res) => {
  const admin = isAdmin(await userFromReq(req));
  const items = sortClasses(await col("classes").aggregate([{ $project: classListProjection }]).toArray());
  res.json(items.map((item) => publicClass(item, { includeSecret: admin })));
});

// The first page used to start seven separate serverless requests. One bundled
// query avoids repeated cold-start and database connection work.
function publicPopup(item) {
  if (!item) return null;
  return {
    title: item.title || "온코드랩 안내", enabled: Boolean(item.enabled),
    linkUrl: item.linkUrl || "", imageUrl: item.hasImage ? `/api/popup/image?v=${encodeURIComponent(item.imageVersion || "1")}` : "",
    link2Url: item.link2Url || "", image2Url: item.hasImage2 ? `/api/popup/image?slot=2&v=${encodeURIComponent(item.image2Version || "1")}` : "",
    secondEnabled: item.secondEnabled !== false,
  };
}

// Upload each poster separately so two large posters never exceed the host's
// request-size limit. Metadata and image responses remain small and independent.
app.put("/api/admin/popup/images/:slot", requireAdmin, async (req, res) => {
  if (!["1", "2"].includes(req.params.slot)) return res.status(400).json({ error: "포스터 번호를 확인해 주세요." });
  const value = String(req.body.imageDataUrl || "");
  const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([a-z0-9+/=]+)$/i.exec(value);
  if (!match || Buffer.from(match[2], "base64").length > 3 * 1024 * 1024) return res.status(400).json({ error: "PNG, JPG, WEBP, GIF 이미지(3MB 이하)를 등록해 주세요." });
  const data = req.params.slot === "2"
    ? { image2DataUrl: value, hasImage2: true, image2Version: crypto.randomBytes(8).toString("hex") }
    : { imageDataUrl: value, hasImage: true, imageVersion: crypto.randomBytes(8).toString("hex") };
  await col("popupSettings").updateOne({ _id: "homepage" }, { $set: data }, { upsert: true });
  clearPublicCache();
  res.json({ ok: true });
});

app.put("/api/admin/popup", requireAdmin, async (req, res) => {
  const current = await col("popupSettings").findOne({ _id: "homepage" }, { projection: { imageDataUrl: 0, image2DataUrl: 0 } });
  const data = { title: String(req.body.title || "온코드랩 안내").trim().slice(0, 100), enabled: req.body.enabled === true, linkUrl: String(req.body.linkUrl || "").trim() };
  if (Object.hasOwn(req.body, "link2Url")) data.link2Url = String(req.body.link2Url || "").trim();
  if (Object.hasOwn(req.body, "secondEnabled")) data.secondEnabled = req.body.secondEnabled === true;
  if ([data.linkUrl, data.link2Url].some((url) => url && !/^https?:\/\//i.test(url) && !/^\/(?!\/)/.test(url))) return res.status(400).json({ error: "연결 주소는 https:// 또는 /로 시작해야 합니다." });
  if (req.body.imageDataUrl) {
    const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([a-z0-9+/=]+)$/i.exec(String(req.body.imageDataUrl));
    if (!match || Buffer.from(match[2], "base64").length > 3 * 1024 * 1024) return res.status(400).json({ error: "PNG, JPG, WEBP, GIF 이미지(3MB 이하)를 등록해 주세요." });
    Object.assign(data, { imageDataUrl: req.body.imageDataUrl, hasImage: true, imageVersion: crypto.randomBytes(8).toString("hex") });
  }
  if (data.enabled && !data.hasImage && !current?.hasImage) return res.status(400).json({ error: "팝업 이미지를 먼저 등록해 주세요." });
  await col("popupSettings").updateOne({ _id: "homepage" }, { $set: data }, { upsert: true });
  clearPublicCache();
  res.json(publicPopup({ ...current, ...data }));
});

const popupImageCache = new Map();
app.get("/api/popup/image", async (req, res) => {
  const slot = req.query.slot === "2" ? "2" : "1";
  const field = slot === "2" ? "image2DataUrl" : "imageDataUrl";
  const cacheKey = `${slot}:${req.query.v || "1"}`;
  let payload = popupImageCache.get(cacheKey);
  if (!payload) {
    const item = await col("popupSettings").findOne({ _id: "homepage" }, { projection: { [field]: 1 } });
    const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([a-z0-9+/=]+)$/i.exec(item?.[field] || "");
    if (!match) return res.status(404).end();
    payload = { type: match[1], buffer: Buffer.from(match[2], "base64") };
    popupImageCache.set(cacheKey, payload);
  }
  res.set({ "Content-Type": payload.type, "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400", "X-Content-Type-Options": "nosniff" });
  res.send(payload.buffer);
});

const homePageCache = { body: null, at: 0 };
const posterBufferCache = new Map();
function clearPublicCache() {
  homePageCache.body = null;
  homePageCache.at = 0;
  posterBufferCache.clear();
  popupImageCache.clear();
}

app.get("/api/site-data", async (req, res) => {
  const home = req.query.view === "home";
  const adminView = req.query.view === "admin";
  if (home && homePageCache.body && Date.now() - homePageCache.at < 300000) {
    res.set("Cache-Control", "public, max-age=60, s-maxage=300, stale-while-revalidate=86400");
    return res.json(homePageCache.body);
  }
  const user = home ? null : await userFromReq(req);
  if (adminView && !isAdmin(user)) return res.status(401).json({ error: "관리자만 이용할 수 있습니다." });
  const admin = adminView;
  const [classes, tests, notices, posts, applyFields, users, applications, popup] = await Promise.all([
    col("classes").aggregate([{ $project: classListProjection }]).toArray(),
    col("tests").find({}, home ? { projection: { id: 1, title: 1, summary: 1, password: 1, pinned: 1 } } : {}).sort({ pinned: -1, pinnedAt: -1, _id: 1 }).toArray(),
    col("notices").find({}).sort({ createdAt: -1 }).toArray(),
    home || admin ? [] : col("posts").find({}).sort({ createdAt: -1 }).toArray(),
    home ? [] : col("applyFields").find({}).sort({ order: 1 }).toArray(),
    Promise.resolve(null),
    Promise.resolve(null),
    col("popupSettings").findOne(admin ? { _id: "homepage" } : { _id: "homepage", enabled: true }, { projection: { imageDataUrl: 0, image2DataUrl: 0 } }),
  ]);
  const body = {
    classes: sortClasses(classes).map((item) => publicClass(item, { includeSecret: admin })),
    tests: tests.map((item) => publicTest(item, { includeSecret: admin })),
    notices: notices.map(publicNotice),
    posts: posts.map((post) => publicPost(post, { includeSecrets: admin })),
    applyFields: applyFields.map(publicApplyField),
    users: users?.map(publicUser) || null,
    applications: applications?.map(publicApplication) || null,
    popup: publicPopup(popup),
  };
  if (home) {
    homePageCache.body = body;
    homePageCache.at = Date.now();
  }
  res.set("Cache-Control", home ? "public, max-age=60, s-maxage=300, stale-while-revalidate=86400" : "private, no-store");
  res.json(body);
});

app.get("/api/classes/:id/poster", async (req, res) => {
  const cacheKey = `${req.params.id}:${req.query.v || "1"}`;
  let payload = posterBufferCache.get(cacheKey);
  if (!payload) {
    const item = await col("classes").findOne({ id: req.params.id }, { projection: { posterUrl: 1 } });
    const match = /^data:(image\/[a-z0-9.+-]+);base64,([a-z0-9+/=]+)$/i.exec(item?.posterUrl || "");
    if (!match) return res.status(404).end();
    payload = { type: match[1], buffer: Buffer.from(match[2], "base64") };
    posterBufferCache.set(cacheKey, payload);
  }
  res.set({
    "Content-Type": payload.type,
    "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
  });
  res.send(payload.buffer);
});

app.post("/api/admin/classes/upload", requireAdmin, upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "파일을 선택해 주세요." });
  res.json({ fileUrl: `/uploads/${req.file.filename}`, fileName: req.file.originalname });
});

// Applications don't require login and only carry a phone number, so an
// approved-applicant's own class access is matched by phone against their
// account — same trust level as everything else here, not a hard identity
// check. status === "done" is treated as "승인 완료".
app.get("/api/my-applications", requireAuth, async (req, res) => {
  const fields = await col("applyFields").find({}).sort({ order: 1 }).toArray();
  const phoneField = fields.find((field) => field.type === "tel");
  const myPhone = String(req.user.phone || "").replace(/\D/g, "");
  const classes = await col("classes").find({}).toArray();
  const all = await col("applications").find({}).sort({ createdAt: -1 }).toArray();
  const comparableTitle = (value) => String(value || "").replace(/^\s*\(\s*\d+\s*기\s*\)\s*/, "").trim();
  const mine = all
    .filter((item) => {
      if (item.applicantEmail === req.user.email) return true;
      if (!phoneField || !myPhone) return false;
      return String(item.values?.[phoneField.id] || "").replace(/\D/g, "") === myPhone;
    })
    .map((item) => {
      const cls =
        classes.find((entry) => item.classId && entry.id === item.classId) ||
        classes.find((entry) => entry.title === item.type) ||
        classes.find((entry) => comparableTitle(entry.title) === comparableTitle(item.type));
      const approved = item.status === "done" && cls;
      return {
        id: item.id,
        classId: item.classId || cls?.id || "",
        type: item.type,
        status: item.status,
        createdAt: item.createdAt,
        classAccess: approved ? { linkUrl: cls.linkUrl || "", fileUrl: cls.fileUrl || "", fileName: cls.fileName || "" } : null,
      };
    });
  res.json(mine);
});

app.get("/api/tests", async (req, res) => {
  const admin = isAdmin(await userFromReq(req));
  const items = await col("tests").find({}).sort({ pinned: -1, pinnedAt: -1, _id: 1 }).toArray();
  res.json(items.map((item) => publicTest(item, { includeSecret: admin })));
});

app.post("/api/tests/:id/unlock", async (req, res) => {
  const test = await col("tests").findOne({ id: req.params.id });
  if (!test || test.password !== String(req.body.password || "").trim()) {
    return res.status(403).json({ error: "비밀번호가 올바르지 않습니다." });
  }
  await col("tests").updateOne({ id: test.id }, { $inc: { unlockCount: 1 } });
  res.json({ id: test.id, body: test.body, linkUrl: test.linkUrl || "", fileUrl: test.fileUrl || "", fileName: test.fileName || "" });
});

app.post("/api/admin/tests/upload", requireAdmin, upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "파일을 선택해 주세요." });
  res.json({ fileUrl: `/uploads/${req.file.filename}`, fileName: req.file.originalname });
});

app.get("/api/apply-fields", async (_req, res) => {
  res.json((await col("applyFields").find({}).sort({ order: 1 }).toArray()).map(publicApplyField));
});

app.get("/api/notices", async (_req, res) => {
  res.json((await col("notices").find({}).sort({ createdAt: -1 }).toArray()).map(publicNotice));
});

app.get("/api/posts", async (req, res) => {
  const includeSecrets = isAdmin(await userFromReq(req));
  res.json((await col("posts").find({}).sort({ createdAt: -1 }).toArray()).map((post) => publicPost(post, { includeSecrets })));
});

app.post("/api/posts/:id/comments", async (req, res) => {
  const post = await col("posts").findOne({ id: req.params.id });
  if (!post) return res.status(404).json({ error: "게시글을 찾을 수 없습니다." });
  const name = String(req.body.name || "").trim();
  const body = String(req.body.body || "").trim();
  const password = String(req.body.password || "");
  if (!name || !body || password.length < 4) {
    return res.status(400).json({ error: "이름, 댓글 내용과 4자 이상의 비밀번호를 입력해 주세요." });
  }
  const comment = {
    id: makeId("comment"),
    name,
    body,
    isSecret: Boolean(req.body.isSecret),
    passwordHash: await bcrypt.hash(password, 10),
    createdAt: new Date(),
  };
  await col("posts").updateOne({ id: post.id }, { $push: { comments: comment } });
  const includeSecrets = isAdmin(await userFromReq(req));
  res.json(publicPost({ ...post, comments: [...(post.comments || []), comment] }, { includeSecrets }));
});

app.post("/api/posts/:postId/comments/:commentId/unlock", async (req, res) => {
  const post = await col("posts").findOne({ id: req.params.postId });
  const comment = (post?.comments || []).find((entry) => entry.id === req.params.commentId);
  if (!post || !comment) return res.status(404).json({ error: "댓글을 찾을 수 없습니다." });
  const admin = isAdmin(await userFromReq(req));
  const password = String(req.body.password || "");
  const [commentPasswordMatches, postPasswordMatches] = await Promise.all([
    comment.passwordHash ? bcrypt.compare(password, comment.passwordHash) : false,
    post.passwordHash ? bcrypt.compare(password, post.passwordHash) : false,
  ]);
  if (!admin && !commentPasswordMatches && !postPasswordMatches) {
    return res.status(403).json({ error: "게시글 또는 댓글 비밀번호가 올바르지 않습니다." });
  }
  res.json({ id: comment.id, body: comment.body });
});

app.delete("/api/posts/:postId/comments/:commentId", async (req, res) => {
  const post = await col("posts").findOne({ id: req.params.postId });
  if (!post) return res.status(404).json({ error: "게시글을 찾을 수 없습니다." });
  const comment = (post.comments || []).find((entry) => entry.id === req.params.commentId);
  if (!comment) return res.status(404).json({ error: "댓글을 찾을 수 없습니다." });
  const admin = isAdmin(await userFromReq(req));
  const passwordMatches = comment.passwordHash && (await bcrypt.compare(String(req.body.password || ""), comment.passwordHash));
  if (!admin && !passwordMatches) return res.status(403).json({ error: "비밀번호가 올바르지 않습니다." });
  await col("posts").updateOne({ id: post.id }, { $pull: { comments: { id: comment.id } } });
  res.json({ ok: true });
});

app.post("/api/posts", async (req, res) => {
  const name = String(req.body.name || "").trim();
  const title = String(req.body.title || "").trim();
  const body = String(req.body.body || "").trim();
  const password = String(req.body.password || "");
  if (!name || !title || !body || password.length < 4) {
    return res.status(400).json({ error: "이름, 제목, 내용을 입력하고 4자 이상의 비밀번호를 설정해 주세요." });
  }
  const item = {
    id: makeId("post"),
    tag: String(req.body.tag || "질문").trim(),
    name,
    title,
    body,
    passwordHash: await bcrypt.hash(password, 10),
    createdAt: new Date(),
  };
  await col("posts").insertOne(item);
  res.json(publicPost(item));
});

async function canEditPost(req, current) {
  if (!current) return false;
  if (isAdmin(await userFromReq(req))) return true;
  if (!current.passwordHash) return false;
  return bcrypt.compare(String(req.body.password || ""), current.passwordHash);
}

app.put("/api/posts/:id", async (req, res) => {
  const current = await col("posts").findOne({ id: req.params.id });
  if (!current) return res.status(404).json({ error: "게시글을 찾을 수 없습니다." });
  if (!(await canEditPost(req, current))) return res.status(403).json({ error: "비밀번호가 올바르지 않습니다." });
  const item = postPayload(req.body, req.params.id, current);
  if (!item.title || !item.body) return res.status(400).json({ error: "제목과 내용을 입력해 주세요." });
  await col("posts").updateOne({ id: req.params.id }, { $set: { tag: item.tag, name: item.name, title: item.title, body: item.body } });
  res.json(publicPost({ ...current, ...item }));
});

app.delete("/api/posts/:id", async (req, res) => {
  const current = await col("posts").findOne({ id: req.params.id });
  if (!current) return res.status(404).json({ error: "게시글을 찾을 수 없습니다." });
  if (!(await canEditPost(req, current))) return res.status(403).json({ error: "비밀번호가 올바르지 않습니다." });
  await col("posts").deleteOne({ id: req.params.id });
  res.json({ ok: true });
});

app.post("/api/auth/signup", async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const phone = String(req.body.phone || "").trim();
  const password = String(req.body.password || "");
  if (!name || !email) return res.status(400).json({ error: "이름과 이메일을 입력해 주세요." });
  if (!validPassword(password)) return res.status(400).json({ error: "비밀번호는 영문과 숫자를 포함해 8자 이상이어야 합니다." });
  if (!validPhone(phone)) return res.status(400).json({ error: "전화번호를 올바르게 입력해 주세요. 예: 010-1234-5678" });
  if (await col("users").findOne({ email })) return res.status(409).json({ error: "이미 가입된 이메일입니다. 로그인 해주세요." });
  const role = (await col("users").countDocuments()) === 0 ? "admin" : "user";
  await col("users").insertOne({ name, email, phone, passwordHash: await bcrypt.hash(password, 10), role, createdAt: new Date() });
  res.json({ token: await createSession(email), user: publicUser({ name, email, phone, role }) });
});

app.post("/api/auth/login", async (req, res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const user = await col("users").findOne({ email });

  if (user?.loginLockedUntil && user.loginLockedUntil > new Date()) {
    const retryAfterSeconds = Math.max(1, Math.ceil((user.loginLockedUntil.getTime() - Date.now()) / 1000));
    res.set("Retry-After", String(retryAfterSeconds));
    return res.status(429).json({
      error: "로그인 시도가 여러 번 실패해 계정이 잠시 잠겼습니다. 15분 후 다시 시도해 주세요.",
      retryAfterSeconds,
    });
  }

  if (!user || !(await bcrypt.compare(String(req.body.password || ""), user.passwordHash || ""))) {
    if (user) {
      const failedCount = Number(user.loginFailedCount || 0) + 1;
      if (failedCount >= LOGIN_MAX_FAILED_ATTEMPTS) {
        const loginLockedUntil = new Date(Date.now() + LOGIN_LOCK_MS);
        await col("users").updateOne(
          { email },
          { $set: { loginFailedCount: 0, loginLockedUntil } },
        );
        const retryAfterSeconds = Math.ceil(LOGIN_LOCK_MS / 1000);
        res.set("Retry-After", String(retryAfterSeconds));
        return res.status(429).json({
          error: "로그인 시도가 여러 번 실패해 계정이 15분 동안 잠겼습니다.",
          retryAfterSeconds,
        });
      }
      await col("users").updateOne(
        { email },
        { $set: { loginFailedCount: failedCount }, $unset: { loginLockedUntil: "" } },
      );
    }
    return res.status(401).json({ error: "이메일 또는 비밀번호가 올바르지 않습니다." });
  }

  await col("users").updateOne(
    { email },
    { $unset: { loginFailedCount: "", loginLockedUntil: "" } },
  );
  res.json({ token: await createSession(email), user: publicUser(user) });
});

app.post("/api/auth/logout", async (req, res) => {
  const token = bearer(req);
  if (token) await col("sessions").deleteOne({ token });
  res.json({ ok: true });
});

app.put("/api/auth/me", requireAuth, async (req, res) => {
  const name = String(req.body.name || "").trim();
  const phone = String(req.body.phone || "").trim();
  if (!name) return res.status(400).json({ error: "이름을 입력해 주세요." });
  if (!validPhone(phone)) return res.status(400).json({ error: "전화번호를 올바르게 입력해 주세요. 예: 010-1234-5678" });
  await col("users").updateOne({ email: req.user.email }, { $set: { name, phone } });
  res.json(publicUser({ ...req.user, name, phone }));
});

app.put("/api/auth/password", requireAuth, async (req, res) => {
  const currentPassword = String(req.body.currentPassword || "");
  const newPassword = String(req.body.newPassword || "");
  if (!(await bcrypt.compare(currentPassword, req.user.passwordHash || ""))) {
    return res.status(403).json({ error: "현재 비밀번호가 올바르지 않습니다." });
  }
  if (!validPassword(newPassword)) return res.status(400).json({ error: "새 비밀번호는 영문과 숫자를 포함해 8자 이상이어야 합니다." });
  await col("users").updateOne({ email: req.user.email }, { $set: { passwordHash: await bcrypt.hash(newPassword, 10) } });
  res.json({ ok: true });
});

// No email/SMS provider is configured, so this verifies identity with the
// account's own name+email+phone instead of a mailed reset link — reasonable
// for this site's scale, but anyone who knows those three details for an
// account could reset its password. Add real email-based verification if
// that becomes a concern.
app.post("/api/auth/reset-password", async (req, res) => {
  const name = String(req.body.name || "").trim();
  const email = String(req.body.email || "").trim().toLowerCase();
  const phone = String(req.body.phone || "").trim();
  const password = String(req.body.password || "");
  const digitsOnly = (value) => String(value || "").replace(/\D/g, "");
  if (!validPassword(password)) return res.status(400).json({ error: "비밀번호는 영문과 숫자를 포함해 8자 이상이어야 합니다." });
  const user = await col("users").findOne({ email });
  if (!user || user.name !== name || digitsOnly(user.phone) !== digitsOnly(phone)) {
    return res.status(401).json({ error: "일치하는 회원 정보를 찾을 수 없습니다." });
  }
  await col("users").updateOne(
    { email },
    {
      $set: { passwordHash: await bcrypt.hash(password, 10) },
      $unset: { loginFailedCount: "", loginLockedUntil: "" },
    },
  );
  res.json({ ok: true });
});

// Store the template in MongoDB so it survives serverless deployments.
function publicInstructorSettings(item) {
  return { email: item?.email || "oncodelab1@gmail.com", fileName: item?.fileName || "강사 카드.hwp", downloadUrl: item?.fileBase64 ? "/api/instructor-template/download" : "/downloads/instructor-application.hwp" };
}

app.get("/api/instructor-template", async (_req, res) => {
  const item = await col("instructorSettings").findOne({ _id: "application" });
  res.set("Cache-Control", "no-store").json(publicInstructorSettings(item));
});

app.get("/api/instructor-template/download", async (_req, res) => {
  const item = await col("instructorSettings").findOne({ _id: "application" });
  if (!item?.fileBase64) return res.status(404).json({ error: "아직 신청서 양식이 등록되지 않았습니다." });
  res.set({ "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename="instructor-application${path.extname(item.fileName)}"; filename*=UTF-8''${encodeURIComponent(item.fileName)}`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  res.send(Buffer.from(item.fileBase64, "base64"));
});

app.put("/api/admin/instructor-template", requireAdmin, async (req, res) => {
  const email = String(req.body.email || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: "제출 이메일을 올바르게 입력해 주세요." });
  const data = { email };
  if (req.body.fileBase64) {
    const fileName = String(req.body.fileName || "").replace(/[\x00-\x1f\x7f/\\]/g, "").slice(0, 160);
    const fileBase64 = String(req.body.fileBase64);
    if (!/\.(pdf|doc|docx|hwp|hwpx)$/i.test(fileName) || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(fileBase64) || Buffer.from(fileBase64, "base64").length > 3 * 1024 * 1024) {
      return res.status(400).json({ error: "PDF, Word, 한글 파일(3MB 이하)을 등록해 주세요." });
    }
    Object.assign(data, { fileName, fileBase64 });
  }
  await col("instructorSettings").updateOne({ _id: "application" }, { $set: data }, { upsert: true });
  res.json({ ok: true });
});

app.post("/api/applications", async (req, res) => {
  if (req.body.kind === "instructor") {
    const item = instructorApplyPayload(req.body);
    const applicant = item.instructor;
    if (!applicant.name || !applicant.email || !applicant.phone) {
      return res.status(400).json({ error: "필수 항목을 모두 입력해 주세요." });
    }
    if (!validPhone(applicant.phone)) return res.status(400).json({ error: "전화번호를 올바르게 입력해 주세요." });
    await col("applications").insertOne(item);
    return res.json(publicApplication(item));
  }
  if (req.body.kind === "class") {
    const classId = String(req.body.classId || "").trim();
    const classTitle = String(req.body.type || "").trim();
    const [user, fields, cls] = await Promise.all([
      userFromReq(req),
      col("applyFields").find({}, { projection: { id: 1, type: 1 } }).sort({ order: 1 }).toArray(),
      col("classes").findOne(classId ? { id: classId } : { title: classTitle }, { projection: { id: 1, title: 1, status: 1 } }),
    ]);
    if (!user) return res.status(401).json({ error: "로그인이 필요합니다." });
    if (!cls) return res.status(404).json({ error: "교육을 찾을 수 없습니다." });
    if (classApplicationClosed(cls.status)) return res.status(400).json({ error: "마감되었거나 종료된 교육입니다." });
    const applicationKey = `class-application:${crypto.createHash("sha256").update(`${user.email}:${cls.id}`).digest("hex")}`;
    const existing = await col("applications").findOne({
      $or: [
        { _id: applicationKey },
        { applicantEmail: user.email, classId: cls.id },
        { applicantEmail: user.email, type: cls.title },
      ],
    });
    if (existing) return res.json(publicApplication(existing));
    const item = applyPayload({ ...req.body, type: cls.title, classId: cls.id }, null, fields);
    item.classId = cls.id;
    item.type = cls.title;
    item.applicantEmail = user.email;
    item.status = "pending";
    item.createdAt = new Date();
    item._id = applicationKey;
    fields.forEach((field, index) => {
      if (field.type === "tel") item.values[field.id] = user.phone || "";
      else if (field.type === "email") item.values[field.id] = user.email || "";
      else if (index === 0) item.values[field.id] = user.name || "";
    });
    try {
      const saved = unwrap(await col("applications").findOneAndUpdate(
        { _id: applicationKey },
        { $setOnInsert: item },
        { upsert: true, returnDocument: "after" },
      ));
      return res.json(publicApplication(saved || item));
    } catch (error) {
      if (error.code !== 11000) throw error;
      return res.json(publicApplication(await col("applications").findOne({ _id: applicationKey }) || item));
    }
  }
  const fields = await col("applyFields").find({}).sort({ order: 1 }).toArray();
  const item = applyPayload(req.body, null, fields);
  const missingRequired = fields.some((field) => field.required && !item.values[field.id]);
  if (missingRequired) {
    return res.status(400).json({ error: "필수 항목을 모두 입력해 주세요." });
  }
  await col("applications").insertOne(item);
  res.json(publicApplication(item));
});

app.get("/api/admin/applications", requireAdmin, async (_req, res) => {
  const list = await col("applications").find({}).project({
    id: 1, classId: 1, kind: 1, type: 1, values: 1, instructor: 1, note: 1, status: 1, createdAt: 1, viewedAt: 1,
  }).sort({ createdAt: -1 }).toArray();
  res.json(list.map(publicApplication));
});

app.post("/api/admin/applications", requireAdmin, async (req, res) => {
  const fields = await col("applyFields").find({}).sort({ order: 1 }).toArray();
  const item = { ...applyPayload(req.body, null, fields), note: String(req.body.note || "").trim(), viewedAt: null };
  if (!item.type) return res.status(400).json({ error: "신청 교육을 선택해 주세요." });
  await saveDoc(res, "applications", null, item, publicApplication);
});

app.put("/api/admin/applications/:id", requireAdmin, async (req, res) => {
  const current = await col("applications").findOne({ id: req.params.id });
  if (current?.kind === "instructor") {
    const item = { ...instructorApplyPayload(req.body, req.params.id, current), viewedAt: null };
    return saveDoc(res, "applications", req.params.id, item, publicApplication, "신청 내역을 찾을 수 없습니다.");
  }
  const fields = await col("applyFields").find({}).sort({ order: 1 }).toArray();
  // 상태 변경/수정 등 내용이 바뀔 때마다 다시 "안읽음"으로 표시해 다른 관리자도 변경을 알아챌 수 있게 한다.
  const item = { ...applyPayload({ ...req.body, classId: req.body.classId || current?.classId || "", createdAt: current?.createdAt }, req.params.id, fields), note: String(req.body.note || "").trim(), viewedAt: null };
  if (!item.type) return res.status(400).json({ error: "신청 교육을 선택해 주세요." });
  await saveDoc(res, "applications", req.params.id, item, publicApplication, "신청 내역을 찾을 수 없습니다.");
});

app.post("/api/admin/applications/:id/viewed", requireAdmin, async (req, res) => {
  const updated = unwrap(
    await col("applications").findOneAndUpdate({ id: req.params.id }, { $set: { viewedAt: new Date() } }, { returnDocument: "after" }),
  );
  if (!updated) return res.status(404).json({ error: "신청 내역을 찾을 수 없습니다." });
  res.json(publicApplication(updated));
});

app.delete("/api/admin/applications/:id", requireAdmin, async (req, res) => {
  if (!(await col("applications").deleteOne({ id: req.params.id })).deletedCount) {
    return res.status(404).json({ error: "신청 내역을 찾을 수 없습니다." });
  }
  res.json({ ok: true });
});

app.get("/api/admin/users", requireAdmin, async (_req, res) => {
  res.json((await col("users").find({}).project({ passwordHash: 0 }).toArray()).map(publicUser));
});

app.patch("/api/admin/users/:email/role", requireAdmin, async (req, res) => {
  const email = decodeURIComponent(req.params.email).toLowerCase();
  const role = req.body.role === "admin" ? "admin" : "user";
  if (role !== "admin" && (await col("users").countDocuments({ role: "admin", email: { $ne: email } })) === 0) {
    return res.status(400).json({ error: "마지막 관리자 권한은 해제할 수 없습니다." });
  }
  const updated = unwrap(await col("users").findOneAndUpdate({ email }, { $set: { role } }, { returnDocument: "after" }));
  if (!updated) return res.status(404).json({ error: "회원을 찾을 수 없습니다." });
  res.json({ user: publicUser(updated) });
});

app.delete("/api/admin/users/:email", requireAdmin, async (req, res) => {
  const email = decodeURIComponent(req.params.email).toLowerCase();
  if (email === req.user.email) {
    return res.status(400).json({ error: "본인 계정은 삭제할 수 없습니다." });
  }
  const target = await col("users").findOne({ email });
  if (!target) return res.status(404).json({ error: "회원을 찾을 수 없습니다." });
  if (isAdmin(target) && (await col("users").countDocuments({ role: "admin", email: { $ne: email } })) === 0) {
    return res.status(400).json({ error: "마지막 관리자 계정은 삭제할 수 없습니다." });
  }
  await col("users").deleteOne({ email });
  await col("sessions").deleteMany({ email });
  res.json({ ok: true });
});

app.post("/api/admin/classes", requireAdmin, async (req, res) => {
  const item = classPayload(req.body);
  if (!item.title) return res.status(400).json({ error: "교육 제목을 입력해 주세요." });
  await saveDoc(res, "classes", null, item, (doc) => publicClass(doc, { includeSecret: true }));
});

app.put("/api/admin/classes/order", requireAdmin, async (req, res) => {
  const ids = Array.isArray(req.body.ids) ? req.body.ids.map(String) : [];
  const uniqueIds = [...new Set(ids)];
  const count = await col("classes").countDocuments();
  if (uniqueIds.length !== count) return res.status(400).json({ error: "전체 Class 순서를 다시 확인해 주세요." });
  await col("classes").bulkWrite(uniqueIds.map((id, order) => ({ updateOne: { filter: { id }, update: { $set: { order } } } })));
  clearPublicCache();
  res.json({ ok: true });
});

app.put("/api/admin/classes/:id", requireAdmin, async (req, res) => {
  const item = classPayload(req.body, req.params.id);
  if (!item.title) return res.status(400).json({ error: "교육 제목을 입력해 주세요." });
  // The edit form receives an image endpoint, not the stored data URL.
  // Omitting posterUrl, or sending that endpoint back, leaves the stored image in place.
  // An explicit empty string still removes it.
  if (shouldPreserveClassPoster(req.body, req.params.id)) {
    delete item.posterUrl;
    delete item.posterVersion;
  }
  await saveDoc(res, "classes", req.params.id, item, (doc) => publicClass(doc, { includeSecret: true }), "교육을 찾을 수 없습니다.");
});

app.delete("/api/admin/classes/:id", requireAdmin, async (req, res) => {
  if (!(await col("classes").deleteOne({ id: req.params.id })).deletedCount) {
    return res.status(404).json({ error: "교육을 찾을 수 없습니다." });
  }
  clearPublicCache();
  res.json({ ok: true });
});

app.post("/api/admin/tests", requireAdmin, async (req, res) => {
  const item = testPayload(req.body);
  if (!item.title) return res.status(400).json({ error: "제목을 입력해 주세요." });
  await saveDoc(res, "tests", null, item, (doc) => publicTest(doc, { includeSecret: true }));
});

app.put("/api/admin/tests/:id", requireAdmin, async (req, res) => {
  const current = await col("tests").findOne({ id: req.params.id });
  const item = testPayload(req.body, req.params.id, current || {});
  if (!item.title) return res.status(400).json({ error: "제목을 입력해 주세요." });
  await saveDoc(res, "tests", req.params.id, item, (doc) => publicTest(doc, { includeSecret: true }), "TEST를 찾을 수 없습니다.");
});

app.patch("/api/admin/tests/:id/pin", requireAdmin, async (req, res) => {
  const pinned = req.body.pinned === true;
  const updated = unwrap(
    await col("tests").findOneAndUpdate(
      { id: req.params.id },
      { $set: { pinned, pinnedAt: pinned ? new Date() : null } },
      { returnDocument: "after" },
    ),
  );
  if (!updated) return res.status(404).json({ error: "TEST를 찾을 수 없습니다." });
  res.json(publicTest(updated, { includeSecret: true }));
});

app.delete("/api/admin/tests/:id", requireAdmin, async (req, res) => {
  if (!(await col("tests").deleteOne({ id: req.params.id })).deletedCount) {
    return res.status(404).json({ error: "TEST를 찾을 수 없습니다." });
  }
  res.json({ ok: true });
});

app.post("/api/admin/notices", requireAdmin, async (req, res) => {
  const item = noticePayload(req.body);
  if (!item.title || !item.body) return res.status(400).json({ error: "제목과 내용을 입력해 주세요." });
  await saveDoc(res, "notices", null, item, publicNotice);
});

app.put("/api/admin/notices/:id", requireAdmin, async (req, res) => {
  const current = await col("notices").findOne({ id: req.params.id });
  const item = noticePayload({ ...req.body, createdAt: current?.createdAt }, req.params.id);
  if (!item.title || !item.body) return res.status(400).json({ error: "제목과 내용을 입력해 주세요." });
  await saveDoc(res, "notices", req.params.id, item, publicNotice, "공지사항을 찾을 수 없습니다.");
});

app.delete("/api/admin/notices/:id", requireAdmin, async (req, res) => {
  if (!(await col("notices").deleteOne({ id: req.params.id })).deletedCount) {
    return res.status(404).json({ error: "공지사항을 찾을 수 없습니다." });
  }
  res.json({ ok: true });
});

app.post("/api/admin/posts", requireAdmin, async (req, res) => {
  const item = postPayload(req.body);
  if (!item.title || !item.body) return res.status(400).json({ error: "제목과 내용을 입력해 주세요." });
  await saveDoc(res, "posts", null, item, publicPost);
});

app.put("/api/admin/posts/:id", requireAdmin, async (req, res) => {
  const current = await col("posts").findOne({ id: req.params.id });
  const item = postPayload(req.body, req.params.id, current);
  if (!item.title || !item.body) return res.status(400).json({ error: "제목과 내용을 입력해 주세요." });
  await saveDoc(res, "posts", req.params.id, item, publicPost, "게시글을 찾을 수 없습니다.");
});

app.delete("/api/admin/posts/:id", requireAdmin, async (req, res) => {
  if (!(await col("posts").deleteOne({ id: req.params.id })).deletedCount) {
    return res.status(404).json({ error: "게시글을 찾을 수 없습니다." });
  }
  res.json({ ok: true });
});

app.post("/api/admin/apply-fields", requireAdmin, async (req, res) => {
  const count = await col("applyFields").countDocuments();
  const item = applyFieldPayload(req.body, null, count);
  if (!item.label) return res.status(400).json({ error: "항목 이름을 입력해 주세요." });
  await saveDoc(res, "applyFields", null, item, publicApplyField);
});

app.put("/api/admin/apply-fields/:id", requireAdmin, async (req, res) => {
  const current = await col("applyFields").findOne({ id: req.params.id });
  const item = applyFieldPayload(req.body, req.params.id, current?.order);
  if (!item.label) return res.status(400).json({ error: "항목 이름을 입력해 주세요." });
  await saveDoc(res, "applyFields", req.params.id, item, publicApplyField, "입력 항목을 찾을 수 없습니다.");
});

app.delete("/api/admin/apply-fields/:id", requireAdmin, async (req, res) => {
  if (!(await col("applyFields").deleteOne({ id: req.params.id })).deletedCount) {
    return res.status(404).json({ error: "입력 항목을 찾을 수 없습니다." });
  }
  res.json({ ok: true });
});

function visitCollections() {
  return { visitStats: col("visitStats"), visitKeys: col("visitKeys") };
}

app.get("/api/visits", async (_req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(await readVisitStats(visitCollections()));
});

app.post("/api/visits", async (req, res) => {
  res.set("Cache-Control", "no-store");
  const purpose = String(req.get("sec-purpose") || req.get("purpose") || "");
  const collections = visitCollections();
  if (/prefetch/i.test(purpose) || !isSiteOrigin(req.get("origin"))) {
    return res.json(await readVisitStats(collections));
  }
  res.json(await recordVisit(collections, {
    visitorId: req.body?.visitorId,
    userAgent: req.get("user-agent"),
  }));
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(500).json({ error: "서버 오류가 발생했습니다." });
});

if (!isServerless) {
  try {
    await connectDb();
    app.listen(port, () => console.log(`Oncodelab API http://127.0.0.1:${port}`));
  } catch (error) {
    console.error("서버를 시작하지 못했습니다.");
    console.error(error.message);
    process.exit(1);
  }
}

export default app;
