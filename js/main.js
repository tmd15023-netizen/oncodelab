// Cross-origin redirects strip Authorization. Call the canonical API directly
// even when a browser still has an older page open on the apex domain.
const API = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? "http://127.0.0.1:3000"
  : location.hostname === "oncodelab.co.kr" ? "https://www.oncodelab.co.kr" : "";

let classCache = [];
let popupCache = null;
let homePopupShown = false;
let classListPage = 1;
const CLASS_PAGE_SIZE = 9;
let testCache = [];
let userCache = [];
let applyCache = [];
let noticeCache = [];
let postCache = [];
let applyFieldCache = [];
let myApplyAccess = {};
let myClassApplications = [];
let publicClassDataState = "loading";
let myApplicationsState = "idle";
let adminTab = "overview";
let adminUsersPage = 1;
let adminUsersSearch = "";
let adminUsersSort = "newest";
let adminDataState = "loading";
let adminListsState = "loading";
let adminDataError = "";
let adminNav = "overview";
let editClassId = null;
let editTestId = null;
let editApplyId = null;
let viewApplyId = null;
let editNoticeId = null;
let editPostId = null;
let editFieldId = null;
let applyFilter = { search: "", status: "all", classTitle: "all" };
let communityTab = "info";
let editPostState = null;
let blogReviewCache = [];
let reviewSearch = "";
let reviewPage = 1;
const REVIEW_PAGE_SIZE = 20;

const courses = [
  { type: "live", tag: "라이브 LAB", title: "엔트리 코딩 기초 마스터", age: "초등 3~4학년", track: "A 스타터" },
  { type: "live", tag: "라이브 LAB", title: "파이썬 퀴즈 프로그램 만들기", age: "초등 5학년 이상", track: "A 스타터" },
  { type: "vod", tag: "VOD LAB", title: "프린터 활동지로 배우는 코딩 개념", age: "초등 저학년", track: "A 스타터" },
  { type: "off", tag: "오프라인 LAB", title: "마이크로비트 게임 메이커", age: "초등 3학년 이상", track: "B 크리에이터" },
  { type: "live", tag: "라이브 LAB", title: "피그마 UI 디자인 스타터", age: "초등 5학년 이상", track: "B 크리에이터" },
  { type: "vod", tag: "프로젝트", title: "AI 코딩 프로젝트", age: "초등 5학년 이상", track: "C 프로젝트" },
];

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function assetUrl(value) {
  const url = String(value || "");
  return /^(data:|https?:\/\/)/i.test(url) ? url : API + url;
}

function readJson(storage, key, fallback) {
  try {
    return JSON.parse(storage.getItem(key) || JSON.stringify(fallback));
  } catch {
    return fallback;
  }
}

function token() {
  return localStorage.getItem("oncodelab-token") || "";
}

function getSession() {
  return readJson(localStorage, "oncodelab-session", null);
}

function isAdmin(user = getSession()) {
  return (user?.role || "user") === "admin";
}

function saveAuth(result) {
  localStorage.setItem("oncodelab-token", result.token);
  localStorage.setItem("oncodelab-session", JSON.stringify(result.user));
}

function clearAuth() {
  localStorage.removeItem("oncodelab-token");
  localStorage.removeItem("oncodelab-session");
}

function fetchCacheMode(path, options) {
  const method = String(options.method || "GET").toUpperCase();
  if (method !== "GET") return "no-store";
  if (path.startsWith("/api/site-data?view=home") || path.startsWith("/api/blog-reviews") || path.startsWith("/api/classes") || path.startsWith("/api/tests") || path.startsWith("/api/notices") || path.startsWith("/api/posts")) {
    return "default";
  }
  return "no-store";
}

async function api(path, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers["Content-Type"] = "application/json";
  if (token()) headers.Authorization = `Bearer ${token()}`;
  let res;
  try {
    res = await fetch(API + path, { cache: fetchCacheMode(path, options), ...options, headers });
  } catch (error) {
    if (error?.name === "AbortError" || error?.name === "TimeoutError") {
      const abortError = new Error("요청 시간이 초과되었습니다.");
      abortError.name = error.name;
      throw abortError;
    }
    throw new Error("서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "요청에 실패했습니다.");
  return data;
}

function applyHomeData(data) {
  classCache = data.classes || [];
  testCache = data.tests || [];
  noticeCache = data.notices || [];
  popupCache = data.popup || null;
}

function applyMyApplications(myApplications) {
  myApplyAccess = {};
  myClassApplications = myApplications || [];
  for (const item of myClassApplications) {
    if (!item.classAccess) continue;
    if (item.classId) myApplyAccess[item.classId] = item.classAccess;
    myApplyAccess[item.type] = item.classAccess;
  }
}

async function loadMyClassApplications() {
  if (typeof getSession !== "function" || !getSession()) {
    applyMyApplications([]);
    myApplicationsState = "ready";
    return [];
  }
  myApplicationsState = "loading";
  const myApplications = await api("/api/my-applications");
  applyMyApplications(myApplications);
  myApplicationsState = "ready";
  return myApplications;
}

function pageLoadingStatus(text) {
  return `<p class="page-loading-status" role="status"><span class="page-loading-dots" aria-hidden="true"><i></i><i></i><i></i></span>${escapeHtml(text)}</p>`;
}

function paintPublicClassSurfaces() {
  if (typeof renderClassPage === "function") renderClassPage();
  if (typeof renderClassDetailPage === "function") renderClassDetailPage();
  if (typeof renderHomePreviews === "function" && typeof document !== "undefined" && document.getElementById("home-class-preview")) renderHomePreviews();
}

function hasAppliedForClass(classTitle, classId = "") {
  return myClassApplications.some((item) => {
    if (classId && item.classId === classId) return true;
    if (item.type === classTitle) return true;
    const normalize = (value) => String(value || "").replace(/^\s*\(\s*\d+\s*기\s*\)\s*/, "").replace(/\s+/g, " ").trim();
    return normalize(item.type) === normalize(classTitle);
  });
}

function readHomeCache() {
  return readJson(localStorage, "oncodelab-home-data", null) || readJson(sessionStorage, "oncodelab-home-data", null);
}

function writeHomeCache(data) {
  const payload = JSON.stringify({
    at: Date.now(),
    data: { classes: data.classes || [], tests: data.tests || [], notices: data.notices || [], popup: data.popup || null },
  });
  try { localStorage.setItem("oncodelab-home-data", payload); } catch { /* ignore quota */ }
  try { sessionStorage.setItem("oncodelab-home-data", payload); } catch { /* ignore quota */ }
}

function preloadHomeMedia(data) {
  if (typeof document === "undefined" || !document.head) return;
  const urls = [];
  if (data?.popup?.enabled && data.popup.imageUrl) urls.push(data.popup.imageUrl);
  if (data?.popup?.image2Url && data.popup.secondEnabled !== false) urls.push(data.popup.image2Url);
  for (const item of (data?.classes || []).slice(0, 4)) {
    if (item.posterUrl) urls.push(item.posterUrl);
  }
  for (const url of urls) {
    const href = typeof assetUrl === "function" ? assetUrl(url) : url;
    if (document.querySelector(`link[data-home-preload="${href}"]`)) continue;
    const link = document.createElement("link");
    link.rel = "preload";
    link.as = "image";
    link.href = href;
    link.setAttribute("data-home-preload", href);
    document.head.append(link);
  }
}

function paintHomeAboveFold() {
  renderHomePreviews();
  scheduleHomePopup();
}

function scheduleHomePopup() {
  if (homePopupShown || scheduleHomePopup.timer) return;
  scheduleHomePopup.timer = setTimeout(() => showHomePopup(), 800);
}

function hydrateHomeCache() {
  if (typeof document === "undefined") return false;
  if (!document.getElementById("home-class-preview") && !document.getElementById("class-list") && !document.getElementById("class-detail")) return false;
  const cached = readHomeCache();
  if (!cached?.data?.classes) return false;
  applyHomeData(cached.data);
  publicClassDataState = "ready";
  preloadHomeMedia(cached.data);
  return true;
}

async function loadHomeSiteData() {
  const pending = typeof globalThis !== "undefined" ? globalThis.__oncodelabHomeRequest : null;
  if (typeof globalThis !== "undefined") globalThis.__oncodelabHomeRequest = null;
  if (pending) {
    try {
      const data = await pending;
      if (data?.classes || data?.popup) return data;
    } catch (error) {
      console.warn(error.message);
    }
  }
  return api("/api/site-data?view=home&r=20261112-posters");
}

function requestTimeout(ms) {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    try { return AbortSignal.timeout(ms); } catch { /* older runtimes */ }
  }
  if (typeof AbortController === "undefined") return undefined;
  const controller = new AbortController();
  setTimeout(() => controller.abort(), ms);
  return controller.signal;
}

function timeoutMessage(error, fallback) {
  return error.name === "TimeoutError" || error.name === "AbortError" ? fallback : error.message;
}

function isPublicClassPage() {
  return typeof document !== "undefined" && Boolean(
    document.getElementById("home-class-preview")
    || document.getElementById("class-list")
    || document.getElementById("class-detail"),
  );
}

function popupHref(url) {
  const value = String(url || "").trim();
  if (/^https?:\/\//i.test(value) || /^\/(?!\/)/.test(value)) return value;
  if (/^(class|class-detail|contact|diagnosis|notice|community|instructor|program|about)([/?#]|$)/i.test(value)) {
    return `/${value}`;
  }
  return "/class";
}

async function loadSiteData() {
  // Public class surfaces share the cached homepage payload.
  if (isPublicClassPage()) {
    try {
      const data = await loadHomeSiteData();
      applyHomeData(data);
      publicClassDataState = "ready";
      writeHomeCache(data);
      preloadHomeMedia(data);
      paintPublicClassSurfaces();
      try { await loadMyClassApplications(); } catch (error) { console.warn(error.message); }
      paintPublicClassSurfaces();
    } catch (error) {
      console.warn(error.message);
      publicClassDataState = classCache.length ? "ready" : "error";
      paintPublicClassSurfaces();
      if (!classCache.length) {
        for (const id of ["home-class-preview", "home-test-preview", "home-notice-preview"]) {
          const box = document.getElementById(id);
          if (box) box.textContent = "불러오지 못했습니다. 새로고침해 주세요.";
        }
      }
    }
    return;
  }
  const safe = async (promise) => {
    let timer;
    try {
      return await Promise.race([
        promise.catch((error) => { console.warn(error.message); return null; }),
        new Promise((resolve) => {
          // Serverless cold starts can take longer than 10 seconds; do not show
          // existing classes or admin records as an empty list prematurely.
          timer = setTimeout(() => { console.warn("데이터 요청 시간이 초과되었습니다."); resolve(null); }, 60000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
  const loggedIn = Boolean(getSession());
  const adminPage = isAdmin() && typeof document !== "undefined" && Boolean(document.getElementById("admin"));
  if (adminPage) {
    const applyAdminShell = (data) => {
      if (data.classes) classCache = data.classes;
      if (data.tests) testCache = data.tests;
      if (data.notices) noticeCache = data.notices;
      if (data.posts) postCache = data.posts;
      if (data.applyFields) applyFieldCache = data.applyFields;
      if (data.popup) popupCache = data.popup;
      adminDataState = "ready";
      adminDataError = "";
    };
    const loadAdminLists = async () => {
      const [users, applications] = await Promise.all([
        api("/api/admin/users"),
        api("/api/admin/applications"),
      ]);
      if (!Array.isArray(users) || !Array.isArray(applications)) {
        throw new Error("관리자 인증을 확인할 수 없습니다. 다시 로그인해 주세요.");
      }
      userCache = users;
      applyCache = applications;
      adminListsState = "ready";
    };
    const paintAdmin = () => { if (typeof initAdmin === "function") initAdmin(); };
    try {
      applyAdminShell(await api("/api/site-data?view=admin"));
      paintAdmin();
      try {
        await loadAdminLists();
      } catch (error) {
        adminListsState = "error";
        adminDataError = timeoutMessage(error, "회원과 신청 내역 응답이 늦습니다. 다시 불러와 주세요.");
      }
      paintAdmin();
    } catch (error) {
      adminDataError = timeoutMessage(error, "서버 응답이 늦어 다시 시도합니다.");
      paintAdmin();
      try {
        applyAdminShell(await api("/api/site-data?view=admin"));
        paintAdmin();
        await loadAdminLists();
        paintAdmin();
      } catch (retryError) {
        adminDataState = "error";
        adminDataError = timeoutMessage(retryError, "서버 응답이 늦습니다. 다시 불러와 주세요.");
        paintAdmin();
      }
    }
    return;
  }
  const [siteData, myApplications] = await Promise.all([
    safe(api("/api/site-data")),
    loggedIn ? safe(api("/api/my-applications")) : Promise.resolve(null),
  ]);
  const { classes, tests, notices, posts, applyFields } = siteData || {};
  if (classes) classCache = classes;
  if (tests) testCache = tests;
  if (notices) noticeCache = notices;
  if (posts) postCache = posts;
  if (applyFields) applyFieldCache = applyFields;
  if (siteData) popupCache = siteData.popup || null;
  applyMyApplications(myApplications);
}

// Intentionally in-memory (not sessionStorage): a TEST should require its
// password again every time the page is loaded, and should re-lock itself
// as soon as the visitor actually starts it (see lockTest()).
let unlockedTestIds = [];
let unlockedTestBodies = {};

function unlockedIds() {
  return unlockedTestIds;
}

function unlockedBodies() {
  return unlockedTestBodies;
}

function lockTest(id) {
  unlockedTestIds = unlockedTestIds.filter((entry) => entry !== id);
  delete unlockedTestBodies[id];
  initTests();
}

const COUNSEL_CHAT_URL = "https://open.kakao.com/o/seEpayjh";
const COUNSEL_PHONE_NUMBERS = ["010-8748-2301", "010-4829-4794"];

function setupUnifiedHeader() {
  const header = document.querySelector(".header");
  const main = header?.querySelector(".header-main");
  const brand = main?.querySelector(".brand");
  const nav = main?.querySelector("#nav");
  if (!header || !main || !brand || !nav) return;
  setupNoticeDropdown(nav);

  // Reuse the footer's instructor application page in every shared header.
  if (!nav.querySelector('a[href="instructor"]')) {
    const instructorItem = document.createElement("div");
    instructorItem.className = "nav-item";
    const onInstructorPage = /\/instructor(?:\.html)?\/?$/.test(location.pathname);
    instructorItem.innerHTML = `<a href="instructor"${onInstructorPage ? ' class="active" aria-current="page"' : ""}>강사신청</a>`;
    nav.appendChild(instructorItem);
  }

  const top = document.createElement("div");
  top.className = "site-header-top";
  const actions = document.createElement("div");
  actions.className = "header-actions";
  const phoneLinks = COUNSEL_PHONE_NUMBERS.map((num) => `<a href="tel:${num.replace(/-/g, "")}">${escapeHtml(num)}</a>`).join("");
  actions.innerHTML = `
    <a class="header-consult" href="${escapeHtml(COUNSEL_CHAT_URL)}" target="_blank" rel="noopener">채팅상담</a>
    <span class="header-phone-wrap">
      <button class="header-consult" type="button" id="header-phone-btn" aria-expanded="false" aria-controls="header-phone-popup">전화상담</button>
      <span class="header-phone-popup" id="header-phone-popup">${phoneLinks}</span>
    </span>
    <div class="header-search">
      <div class="header-search-field" data-header-search-field hidden>
        <label class="sr-only" for="header-search-input">사이트 검색</label>
        <input id="header-search-input" class="header-search-input" type="search" placeholder="검색어를 입력하세요" autocomplete="off" />
      </div>
      <button type="button" class="header-search-toggle" data-header-search-toggle aria-expanded="false" aria-controls="header-search-input" aria-label="검색 열기">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <circle cx="11" cy="11" r="7"></circle>
          <path d="M20 20l-3.5-3.5"></path>
        </svg>
      </button>
      <div class="header-search-results" data-header-search-results hidden role="listbox" aria-label="검색 결과"></div>
    </div>
    <a class="btn btn-orange header-inquiry" href="contact">교육신청 / 문의</a>
    <a class="header-account" href="#" data-auth="login">로그인</a>
    <a class="header-account" href="#" data-auth="signup">회원가입</a>
    <button class="menu-btn" type="button">메뉴</button>`;
  actions.querySelector(".menu-btn")?.addEventListener("click", toggleMenu);
  top.append(brand, actions);

  const navRow = document.createElement("div");
  navRow.className = "site-header-nav";
  navRow.append(nav);
  main.replaceChildren(top, navRow);
  header.classList.add("site-header");
  document.querySelector(".topbar")?.remove();
}

function setupNoticeDropdown(nav) {
  const link = nav.querySelector(':scope > .nav-item > a[href="notice"]');
  if (!link || link.parentElement.querySelector(".notice-dropdown")) return;
  const item = link.parentElement;
  item.classList.add("notice-nav");
  nav.querySelector(':scope > .nav-item > a[href="community"]')?.parentElement.remove();
  const dropdown = document.createElement("div");
  dropdown.className = "dropdown notice-dropdown";
  dropdown.id = "notice-dropdown";
  const currentTab = new URLSearchParams(location.search).get("tab") || "info";
  const onCommunity = /\/community(?:\.html)?\/?$/.test(location.pathname);
  if (onCommunity) link.classList.add("active");
  dropdown.innerHTML = [["info", "커뮤니티"], ["review", "교육후기"], ["question", "질문하기"]].map(([tab, label]) =>
    `<a href="community?tab=${tab}"${onCommunity && currentTab === tab ? ' class="active" aria-current="page"' : ""}>${label}</a>`
  ).join("");
  item.append(dropdown);
  link.setAttribute("aria-expanded", "false");
  link.setAttribute("aria-controls", dropdown.id);
  const setOpen = (open) => {
    item.classList.toggle("open", open);
    link.setAttribute("aria-expanded", String(open));
  };
  item.addEventListener("mouseenter", () => { if (window.matchMedia("(hover: hover) and (min-width: 981px)").matches) setOpen(true); });
  item.addEventListener("mouseleave", () => { if (!item.contains(document.activeElement)) setOpen(false); });
  item.addEventListener("focusin", () => { if (window.innerWidth > 980) setOpen(true); });
  item.addEventListener("focusout", (event) => { if (!item.contains(event.relatedTarget)) setOpen(false); });
  link.addEventListener("click", (event) => {
    if (window.innerWidth <= 980 && !item.classList.contains("open")) { event.preventDefault(); setOpen(true); }
  });
  item.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { event.preventDefault(); link.focus(); setOpen(false); }
    if (event.target === link && ["ArrowDown", " "].includes(event.key)) {
      event.preventDefault(); setOpen(true); dropdown.querySelector("a")?.focus();
    }
  });
  document.addEventListener("click", (event) => { if (!item.contains(event.target)) setOpen(false); });
}

function setupCounselButton() {
  const phoneBtn = document.getElementById("header-phone-btn");
  const phonePopup = document.getElementById("header-phone-popup");
  if (!phoneBtn || !phonePopup) return;
  phoneBtn?.addEventListener("click", (event) => {
    event.stopPropagation();
    const open = phonePopup.classList.toggle("open");
    phoneBtn.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("click", (event) => {
    if (phonePopup.classList.contains("open") && !event.target.closest(".header-phone-wrap")) {
      phonePopup.classList.remove("open");
      phoneBtn.setAttribute("aria-expanded", "false");
    }
  });
}

const HEADER_SEARCH_PAGES = [
  { kind: "페이지", title: "온코드랩의 철학", href: "greeting", text: "교육 철학" },
  { kind: "페이지", title: "소개", href: "about", text: "대표 강사 박주라 백승희" },
  { kind: "페이지", title: "교육 프로그램", href: "program", text: "에듀테크 피지컬 AI 생성형 AI 커리큘럼" },
  { kind: "페이지", title: "Class", href: "class", text: "수업 강좌 수강" },
  { kind: "페이지", title: "TEST", href: "diagnosis", text: "진단 평가 테스트" },
  { kind: "페이지", title: "공지사항", href: "notice", text: "알림 안내" },
  { kind: "페이지", title: "커뮤니티", href: "community", text: "후기 질문" },
  { kind: "페이지", title: "강사신청", href: "instructor", text: "강사 지원" },
  { kind: "페이지", title: "교육신청 / 문의", href: "contact", text: "상담 문의 신청" },
  { kind: "페이지", title: "교원 과정", href: "teacher", text: "교사 연수 교원" },
  { kind: "페이지", title: "학생 과정", href: "student", text: "초등 중등 학생" },
];

function headerSearchEntries() {
  const pages = HEADER_SEARCH_PAGES;
  const courseItems = (typeof courses !== "undefined" ? courses : []).map((item) => ({
    kind: "프로그램",
    title: item.title,
    href: "program",
    text: `${item.tag || ""} ${item.age || ""} ${item.track || ""}`,
  }));
  const classItems = (classCache || []).map((item) => ({
    kind: "Class",
    title: item.title,
    href: `class-detail?id=${encodeURIComponent(item.id)}`,
    text: `${item.summary || ""} ${item.status || ""}`,
  }));
  const testItems = (testCache || []).map((item) => ({
    kind: "TEST",
    title: item.title,
    href: "diagnosis",
    text: item.summary || "",
  }));
  const noticeItems = (noticeCache || []).map((item) => ({
    kind: "공지",
    title: item.title,
    href: "notice",
    text: "",
  }));
  return pages.concat(courseItems, classItems, testItems, noticeItems);
}

function filterHeaderSearch(query, entries = headerSearchEntries()) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];
  return entries.filter((item) => `${item.title} ${item.text} ${item.kind}`.toLowerCase().includes(q)).slice(0, 8);
}

function setupHeaderSearch() {
  const wrap = document.querySelector(".header-search");
  const toggle = wrap?.querySelector("[data-header-search-toggle]");
  const field = wrap?.querySelector("[data-header-search-field]");
  const input = wrap?.querySelector("#header-search-input");
  const results = wrap?.querySelector("[data-header-search-results]");
  if (!wrap || !toggle || !field || !input || !results) return;

  const setOpen = (open) => {
    field.hidden = !open;
    toggle.setAttribute("aria-expanded", String(open));
    toggle.setAttribute("aria-label", open ? "검색 닫기" : "검색 열기");
    if (!open) {
      results.hidden = true;
      results.replaceChildren();
      return;
    }
    input.focus();
    renderHeaderSearchResults();
  };

  const renderHeaderSearchResults = () => {
    const items = filterHeaderSearch(input.value);
    if (!input.value.trim()) {
      results.hidden = true;
      results.replaceChildren();
      return;
    }
    results.hidden = false;
    if (!items.length) {
      results.replaceChildren();
      const empty = document.createElement("p");
      empty.className = "header-search-empty";
      empty.textContent = "검색 결과가 없습니다.";
      results.append(empty);
      return;
    }
    const list = document.createElement("div");
    for (const item of items) {
      const link = document.createElement("a");
      link.className = "header-search-hit";
      link.href = item.href;
      link.setAttribute("role", "option");
      const kind = document.createElement("small");
      kind.textContent = item.kind;
      const title = document.createElement("span");
      title.textContent = item.title;
      link.append(kind, title);
      list.append(link);
    }
    results.replaceChildren(list);
  };

  toggle.addEventListener("click", (event) => {
    event.stopPropagation();
    setOpen(field.hidden);
  });
  input.addEventListener("input", renderHeaderSearchResults);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      toggle.focus();
    }
    if (event.key === "Enter") {
      const first = results.querySelector(".header-search-hit");
      if (first) {
        event.preventDefault();
        location.href = first.getAttribute("href");
      }
    }
  });
  document.addEventListener("click", (event) => {
    if (!wrap.contains(event.target)) setOpen(false);
  });
  if (!classCache.length && !testCache.length && !noticeCache.length) {
    api("/api/site-data?view=home&r=20261112-posters").then((data) => {
      applyHomeData(data);
      if (!field.hidden) renderHeaderSearchResults();
    }).catch(() => {});
  }
}

function toggleMenu() {
  document.getElementById("nav")?.classList.toggle("open");
}

function toggleItem(event, el) {
  if (window.innerWidth > 980) return;
  event.preventDefault();
  el.parentElement.classList.toggle("open");
}

function filterCourses(type, btn) {
  document.querySelectorAll(".tab").forEach((tab) => tab.classList.remove("active"));
  btn.classList.add("active");
  renderCourses(type);
}

function renderCourses(type = "all") {
  const box = document.getElementById("course-list");
  if (!box) return;
  const list = type === "all" ? courses : courses.filter((item) => item.type === type);
  box.innerHTML = list
    .map(
      (item) => `
      <article class="card">
        <div class="thumb ${item.type}">${item.track.split(" ")[0]}</div>
        <div class="card-body"><small>${item.tag}</small><h3>${item.title}</h3><p>${item.age} · ${item.track}</p></div>
      </article>`,
    )
    .join("");
}

const HERO_CAROUSEL_COUNT = 18;
const HERO_CAROUSEL_IMAGE_VERSION = "20261103-webp";
const HERO_CAROUSEL_IMAGE_OVERRIDES = {};
const HERO_CAROUSEL_INTERVAL_MS = 5000;
let heroCarouselIndex = 0;
let heroCarouselTimer = null;

function isNarrowViewport() {
  return typeof window !== "undefined" && window.matchMedia("(max-width: 700px)").matches;
}

function heroImageSrc(index) {
  const n = index + 1;
  return `images/hero${n}.webp?v=${HERO_CAROUSEL_IMAGE_OVERRIDES[n] || HERO_CAROUSEL_IMAGE_VERSION}`;
}

function updateHeroCarousel() {
  const track = document.getElementById("hero-carousel-track");
  if (!track) return;
  const total = HERO_CAROUSEL_COUNT;
  const mobile = isNarrowViewport();
  if (mobile) {
    const slide = track.querySelector(".hero-slide");
    const image = slide?.querySelector("img");
    if (slide && image) {
      slide.dataset.index = String(heroCarouselIndex);
      image.src = heroImageSrc(heroCarouselIndex);
      image.alt = `온코드랩 수업 사례 ${heroCarouselIndex + 1}`;
    }
    document.querySelectorAll("#hero-carousel-dots [data-hero-dot]").forEach((dot) => {
      dot.classList.toggle("active", Number(dot.dataset.heroDot) === heroCarouselIndex);
    });
    return;
  }
  track.querySelectorAll(".hero-slide").forEach((slide) => {
    const idx = Number(slide.dataset.index);
    let diff = idx - heroCarouselIndex;
    if (diff > total / 2) diff -= total;
    if (diff < -total / 2) diff += total;
    const abs = Math.abs(diff);
    const image = slide.querySelector("img[data-src]");
    if (image && abs <= 1) {
      image.src = image.dataset.src;
      image.removeAttribute("data-src");
    }
    slide.classList.toggle("is-center", abs === 0);
    slide.classList.toggle("is-side", abs === 1);
    let transform;
    let opacity;
    let zIndex;
    if (abs === 0) {
      transform = "translate(-50%,-50%) translateX(0) translateZ(0) rotateY(0deg) scale(1)";
      opacity = 1;
      zIndex = 10;
    } else if (abs === 1) {
      transform = `translate(-50%,-50%) translateX(${diff * 390}px) translateZ(-120px) rotateY(${diff * -32}deg) scale(.78)`;
      opacity = 0.75;
      zIndex = 5;
    } else {
      transform = `translate(-50%,-50%) translateX(${diff * 390}px) translateZ(-300px) rotateY(${diff * -32}deg) scale(.6)`;
      opacity = 0;
      zIndex = 0;
    }
    slide.style.transform = transform;
    slide.style.opacity = opacity;
    slide.style.zIndex = zIndex;
    slide.style.pointerEvents = abs > 1 ? "none" : "auto";
  });
  document.querySelectorAll("#hero-carousel-dots [data-hero-dot]").forEach((dot) => {
    dot.classList.toggle("active", Number(dot.dataset.heroDot) === heroCarouselIndex);
  });
}

function goToHeroSlide(index) {
  const total = HERO_CAROUSEL_COUNT;
  heroCarouselIndex = ((index % total) + total) % total;
  updateHeroCarousel();
  restartHeroCarouselAutoplay();
}

function restartHeroCarouselAutoplay() {
  if (heroCarouselTimer) clearInterval(heroCarouselTimer);
  heroCarouselTimer = setInterval(() => {
    heroCarouselIndex = (heroCarouselIndex + 1) % HERO_CAROUSEL_COUNT;
    updateHeroCarousel();
  }, HERO_CAROUSEL_INTERVAL_MS);
}

function initHeroCarousel() {
  const track = document.getElementById("hero-carousel-track");
  const dots = document.getElementById("hero-carousel-dots");
  if (!track || !dots || track.dataset.ready === "1") return;
  track.innerHTML = isNarrowViewport()
    ? `<div class="hero-slide is-center" data-index="0"><img src="${heroImageSrc(0)}" alt="온코드랩 수업 사례 1" width="720" height="405" fetchpriority="high" decoding="async" /></div>`
    : Array.from(
      { length: HERO_CAROUSEL_COUNT },
      (_, i) => `<div class="hero-slide" data-index="${i}"><img ${i === 0 ? "src" : "data-src"}="${heroImageSrc(i)}" alt="온코드랩 수업 사례 ${i + 1}" width="720" height="405" ${i === 0 ? 'fetchpriority="high"' : ""} loading="${i === 0 ? "eager" : "lazy"}" decoding="async" /></div>`,
    ).join("");
  const dotButtons = Array.from({ length: HERO_CAROUSEL_COUNT }, (_, i) => `<button type="button" data-hero-dot="${i}" aria-label="${i + 1}번째 이미지로 이동"></button>`).join("");
  dots.innerHTML = `
    <button type="button" class="hero-carousel-arrow" data-hero-prev aria-label="이전 이미지">‹</button>
    ${dotButtons}
    <button type="button" class="hero-carousel-arrow" data-hero-next aria-label="다음 이미지">›</button>`;
  track.querySelectorAll(".hero-slide").forEach((slide) => {
    slide.addEventListener("click", () => goToHeroSlide(Number(slide.dataset.index)));
  });
  dots.querySelectorAll("[data-hero-dot]").forEach((dot) => {
    dot.addEventListener("click", () => goToHeroSlide(Number(dot.dataset.heroDot)));
  });
  dots.querySelector("[data-hero-prev]").addEventListener("click", () => goToHeroSlide(heroCarouselIndex - 1));
  dots.querySelector("[data-hero-next]").addEventListener("click", () => goToHeroSlide(heroCarouselIndex + 1));
  track.dataset.ready = "1";
  updateHeroCarousel();
  restartHeroCarouselAutoplay();
}

function renderClassPage() {
  const box = document.getElementById("class-list");
  if (!box) return;
  const count = document.getElementById("class-total-count");
  if (count) count.textContent = classCache.length || (publicClassDataState === "ready" ? 0 : "…");
  const pageCount = Math.ceil(classCache.length / CLASS_PAGE_SIZE);
  classListPage = Math.max(1, Math.min(classListPage, pageCount || 1));
  const pagination = document.getElementById("class-pagination");
  if (pagination) {
    pagination.hidden = pageCount === 0;
    pagination.innerHTML = pageCount > 0 ? `
      <button type="button" data-class-page="${classListPage - 1}" aria-label="이전 페이지" ${classListPage === 1 ? "disabled" : ""}>‹</button>
      ${Array.from({ length: pageCount }, (_, index) => index + 1).map((page) => `<button type="button" data-class-page="${page}" aria-label="${page}페이지" ${page === classListPage ? 'aria-current="page"' : ""}>${page}</button>`).join("")}
      <button type="button" data-class-page="${classListPage + 1}" aria-label="다음 페이지" ${classListPage === pageCount ? "disabled" : ""}>›</button>` : "";
    pagination.onclick = (event) => {
      const button = event.target.closest("button[data-class-page]");
      if (!button || button.disabled) return;
      classListPage = Number(button.dataset.classPage);
      renderClassPage();
      document.querySelector(".class-program-heading")?.scrollIntoView({ behavior: "smooth", block: "start" });
      pagination.querySelector('[aria-current="page"]')?.focus({ preventScroll: true });
    };
  }
  if (!classCache.length) {
    box.innerHTML = publicClassDataState === "ready"
      ? `<p class="class-list-empty">등록된 교육이 없습니다.</p>`
      : publicClassDataState === "error"
        ? `<p class="class-list-empty">교육을 불러오지 못했습니다. 새로고침해 주세요.</p>`
        : pageLoadingStatus("교육 프로그램을 불러오는 중입니다…");
    return;
  }
  box.innerHTML = classCache
    .slice((classListPage - 1) * CLASS_PAGE_SIZE, classListPage * CLASS_PAGE_SIZE)
    .map((item) => {
      const detailUrl = `class-detail?id=${encodeURIComponent(item.id)}`;
      const badges = classDisplayBadges(item.status);
      const modes = classStatusTokens(item.status).filter((part) => part === "온라인" || part === "오프라인").join(" · ");
      const access = myApplyAccess[item.id] || myApplyAccess[item.title];
      let actionHtml;
      if (access) {
        const accessUrl = access.linkUrl || (access.fileUrl ? API + access.fileUrl : detailUrl);
        actionHtml = `<a class="class-program-action" href="${escapeHtml(accessUrl)}" target="_blank" rel="noopener">수강하기 <span aria-hidden="true">→</span></a>`;
      } else if (hasAppliedForClass(item.title, item.id)) {
        actionHtml = `<a class="class-program-action is-applied" href="${detailUrl}">교육신청 완료</a>`;
      } else if (classApplicationClosed(item.status)) {
        actionHtml = `<span class="class-program-action is-closed" aria-disabled="true">신청하기</span>`;
      } else {
        actionHtml = `<a class="class-program-action" href="${detailUrl}">신청하기 <span aria-hidden="true">→</span></a>`;
      }
      return `
      <article class="class-program-card">
        <a class="class-program-cover" href="${detailUrl}" aria-label="${escapeHtml(item.title)} 상세 보기">
          ${item.posterUrl ? `<img src="${escapeHtml(assetUrl(item.posterUrl))}" alt="${escapeHtml(item.title)} 교육 포스터" loading="lazy" decoding="async" />` : `<span class="class-program-placeholder">${escapeHtml(item.label || "CLASS")}</span>`}
          ${badges.length ? `<span class="class-program-badges">${badges.map((badge) => `<span class="class-program-badge is-${badge.tone}">${badge.label}</span>`).join("")}</span>` : ""}
          <h3>${escapeHtml(item.title)}</h3>
        </a>
        <div class="class-program-body">
          <p class="class-program-category">${escapeHtml(item.label || "CLASS")}${modes ? ` <span>${escapeHtml(modes)}</span>` : ""}</p>
          <div class="class-program-schedule"><span class="class-program-schedule-label">교육 일정 / 안내</span><p>${escapeHtml(item.summary || "상세 페이지에서 교육 안내를 확인해 주세요.")}</p></div>
          ${actionHtml}
        </div>
      </article>`;
    })
    .join("");
}

function renderClassDetailPage() {
  const box = document.getElementById("class-detail");
  if (!box) return;
  const id = new URLSearchParams(location.search).get("id") || "";
  const item = classCache.find((entry) => entry.id === id);
  if (!item) {
    box.innerHTML = publicClassDataState === "ready"
      ? `<div class="class-detail-empty"><h1>교육을 찾을 수 없습니다.</h1><p>종료되었거나 삭제된 교육입니다.</p><a class="btn btn-line" href="class">Class 목록으로</a></div>`
      : publicClassDataState === "error"
        ? `<div class="class-detail-empty"><h1>교육을 불러오지 못했습니다.</h1><p>네트워크 상태를 확인한 뒤 다시 시도해 주세요.</p><a class="btn btn-line" href="class">Class 목록으로</a></div>`
        : pageLoadingStatus("교육을 불러오는 중입니다…");
    return;
  }

  document.title = `${item.title} | Oncodelab`;
  box.innerHTML = `
    <div class="class-detail-head">
      <a class="class-detail-back" href="class">← Class 목록</a>
      <p class="kicker">${escapeHtml(item.label || "CLASS")}</p>
      <h1>${escapeHtml(item.title)}</h1>
      <p class="class-detail-status">${escapeHtml(item.status || "온라인 · 진행중")}</p>
      <p class="class-detail-summary">${escapeHtml(item.summary || "")}</p>
    </div>
    ${item.posterUrl
      ? `<figure class="class-detail-poster"><img src="${escapeHtml(assetUrl(item.posterUrl))}" alt="${escapeHtml(item.title)} 교육 안내 포스터" /></figure>`
      : `<div class="class-detail-no-poster">등록된 교육 안내 포스터가 없습니다.</div>`}
    <section class="class-detail-apply">
      <h2>교육 신청</h2>
      <div id="class-detail-apply-box"></div>
      <div id="success" class="success"></div>
    </section>`;
  renderClassAttendanceApply(document.getElementById("class-detail-apply-box"), item.title, item.id);
}

function fieldTypeLabel(type) {
  return { text: "한 줄 텍스트", email: "이메일", tel: "전화번호", date: "날짜", textarea: "여러 줄 텍스트", select: "선택 목록" }[type] || "한 줄 텍스트";
}

function fieldTypeOptions(selected) {
  const types = [
    { value: "text", label: "한 줄 텍스트" },
    { value: "email", label: "이메일" },
    { value: "tel", label: "전화번호" },
    { value: "date", label: "날짜" },
    { value: "textarea", label: "여러 줄 텍스트" },
    { value: "select", label: "선택 목록" },
  ];
  return types.map((t) => `<option value="${t.value}" ${t.value === (selected || "text") ? "selected" : ""}>${t.label}</option>`).join("");
}

function applyFieldInputHtml(field, value = "") {
  const common = `name="${escapeHtml(field.id)}" ${field.required ? "required" : ""}`;
  const label = `<label class="apply-field-label">${escapeHtml(field.label)}${field.required ? '<span class="required-star">*</span>' : ""}</label>`;
  let input;
  if (field.type === "textarea") {
    input = `<textarea ${common} rows="4" placeholder="${escapeHtml(field.label)}">${escapeHtml(value)}</textarea>`;
  } else if (field.type === "select") {
    const opts = (field.options || []).map((opt) => `<option ${opt === value ? "selected" : ""}>${escapeHtml(opt)}</option>`).join("");
    input = `<select ${common}><option value="">${escapeHtml(field.label)} 선택</option>${opts}</select>`;
  } else {
    const inputType = ["email", "tel", "date"].includes(field.type) ? field.type : "text";
    input = `<input type="${inputType}" ${common} placeholder="${escapeHtml(field.label)}" value="${escapeHtml(value)}" />`;
  }
  return `<div class="apply-field">${label}${input}</div>`;
}

function renderApplyFields() {
  const box = document.getElementById("apply-fields");
  if (!box) return;
  box.innerHTML = applyFieldCache.map((field) => applyFieldInputHtml(field)).join("");
}

function applyDisplayName(item) {
  if (isInstructorApply(item)) return item.instructor?.name || "강사 지원자";
  const first = applyFieldCache[0];
  return (first && item.values?.[first.id]) || item.type || "신청자";
}

function applyFieldsSummary(item) {
  if (isInstructorApply(item)) {
    return [item.instructor?.field, item.instructor?.email, item.instructor?.phone].filter(Boolean).join(" · ");
  }
  return applyFieldCache
    .map((field) => item.values?.[field.id])
    .filter(Boolean)
    .join(" · ");
}

function applyListContactSummary(item) {
  if (isInstructorApply(item)) return [item.instructor?.phone, item.instructor?.email].filter(Boolean).join(" · ");
  return applyFieldCache
    .filter((field) => field.type === "tel" || field.type === "email")
    .map((field) => item.values?.[field.id])
    .filter(Boolean)
    .join(" · ");
}

// "Class 신청자"는 실제 개설된 강좌를 신청한 사람, "수업신청내역"은 상담/문의(수업 의뢰)를 남긴 사람.
const INQUIRY_TYPE = "수업 의뢰";
function isInstructorApply(item) {
  return item.kind === "instructor";
}

// Homepage previews read the same in-memory API results as the full pages.
// No content is copied into markup or changed in storage.
function classStatusTokens(status) {
  return String(status || "").split("·").map((part) => part.trim()).filter(Boolean);
}

function classStatusNeedsMode(stages) {
  return stages.some((stage) => stage === "접수중" || stage === "진행중");
}

function classRecruitmentBadges(status) {
  const parts = classStatusTokens(status);
  const has = (pattern) => parts.some((part) => pattern.test(part));
  return [
    has(/모집중|접수중|마감임박/) && { label: "모집중", tone: "recruiting" },
    has(/진행중/) && { label: "진행중", tone: "active" },
    has(/마감(?!임박)/) && { label: "마감", tone: "closed" },
    has(/종료|종강/) && { label: "종료", tone: "ended" },
  ].filter(Boolean);
}

function classDisplayBadges(status) {
  const parts = classStatusTokens(status);
  return [
    ...classRecruitmentBadges(status),
    ...(parts.includes("온라인") ? [{ label: "온라인", tone: "online" }] : []),
    ...(parts.includes("오프라인") ? [{ label: "오프라인", tone: "offline" }] : []),
  ];
}

function classApplicationClosed(status) {
  return classRecruitmentBadges(status).some((badge) => badge.tone === "closed" || badge.tone === "ended");
}

function renderHomePreviews() {
  const classes = document.getElementById("home-class-preview");
  const tests = document.getElementById("home-test-preview");
  const notices = document.getElementById("home-notice-preview");
  if (!classes || !tests || !notices) return;
  if (publicClassDataState !== "ready") {
    const loading = pageLoadingStatus("불러오는 중입니다…");
    if (!classes.querySelector(".page-loading-status")) classes.innerHTML = loading;
    if (!tests.querySelector(".page-loading-status")) tests.innerHTML = loading;
    if (!notices.querySelector(".page-loading-status")) notices.innerHTML = loading;
    return;
  }
  classes.innerHTML = classCache.length
    ? classCache.slice(0, 4).map((item) => {
      const badges = classDisplayBadges(item.status);
      return `<a class="home-preview-card" href="class-detail?id=${encodeURIComponent(item.id)}">
        ${badges.length ? `<span class="home-preview-badges">${badges.map((badge) => `<span class="home-preview-status is-${badge.tone}">${badge.label}</span>`).join("")}</span>` : ""}
        ${item.posterUrl
          ? `<span class="home-preview-art home-preview-art-image"><img src="${escapeHtml(assetUrl(item.posterUrl))}" alt="${escapeHtml(item.title)} 포스터" loading="lazy" decoding="async" /></span>`
          : `<span class="home-preview-art ${escapeHtml(item.tone || "live")}">${escapeHtml(item.label || "CLASS")}</span>`}
        <span class="home-preview-copy"><small>${escapeHtml(item.status || "온라인 · 진행중")}</small><strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.summary || "")}</span></span>
      </a>`;
    }).join("")
    : `<p class="sub">현재 신청 가능한 Class가 없습니다.</p>`;
  tests.innerHTML = testCache.length
    ? testCache.slice(0, 3).map((item) => `<a class="home-preview-card home-test-card" href="diagnosis">
        <span class="home-test-label">TEST ${item.passwordProtected ? "· 비밀번호 필요" : "· 바로 입장"}</span>
        <strong>${escapeHtml(item.title)}</strong><span>${escapeHtml(item.summary || "")}</span><b>목록에서 보기 →</b>
      </a>`).join("")
    : `<p class="sub">현재 열려 있는 TEST가 없습니다.</p>`;
  notices.innerHTML = noticeCache.length
    ? noticeCache.slice(0, 4).map((item) => `<a class="home-board-row" href="notice?id=${encodeURIComponent(item.id)}">
        <strong>${escapeHtml(item.title)}</strong><span>${formatBoardDate(item.createdAt)}</span>
      </a>`).join("")
    : `<p class="sub">등록된 공지사항이 없습니다.</p>`;
}

function preventPublicPageCopy() {
  if (document.body.classList.contains("admin-body")) return;
  const isEditable = (element) => element instanceof Element && Boolean(element.closest("input, textarea, [contenteditable='true']"));
  document.addEventListener("contextmenu", (event) => {
    if (!isEditable(event.target)) event.preventDefault();
  }, true);
  document.addEventListener("selectstart", (event) => {
    if (!isEditable(event.target)) event.preventDefault();
  });
  document.addEventListener("copy", (event) => {
    if (!isEditable(event.target) && !isEditable(document.activeElement)) event.preventDefault();
  });
  document.addEventListener("dragstart", (event) => {
    if (event.target instanceof Element && event.target.closest("img")) event.preventDefault();
  });
}
function isInquiryApply(item) {
  return !isInstructorApply(item) && item.type === INQUIRY_TYPE;
}

function filteredApplyCache() {
  const q = applyFilter.search.trim().toLowerCase();
  return applyCache.filter((item) => {
    if (isInquiryApply(item) || isInstructorApply(item)) return false;
    if (applyFilter.classTitle !== "all" && item.type !== applyFilter.classTitle) return false;
    if (applyFilter.status !== "all" && (item.status || "pending") !== applyFilter.status) return false;
    if (!q) return true;
    const haystack = [applyDisplayName(item), item.type, applyFieldsSummary(item), item.note].join(" ").toLowerCase();
    return haystack.includes(q);
  });
}

function inquiryApplyCache() {
  return applyCache.filter(isInquiryApply);
}

function fillInquiryOptions() {
  const select = document.getElementById("class-select");
  if (!select) return;
  select.innerHTML = [
    ...classCache.map((item) => `<option>${escapeHtml(item.title)}</option>`),
    `<option>TEST 진단</option>`,
  ].join("");
}

// contact.html은 두 가지 서로 다른 신청을 같은 화면에서 처리한다.
// 1) Class 카드의 "신청하기"(?classTitle=...) - 이미 개설된 강좌를 수강 신청하는 것. 로그인 필요, 원클릭.
// 2) 상단 주황색 "수업 신청" 버튼(classTitle 없음) - 아직 없는 교육을 만들어달라는 의뢰/문의. 로그인 불필요, 직접 입력.
function initClassSelection() {
  const box = document.getElementById("class-apply-box");
  if (!box) return;
  const classTitle = new URLSearchParams(location.search).get("classTitle") || "";
  const heading = document.getElementById("contact-heading");
  if (heading) heading.textContent = classTitle ? "Class 신청" : "교육신청/문의";
  if (classTitle) renderClassAttendanceApply(box, classTitle);
  else renderClassInquiryForm(box);
}

function renderClassAttendanceApply(box, classTitle, classId = "") {
  const cls = classCache.find((item) => (classId && item.id === classId) || item.title === classTitle);
  const closed = classApplicationClosed(cls?.status);
  const applied = hasAppliedForClass(classTitle, classId);
  const me = getSession();
  if (!me && !closed) {
    box.innerHTML = noticeCard("로그인이 필요합니다", "Class 신청은 로그인 후 이용할 수 있습니다.", `<p><a class="btn btn-orange" href="#" data-auth="login">로그인</a></p>`);
    box.querySelector("[data-auth='login']")?.addEventListener("click", (event) => {
      event.preventDefault();
      openAuth("login");
    });
    return;
  }
  box.innerHTML = `
    <p class="sub" style="margin-bottom:16px">${closed && !applied
      ? `<b>${escapeHtml(classTitle)}</b> 강좌는 마감되었거나 종료되어 신청할 수 없습니다.`
      : `<b>${escapeHtml(classTitle)}</b> 강좌에 신청합니다.`}</p>
    <button class="btn btn-orange" type="button" id="class-apply-btn">신청하기</button>
  `;
  const button = box.querySelector("#class-apply-btn");
  if (applied) {
    button.disabled = true;
    button.classList.add("class-apply-completed");
    button.textContent = "교육신청 완료";
    return;
  }
  if (closed) {
    button.disabled = true;
    button.classList.add("class-apply-completed");
    return;
  }
  if (myApplicationsState === "loading") {
    button.disabled = true;
    button.textContent = "확인 중…";
  }
  button.addEventListener("click", () => submitClassApply(classTitle, classId, button));
}

async function submitClassApply(classTitle, classId = "", button) {
  const me = getSession();
  const cls = classCache.find((item) => (classId && item.id === classId) || item.title === classTitle);
  if (!me || !classTitle || button?.disabled) return;
  if (classApplicationClosed(cls?.status)) {
    if (button) {
      button.disabled = true;
      button.classList.add("class-apply-completed");
      button.textContent = "신청하기";
    }
    return;
  }
  if (button) { button.disabled = true; button.textContent = "신청 중…"; }
  const body = { kind: "class", type: classTitle, classId };
  try {
    await api("/api/applications", { method: "POST", body: JSON.stringify(body), signal: requestTimeout(12000) });
    myClassApplications.push({ classId, type: classTitle });
    if (button) {
      button.textContent = "교육신청 완료";
      button.classList.add("class-apply-completed");
    }
    const box = document.getElementById("class-apply-box");
    const success = document.getElementById("success");
    if (success) {
      success.innerHTML = `<p><b>「${escapeHtml(classTitle)}」 신청이 완료되었습니다.</b><br /><span style="font-weight:500">새로운 배움의 시작을 온코드랩이 함께하겠습니다.</span><br />관리자 승인 후 교육이 시작되며, 승인 완료 시 별도로 안내드립니다.</p>`;
      success.classList.add("show");
    }
  } catch (error) {
    if (button) { button.disabled = false; button.textContent = "신청하기"; }
    window.alert(error.message);
  }
}

function renderClassInquiryForm(box) {
  box.innerHTML = `
    <p class="sub" style="margin-bottom:16px">원하시는 교육을 요청해 주시면 확인 후 안내드리겠습니다.</p>
    <form class="form" id="class-inquiry-form">
      ${applyFieldCache.map((field) => applyFieldInputHtml(field)).join("")}
      <button class="btn btn-orange" type="submit">신청하기</button>
    </form>
  `;
  document.getElementById("class-inquiry-form")?.addEventListener("submit", (event) => submitClassInquiry(event));
}

async function submitClassInquiry(event) {
  event.preventDefault();
  const body = { kind: "class", type: "수업 의뢰", ...Object.fromEntries(new FormData(event.target)) };
  try {
    await api("/api/applications", { method: "POST", body: JSON.stringify(body) });
    const box = document.getElementById("class-apply-box");
    if (box) box.style.display = "none";
    const success = document.getElementById("success");
    if (success) {
      success.innerHTML = `<p><b>신청해주신 교육신청/문의가 접수되었습니다.</b><br /><span style="font-weight:500">담당자가 내용 확인 후 빠르게 연락드리겠습니다.</span><br />궁금하신 점은 언제든 문의해 주세요.<br />감사합니다.</p>`;
      success.classList.add("show");
    }
  } catch (error) {
    window.alert(error.message);
  }
}

async function submitInquiry(event) {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  try {
    await api("/api/applications", { method: "POST", body: JSON.stringify(data) });
    form.style.display = "none";
    const title = document.getElementById("success-title");
    if (title) {
      title.textContent = data.type ? `「${data.type}」 신청이 완료되었습니다.` : "신청이 완료되었습니다.";
    }
    document.getElementById("success")?.classList.add("show");
  } catch (error) {
    window.alert(error.message);
  }
}

function showTopic(topic, btn) {
  document.querySelectorAll(".topic-btn").forEach((item) => item.classList.remove("active"));
  btn.classList.add("active");
  document.querySelectorAll(".topic-card").forEach((card) => {
    card.style.display = topic === "all" || card.dataset.topic === topic ? "" : "none";
  });
}

function isValidPhone(phone) {
  return /^01[016789]\d{7,8}$/.test(String(phone || "").replace(/\D/g, ""));
}

function isValidPassword(password) {
  return String(password || "").length >= 8 && /[A-Za-z]/.test(password) && /[0-9]/.test(password);
}

function showAuthMsg(text, isError) {
  const msg = document.getElementById("auth-msg");
  if (!msg) return;
  msg.textContent = text;
  msg.classList.add("show", isError ? "error" : "ok");
  msg.classList.remove(isError ? "ok" : "error");
}

function openAuth(tab) {
  const modal = document.getElementById("auth-modal");
  if (!modal) return;
  modal.classList.add("open");
  modal.setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  document.querySelectorAll(".auth-tabs [data-auth-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.authTab === tab);
  });
  document.getElementById("login-form")?.classList.toggle("active", tab === "login");
  document.getElementById("signup-form")?.classList.toggle("active", tab === "signup");
  document.getElementById("reset-form")?.classList.toggle("active", tab === "reset");
  document.getElementById("auth-title").textContent = tab === "login" ? "로그인" : tab === "signup" ? "회원가입" : "비밀번호 재설정";
  document.getElementById("auth-hint").textContent =
    tab === "login"
      ? "온코드랩 계정으로 로그인하세요."
      : tab === "signup"
        ? "비밀번호는 영문과 숫자를 포함해 8자 이상으로 만들어 주세요."
        : "가입 시 등록한 이름·이메일·전화번호를 확인한 뒤 새 비밀번호로 바꿔드려요.";
  const msg = document.getElementById("auth-msg");
  if (msg && !msg.classList.contains("ok")) {
    msg.classList.remove("show", "error", "ok");
    msg.textContent = "";
  }
}

function closeAuth() {
  const modal = document.getElementById("auth-modal");
  if (!modal) return;
  modal.classList.remove("open");
  modal.setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
}

function refreshAuthButton() {
  const session = getSession();
  const actions = document.querySelector(".header-actions");
  const loginBtn = actions?.querySelector("[data-auth='login']");
  const signupBtn = actions?.querySelector("[data-auth='signup']");
  document.querySelector("[data-auth='mypage']")?.remove();
  document.querySelector("[data-auth='admin']")?.remove();
  // 관리자 계정은 헤더 버튼이 많아 복잡해지므로 방문객용 "교육신청 / 문의" 버튼은 숨긴다.
  const inquiryBtn = actions?.querySelector(".btn-orange");
  if (inquiryBtn) inquiryBtn.style.display = isAdmin() ? "none" : "";
  if (signupBtn) signupBtn.style.display = session ? "none" : "";
  if (session && actions) {
    const mypage = Object.assign(document.createElement("a"), {
      className: "header-account",
      href: "mypage",
      textContent: "마이페이지",
    });
    mypage.dataset.auth = "mypage";
    actions.insertBefore(mypage, loginBtn || actions.firstChild);
    if (isAdmin()) {
      const adminBtn = Object.assign(document.createElement("a"), {
        className: "header-account header-admin",
        href: "admin",
        textContent: "어드민",
      });
      adminBtn.dataset.auth = "admin";
      actions.insertBefore(adminBtn, loginBtn || actions.firstChild);
    }
  }
  document.querySelectorAll("[data-auth='login']").forEach((btn) => {
    btn.textContent = session ? "로그아웃" : "로그인";
  });
}

async function refreshAccountViews() {
  refreshAuthButton();
  initAdmin();
  await loadSiteData();
  initMypage();
  initAdmin();
  initTests();
  renderClassPage();
  renderClassDetailPage();
  fillInquiryOptions();
  renderApplyFields();
  initClassSelection();
  initNotices();
  initCommunity();
  renderHomeReviews();
}

function formatBoardDate(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "-";
  const pad = (num) => String(num).padStart(2, "0");
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}`;
}

function boardListHtml(list, page) {
  if (!list.length) return `<p class="sub" style="padding:24px 0">등록된 글이 없습니다.</p>`;
  return `<div class="board">${list
    .map(
      (item) => `<a href="${page}?id=${encodeURIComponent(item.id)}"><em>${escapeHtml(item.tag || "")}</em><b>${escapeHtml(item.title)}</b><span>${formatBoardDate(item.createdAt)}</span></a>`,
    )
    .join("")}</div>`;
}

function boardDetailHtml(item, page) {
  if (!item) {
    return `<div class="profile-card"><h2>글을 찾을 수 없습니다.</h2><p style="margin-top:18px"><a class="btn btn-line" href="${page}">목록으로</a></p></div>`;
  }
  return `<div class="profile-card">
    <p class="kicker">${escapeHtml(item.tag || "")}</p>
    <h2>${escapeHtml(item.title)}</h2>
    <p class="sub">${formatBoardDate(item.createdAt)}</p>
    <div class="doc-body">${escapeHtml(item.body || "")}</div>
    <p style="margin-top:24px"><a class="btn btn-line" href="${page}">목록으로</a></p>
  </div>`;
}

function initBoard(boxId, list, page) {
  const box = document.getElementById(boxId);
  if (!box) return;
  const id = new URLSearchParams(location.search).get("id");
  box.innerHTML = id ? boardDetailHtml(list.find((item) => item.id === id), page) : boardListHtml(list, page);
}

function initNotices() {
  initBoard("notice-list", noticeCache, "notice");
}

let blogReviewsFull = false;

async function loadBlogReviews() {
  if (!document.getElementById("home-reviews") && !document.getElementById("community")) return;
  try {
    const home = Boolean(document.getElementById("home-reviews"));
    blogReviewCache = await api(home ? "/api/blog-reviews?latest=1" : "/api/blog-reviews");
    blogReviewsFull = !home;
  } catch (error) {
    console.warn(error.message);
  }
}

async function ensureFullBlogReviews() {
  if (blogReviewsFull) return;
  blogReviewsFull = true;
  try {
    blogReviewCache = await api("/api/blog-reviews");
  } catch (error) {
    blogReviewsFull = false;
    console.warn(error.message);
  }
}

let homeReviewSearch = "";
const HOME_REVIEW_PAGE_SIZE = 25; // 5행 5열
const HOME_REVIEW_PAGE_SIZE_MOBILE = 10;

function reviewThumbHtml(item) {
  return item.image
    ? `<img src="${escapeHtml(item.image)}" alt="" referrerpolicy="no-referrer" loading="lazy" decoding="async" style="width:100%;height:auto" />`
    : `<div class="thumb live" data-thumb-for="${escapeHtml(item.link)}">REVIEW</div>`;
}

function reviewImageLinkHtml(item) {
  return `<a class="review-image-link" href="${escapeHtml(item.link)}" target="_blank" rel="noopener" aria-label="${escapeHtml(item.title)} 블로그에서 보기">
    ${reviewThumbHtml(item)}
    <span class="review-image-overlay" aria-hidden="true">블로그 열기 ↗</span>
  </a>`;
}

// RSS에 썸네일이 없는(오래된) 글은 목록에는 이미지 없이 나오고, 실제로 화면에
// 그려진 카드에 한해서만 본문에서 이미지를 가져와 채워 넣는다(전체를 한 번에
// 긁으면 너무 느리고 부하가 크기 때문). 같은 글은 세션 내에서 한 번만 요청한다.
const thumbnailFetchCache = {};
function fillReviewThumbnail(el) {
  const link = el.dataset.thumbFor;
  if (!link) return;
  if (!thumbnailFetchCache[link]) {
    thumbnailFetchCache[link] = api(`/api/blog-reviews/thumbnail?link=${encodeURIComponent(link)}`).catch(() => ({ image: "" }));
  }
  thumbnailFetchCache[link].then((result) => {
    if (!result?.image) return;
    document.querySelectorAll(`[data-thumb-for="${CSS.escape(link)}"]`).forEach((node) => {
      node.outerHTML = `<img src="${escapeHtml(result.image)}" alt="" referrerpolicy="no-referrer" loading="lazy" decoding="async" style="width:100%;height:auto" />`;
    });
  });
}

function loadMissingThumbnails(root) {
  const placeholders = root.querySelectorAll("[data-thumb-for]");
  if (!placeholders.length) return;
  if (!("IntersectionObserver" in window)) {
    placeholders.forEach(fillReviewThumbnail);
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      observer.unobserve(entry.target);
      fillReviewThumbnail(entry.target);
    }
  }, { rootMargin: "160px" });
  placeholders.forEach((el) => observer.observe(el));
}

function homeReviewCardHtml(item) {
  return `<article class="card">
    ${reviewImageLinkHtml(item)}
  </article>`;
}

function homeReviewResultsHtml() {
  if (!blogReviewCache.length) return `<p class="sub" style="padding:24px 0">불러올 후기가 없습니다.</p>`;
  const query = homeReviewSearch.trim().toLowerCase();
  const filtered = query ? blogReviewCache.filter((item) => item.title.toLowerCase().includes(query)) : blogReviewCache;
  if (!filtered.length) return `<p class="sub" style="padding:24px 0">검색 결과가 없습니다.</p>`;
  const pageItems = filtered.slice(0, isNarrowViewport() ? HOME_REVIEW_PAGE_SIZE_MOBILE : HOME_REVIEW_PAGE_SIZE);
  return `<div class="cards review-grid">${pageItems.map(homeReviewCardHtml).join("")}</div>`;
}

function renderHomeReviews() {
  const box = document.getElementById("home-reviews");
  if (!box) return;
  box.innerHTML = `
    <div class="review-search-wrap">
      <span class="review-search-icon">🔍</span>
      <input type="text" id="home-review-search" class="review-search-input" placeholder="원하는 교육을 검색하세요." value="${escapeHtml(homeReviewSearch)}" />
    </div>
    <div id="home-review-results">${homeReviewResultsHtml()}</div>`;
  loadMissingThumbnails(box);
  box.querySelector("#home-review-search")?.addEventListener("input", async (event) => {
    homeReviewSearch = event.target.value;
    if (homeReviewSearch.trim()) await ensureFullBlogReviews();
    const results = document.getElementById("home-review-results");
    if (results) {
      results.innerHTML = homeReviewResultsHtml();
      loadMissingThumbnails(results);
    }
  });
}

function reviewCardHtml(item) {
  const author = item.blogId === "smartjula" ? "박주라 강사 블로그" : "백승희 강사 블로그";
  return `<article class="card">
    ${reviewImageLinkHtml(item)}
    <div class="card-body">
      <small>${escapeHtml(author)}</small>
      <h3>${escapeHtml(item.title)}</h3>
    </div>
  </article>`;
}

function paginationRange(current, total) {
  const delta = 2;
  const range = [];
  for (let i = 1; i <= total; i++) {
    if (i === 1 || i === total || (i >= current - delta && i <= current + delta)) range.push(i);
  }
  const withDots = [];
  let prev = 0;
  for (const num of range) {
    if (prev && num - prev > 1) withDots.push("…");
    withDots.push(num);
    prev = num;
  }
  return withDots;
}

function reviewResultsHtml() {
  if (!blogReviewCache.length) {
    return `<p class="sub" style="padding:24px 0">불러올 후기가 없습니다.</p>`;
  }

  const query = reviewSearch.trim().toLowerCase();
  const filtered = query ? blogReviewCache.filter((item) => item.title.toLowerCase().includes(query)) : blogReviewCache;

  if (!filtered.length) {
    return `<p class="sub" style="padding:24px 0">검색 결과가 없습니다.</p>`;
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / REVIEW_PAGE_SIZE));
  reviewPage = Math.min(Math.max(1, reviewPage), totalPages);
  const start = (reviewPage - 1) * REVIEW_PAGE_SIZE;
  const pageItems = filtered.slice(start, start + REVIEW_PAGE_SIZE);

  const cards = `<div class="cards review-grid">${pageItems.map(reviewCardHtml).join("")}</div>`;

  const pageButtons = paginationRange(reviewPage, totalPages)
    .map((num) =>
      num === "…"
        ? `<span style="padding:0 6px;color:var(--muted)">…</span>`
        : `<button type="button" class="tab ${num === reviewPage ? "active" : ""}" data-review-page="${num}">${num}</button>`,
    )
    .join("");

  const pagination =
    totalPages > 1
      ? `<div class="tabs" style="justify-content:center;align-items:center;margin-top:28px">
          <button type="button" class="tab" data-review-page="prev" ${reviewPage <= 1 ? "disabled" : ""}>이전</button>
          ${pageButtons}
          <button type="button" class="tab" data-review-page="next" ${reviewPage >= totalPages ? "disabled" : ""}>다음</button>
        </div>`
      : "";

  return cards + pagination;
}

function reviewCardsHtml() {
  const searchBar = `<div class="review-search-wrap">
    <span class="review-search-icon">🔍</span>
    <input type="text" id="review-search" class="review-search-input" placeholder="검색" value="${escapeHtml(reviewSearch)}" />
  </div>`;
  return `${searchBar}<div id="review-results"></div>`;
}

function renderReviewResults() {
  const results = document.getElementById("review-results");
  if (!results) return;
  results.innerHTML = reviewResultsHtml();
  loadMissingThumbnails(results);
  results.querySelectorAll("[data-review-page]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const value = btn.dataset.reviewPage;
      if (value === "prev") reviewPage -= 1;
      else if (value === "next") reviewPage += 1;
      else reviewPage = Number(value);
      renderReviewResults();
      results.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });
}

function postWriteFormHtml() {
  return `<div class="profile-card" style="margin-bottom:20px">
    <h2>질문하기</h2>
    <p class="sub">교육이나 수업이 궁금하신 점을 남겨주시면 답변해 드릴게요. 비밀번호를 입력해 두면 나중에 직접 수정·삭제할 수 있어요.</p>
    <form class="form" id="post-write-form" style="margin-top:16px" autocomplete="off">
      <div class="admin-form-row">
        <input required name="name" placeholder="이름" maxlength="20" autocomplete="off" />
        <input required type="password" name="password" placeholder="비밀번호 (4자 이상)" minlength="4" autocomplete="new-password" />
      </div>
      <input required name="title" placeholder="제목" autocomplete="off" />
      <textarea required name="body" rows="5" placeholder="궁금하신 내용을 입력해 주세요"></textarea>
      <button class="btn btn-orange" type="submit">등록하기</button>
    </form>
  </div>`;
}

function postListHtml(list = postCache) {
  if (!list.length) return `<p class="sub" style="padding:24px 0">등록된 글이 없습니다.</p>`;
  return `<div class="board">${list
    .map(
      (item) =>
        `<a href="community?id=${encodeURIComponent(item.id)}"><em>${escapeHtml(item.tag || "질문")}</em><b>${escapeHtml(item.title)}</b><span>${escapeHtml(item.name || "")} · ${formatBoardDate(item.createdAt)} · 댓글 ${item.commentCount || item.comments?.length || 0}</span></a>`,
    )
    .join("")}</div>`;
}

function postCommentsHtml(item) {
  const comments = item.comments || [];
  const list = comments.length
    ? comments.map((comment) => `<div class="comment-item">
        <div class="comment-head"><b>${escapeHtml(comment.name || "작성자")}</b><span>${formatBoardDate(comment.createdAt)}</span>${comment.isSecret ? '<span class="secret-badge">비밀</span>' : ""}</div>
        <p class="${comment.isSecret && !comment.body ? "secret-comment" : ""}">${comment.isSecret && !comment.body ? `🔒 비밀 댓글입니다. <button class="comment-unlock" type="button" data-comment-unlock="${escapeHtml(comment.id)}">작성자 확인</button>` : escapeHtml(comment.body || "").replace(/\n/g, "<br>")}</p>
        <button class="comment-delete" type="button" data-comment-delete="${escapeHtml(comment.id)}">댓글 삭제</button>
      </div>`).join("")
    : `<p class="sub">아직 등록된 댓글이 없습니다.</p>`;
  return `<section class="comment-section">
    <h3>댓글 <span>${comments.length}</span></h3>
    <div class="comment-list">${list}</div>
    <form class="comment-form form" id="comment-form" autocomplete="off">
      <div class="admin-form-row">
        <input required name="name" placeholder="이름" maxlength="20" />
        <input required type="password" name="password" placeholder="댓글 비밀번호 (4자 이상)" minlength="4" autocomplete="new-password" />
      </div>
      <textarea required name="body" rows="3" placeholder="댓글을 입력해 주세요"></textarea>
      <div class="comment-form-actions">
        <label><input type="checkbox" name="isSecret" /> 비밀 댓글로 작성</label>
        <button class="btn btn-orange" type="submit">댓글 등록</button>
      </div>
    </form>
  </section>`;
}

function postDetailHtml(item) {
  if (!item) {
    return `<div class="profile-card"><h2>글을 찾을 수 없습니다.</h2><p style="margin-top:18px"><a class="btn btn-line" href="community">목록으로</a></p></div>`;
  }
  return `<div class="profile-card">
    <p class="kicker">${escapeHtml(item.tag || "질문")}</p>
    <h2>${escapeHtml(item.title)}</h2>
    <p class="sub">${escapeHtml(item.name || "")} · ${formatBoardDate(item.createdAt)}</p>
    <div class="doc-body">${escapeHtml(item.body || "")}</div>
    <div style="margin-top:24px;display:flex;gap:10px;flex-wrap:wrap">
      <a class="btn btn-line" href="community">목록으로</a>
      <button class="btn btn-line" type="button" data-post-edit="${escapeHtml(item.id)}">수정</button>
      <button class="btn btn-orange" type="button" data-post-delete="${escapeHtml(item.id)}">삭제</button>
    </div>
    ${postCommentsHtml(item)}
  </div>`;
}

async function submitPostComment(event, postId) {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  data.isSecret = form.isSecret.checked;
  try {
    const updated = await api(`/api/posts/${encodeURIComponent(postId)}/comments`, { method: "POST", body: JSON.stringify(data) });
    postCache = postCache.map((item) => (item.id === updated.id ? updated : item));
    initCommunity();
  } catch (error) {
    window.alert(error.message);
  }
}

async function deletePostComment(postId, commentId) {
  if (!window.confirm("댓글을 삭제할까요?")) return;
  let password = "";
  if (!isAdmin()) {
    password = window.prompt("댓글 작성 시 설정한 비밀번호를 입력해 주세요.") || "";
    if (!password) return;
  }
  try {
    await api(`/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}`, { method: "DELETE", body: JSON.stringify({ password }) });
    const post = postCache.find((item) => item.id === postId);
    if (post) {
      post.comments = (post.comments || []).filter((comment) => comment.id !== commentId);
      post.commentCount = post.comments.length;
    }
    initCommunity();
  } catch (error) {
    window.alert(error.message);
  }
}

async function unlockPostComment(postId, commentId) {
  const password = window.prompt("게시글 작성 비밀번호 또는 댓글 작성 비밀번호를 입력해 주세요.") || "";
  if (!password) return;
  try {
    const result = await api(`/api/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/unlock`, { method: "POST", body: JSON.stringify({ password }) });
    const post = postCache.find((item) => item.id === postId);
    const comment = post?.comments?.find((item) => item.id === commentId);
    if (comment) comment.body = result.body;
    initCommunity();
  } catch (error) {
    window.alert(error.message);
  }
}

function postEditFormHtml(item) {
  return `<div class="profile-card">
    <h2>글 수정</h2>
    <form class="form" id="post-edit-form" style="margin-top:16px" autocomplete="off">
      <div class="admin-form-row">
        <input required name="name" placeholder="이름" maxlength="20" value="${escapeHtml(item.name || "")}" autocomplete="off" />
        ${isAdmin() ? "" : `<input required type="password" name="password" placeholder="비밀번호" autocomplete="current-password" />`}
      </div>
      <input required name="title" placeholder="제목" value="${escapeHtml(item.title)}" />
      <textarea required name="body" rows="5" placeholder="내용">${escapeHtml(item.body || "")}</textarea>
      <div class="admin-form-actions">
        <button class="btn btn-green" type="submit">저장</button>
        <button class="btn btn-line" type="button" data-post-cancel-edit>취소</button>
      </div>
    </form>
  </div>`;
}

async function submitNewPost(event) {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  try {
    const created = await api("/api/posts", { method: "POST", body: JSON.stringify(data) });
    postCache = [created, ...postCache];
    initCommunity();
  } catch (error) {
    window.alert(error.message);
  }
}

async function savePostEdit(event, id) {
  event.preventDefault();
  const form = event.target;
  const data = Object.fromEntries(new FormData(form));
  try {
    const updated = await api(`/api/posts/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(data) });
    postCache = postCache.map((item) => (item.id === updated.id ? updated : item));
    editPostState = null;
    initCommunity();
  } catch (error) {
    window.alert(error.message);
  }
}

async function deletePostFlow(id) {
  if (!window.confirm("정말 삭제할까요?")) return;
  let password = "";
  if (!isAdmin()) {
    password = window.prompt("비밀번호를 입력해 주세요.") || "";
    if (!password) return;
  }
  try {
    await api(`/api/posts/${encodeURIComponent(id)}`, { method: "DELETE", body: JSON.stringify({ password }) });
    postCache = postCache.filter((item) => item.id !== id);
    history.replaceState(null, "", "community");
    initCommunity();
  } catch (error) {
    window.alert(error.message);
  }
}

function updateBoardNavigation() {
  const current = document.getElementById("notice-list") ? "notice" : communityTab;
  document.querySelectorAll("[data-board-tab]").forEach((link) => {
    if (link.dataset.boardTab === current) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

function initCommunity() {
  const box = document.getElementById("community");
  if (!box) return;
  const tabParam = new URLSearchParams(location.search).get("tab");
  if (["info", "review", "question"].includes(tabParam)) communityTab = tabParam;
  updateBoardNavigation();
  const tabsHtml = document.querySelector(".board-navigation") ? "" : `<div class="tabs">
    <button type="button" class="tab ${communityTab === "info" ? "active" : ""}" data-community-tab="info">교육정보</button>
    <button type="button" class="tab ${communityTab === "review" ? "active" : ""}" data-community-tab="review">교육후기</button>
    <button type="button" class="tab ${communityTab === "question" ? "active" : ""}" data-community-tab="question">질문하기</button>
  </div>`;

  if (communityTab === "review") {
    box.innerHTML = tabsHtml + reviewCardsHtml();
    renderReviewResults();
    box.querySelector("#review-search")?.addEventListener("input", (event) => {
      reviewSearch = event.target.value;
      reviewPage = 1;
      renderReviewResults();
    });
  } else {
    const id = new URLSearchParams(location.search).get("id");
    if (id) {
      const item = postCache.find((entry) => entry.id === id);
      box.innerHTML = tabsHtml + (editPostState === id && item ? postEditFormHtml(item) : postDetailHtml(item));
      if (editPostState === id && item) {
        box.querySelector("#post-edit-form")?.addEventListener("submit", (event) => savePostEdit(event, id));
        box.querySelector("[data-post-cancel-edit]")?.addEventListener("click", () => {
          editPostState = null;
          initCommunity();
        });
      } else {
        box.querySelector("[data-post-edit]")?.addEventListener("click", () => {
          editPostState = id;
          initCommunity();
        });
        box.querySelector("[data-post-delete]")?.addEventListener("click", () => deletePostFlow(id));
        box.querySelector("#comment-form")?.addEventListener("submit", (event) => submitPostComment(event, id));
        box.querySelectorAll("[data-comment-delete]").forEach((button) => {
          button.addEventListener("click", () => deletePostComment(id, button.dataset.commentDelete));
        });
        box.querySelectorAll("[data-comment-unlock]").forEach((button) => {
          button.addEventListener("click", () => unlockPostComment(id, button.dataset.commentUnlock));
        });
      }
    } else {
      editPostState = null;
      const isQuestion = communityTab === "question";
      const list = isQuestion ? postCache.filter((item) => (item.tag || "질문") === "질문") : postCache;
      box.innerHTML = tabsHtml + (isQuestion ? postWriteFormHtml() : "") + postListHtml(list);
      box.querySelector("#post-write-form")?.addEventListener("submit", submitNewPost);
    }
  }

  box.querySelectorAll("[data-community-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      communityTab = btn.dataset.communityTab;
      showQuestionForm = false;
      history.replaceState(null, "", "community");
      initCommunity();
    });
  });
}

function setupAuth() {
  const actions = document.querySelector(".header-actions");
  if (actions && !actions.querySelector("[data-auth='login']")) {
    const loginBtn = Object.assign(document.createElement("a"), {
      className: "btn btn-line",
      href: "#",
      textContent: "로그인",
    });
    loginBtn.dataset.auth = "login";
    actions.insertBefore(loginBtn, actions.querySelector(".btn-orange") || actions.firstChild);
  }

  if (!document.getElementById("auth-modal")) {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<div class="auth-modal" id="auth-modal" aria-hidden="true">
        <div class="auth-dim" data-auth-close></div>
        <div class="auth-box" role="dialog" aria-modal="true">
          <button class="auth-close" type="button" data-auth-close aria-label="닫기">×</button>
          <div class="auth-tabs">
            <button type="button" class="active" data-auth-tab="login">로그인</button>
            <button type="button" data-auth-tab="signup">회원가입</button>
          </div>
          <h2 id="auth-title">로그인</h2>
          <p class="hint" id="auth-hint">온코드랩 계정으로 로그인하세요.</p>
          <p class="auth-msg" id="auth-msg"></p>
          <form class="auth-form active" id="login-form">
            <input required type="email" name="email" placeholder="이메일" autocomplete="email" />
            <input required type="password" name="password" placeholder="비밀번호" autocomplete="current-password" />
            <button class="btn btn-orange" type="submit">로그인</button>
            <p class="auth-switch">아직 회원이 아니신가요? <button type="button" data-auth-tab="signup">회원가입</button></p>
            <p class="auth-switch"><button type="button" data-auth-tab="reset">비밀번호를 잊으셨나요?</button></p>
          </form>
          <form class="auth-form" id="signup-form">
            <input required name="name" placeholder="이름" autocomplete="name" />
            <input required type="email" name="email" placeholder="이메일" autocomplete="email" />
            <input required type="tel" name="phone" placeholder="전화번호 (010-0000-0000)" autocomplete="tel" />
            <input required type="password" name="password" placeholder="비밀번호 (영문+숫자 8자 이상)" minlength="8" autocomplete="new-password" />
            <input required type="password" name="password2" placeholder="비밀번호 확인" minlength="8" autocomplete="new-password" />
            <button class="btn btn-green" type="submit">회원가입</button>
            <p class="auth-switch">이미 계정이 있나요? <button type="button" data-auth-tab="login">로그인</button></p>
          </form>
          <form class="auth-form" id="reset-form" autocomplete="off">
            <input required name="name" placeholder="이름" autocomplete="off" />
            <input required type="email" name="email" placeholder="이메일" autocomplete="off" />
            <input required type="tel" name="phone" placeholder="전화번호 (010-0000-0000)" autocomplete="off" />
            <input required type="password" name="password" placeholder="새 비밀번호 (영문+숫자 8자 이상)" minlength="8" autocomplete="new-password" />
            <input required type="password" name="password2" placeholder="새 비밀번호 확인" minlength="8" autocomplete="new-password" />
            <button class="btn btn-orange" type="submit">비밀번호 변경</button>
            <p class="auth-switch">로그인 정보가 기억나셨나요? <button type="button" data-auth-tab="login">로그인</button></p>
          </form>
        </div>
      </div>`,
    );
  }

  document.querySelectorAll("[data-auth='login']").forEach((btn) => {
    btn.addEventListener("click", (event) => {
      event.preventDefault();
      if (getSession()) {
        api("/api/auth/logout", { method: "POST" }).catch(() => {});
        clearAuth();
        refreshAccountViews();
        return;
      }
      openAuth("login");
    });
  });
  document.querySelectorAll("[data-auth='signup']").forEach((btn) => {
    btn.addEventListener("click", (event) => {
      event.preventDefault();
      openAuth("signup");
    });
  });
  document.querySelectorAll("[data-auth-close]").forEach((el) => el.addEventListener("click", closeAuth));
  document.querySelectorAll("[data-auth-tab]").forEach((el) => {
    el.addEventListener("click", () => openAuth(el.dataset.authTab));
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeAuth();
  });

  document.getElementById("login-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.target));
    try {
      saveAuth(await api("/api/auth/login", { method: "POST", body: JSON.stringify(data) }));
      closeAuth();
      await refreshAccountViews();
    } catch (error) {
      showAuthMsg(error.message, true);
    }
  });

  document.getElementById("signup-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    const { name, email, phone, password, password2 } = Object.fromEntries(new FormData(form));
    if (!isValidPassword(password)) return showAuthMsg("비밀번호는 영문과 숫자를 포함해 8자 이상이어야 합니다.", true);
    if (password !== password2) return showAuthMsg("비밀번호가 서로 다릅니다.", true);
    if (!isValidPhone(phone)) return showAuthMsg("전화번호를 올바르게 입력해 주세요. 예: 010-1234-5678", true);
    try {
      saveAuth(await api("/api/auth/signup", { method: "POST", body: JSON.stringify({ name, email, phone, password }) }));
      form.reset();
      closeAuth();
      await refreshAccountViews();
    } catch (error) {
      showAuthMsg(error.message, true);
    }
  });

  document.getElementById("reset-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    const { name, email, phone, password, password2 } = Object.fromEntries(new FormData(form));
    if (!isValidPassword(password)) return showAuthMsg("비밀번호는 영문과 숫자를 포함해 8자 이상이어야 합니다.", true);
    if (password !== password2) return showAuthMsg("비밀번호가 서로 다릅니다.", true);
    try {
      await api("/api/auth/reset-password", { method: "POST", body: JSON.stringify({ name, email, phone, password }) });
      form.reset();
      showAuthMsg("비밀번호가 변경되었습니다. 새 비밀번호로 로그인해 주세요.", false);
      setTimeout(() => openAuth("login"), 1200);
    } catch (error) {
      showAuthMsg(error.message, true);
    }
  });

  refreshAuthButton();
}

function noticeCard(title, text, action) {
  return `<div class="profile-card"><h2>${title}</h2><p class="sub">${text}</p>${action || ""}</div>`;
}

function initMypage() {
  const box = document.getElementById("mypage");
  if (!box) return;
  const me = getSession();
  if (!me) {
    box.innerHTML = noticeCard("로그인이 필요합니다", "마이페이지는 로그인 후 이용할 수 있습니다.", `<p><a class="btn btn-orange" href="#" data-auth="login">로그인</a></p>`);
    box.querySelector("[data-auth='login']")?.addEventListener("click", (event) => {
      event.preventDefault();
      openAuth("login");
    });
    return;
  }
  box.innerHTML = `
    <div class="profile-card">
      <p class="kicker">MY PAGE</p>
      <h2>${escapeHtml(me.name)} 님</h2>
      <p>이메일 ${escapeHtml(me.email)}</p>
      <p>전화번호 ${escapeHtml(me.phone || "-")}</p>
      <p>권한 <span class="role-badge ${isAdmin(me) ? "admin" : ""}">${isAdmin(me) ? "관리자" : "일반 회원"}</span></p>
      ${isAdmin(me) ? `<p style="margin-top:18px"><a class="btn btn-green" href="admin">어드민 페이지로 이동</a></p>` : ""}
    </div>
    <div class="profile-card" style="margin-top:20px">
      <h2>내 수업 신청 현황</h2>
      <p class="sub">신청하신 연락처로 확인됩니다. 승인 완료되면 여기서 바로 강좌에 입장할 수 있어요.</p>
      <div id="my-applications" style="margin-top:16px"><p class="sub">불러오는 중...</p></div>
    </div>
    <div class="profile-card" style="margin-top:20px">
      <h2>회원정보 수정</h2>
      <form class="form" id="profile-form" style="margin-top:16px" autocomplete="off">
        <input required name="name" placeholder="이름" value="${escapeHtml(me.name)}" autocomplete="off" />
        <input required type="tel" name="phone" placeholder="전화번호 (010-0000-0000)" value="${escapeHtml(me.phone || "")}" autocomplete="off" />
        <button class="btn btn-orange" type="submit">정보 저장</button>
      </form>
      <p class="auth-msg" id="profile-msg"></p>
    </div>
    <div class="profile-card" style="margin-top:20px">
      <h2>비밀번호 변경</h2>
      <form class="form" id="password-form" style="margin-top:16px" autocomplete="off">
        <input required type="password" name="currentPassword" placeholder="현재 비밀번호" autocomplete="current-password" />
        <input required type="password" name="newPassword" placeholder="새 비밀번호 (영문+숫자 8자 이상)" minlength="8" autocomplete="new-password" />
        <input required type="password" name="newPassword2" placeholder="새 비밀번호 확인" minlength="8" autocomplete="new-password" />
        <button class="btn btn-line" type="submit">비밀번호 변경</button>
      </form>
      <p class="auth-msg" id="password-msg"></p>
    </div>`;

  const setMsg = (el, text, isError) => {
    el.textContent = text;
    el.classList.add("show", isError ? "error" : "ok");
    el.classList.remove(isError ? "ok" : "error");
  };

  (async () => {
    const container = box.querySelector("#my-applications");
    if (!container) return;
    try {
      const mine = await api("/api/my-applications");
      if (!mine.length) {
        container.innerHTML = `<p class="sub">신청 내역이 없습니다.</p>`;
        return;
      }
      container.innerHTML = mine
        .map((item) => {
          const actions = item.classAccess
            ? `<div class="admin-item-actions">
                ${item.classAccess.linkUrl ? `<a class="btn btn-orange" href="${escapeHtml(item.classAccess.linkUrl)}" target="_blank" rel="noopener">강좌 입장하기</a>` : ""}
                ${item.classAccess.fileUrl ? `<a class="btn btn-line" href="${escapeHtml(API + item.classAccess.fileUrl)}" target="_blank" rel="noopener">${escapeHtml(item.classAccess.fileName || "자료")} 다운로드</a>` : ""}
              </div>`
            : `<span class="role-badge">${escapeHtml(applyStatus(item.status))}</span>`;
          return `<div class="admin-item">
            <div><b>${escapeHtml(item.type || "수업 신청")}</b><p>${formatAdminDate(item.createdAt)}</p></div>
            ${actions}
          </div>`;
        })
        .join("");
    } catch {
      container.innerHTML = `<p class="sub">불러오지 못했습니다.</p>`;
    }
  })();

  box.querySelector("#profile-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    const { name, phone } = Object.fromEntries(new FormData(form));
    const msg = box.querySelector("#profile-msg");
    if (!isValidPhone(phone)) return setMsg(msg, "전화번호를 올바르게 입력해 주세요. 예: 010-1234-5678", true);
    try {
      const updated = await api("/api/auth/me", { method: "PUT", body: JSON.stringify({ name, phone }) });
      localStorage.setItem("oncodelab-session", JSON.stringify(updated));
      setMsg(msg, "저장되었습니다.", false);
      refreshAuthButton();
      initMypage();
    } catch (error) {
      setMsg(msg, error.message, true);
    }
  });

  box.querySelector("#password-form")?.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.target;
    const { currentPassword, newPassword, newPassword2 } = Object.fromEntries(new FormData(form));
    const msg = box.querySelector("#password-msg");
    if (!isValidPassword(newPassword)) return setMsg(msg, "새 비밀번호는 영문과 숫자를 포함해 8자 이상이어야 합니다.", true);
    if (newPassword !== newPassword2) return setMsg(msg, "새 비밀번호가 서로 다릅니다.", true);
    try {
      await api("/api/auth/password", { method: "PUT", body: JSON.stringify({ currentPassword, newPassword }) });
      form.reset();
      setMsg(msg, "비밀번호가 변경되었습니다.", false);
    } catch (error) {
      setMsg(msg, error.message, true);
    }
  });
}

function adminItem(item, extra, actions) {
  return `<div class="admin-item"><div><b>${escapeHtml(item.title)}</b><p>${extra}</p></div>${actions}</div>`;
}

function formatAdminDate(value) {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return "-";
  const pad = (num) => String(num).padStart(2, "0");
  return `${date.getFullYear()}.${pad(date.getMonth() + 1)}.${pad(date.getDate())}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function applyCount(status) {
  return applyCache.filter((item) => (item.status || "pending") === status).length;
}

function applyClassMeta(item) {
  const course = classCache.find((entry) => entry.title === item.type);
  const tone = course?.tone || "etc";
  const label = (course?.label || item.type || "수업").slice(0, 4);
  return { tone: ["live", "vod", "off"].includes(tone) ? tone : "etc", label, title: item.type || "수업 신청" };
}

function initAdmin() {
  const box = document.getElementById("admin");
  if (!box) return;
  if (!getSession()) {
    box.className = "admin-gate";
    box.innerHTML = noticeCard("로그인이 필요합니다", "어드민 페이지는 관리자만 이용할 수 있습니다.", `<p><a class="btn btn-orange" href="#" data-auth="login">로그인</a></p>`);
    box.querySelector("[data-auth='login']")?.addEventListener("click", (event) => {
      event.preventDefault();
      openAuth("login");
    });
    return;
  }
  if (!isAdmin()) {
    box.className = "admin-gate";
    box.innerHTML = noticeCard("접근 권한이 없습니다", "일반 회원은 어드민 페이지를 볼 수 없습니다.", `<p><a class="btn btn-line" href="/">홈으로 이동</a></p>`);
    return;
  }

  const adminStatus = adminDataState === "error"
    ? `${escapeHtml(adminDataError || "관리자 데이터를 불러오지 못했습니다.")} <button class="btn btn-line" type="button" data-admin-retry>다시 불러오기</button>`
    : adminListsState === "error"
      ? `${escapeHtml(adminDataError || "회원과 신청 내역을 불러오지 못했습니다.")} <button class="btn btn-line" type="button" data-admin-retry>다시 불러오기</button>`
      : adminDataState !== "ready" || adminListsState !== "ready"
        ? "회원과 신청 내역을 불러오는 중입니다."
        : "";
  const me = getSession();
  const editingClass = classCache.find((item) => item.id === editClassId);
  const editingTest = testCache.find((item) => item.id === editTestId);
  const editingApply = applyCache.find((item) => item.id === editApplyId);
  const editingNotice = noticeCache.find((item) => item.id === editNoticeId);
  const editingPost = postCache.find((item) => item.id === editPostId);
  const editingField = applyFieldCache.find((item) => item.id === editFieldId);
  const tabs = [
    { id: "overview", label: "대시보드" },
    { id: "class", label: "Class 관리" },
    { id: "apply", label: "Class 신청자" },
    { id: "instructors", label: "강사 신청자" },
    { id: "test", label: "TEST" },
    { id: "popup", label: "팝업 관리" },
    { id: "notice", label: "공지사항" },
    { id: "community", label: "커뮤니티" },
    { id: "fields", label: "수업신청내역" },
    { id: "users", label: "가입자 목록" },
  ];
  box.className = "admin-shell";
  box.innerHTML = `
    <aside class="dash-sidebar">
      <div class="dash-brand">
        <h1>관리자 대시보드</h1>
        <p>${escapeHtml(me.name)} 관리자</p>
      </div>
      <nav class="dash-nav">${tabs
        .map((tab) => {
          return `<button type="button" data-admin-tab="${tab.id}" class="${adminNav === tab.id ? "active" : ""} ${adminHasChanges(tab.id) ? "admin-change-unread" : ""}">${tab.label}</button>`;
        })
        .join("")}</nav>
      <div class="dash-check">
        <h3>운영 체크리스트</h3>
        <ul>
          <li>신규 수업 신청을 확인했나요?</li>
          <li>접수 상태를 업데이트했나요?</li>
          <li>Class 정보를 점검했나요?</li>
          <li>TEST 비밀번호를 확인했나요?</li>
          <li>회원 권한을 확인했나요?</li>
        </ul>
      </div>
      <div class="dash-side-links">
        <a href="/">사이트로 이동</a>
        <button type="button" data-admin-logout>로그아웃</button>
      </div>
    </aside>
    <main class="dash-main">
      ${adminStatus ? `<p class="sub admin-lists-status" role="status">${adminStatus}</p>` : ""}
      ${adminTab === "overview" ? adminOverview() : ""}
      ${adminTab === "class" ? adminClassPanel(editingClass) : ""}
      ${adminTab === "test" ? adminTestPanel(editingTest) : ""}
      ${adminTab === "popup" ? adminPopupPanel() : ""}
      ${adminTab === "apply" ? adminApplyPanel(editingApply) : ""}
      ${adminTab === "instructors" ? adminInstructorPanel() : ""}
      ${adminTab === "fields" ? adminFieldsPanel(editingField) : ""}
      ${adminTab === "notice" ? adminNoticePanel(editingNotice) : ""}
      ${adminTab === "community" ? adminPostPanel(editingPost) : ""}
      ${adminTab === "users" ? adminUsersPanel() : ""}
    </main>
  `;

  box.querySelector("[data-member-search-form]")?.addEventListener("submit", (event) => {
    event.preventDefault();
    adminUsersSearch = new FormData(event.currentTarget).get("memberName").trim();
    adminUsersPage = 1;
    initAdmin();
  });
  box.querySelector("[data-member-sort]")?.addEventListener("change", (event) => {
    adminUsersSort = event.target.value;
    adminUsersPage = 1;
    initAdmin();
  });
  box.onclick = (event) => {
    if (event.target.closest("[data-member-reset]")) {
      adminUsersSearch = "";
      adminUsersPage = 1;
      initAdmin();
      return;
    }
    const usersPage = event.target.closest("[data-admin-users-page]");
    if (usersPage && !usersPage.disabled) {
      adminUsersPage = Number(usersPage.dataset.adminUsersPage);
      initAdmin();
      return;
    }
    if (event.target.closest("[data-admin-retry]")) {
      adminDataState = "loading";
      adminListsState = "loading";
      initAdmin();
      loadSiteData().then(() => initAdmin());
      return;
    }
    if (event.target.closest("[data-admin-logout]")) {
      api("/api/auth/logout", { method: "POST" }).catch(() => {});
      clearAuth();
      refreshAccountViews();
      return;
    }
    const tab = event.target.closest("[data-admin-tab]");
    if (tab) {
      adminNav = tab.dataset.adminTab;
      adminTab = adminNav;
      markAdminSectionViewed(adminTab);
      if (adminTab !== "class") editClassId = null;
      if (adminTab !== "test") editTestId = null;
      if (adminTab !== "apply" && adminTab !== "fields" && adminTab !== "instructors") {
        editApplyId = null;
        viewApplyId = null;
      }
      if (adminTab !== "notice") editNoticeId = null;
      if (adminTab !== "community") editPostId = null;
      if (adminTab !== "fields") editFieldId = null;
      if (adminTab === "community" && !postCache.length) {
        api("/api/posts").then((posts) => {
          if (Array.isArray(posts)) postCache = posts;
          initAdmin();
        }).catch((error) => console.warn(error.message));
      }
      initAdmin();
      return;
    }
    const editClass = event.target.closest("[data-edit-class]");
    if (editClass) {
      adminTab = "class";
      adminNav = "class";
      editClassId = editClass.dataset.editClass;
      initAdmin();
      return;
    }
    const moveClassUp = event.target.closest("[data-move-class-up]");
    if (moveClassUp) return moveClass(moveClassUp.dataset.moveClassUp, -1);
    const moveClassDown = event.target.closest("[data-move-class-down]");
    if (moveClassDown) return moveClass(moveClassDown.dataset.moveClassDown, 1);
    const editTest = event.target.closest("[data-edit-test]");
    if (editTest) {
      adminTab = "test";
      adminNav = "test";
      editTestId = editTest.dataset.editTest;
      initAdmin();
      return;
    }
    const pinTest = event.target.closest("[data-pin-test]");
    if (pinTest) return toggleTestPin(pinTest.dataset.pinTest, pinTest.dataset.pinned !== "true");
    const editApply = event.target.closest("[data-edit-apply]");
    if (editApply) {
      const id = editApply.dataset.editApply;
      const item = applyCache.find((entry) => entry.id === id);
      adminTab = isInstructorApply(item || {}) ? "instructors" : isInquiryApply(item || {}) ? "fields" : "apply";
      adminNav = adminTab;
      editApplyId = id;
      initAdmin();
      return;
    }
    const quickApprove = event.target.closest("[data-quick-approve]");
    if (quickApprove) {
      const id = quickApprove.dataset.quickApprove;
      const item = applyCache.find((entry) => entry.id === id);
      quickUpdateApplyStatus(id, item?.status === "done" ? "pending" : "done");
      return;
    }
    const viewApply = event.target.closest("[data-view-apply]");
    if (viewApply && !event.target.closest("select, button")) {
      const id = viewApply.dataset.viewApply;
      const item = applyCache.find((entry) => entry.id === id);
      adminTab = isInstructorApply(item || {}) ? "instructors" : isInquiryApply(item || {}) ? "fields" : "apply";
      adminNav = adminTab;
      viewApplyId = id;
      markApplyViewed(id);
      initAdmin();
      return;
    }
    if (event.target.closest("[data-apply-back]")) {
      viewApplyId = null;
      initAdmin();
      return;
    }
    const editNotice = event.target.closest("[data-edit-notice]");
    if (editNotice) {
      adminTab = "notice";
      adminNav = "notice";
      editNoticeId = editNotice.dataset.editNotice;
      initAdmin();
      return;
    }
    const editPost = event.target.closest("[data-edit-post]");
    if (editPost) {
      adminTab = "community";
      adminNav = "community";
      editPostId = editPost.dataset.editPost;
      initAdmin();
      return;
    }
    const editField = event.target.closest("[data-edit-field]");
    if (editField) {
      adminTab = "fields";
      adminNav = "fields";
      editFieldId = editField.dataset.editField;
      initAdmin();
      return;
    }
    const moveFieldUp = event.target.closest("[data-move-field-up]");
    if (moveFieldUp) return moveApplyField(moveFieldUp.dataset.moveFieldUp, -1);
    const moveFieldDown = event.target.closest("[data-move-field-down]");
    if (moveFieldDown) return moveApplyField(moveFieldDown.dataset.moveFieldDown, 1);
    const filterBtn = event.target.closest("[data-apply-filter]");
    if (filterBtn) {
      applyFilter.status = filterBtn.dataset.applyFilter;
      initAdmin();
      return;
    }
    const classFilterBtn = event.target.closest("[data-apply-class]");
    if (classFilterBtn) {
      applyFilter.classTitle = classFilterBtn.dataset.applyClass;
      initAdmin();
      return;
    }
    if (event.target.closest("[data-cancel-class]")) {
      editClassId = null;
      adminNav = "class";
      initAdmin();
    }
    if (event.target.closest("[data-cancel-test]")) {
      editTestId = null;
      initAdmin();
    }
    if (event.target.closest("[data-cancel-apply]")) {
      editApplyId = null;
      initAdmin();
    }
    if (event.target.closest("[data-cancel-notice]")) {
      editNoticeId = null;
      initAdmin();
    }
    if (event.target.closest("[data-cancel-post]")) {
      editPostId = null;
      initAdmin();
    }
    if (event.target.closest("[data-cancel-field]")) {
      editFieldId = null;
      initAdmin();
    }
    const delClass = event.target.closest("[data-delete-class]");
    if (delClass) deleteAdminItem("classes", delClass.dataset.deleteClass, classCache);
    const delTest = event.target.closest("[data-delete-test]");
    if (delTest) deleteAdminItem("tests", delTest.dataset.deleteTest, testCache);
    const delApply = event.target.closest("[data-delete-apply]");
    if (delApply) deleteAdminItem("applications", delApply.dataset.deleteApply, applyCache);
    const delNotice = event.target.closest("[data-delete-notice]");
    if (delNotice) deleteAdminItem("notices", delNotice.dataset.deleteNotice, noticeCache);
    const delPost = event.target.closest("[data-delete-post]");
    if (delPost) deleteAdminItem("posts", delPost.dataset.deletePost, postCache);
    const delField = event.target.closest("[data-delete-field]");
    if (delField) deleteAdminItem("apply-fields", delField.dataset.deleteField, applyFieldCache);
    const roleBtn = event.target.closest("[data-role-email]");
    if (roleBtn) setUserRole(roleBtn.dataset.roleEmail, roleBtn.dataset.roleValue);
    const delUser = event.target.closest("[data-delete-user]");
    if (delUser) deleteUser(delUser.dataset.deleteUser, delUser.dataset.userName);
  };
  box.querySelector("#class-form")?.addEventListener("submit", (event) => saveAdminClass(event));
  box.querySelector("#popup-form")?.addEventListener("submit", saveAdminPopup);
  ["image", "image2"].forEach((name, index) => {
    box.querySelector(`#popup-form input[name="${name}"]`)?.addEventListener("change", (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      const preview = box.querySelector(`#popup-image-preview-${index + 1}`);
      const url = URL.createObjectURL(file);
      preview.onload = preview.onerror = () => URL.revokeObjectURL(url);
      preview.src = url;
      preview.hidden = false;
    });
  });
  box.querySelector("#test-form")?.addEventListener("submit", (event) => saveAdminTest(event));
  box.querySelector("#apply-form")?.addEventListener("submit", (event) => saveAdminApply(event));
  box.querySelector("#notice-form")?.addEventListener("submit", (event) => saveAdminNotice(event));
  box.querySelector("#post-form")?.addEventListener("submit", (event) => saveAdminPost(event));
  box.querySelector("#field-form")?.addEventListener("submit", (event) => saveAdminField(event));
  box.querySelector("#apply-search")?.addEventListener("input", (event) => {
    applyFilter.search = event.target.value;
    const cursor = event.target.selectionStart;
    initAdmin();
    const input = document.getElementById("apply-search");
    if (input) {
      input.focus();
      input.setSelectionRange(cursor, cursor);
    }
  });
}

function adminPopupPanel() {
  const item = popupCache || {};
  return `<section class="profile-card"><h2>홈페이지 팝업 관리</h2>
    <p class="sub">A4 세로형 포스터 2장을 하나의 팝업에 나란히 표시합니다. 1번은 왼쪽, 2번은 오른쪽이며, 1장만 등록하면 기존 세로 팝업으로 표시됩니다.</p>
    <form class="admin-form" id="popup-form">
      <label>팝업 제목<input name="title" maxlength="100" value="${escapeHtml(item.title || "온코드랩 안내")}" required /></label>
      <div class="popup-admin-posters">
        <fieldset><legend>1번 포스터 · 왼쪽</legend>
          <label>이미지 (3MB 이하)<input type="file" name="image" accept="image/png,image/jpeg,image/webp,image/gif" ${item.imageUrl ? "" : "required"} /></label>
          <img id="popup-image-preview-1" class="admin-popup-preview" ${item.imageUrl ? `src="${escapeHtml(assetUrl(item.imageUrl))}"` : "hidden"} alt="1번 포스터 미리보기" />
          <label>클릭 시 이동할 주소 (선택)<input name="linkUrl" placeholder="https://... 또는 /class" value="${escapeHtml(item.linkUrl || "")}" /></label>
        </fieldset>
        <fieldset><legend>2번 포스터 · 오른쪽 (선택)</legend>
          <label>이미지 (3MB 이하)<input type="file" name="image2" accept="image/png,image/jpeg,image/webp,image/gif" /></label>
          <img id="popup-image-preview-2" class="admin-popup-preview" ${item.image2Url ? `src="${escapeHtml(assetUrl(item.image2Url))}"` : "hidden"} alt="2번 포스터 미리보기" />
          <label>클릭 시 이동할 주소 (선택)<input name="link2Url" placeholder="https://... 또는 /class" value="${escapeHtml(item.link2Url || "")}" /></label>
          <label class="popup-enabled-label"><input type="checkbox" name="secondEnabled" ${item.secondEnabled !== false ? "checked" : ""} /> 2번 포스터 함께 표시</label>
        </fieldset>
      </div>
      <p class="sub">PNG · JPG · WEBP · GIF 형식을 지원합니다. 새 이미지를 선택하지 않으면 기존 포스터를 유지합니다.</p>
      <label class="popup-enabled-label"><input type="checkbox" name="enabled" ${item.enabled ? "checked" : ""} /> 홈페이지에 팝업 표시</label>
      <button class="btn btn-orange" type="submit">팝업 저장</button>
    </form></section>`;
}

async function saveAdminPopup(event) {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  try {
    const body = { title: form.elements.title.value.trim(), enabled: form.elements.enabled.checked, linkUrl: form.elements.linkUrl.value.trim(), link2Url: form.elements.link2Url.value.trim(), secondEnabled: form.elements.secondEnabled.checked };
    if ([body.linkUrl, body.link2Url].some((url) => url && !/^https?:\/\//i.test(url) && !/^\/(?!\/)/.test(url))) throw new Error("연결 주소는 https:// 또는 /로 시작해야 합니다.");
    const uploads = [];
    for (const [index, name] of ["image", "image2"].entries()) {
      const file = form.elements[name].files?.[0];
      if (!file) continue;
      if (!["image/png", "image/jpeg", "image/webp", "image/gif"].includes(file.type)) throw new Error("PNG, JPG, WEBP, GIF 이미지를 선택해 주세요.");
      uploads.push({ slot: index + 1, imageDataUrl: await posterFileToDataUrl(file) });
    }
    for (const upload of uploads) {
      await api(`/api/admin/popup/images/${upload.slot}`, { method: "PUT", body: JSON.stringify({ imageDataUrl: upload.imageDataUrl }) });
    }
    popupCache = await api("/api/admin/popup", { method: "PUT", body: JSON.stringify(body) });
    initAdmin();
    window.alert("팝업 설정이 저장되었습니다.");
  } catch (error) { window.alert(error.message); }
  finally { button.disabled = false; }
}

function showHomePopup() {
  if (!document.body.classList.contains("home-page") || homePopupShown || !popupCache?.enabled || !popupCache.imageUrl) return;
  const posters = [{ imageUrl: popupCache.imageUrl, linkUrl: popupCache.linkUrl }];
  if (popupCache.image2Url && popupCache.secondEnabled !== false) posters.push({ imageUrl: popupCache.image2Url, linkUrl: popupCache.link2Url });
  const popupKey = posters.map((poster) => poster.imageUrl).join("|");
  try {
    const dismissed = readJson(localStorage, "oncodelab-popup-dismissed", null);
    if ((dismissed?.popupKey || dismissed?.imageUrl) === popupKey && dismissed.until > Date.now()) return;
  } catch { /* Storage is optional. */ }
  homePopupShown = true;
  const dialog = document.createElement("dialog");
  dialog.className = `home-image-popup${posters.length === 2 ? " has-two-posters" : ""}`;
  dialog.setAttribute("aria-label", popupCache.title);
  const posterHtml = posters.map((poster, index) => {
    const href = popupHref(poster.linkUrl);
    const image = `<img src="${escapeHtml(assetUrl(poster.imageUrl))}" alt="${escapeHtml(popupCache.title)} · ${index + 1}번 포스터" decoding="async" />`;
    return `<div class="home-popup-image"><a href="${escapeHtml(href)}">${image}</a></div>`;
  }).join("");
  dialog.innerHTML = `<div class="home-popup-top"><strong>${escapeHtml(popupCache.title)}</strong><button type="button" data-popup-close aria-label="팝업 닫기">×</button></div>
    <div class="home-popup-posters">${posterHtml}</div>
    <div class="home-popup-bottom"><button type="button" data-popup-today>오늘 하루 보지 않기</button><button type="button" data-popup-close>닫기</button></div>`;
  const previousFocus = document.activeElement;
  const previousOverflow = document.body.style.overflow;
  let backdrop = null;
  const cleanup = () => {
    document.body.style.overflow = previousOverflow;
    backdrop?.remove();
    dialog.remove();
    previousFocus?.focus?.({ preventScroll: true });
  };
  const closePopup = () => {
    if (typeof dialog.close === "function" && dialog.open && !dialog.classList.contains("is-fallback-open")) dialog.close();
    else cleanup();
  };
  dialog.addEventListener("click", (event) => {
    const link = event.target.closest("a[href]");
    if (link) {
      event.preventDefault();
      closePopup();
      location.assign(link.getAttribute("href"));
      return;
    }
    if (event.target.closest("[data-popup-today]")) {
      const until = new Date(); until.setHours(24, 0, 0, 0);
      try { localStorage.setItem("oncodelab-popup-dismissed", JSON.stringify({ popupKey, until: until.getTime() })); } catch { /* Still allow closing. */ }
      closePopup();
    } else if (event.target.closest("[data-popup-close]")) closePopup();
  });
  dialog.addEventListener("close", cleanup, { once: true });
  document.body.append(dialog);
  try {
    if (typeof dialog.showModal !== "function") throw new Error("dialog unsupported");
    dialog.showModal();
  } catch {
    backdrop = document.createElement("div");
    backdrop.className = "home-image-popup-backdrop";
    backdrop.addEventListener("click", closePopup);
    dialog.before(backdrop);
    dialog.setAttribute("open", "");
    dialog.classList.add("is-fallback-open");
  }
  document.body.style.overflow = "hidden";
}

function adminChangeItems(section) {
  if (section === "applications") return applyCache;
  if (section.startsWith("status:")) return applyCache.filter((item) => (item.status || "pending") === section.slice(7));
  return {
    apply: applyCache.filter((item) => !isInstructorApply(item) && !isInquiryApply(item)),
    instructors: applyCache.filter(isInstructorApply),
    fields: applyCache.filter(isInquiryApply),
    class: classCache, test: testCache, users: userCache, notice: noticeCache, community: postCache,
    popup: popupCache ? [popupCache] : [],
  }[section] || [];
}

function adminSectionSignature(section) {
  // Persist only a fingerprint, not applicant details or course credentials.
  const text = JSON.stringify(adminChangeItems(section).map(({ unlockCount, ...item }) => item));
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return String(hash >>> 0);
}

function adminSeenKey(section) {
  return `oncodelab-admin-seen:${getSession()?.email || "admin"}:${section}`;
}

function adminHasChanges(section) {
  if (section === "overview") return ["applications", "class", "test", "users", "notice", "community", "popup"].some(adminHasChanges);
  const items = adminChangeItems(section);
  if (!items.length) return false;
  if (["applications", "apply", "instructors", "fields"].includes(section) || section.startsWith("status:")) return items.some(isApplyUnread);
  try { return localStorage.getItem(adminSeenKey(section)) !== adminSectionSignature(section); }
  catch { return false; }
}

function markAdminSectionViewed(section) {
  if (!["class", "test", "users", "notice", "community", "popup"].includes(section)) return;
  try { localStorage.setItem(adminSeenKey(section), adminSectionSignature(section)); }
  catch (error) { console.warn(error.message); }
}

function adminStat(label, value, section, tab = section) {
  return `<button type="button" class="admin-stat ${adminHasChanges(section) ? "admin-change-unread" : ""}" data-admin-tab="${tab}"><span>${label}</span><b>${value}</b></button>`;
}

function adminOverview() {
  const recent = applyCache.slice(0, 8);
  const rows = recent.length
    ? recent
        .map((item) => {
          const meta = applyClassMeta(item);
          const status = item.status || "pending";
          return `<tr data-view-apply="${escapeHtml(item.id)}" style="cursor:pointer">
            <td>
              <div class="dash-class">
                <div class="dash-thumb ${meta.tone}">${escapeHtml(meta.label)}</div>
                <div>
                  <b>${escapeHtml(meta.title)}</b>
                  <span>${escapeHtml(applyFieldsSummary(item) || "수업 신청")}</span>
                </div>
              </div>
            </td>
            <td>${formatAdminDate(item.createdAt)}</td>
            <td class="${isApplyUnread(item) ? "apply-unread" : ""}">${escapeHtml(applyDisplayName(item))}</td>
            <td><span class="dash-status is-${escapeHtml(status)}">${applyStatus(status)}</span></td>
          </tr>`;
        })
        .join("")
    : `<tr><td class="empty-row" colspan="4">${adminListsState === "loading" ? "신청 내역을 불러오는 중입니다." : "최근 수업 신청이 없습니다."}</td></tr>`;
  return `
    <section class="dash-card">
      <div class="dash-card-head">
        <h2>대시보드 요약</h2>
        <p>수업 신청·회원·Class 현황을 한눈에 확인하세요.</p>
      </div>
      <div class="admin-stats">
        ${adminStat("전체 신청", adminListsState === "ready" ? `${applyCache.length}건` : "…", "applications", "apply")}
        ${adminStat("접수 대기", adminListsState === "ready" ? `${applyCount("pending")}건` : "…", "status:pending", "apply")}
        ${adminStat("확인 완료", adminListsState === "ready" ? `${applyCount("confirmed")}건` : "…", "status:confirmed", "apply")}
        ${adminStat("상담진행중", adminListsState === "ready" ? `${applyCount("counseling")}건` : "…", "status:counseling", "apply")}
        ${adminStat("처리 완료", adminListsState === "ready" ? `${applyCount("done")}건` : "…", "status:done", "apply")}
        ${adminStat("강사 신청", adminListsState === "ready" ? `${applyCache.filter(isInstructorApply).length}건` : "…", "instructors")}
        ${adminStat("수업 문의", adminListsState === "ready" ? `${applyCache.filter(isInquiryApply).length}건` : "…", "fields")}
        ${adminStat("가입자 수", adminListsState === "ready" ? `${userCache.length}명` : "…", "users")}
        ${adminStat("등록 Class", `${classCache.length}개`, "class")}
        ${adminStat("공지사항", `${noticeCache.length}건`, "notice")}
        ${adminStat("커뮤니티 글", `${postCache.length}건`, "community")}
      </div>
    </section>
    <section class="dash-card">
      <div class="dash-card-head"><h2>최근 수업 신청</h2></div>
      <div class="dash-table-wrap">
        <table class="dash-table">
          <thead>
            <tr>
              <th>수업 정보</th>
              <th>신청일자</th>
              <th>신청자 정보</th>
              <th>신청상태</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
    </section>`;
}

function adminClassPanel(editing) {
  const statusParts = classStatusTokens(editing?.status);
  const selectedMode = (mode) => statusParts.includes(mode);
  const selectedStage = (stage) => stage === "접수중"
    ? statusParts.some((part) => /접수중|모집중/.test(part))
    : statusParts.some((part) => stage === "마감" ? /마감(?!임박)/.test(part) : part.includes(stage));
  return `
    <div class="profile-card">
      <h2>${editing ? "Class 수정" : "Class 추가"}</h2>
      <form class="admin-form" id="class-form" data-file-url="${escapeHtml(editing?.fileUrl || "")}" data-file-name="${escapeHtml(editing?.fileName || "")}" data-poster-url="${escapeHtml(editing?.posterUrl || "")}">
        <div class="admin-form-row">
          <input required name="label" maxlength="16" placeholder="카테고리 (예: AI, CODE)" value="${escapeHtml(editing?.label || "")}" />
          <select name="tone">
            <option value="live" ${!editing || editing.tone === "live" ? "selected" : ""}>테두리 파랑</option>
            <option value="vod" ${editing?.tone === "vod" ? "selected" : ""}>테두리 초록</option>
            <option value="off" ${editing?.tone === "off" ? "selected" : ""}>테두리 주황</option>
          </select>
        </div>
        <fieldset class="class-status-group">
          <legend>진행 방식 <small>중복 선택 가능 · 마감·종료만 선택할 때는 생략 가능</small></legend>
          <div class="class-status-options">
            ${["온라인", "오프라인"].map((mode) => `<label class="class-status-chip"><input type="checkbox" name="classMode" value="${mode}" ${selectedMode(mode) ? "checked" : ""} /><span>${mode}</span></label>`).join("")}
          </div>
        </fieldset>
        <fieldset class="class-status-group">
          <legend>모집 상태 <small>중복 선택 가능</small></legend>
          <div class="class-status-options">
            ${["접수중", "진행중", "마감", "종료"].map((stage) => `<label class="class-status-chip"><input type="checkbox" name="classStage" value="${stage}" ${selectedStage(stage) ? "checked" : ""} /><span>${stage}</span></label>`).join("")}
          </div>
        </fieldset>
        <input required name="title" placeholder="교육 제목" value="${escapeHtml(editing?.title || "")}" />
        <textarea required name="summary" rows="3" placeholder="교육 설명">${escapeHtml(editing?.summary || "")}</textarea>
        <label style="font-size:14px;color:var(--muted)">교육 포스터 이미지 (선택 — 등록하면 Class 목록 카드에 이미지가 통으로 표시됩니다)</label>
        <input type="file" name="poster" accept="image/*" />
        ${
          editing?.posterUrl
            ? `<div><img src="${escapeHtml(assetUrl(editing.posterUrl))}" alt="포스터 미리보기" style="max-width:160px;border-radius:12px;margin-top:8px;display:block" /><label style="display:flex;align-items:center;gap:8px;font-size:14px;color:var(--muted);margin-top:8px"><input type="checkbox" name="removePoster" /> 현재 포스터 이미지 삭제</label></div>`
            : ""
        }
        <p class="sub">아래는 신청이 <b>승인 완료</b>된 사람만 마이페이지에서 볼 수 있는 강좌 접속 정보예요.</p>
        <input name="linkUrl" placeholder="강좌 링크 (선택, 예: 줌·강의실 주소)" value="${escapeHtml(editing?.linkUrl || "")}" />
        <input type="file" name="file" />
        ${
          editing?.fileName
            ? `<label style="display:flex;align-items:center;gap:8px;font-size:14px;color:var(--muted)"><input type="checkbox" name="removeFile" /> 현재 첨부 파일(${escapeHtml(editing.fileName)}) 삭제</label>`
            : ""
        }
        <input name="password" placeholder="강좌 비밀번호 (선택, 안내용)" value="${escapeHtml(editing?.password || "")}" />
        <div class="admin-form-actions">
          <button class="btn btn-green" type="submit">${editing ? "수정 저장" : "교육 추가"}</button>
          ${editing ? `<button class="btn btn-line" type="button" data-cancel-class>취소</button>` : ""}
        </div>
      </form>
    </div>
    <div class="profile-card" style="margin-top:20px"><h2>Class 목록</h2>
      ${classCache.map((item, index) => adminItem(item, `${escapeHtml(item.label || "")} · ${escapeHtml(item.summary || "")}${item.posterUrl ? " · 포스터 등록됨" : ""}${item.linkUrl ? " · 링크 첨부됨" : ""}${item.fileName ? " · 파일 첨부됨" : ""}`, `<div class="admin-item-actions"><button class="btn btn-line" type="button" data-move-class-up="${escapeHtml(item.id)}" ${index === 0 ? "disabled" : ""}>↑ 위로</button><button class="btn btn-line" type="button" data-move-class-down="${escapeHtml(item.id)}" ${index === classCache.length - 1 ? "disabled" : ""}>↓ 아래로</button><button class="btn btn-line" type="button" data-edit-class="${escapeHtml(item.id)}">수정</button><button class="btn btn-orange" type="button" data-delete-class="${escapeHtml(item.id)}">삭제</button></div>`)).join("") || `<p class="sub">등록된 교육이 없습니다.</p>`}
    </div>`;
}

function adminTestPanel(editing) {
  return `
    <div class="profile-card">
      <h2>${editing ? "TEST 수정" : "TEST 추가"}</h2>
      <form class="admin-form" id="test-form" data-file-url="${escapeHtml(editing?.fileUrl || "")}" data-file-name="${escapeHtml(editing?.fileName || "")}">
        <input required name="title" placeholder="TEST 제목" value="${escapeHtml(editing?.title || "")}" />
        <input required name="summary" placeholder="한 줄 소개" value="${escapeHtml(editing?.summary || "")}" />
        <input name="password" placeholder="입장 비밀번호 (선택 — 비워두면 바로 입장)" value="${escapeHtml(editing?.password || "")}" />
        <label class="admin-check"><input type="checkbox" name="pinned" ${editing?.pinned ? "checked" : ""} /> 사용자 TEST 목록 상단에 고정</label>
        <textarea name="body" rows="5" placeholder="잠금 해제 후 보여줄 안내 (선택)">${escapeHtml(editing?.body || "")}</textarea>
        <input name="linkUrl" placeholder="외부 링크 (선택, 예: 구글 폼·드라이브 주소)" value="${escapeHtml(editing?.linkUrl || "")}" />
        <input type="file" name="file" />
        ${
          editing?.fileName
            ? `<label style="display:flex;align-items:center;gap:8px;font-size:14px;color:var(--muted)"><input type="checkbox" name="removeFile" /> 현재 첨부 파일(${escapeHtml(editing.fileName)}) 삭제</label>`
            : ""
        }
        <div class="admin-form-actions">
          <button class="btn btn-green" type="submit">${editing ? "수정 저장" : "TEST 추가"}</button>
          ${editing ? `<button class="btn btn-line" type="button" data-cancel-test>취소</button>` : ""}
        </div>
      </form>
    </div>
    <div class="profile-card" style="margin-top:20px"><h2>TEST 목록</h2>
      ${testCache.map((item) => adminItem(item, `${item.pinned ? '<span class="pin-badge">상단 고정</span> · ' : ""}${escapeHtml(item.summary || "")}${item.linkUrl ? " · 링크 첨부됨" : ""}${item.fileName ? " · 파일 첨부됨" : ""} · 누적 응시 ${item.unlockCount || 0}회`, `<div class="admin-item-actions"><span class="role-badge admin">${escapeHtml(item.password || "비밀번호 없음")}</span><button class="btn btn-line" type="button" data-pin-test="${escapeHtml(item.id)}" data-pinned="${item.pinned ? "true" : "false"}">${item.pinned ? "고정 해제" : "상단 고정"}</button><button class="btn btn-line" type="button" data-edit-test="${escapeHtml(item.id)}">수정</button><button class="btn btn-orange" type="button" data-delete-test="${escapeHtml(item.id)}">삭제</button></div>`)).join("") || `<p class="sub">등록된 TEST가 없습니다.</p>`}
    </div>`;
}

function applyStatus(status) {
  return { pending: "접수", confirmed: "확인", counseling: "상담진행중", done: "완료" }[status] || "접수";
}

function classOptions(selected) {
  const titles = ["온라인 Class 신청", ...classCache.map((item) => item.title), "TEST 진단"];
  if (selected && !titles.includes(selected)) titles.unshift(selected); // 수업 의뢰처럼 목록에 없는 값도 그대로 보존
  return titles
    .map((title) => `<option ${title === selected ? "selected" : ""}>${escapeHtml(title)}</option>`)
    .join("");
}

function statusSelectOptions(selected) {
  return `
    <option value="pending" ${selected === "pending" ? "selected" : ""}>접수</option>
    <option value="confirmed" ${selected === "confirmed" ? "selected" : ""}>확인</option>
    <option value="counseling" ${selected === "counseling" ? "selected" : ""}>상담진행중</option>
    <option value="done" ${selected === "done" ? "selected" : ""}>완료</option>`;
}

const APPLY_STATUS_TABS = [
  { id: "all", label: "전체" },
  { id: "pending", label: "접수" },
  { id: "confirmed", label: "확인" },
  { id: "counseling", label: "상담진행중" },
  { id: "done", label: "완료" },
];

function isApplyUnread(item) {
  return !item?.viewedAt;
}

async function markApplyViewed(id) {
  const item = applyCache.find((entry) => entry.id === id);
  if (!item || item.viewedAt) return;
  try {
    const updated = await api(`/api/admin/applications/${encodeURIComponent(id)}/viewed`, { method: "POST" });
    Object.assign(item, updated);
    initAdmin();
  } catch (error) {
    window.alert("읽음 상태를 저장하지 못했습니다. 다시 확인해 주세요.");
  }
}

function applyRowHtml(item) {
  const contact = applyListContactSummary(item);
  const summary = [formatAdminDate(item.createdAt), item.type, contact]
    .filter(Boolean)
    .map(escapeHtml)
    .join(" · ");
  const approved = item.status === "done";
  return `<div class="admin-item" data-view-apply="${escapeHtml(item.id)}" style="cursor:pointer">
    <div><b class="${isApplyUnread(item) ? "apply-unread" : ""}">${escapeHtml(applyDisplayName(item))}</b><p>${summary}</p></div>
    <div class="admin-item-actions">
      <button class="btn ${approved ? "btn-green" : "btn-line"}" type="button" data-quick-approve="${escapeHtml(item.id)}">${approved ? "승인됨" : "승인"}</button>
      ${isInstructorApply(item) ? "" : `<button class="btn btn-line" type="button" data-edit-apply="${escapeHtml(item.id)}">수정</button>`}
      <button class="btn btn-orange" type="button" data-delete-apply="${escapeHtml(item.id)}">삭제</button>
    </div>
  </div>`;
}

function inquiryResultsListHtml() {
  const list = inquiryApplyCache();
  return list.map(applyRowHtml).join("") || `<p class="sub">접수된 교육신청/문의가 없습니다.</p>`;
}

function instructorResultsListHtml() {
  const list = applyCache.filter(isInstructorApply);
  return list.map(applyRowHtml).join("") || `<p class="sub">접수된 강사 신청이 없습니다.</p>`;
}

function applyResultsListHtml() {
  const list = filteredApplyCache();
  const hasAny = applyCache.some((item) => !isInquiryApply(item));
  return (
    list.map((item) => applyRowHtml(item)).join("") ||
    `<p class="sub">${hasAny ? "검색 결과가 없습니다." : "신청 내역이 없습니다."}</p>`
  );
}

function applyDetailHtml(item) {
  if (isInstructorApply(item)) {
    const applicant = item.instructor || {};
    return `<div class="profile-card">
      <p class="kicker">${formatAdminDate(item.createdAt)}</p>
      <h2 class="${isApplyUnread(item) ? "apply-unread" : ""}">${escapeHtml(applicant.name || "강사 지원자")}</h2>
      <p class="sub">상태: ${applyStatus(item.status)}</p>
      <div class="doc-body">
        <p><b>이메일</b> ${escapeHtml(applicant.email || "-")}</p>
        <p><b>연락처</b> ${escapeHtml(applicant.phone || "-")}</p>
        <p><b>지원 분야</b> ${escapeHtml(applicant.field || "-")}</p>
        <p><b>경력 및 지원 동기</b><br>${escapeHtml(applicant.message || "-").replace(/\n/g, "<br>")}</p>
      </div>
      <div style="margin-top:24px;display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn-line" type="button" data-apply-back>목록으로</button>
        <button class="btn btn-orange" type="button" data-delete-apply="${escapeHtml(item.id)}">삭제</button>
      </div>
    </div>`;
  }
  const rows = applyFieldCache
    .map((field) => {
      const value = item.values?.[field.id];
      return value ? `<p><b>${escapeHtml(field.label)}</b> ${escapeHtml(value)}</p>` : "";
    })
    .join("");
  return `<div class="profile-card">
    <p class="kicker">${formatAdminDate(item.createdAt)}</p>
    <h2 class="${isApplyUnread(item) ? "apply-unread" : ""}">${escapeHtml(applyDisplayName(item))}</h2>
    <p class="sub">상태: ${applyStatus(item.status)}${item.type ? ` · 신청 교육: ${escapeHtml(item.type)}` : ""}</p>
    <div class="doc-body">${rows || `<p class="sub">등록된 내용이 없습니다.</p>`}</div>
    ${item.note ? `<p style="margin-top:16px"><b>상담 메모</b><br>${escapeHtml(item.note)}</p>` : ""}
    <div style="margin-top:24px;display:flex;gap:10px;flex-wrap:wrap">
      <button class="btn btn-line" type="button" data-apply-back>목록으로</button>
      <button class="btn btn-line" type="button" data-edit-apply="${escapeHtml(item.id)}">수정</button>
      <button class="btn btn-orange" type="button" data-delete-apply="${escapeHtml(item.id)}">삭제</button>
    </div>
  </div>`;
}

async function loadInstructorTemplate() {
  if (!document.getElementById("instructor-template-download")) return;
  try {
    const settings = await api("/api/instructor-template");
    const link = document.getElementById("instructor-template-download");
    link.href = API + settings.downloadUrl;
    link.download = settings.fileName;
    document.getElementById("instructor-template-status").textContent = `신청서 양식: ${settings.fileName}`;
    const email = document.getElementById("instructor-submit-email");
    email.textContent = settings.email;
    email.href = `mailto:${settings.email}`;
  } catch (error) {
    console.warn(error.message);
  }
}

async function saveInstructorTemplate(event) {
  event.preventDefault();
  const form = event.target;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true;
  const status = form.querySelector('[role="status"]');
  status.textContent = "저장 중입니다…";
  try {
    const data = { email: form.elements.email.value };
    const file = form.elements.template.files[0];
    if (file) {
      if (file.size > 3 * 1024 * 1024 || !/\.(pdf|doc|docx|hwp|hwpx)$/i.test(file.name)) throw new Error("PDF, Word, 한글 파일(3MB 이하)을 선택해 주세요.");
      const dataUrl = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error("파일을 읽지 못했습니다."));
        reader.readAsDataURL(file);
      });
      data.fileName = file.name;
      data.fileBase64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
    }
    await api("/api/admin/instructor-template", { method: "PUT", body: JSON.stringify(data) });
    status.textContent = "저장되었습니다. 강사 신청 페이지에 반영됩니다.";
    form.elements.template.value = "";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function adminInstructorPanel() {
  const viewed = applyCache.find((item) => item.id === viewApplyId && isInstructorApply(item));
  if (viewed) return applyDetailHtml(viewed);
  return `<div class="profile-card">
    <h2>강사 신청서 및 제출 이메일</h2>
    <p class="sub">기본 양식은 강사 카드.hwp입니다. 파일을 선택하면 기존 양식을 교체합니다.</p>
    <a href="instructor" target="_blank" rel="noopener">현재 신청서 및 제출 안내 확인</a>
    <form class="form" onsubmit="saveInstructorTemplate(event)">
      <label>제출 이메일<input required type="email" name="email" value="oncodelab1@gmail.com" /></label>
      <label>신청서 파일 (3MB 이하)<input type="file" name="template" accept=".pdf,.doc,.docx,.hwp,.hwpx" /></label>
      <button class="btn btn-orange" type="submit">양식 및 이메일 저장</button>
      <p role="status" aria-live="polite"></p>
    </form>
  </div><div class="profile-card">
    <h2>강사 신청자 목록</h2>
    <p class="sub">홈페이지에서 기본정보를 접수한 지원자입니다. 작성한 신청서는 제출 이메일에서 별도로 확인해 주세요.</p>
    <div style="margin-top:12px">${instructorResultsListHtml()}</div>
  </div>`;
}

function renderApplyResults() {
  const results = document.getElementById("apply-results");
  if (!results) return;
  results.innerHTML = applyResultsListHtml();
}

function applyEditFormHtml(editing) {
  return `<div class="profile-card">
    <h2>${isInquiryApply(editing) ? "교육신청/문의 수정" : "Class 신청 수정"}</h2>
    <form class="admin-form" id="apply-form">
      <input type="hidden" name="classId" value="${escapeHtml(editing?.classId || "")}" />
      ${applyFieldCache.map((field) => applyFieldInputHtml(field, editing?.values?.[field.id] || "")).join("")}
      <div class="admin-form-row">
        <select name="type">${classOptions(editing?.type)}</select>
        <select name="status">${statusSelectOptions(editing?.status || "pending")}</select>
      </div>
      <textarea name="note" rows="3" placeholder="상담 메모 (관리자만 보는 내부 메모)">${escapeHtml(editing?.note || "")}</textarea>
      <div class="admin-form-actions">
        <button class="btn btn-green" type="submit">수정 저장</button>
        <button class="btn btn-line" type="button" data-cancel-apply>취소</button>
      </div>
    </form>
  </div>`;
}

function adminApplyPanel(editing) {
  if (applyFilter.classTitle !== "all" && !classCache.some((item) => item.title === applyFilter.classTitle)) {
    applyFilter.classTitle = "all";
  }
  if (!editing) {
    const viewed = applyCache.find((item) => item.id === viewApplyId && !isInquiryApply(item));
    if (viewed) return applyDetailHtml(viewed);
  }
  return `
    ${editing ? applyEditFormHtml(editing) : ""}
    <div class="profile-card" style="margin-top:20px">
      <h2>Class 신청 내역</h2>
      <p class="admin-filter-label">강좌별 신청자</p>
      <div class="tabs class-filter-tabs">
        <button type="button" class="tab ${applyFilter.classTitle === "all" ? "active" : ""}" data-apply-class="all">전체</button>
        ${classCache.map((item) => {
          const count = applyCache.filter((apply) => !isInquiryApply(apply) && apply.type === item.title).length;
          return `<button type="button" class="tab ${applyFilter.classTitle === item.title ? "active" : ""}" data-apply-class="${escapeHtml(item.title)}">${escapeHtml(item.title)} <span class="tab-count">${count}</span></button>`;
        }).join("")}
      </div>
      <input type="text" id="apply-search" placeholder="이름·연락처·메모 검색" value="${escapeHtml(applyFilter.search)}" style="width:100%;margin-top:12px" />
      <p class="admin-filter-label">처리 상태</p>
      <div class="tabs status-filter-tabs">
        ${APPLY_STATUS_TABS.map((tab) => `<button type="button" class="tab ${applyFilter.status === tab.id ? "active" : ""}" data-apply-filter="${tab.id}">${tab.label}</button>`).join("")}
      </div>
      <div id="apply-results">${applyResultsListHtml()}</div>
    </div>`;
}

function adminFieldsPanel(editing) {
  const viewedInquiry = applyCache.find((item) => item.id === viewApplyId && isInquiryApply(item));
  if (viewedInquiry) return applyDetailHtml(viewedInquiry);
  const editingInquiry = applyCache.find((item) => item.id === editApplyId && isInquiryApply(item));
  return `
    ${editingInquiry ? applyEditFormHtml(editingInquiry) : ""}
    <div class="profile-card">
      <h2>교육신청/문의 목록</h2>
      <p class="sub">상단 "교육신청 / 문의" 버튼으로 접수된 상담·문의 내역입니다.</p>
      <div style="margin-top:12px">${inquiryResultsListHtml()}</div>
    </div>`;
}

function adminNoticePanel(editing) {
  return `
    <div class="profile-card">
      <h2>${editing ? "공지 수정" : "공지 추가"}</h2>
      <form class="admin-form" id="notice-form">
        <input required name="tag" maxlength="8" placeholder="분류 (예: 공지, 안내)" value="${escapeHtml(editing?.tag || "공지")}" />
        <input required name="title" placeholder="제목" value="${escapeHtml(editing?.title || "")}" />
        <textarea required name="body" rows="6" placeholder="내용">${escapeHtml(editing?.body || "")}</textarea>
        <div class="admin-form-actions">
          <button class="btn btn-green" type="submit">${editing ? "수정 저장" : "공지 추가"}</button>
          ${editing ? `<button class="btn btn-line" type="button" data-cancel-notice>취소</button>` : ""}
        </div>
      </form>
    </div>
    <div class="profile-card" style="margin-top:20px"><h2>공지 목록</h2>
      ${noticeCache.map((item) => adminItem(item, `${escapeHtml(item.tag || "")} · ${formatAdminDate(item.createdAt)}`, `<div class="admin-item-actions"><button class="btn btn-line" type="button" data-edit-notice="${escapeHtml(item.id)}">수정</button><button class="btn btn-orange" type="button" data-delete-notice="${escapeHtml(item.id)}">삭제</button></div>`)).join("") || `<p class="sub">등록된 공지가 없습니다.</p>`}
    </div>`;
}

function adminPostPanel(editing) {
  return `
    <div class="profile-card">
      <h2>${editing ? "커뮤니티 글 수정" : "커뮤니티 글 추가"}</h2>
      <form class="admin-form" id="post-form">
        <select name="tag">${["정보", "후기", "FAQ", "질문", "공지"].map((tag) => `<option ${tag === (editing?.tag || "정보") ? "selected" : ""}>${tag}</option>`).join("")}</select>
        <input required name="title" placeholder="제목" value="${escapeHtml(editing?.title || "")}" />
        <textarea required name="body" rows="6" placeholder="내용">${escapeHtml(editing?.body || "")}</textarea>
        <div class="admin-form-actions">
          <button class="btn btn-green" type="submit">${editing ? "수정 저장" : "글 추가"}</button>
          ${editing ? `<button class="btn btn-line" type="button" data-cancel-post>취소</button>` : ""}
        </div>
      </form>
    </div>
    <div class="profile-card" style="margin-top:20px"><h2>커뮤니티 글 목록</h2>
      ${postCache.map((item) => adminItem(item, `${escapeHtml(item.tag || "")} · ${formatAdminDate(item.createdAt)}`, `<div class="admin-item-actions"><button class="btn btn-line" type="button" data-edit-post="${escapeHtml(item.id)}">수정</button><button class="btn btn-orange" type="button" data-delete-post="${escapeHtml(item.id)}">삭제</button></div>`)).join("") || `<p class="sub">등록된 글이 없습니다.</p>`}
    </div>`;
}

function sortedAdminMembers(members, search, order) {
  const normalize = (value) => String(value || "").normalize("NFC").replace(/\s/g, "").toLocaleLowerCase("ko");
  const query = normalize(search);
  return members.filter((item) => normalize(item.name).includes(query)).sort((a, b) => {
    const byName = String(a.name || "").localeCompare(String(b.name || ""), "ko", { numeric: true });
    if (order === "name") return byName;
    const aTime = Date.parse(a.createdAt), bTime = Date.parse(b.createdAt);
    if (!Number.isFinite(aTime)) return Number.isFinite(bTime) ? 1 : byName;
    if (!Number.isFinite(bTime)) return -1;
    return (order === "oldest" ? aTime - bTime : bTime - aTime) || byName;
  });
}

function adminUsersPanel() {
  const members = sortedAdminMembers(userCache, adminUsersSearch, adminUsersSort);
  const pageCount = Math.max(1, Math.ceil(members.length / 10));
  adminUsersPage = Math.max(1, Math.min(adminUsersPage, pageCount));
  const rows = members.length
    ? members
        .slice((adminUsersPage - 1) * 10, adminUsersPage * 10)
        .map((item) => {
          const admin = isAdmin(item);
          return `<tr>
            <td>${escapeHtml(item.name)}</td>
            <td>${formatAdminDate(item.createdAt)}</td>
            <td>${escapeHtml(item.phone || "-")}</td>
            <td>${escapeHtml(item.email)}</td>
            <td><span class="role-badge ${admin ? "admin" : ""}">${admin ? "관리자" : "일반 회원"}</span></td>
            <td style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="btn ${admin ? "btn-line" : "btn-green"}" type="button" data-role-email="${escapeHtml(item.email)}" data-role-value="${admin ? "user" : "admin"}">${admin ? "일반 회원으로 변경" : "관리자 부여"}</button>
              <button class="btn btn-orange" type="button" data-delete-user="${escapeHtml(item.email)}" data-user-name="${escapeHtml(item.name)}" style="margin-left:auto">삭제</button>
            </td>
          </tr>`;
        })
        .join("")
    : `<tr><td class="empty-row" colspan="6">${adminUsersSearch ? "검색된 회원이 없습니다." : "가입한 회원이 없습니다."}</td></tr>`;
  return `<section class="dash-card">
    <div class="dash-card-head"><h2>회원 관리 <span class="sub">(${userCache.length}명)</span></h2></div>
    <form class="member-list-controls" data-member-search-form role="search" aria-label="회원 이름 검색">
      <label>회원 이름 <input type="search" name="memberName" value="${escapeHtml(adminUsersSearch)}" placeholder="이름을 입력하세요" /></label>
      <button class="btn btn-line" type="submit">검색</button>
      ${adminUsersSearch ? '<button class="btn btn-line" type="button" data-member-reset>전체 보기</button>' : ""}
      <label>정렬 <select data-member-sort>
        ${[["newest", "최신순 (가입일)"], ["oldest", "과거순 (가입일)"], ["name", "오름차순 (이름 가나다순)"]].map(([value, label]) => `<option value="${value}" ${adminUsersSort === value ? "selected" : ""}>${label}</option>`).join("")}
      </select></label>
    </form>
    ${adminUsersSearch ? `<p class="sub" role="status">검색 결과 ${members.length}명</p>` : ""}
    <div class="dash-table-wrap">
      <table class="dash-table dash-table-static">
        <thead>
          <tr>
            <th>이름</th>
            <th>가입일자</th>
            <th>전화번호</th>
            <th>메일주소</th>
            <th>회원상태</th>
            <th>관리</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <nav class="class-pagination" aria-label="회원 목록 페이지">
      <button type="button" data-admin-users-page="${adminUsersPage - 1}" ${adminUsersPage === 1 ? "disabled" : ""}>이전</button>
      ${Array.from({ length: pageCount }, (_, index) => `<button type="button" data-admin-users-page="${index + 1}" ${adminUsersPage === index + 1 ? 'aria-current="page"' : ""}>${index + 1}</button>`).join("")}
      <button type="button" data-admin-users-page="${adminUsersPage + 1}" ${adminUsersPage === pageCount ? "disabled" : ""}>다음</button>
    </nav>
  </section>`;
}

async function saveItem(kind, id, body) {
  try {
    const path = id ? `/api/admin/${kind}/${encodeURIComponent(id)}` : `/api/admin/${kind}`;
    await api(path, { method: id ? "PUT" : "POST", body: JSON.stringify(body) });
    await refreshAccountViews();
  } catch (error) {
    window.alert(error.message);
  }
}

async function saveAdminClass(event) {
  event.preventDefault();
  const form = event.target;
  const modes = [...form.querySelectorAll('input[name="classMode"]:checked')].map((input) => input.value);
  const stages = [...form.querySelectorAll('input[name="classStage"]:checked')].map((input) => input.value);
  if (!stages.length || (classStatusNeedsMode(stages) && !modes.length)) {
    window.alert(
      !stages.length
        ? "모집 상태를 하나 이상 선택해 주세요."
        : "진행 방식과 모집 상태를 각각 하나 이상 선택해 주세요."
    );
    return;
  }
  const id = editClassId;
  editClassId = null;
  adminTab = "class";
  adminNav = "class";
  let fileUrl = form.dataset.fileUrl || "";
  let fileName = form.dataset.fileName || "";
  if (form.removeFile?.checked) {
    fileUrl = "";
    fileName = "";
  }
  const fileInput = form.querySelector('input[name="file"]');
  if (fileInput?.files?.[0]) {
    try {
      const uploaded = await uploadFile(fileInput.files[0], "/api/admin/classes/upload");
      fileUrl = uploaded.fileUrl;
      fileName = uploaded.fileName;
    } catch (error) {
      window.alert(error.message);
      return;
    }
  }
  let posterUrl = form.dataset.posterUrl || "";
  const removingPoster = Boolean(form.removePoster?.checked);
  if (removingPoster) posterUrl = "";
  const posterInput = form.querySelector('input[name="poster"]');
  if (posterInput?.files?.[0]) {
    try {
      posterUrl = await posterFileToDataUrl(posterInput.files[0]);
    } catch (error) {
      window.alert(error.message);
      return;
    }
  }
  const classBody = {
    id,
    label: form.label.value.trim() || "CLASS",
    tone: form.tone.value,
    status: [...modes, ...stages].join(" · "),
    title: form.title.value.trim(),
    summary: form.summary.value.trim(),
    posterUrl,
    linkUrl: form.linkUrl.value.trim(),
    fileUrl,
    fileName,
    password: form.password.value.trim(),
  };
  if (removingPoster) classBody.removePoster = true;
  else if (!posterUrl || /\/api\/classes\/[^/]+\/poster(?:\?|$)/.test(posterUrl)) delete classBody.posterUrl;
  await saveItem("classes", id, classBody);
}

async function moveClass(id, direction) {
  const index = classCache.findIndex((item) => item.id === id);
  const targetIndex = index + direction;
  if (index < 0 || targetIndex < 0 || targetIndex >= classCache.length) return;
  const reordered = [...classCache];
  [reordered[index], reordered[targetIndex]] = [reordered[targetIndex], reordered[index]];
  try {
    await api("/api/admin/classes/order", {
      method: "PUT",
      body: JSON.stringify({ ids: reordered.map((item) => item.id) }),
    });
    await refreshAccountViews();
  } catch (error) {
    window.alert(error.message);
  }
}

async function saveAdminApply(event) {
  event.preventDefault();
  const form = event.target;
  const id = editApplyId;
  editApplyId = null;
  adminTab = "apply";
  adminNav = "apply";
  await saveItem("applications", id, { ...Object.fromEntries(new FormData(form)), id });
}

async function quickUpdateApplyStatus(id, status) {
  const item = applyCache.find((entry) => entry.id === id);
  if (!item) return;
  await saveItem("applications", id, { ...item.values, classId: item.classId || "", type: item.type, note: item.note || "", status });
}

async function saveAdminField(event) {
  event.preventDefault();
  const form = event.target;
  const id = editFieldId;
  editFieldId = null;
  adminTab = "fields";
  adminNav = "fields";
  const existing = applyFieldCache.find((field) => field.id === id);
  await saveItem("apply-fields", id, {
    id,
    label: form.label.value.trim(),
    type: form.type.value,
    required: form.required.checked,
    options: form.options.value
      .split(",")
      .map((opt) => opt.trim())
      .filter(Boolean),
    order: existing ? existing.order : applyFieldCache.length,
  });
}

async function moveApplyField(id, dir) {
  const sorted = [...applyFieldCache].sort((a, b) => a.order - b.order);
  const idx = sorted.findIndex((field) => field.id === id);
  const swapIdx = idx + dir;
  if (idx < 0 || swapIdx < 0 || swapIdx >= sorted.length) return;
  const current = sorted[idx];
  const target = sorted[swapIdx];
  try {
    await api(`/api/admin/apply-fields/${encodeURIComponent(current.id)}`, {
      method: "PUT",
      body: JSON.stringify({ ...current, order: target.order }),
    });
    await api(`/api/admin/apply-fields/${encodeURIComponent(target.id)}`, {
      method: "PUT",
      body: JSON.stringify({ ...target, order: current.order }),
    });
    await refreshAccountViews();
  } catch (error) {
    window.alert(error.message);
  }
}

async function uploadFile(file, endpoint) {
  const formData = new FormData();
  formData.append("file", file);
  const headers = {};
  if (token()) headers.Authorization = `Bearer ${token()}`;
  let res;
  try {
    res = await fetch(API + endpoint, { method: "POST", headers, body: formData });
  } catch {
    throw new Error("서버에 연결할 수 없습니다.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "파일 업로드에 실패했습니다.");
  return data;
}

function posterFileToDataUrl(file) {
  if (!file.type.startsWith("image/")) return Promise.reject(new Error("포스터는 이미지 파일만 등록할 수 있습니다."));
  if (file.size > 3 * 1024 * 1024) return Promise.reject(new Error("포스터 이미지는 3MB 이하로 등록해 주세요."));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("포스터 이미지를 읽지 못했습니다."));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("포스터 이미지를 읽지 못했습니다."));
      image.onload = () => {
        const max = 960;
        const scale = Math.min(1, max / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.78));
      };
      image.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

async function saveAdminTest(event) {
  event.preventDefault();
  const form = event.target;
  const id = editTestId;
  editTestId = null;
  adminTab = "test";
  adminNav = "test";
  let fileUrl = form.dataset.fileUrl || "";
  let fileName = form.dataset.fileName || "";
  if (form.removeFile?.checked) {
    fileUrl = "";
    fileName = "";
  }
  const fileInput = form.querySelector('input[name="file"]');
  if (fileInput?.files?.[0]) {
    try {
      const uploaded = await uploadFile(fileInput.files[0], "/api/admin/tests/upload");
      fileUrl = uploaded.fileUrl;
      fileName = uploaded.fileName;
    } catch (error) {
      window.alert(error.message);
      return;
    }
  }
  await saveItem("tests", id, {
    id,
    title: form.title.value.trim(),
    summary: form.summary.value.trim(),
    password: form.password.value.trim(),
    body: form.body.value.trim(),
    linkUrl: form.linkUrl.value.trim(),
    fileUrl,
    fileName,
    pinned: form.pinned.checked,
  });
}

async function toggleTestPin(id, pinned) {
  try {
    await api(`/api/admin/tests/${encodeURIComponent(id)}/pin`, {
      method: "PATCH",
      body: JSON.stringify({ pinned }),
    });
    await loadSiteData();
    initAdmin();
  } catch (error) {
    window.alert(error.message);
  }
}

async function saveAdminNotice(event) {
  event.preventDefault();
  const form = event.target;
  const id = editNoticeId;
  editNoticeId = null;
  adminTab = "notice";
  adminNav = "notice";
  await saveItem("notices", id, {
    id,
    tag: form.tag.value.trim() || "공지",
    title: form.title.value.trim(),
    body: form.body.value.trim(),
  });
}

async function saveAdminPost(event) {
  event.preventDefault();
  const form = event.target;
  const id = editPostId;
  editPostId = null;
  adminTab = "community";
  adminNav = "community";
  await saveItem("posts", id, {
    id,
    tag: form.tag.value.trim() || "후기",
    title: form.title.value.trim(),
    body: form.body.value.trim(),
  });
}

async function deleteAdminItem(kind, id, list) {
  const item = list.find((entry) => entry.id === id);
  if (!item) return;
  const label = item.title || item.name || item.label || (kind === "applications" ? applyDisplayName(item) : item.id);
  if (!window.confirm(`"${label}"을(를) 삭제할까요?`)) return;
  try {
    await api(`/api/admin/${kind}/${encodeURIComponent(id)}`, { method: "DELETE" });
    if (kind === "classes" && editClassId === id) editClassId = null;
    if (kind === "tests" && editTestId === id) editTestId = null;
    if (kind === "applications" && editApplyId === id) editApplyId = null;
    if (kind === "applications" && viewApplyId === id) viewApplyId = null;
    if (kind === "notices" && editNoticeId === id) editNoticeId = null;
    if (kind === "posts" && editPostId === id) editPostId = null;
    if (kind === "apply-fields" && editFieldId === id) editFieldId = null;
    await refreshAccountViews();
  } catch (error) {
    window.alert(error.message);
  }
}

async function setUserRole(email, role) {
  try {
    const result = await api(`/api/admin/users/${encodeURIComponent(email)}/role`, {
      method: "PATCH",
      body: JSON.stringify({ role }),
    });
    const me = getSession();
    if (me?.email === email) localStorage.setItem("oncodelab-session", JSON.stringify({ ...me, role: result.user.role }));
    await refreshAccountViews();
  } catch (error) {
    window.alert(error.message);
  }
}

async function deleteUser(email, name) {
  if (!window.confirm(`"${name || email}" 회원을 삭제할까요? 계정과 로그인 세션이 즉시 사라지며 되돌릴 수 없습니다.`)) return;
  try {
    await api(`/api/admin/users/${encodeURIComponent(email)}`, { method: "DELETE" });
    await refreshAccountViews();
  } catch (error) {
    window.alert(error.message);
  }
}

function initTests() {
  const box = document.getElementById("test-list");
  if (!box) return;
  if (!testCache.length) {
    box.innerHTML = `<p class="sub">현재 열려 있는 TEST가 없습니다. API 서버가 실행 중인지 확인해 주세요.</p>`;
    return;
  }
  const opened = unlockedIds();
  const bodies = unlockedBodies();
  const admin = isAdmin();
  box.innerHTML = testCache
    .map((item) => {
      const open = admin || !item.passwordProtected || opened.includes(item.id);
      const content = admin || !item.passwordProtected ? item : bodies[item.id] || {};
      const hasContent = content.body || content.linkUrl || content.fileUrl;
      return `<article class="test-card ${open ? "is-open" : "is-locked"}">
        <div class="test-head"><span class="lock-badge">${open ? "열림" : "잠금"}</span><h3>${escapeHtml(item.title)}</h3><p>${escapeHtml(item.summary)}</p></div>
        ${
          open
            ? `<div class="test-body">
                ${content.body ? `<p>${escapeHtml(content.body)}</p>` : ""}
                ${content.linkUrl ? `<p><a class="btn btn-orange" href="${escapeHtml(content.linkUrl)}" target="_blank" rel="noopener" ${admin || !item.passwordProtected ? "" : `data-start-test="${escapeHtml(item.id)}"`}>TEST 시작하기</a></p>` : ""}
                ${content.fileUrl ? `<p><a class="btn btn-line" href="${escapeHtml(API + content.fileUrl)}" target="_blank" rel="noopener" ${admin || !item.passwordProtected ? "" : `data-start-test="${escapeHtml(item.id)}"`}>${escapeHtml(content.fileName || "첨부 파일")} 다운로드</a></p>` : ""}
                ${hasContent ? "" : `<p class="sub">등록된 내용이 없습니다.</p>`}
              </div>${admin ? `<p class="test-note">관리자 계정으로 열려 있습니다.</p>` : ""}`
            : `<form class="unlock-form" data-unlock="${escapeHtml(item.id)}"><input type="password" name="code" placeholder="수업에서 받은 비밀번호" autocomplete="off" /><button class="btn btn-green" type="submit">잠금 해제</button><p class="unlock-error" hidden>비밀번호가 올바르지 않습니다.</p></form>`
        }
      </article>`;
    })
    .join("");

  box.querySelectorAll(".unlock-form").forEach((form) => {
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      try {
        const result = await api(`/api/tests/${encodeURIComponent(form.dataset.unlock)}/unlock`, {
          method: "POST",
          body: JSON.stringify({ password: form.code.value.trim() }),
        });
        if (!unlockedTestIds.includes(form.dataset.unlock)) unlockedTestIds.push(form.dataset.unlock);
        unlockedTestBodies[form.dataset.unlock] = result;
        initTests();
      } catch {
        form.querySelector(".unlock-error").hidden = false;
      }
    });
  });
  box.querySelectorAll("[data-start-test]").forEach((link) => {
    link.addEventListener("click", () => {
      const id = link.dataset.startTest;
      setTimeout(() => lockTest(id), 150);
    });
  });
}

function isTypingInside(container) {
  const active = document.activeElement;
  return active && container.contains(active) && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.tagName === "SELECT");
}

function setupLivePolling() {
  const adminBox = document.getElementById("admin");
  if (adminBox) {
    let refreshing = false;
    setInterval(async () => {
      if (refreshing || document.hidden || !isAdmin() || isTypingInside(adminBox) || adminTab !== "overview") return;
      refreshing = true;
      try {
        const [users, applications] = await Promise.all([
          api("/api/admin/users"),
          api("/api/admin/applications"),
        ]);
        if (!isAdmin() || adminTab !== "overview" || isTypingInside(adminBox)) return;
        if (!Array.isArray(users) || !Array.isArray(applications)) throw new Error("관리자 인증을 확인할 수 없습니다. 다시 로그인해 주세요.");
        userCache = users;
        applyCache = applications;
        adminListsState = "ready";
        initAdmin();
      } catch (error) { console.warn(error.message); }
      finally { refreshing = false; }
    }, 30000);
  }
  const watchers = [
    { containerId: "class-list", path: "/api/classes", setCache: (v) => (classCache = v), render: () => { renderClassPage(); fillInquiryOptions(); } },
    { containerId: "test-list", path: "/api/tests", setCache: (v) => (testCache = v), render: initTests },
    { containerId: "notice-list", path: "/api/notices", setCache: (v) => (noticeCache = v), render: initNotices },
    { containerId: "community", path: "/api/posts", setCache: (v) => (postCache = v), render: initCommunity },
  ].filter((watcher) => document.getElementById(watcher.containerId));
  if (!watchers.length) return;

  setInterval(async () => {
    if (document.hidden) return;
    for (const watcher of watchers) {
      const container = document.getElementById(watcher.containerId);
      if (!container || isTypingInside(container)) continue;
      let fresh;
      try {
        fresh = await api(watcher.path);
      } catch {
        continue;
      }
      const freshText = JSON.stringify(fresh);
      if (freshText === watcher.lastText) continue;
      watcher.lastText = freshText;
      watcher.setCache(fresh);
      watcher.render();
    }
  }, 30000);
}

const homePageEl = typeof document !== "undefined" ? document.getElementById("home-class-preview") : null;
const classListEl = typeof document !== "undefined" ? document.getElementById("class-list") : null;
const classDetailEl = typeof document !== "undefined" ? document.getElementById("class-detail") : null;
if (document.getElementById("hero-carousel-track")) initHeroCarousel();
if (homePageEl && hydrateHomeCache()) paintHomeAboveFold();
if ((classListEl || classDetailEl) && hydrateHomeCache()) {
  renderClassPage();
  renderClassDetailPage();
} else if (classListEl || classDetailEl) {
  renderClassPage();
  renderClassDetailPage();
}
const publicDataBoot = isPublicClassPage()
  ? loadSiteData().then(() => {
      if (homePageEl) paintHomeAboveFold();
      renderClassPage();
      renderClassDetailPage();
    })
  : null;

function kstDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const value = (type) => parts.find((part) => part.type === type)?.value || "";
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function visitVisitorId() {
  const key = "oncodelab-visitor";
  try {
    const saved = localStorage.getItem(key);
    if (/^[a-zA-Z0-9_-]{16,64}$/.test(saved || "")) return saved;
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const id = [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(key, id);
    return id;
  } catch {
    return "";
  }
}

function renderVisitCount(data) {
  const footer = document.querySelector("footer.footer");
  if (!footer) return;
  const today = Number(data?.today || 0);
  const total = Number(data?.total || 0);
  let bar = document.getElementById("visit-count");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "visit-count";
    bar.className = "visit-count";
    bar.setAttribute("role", "status");
    footer.appendChild(bar);
  }
  bar.setAttribute("aria-label", `오늘 방문자 ${today.toLocaleString("ko-KR")}명, 누적 방문자 ${total.toLocaleString("ko-KR")}명`);
  bar.replaceChildren();
  const figure = (label, value) => {
    const span = document.createElement("span");
    span.append(document.createTextNode(`${label} `));
    const num = document.createElement("span");
    num.className = "visit-count-num";
    num.textContent = Number(value || 0).toLocaleString("ko-KR");
    span.append(num);
    return span;
  };
  const sep = document.createElement("span");
  sep.className = "visit-count-sep";
  sep.setAttribute("aria-hidden", "true");
  sep.textContent = "·";
  bar.append(figure("오늘 방문자", today), sep, figure("누적 방문자", total));
}

async function trackVisit() {
  if (!document.querySelector("footer.footer")) return;
  const admin = /(?:^|\/)admin(?:\.html)?$/.test(location.pathname);
  const visitorId = admin ? "" : visitVisitorId();
  let countedDate = "";
  try { countedDate = localStorage.getItem("oncodelab-visit-date") || ""; } catch { /* private mode */ }
  const shouldCount = Boolean(visitorId) && countedDate !== kstDateKey();
  try {
    const data = await api("/api/visits", shouldCount
      ? { method: "POST", body: JSON.stringify({ visitorId }) }
      : {});
    if (shouldCount && data?.date) {
      try { localStorage.setItem("oncodelab-visit-date", data.date); } catch { /* ignore */ }
    }
    renderVisitCount(data);
  } catch (error) {
    console.warn(error.message);
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  trackVisit();
  try {
    preventPublicPageCopy();
    setupUnifiedHeader();
    setupHeaderSearch();
    const initialBoardTab = new URLSearchParams(location.search).get("tab");
    if (["info", "review", "question"].includes(initialBoardTab)) communityTab = initialBoardTab;
    updateBoardNavigation();
    renderCourses();
    setupAuth();
    setupCounselButton();
    loadInstructorTemplate();
    // 관리자 화면은 다른 API 응답을 기다리느라 빈 페이지로 남지 않게 먼저 표시한다.
    initAdmin();
    for (const id of ["home-class-preview", "home-test-preview", "home-notice-preview", "home-reviews"]) {
      const box = document.getElementById(id);
      if (box && !box.querySelector("a, .card, .home-preview-card, .home-board-row, .page-loading-status")) {
        box.innerHTML = pageLoadingStatus("불러오는 중입니다…");
      }
    }
    const later = typeof requestIdleCallback === "function" ? requestIdleCallback : (fn) => setTimeout(fn, 400);
    later(() => {
      loadBlogReviews().then(() => {
        initCommunity();
        renderHomeReviews();
      });
    });
    initHeroCarousel();
    if (publicDataBoot) await publicDataBoot;
    else await loadSiteData();
    renderClassPage();
    if (!homePageEl) renderHomePreviews();
    renderClassDetailPage();
    fillInquiryOptions();
    renderApplyFields();
    initClassSelection();
    initMypage();
    initAdmin();
    initTests();
    initNotices();
    initCommunity();
    setupLivePolling();
  } catch (error) {
    console.warn(error.message);
  } finally {
    scheduleHomePopup();
  }
});
