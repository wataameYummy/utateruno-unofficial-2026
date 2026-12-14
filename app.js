(() => {
  const CFG = window.SITE_CONFIG;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const val = (row, key) => String(row[key] ?? "").trim();
  const yes = (v) => v !== "" && !/^(無|なし|無し|-|ー|false|no|×|不可|0)$/i.test(v);
  const safeUrl = (u) => (/^https?:\/\//i.test(u) ? u : "");

  // ===== 言語（文言は i18n.js。サークルの頒布物名などのデータは翻訳しない） =====
  const I18N = window.I18N || { ja: {} };
  const LANGS = ["ja", "en", "zh", "ko"];
  const HTML_LANG = { ja: "ja", en: "en", zh: "zh-CN", ko: "ko" };
  function detectLang() {
    try { const s = localStorage.getItem("lang"); if (LANGS.includes(s)) return s; } catch {}
    const n = String((navigator.languages && navigator.languages[0]) || navigator.language || "ja").toLowerCase();
    return n.startsWith("ja") ? "ja" : n.startsWith("zh") ? "zh" : n.startsWith("ko") ? "ko" : "en";
  }
  let lang = detectLang();
  const t = (k, v = {}) => String(I18N[lang]?.[k] ?? I18N.ja[k] ?? k).replace(/\{(\w+)\}/g, (_, x) => v[x] ?? "");
  // 機械翻訳の辞書（スプレッドシートの「翻訳」シート：原文 → EN/ZH/KO）。概要の文章と種別に使う
  let mt = new Map();
  const normKey = (s) => String(s || "").replace(/\r\n?/g, "\n").trim();
  const trOf = (s) => (lang === "ja" ? "" : (mt.get(normKey(s)) || {})[lang] || "");
  const tr = (s) => trOf(s) || s;
  const siteTitle = () => (lang === "ja" ? CFG.title : I18N[lang]?.["site.title"] || CFG.title);

  // "A1" "Ａ－０１" "a-01" → "A-01"、"A-07,08" → ["A-07","A-08"]
  function expandSpaces(raw) {
    const s = String(raw || "").normalize("NFKC").toUpperCase().replace(/[‐－ー−]/g, "-");
    let prefix = "";
    return s.split(/[,、・\/&＆]/).map((p) => p.trim()).filter(Boolean).map((p) => {
      const m = p.match(/^([A-Z぀-ヿ一-鿿]*)\s*-?\s*(\d+)([AB]?)$/);
      if (!m) return p;
      if (m[1]) prefix = m[1];
      return `${prefix}-${m[2].padStart(2, "0")}${m[3]}`;
    });
  }

  // 音源：改行・読点・カンマ・スラッシュ区切りでなく「改行」「、」「,」で分ける（名前に・や/を含む音源があるため）
  function splitVoices(v) {
    return String(v || "").split(/\r?\n|[、，,]/).map((x) => x.replace(/^[\s・･●○\-－]+/, "").trim()).filter(Boolean);
  }

  // 1つのセルに複数入れられる欄（合同サークル用）：改行区切り
  const lines = (v) => String(v || "").split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  // 「表示名 URL」「表示名：URL」→ {label, url}
  // URL の区切り：空白・全角スペース・読点・カッコなど。URL どうしがくっついていても分ける
  const URL_RE = /https?:\/\/[^\s、，,　「」『』（）()<>"'｜|]+?(?=https?:\/\/|[\s、，,　「」『』（）()<>"'｜|]|$)/g;
  function parseLinks(v) {
    return lines(String(v || "").replace(/\u2028|\u2029/g, "\n")).flatMap((line) => {
      const urls = line.match(URL_RE);
      if (!urls) return [];
      const label = urls.length === 1 ? line.replace(URL_RE, "").replace(/^[\s・･●○\-－]+/, "").replace(/[:：\s]+$/, "").trim() : "";
      return urls.map((url) => ({ label, url: url.replace(/[.。）)]+$/, "") }));
    }).filter((l, k, a) => a.findIndex((x) => x.url === l.url) === k); // 同じURLは1つに
  }
  // 「@id」「id」「URL（?s=21 などが付いていてもOK）」「表示名 @id」→ {label, id, url}
  function parseTwitters(v) {
    return lines(v).flatMap((line) => line.split(/[、,]/)).map((x) => x.trim()).filter(Boolean).map((line) => {
      let id = "", rest = line;
      const u = line.match(/https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/@?([A-Za-z0-9_]{1,15})\S*/i);
      if (u) { id = u[1]; rest = line.replace(u[0], ""); }
      else {
        const m = line.match(/@?([A-Za-z0-9_]{1,15})\s*$/);
        if (m) { id = m[1]; rest = line.slice(0, m.index); }
      }
      if (!id) return null;
      const label = rest.replace(/https?:\/\/\S+/g, "").replace(/[:：\s（()）]+/g, " ").trim();
      return { label, id, url: "https://x.com/" + id };
    }).filter(Boolean);
  }

  function cutUrl(v) {
    if (!v) return "";
    if (/^https?:\/\//.test(v)) return v;
    return CFG.cutBasePath + v;
  }

  async function loadCsv(url, fallback) {
    const tryUrl = async (u) => {
      // スプレッドシートのキャッシュ回避
      const bust = u.includes("?") ? `&_=${Date.now()}` : `?_=${Date.now()}`;
      const res = await fetch(u + bust);
      if (!res.ok) throw new Error(res.status);
      return Papa.parse(await res.text(), { header: true, skipEmptyLines: "greedy", transformHeader: (h) => h.trim() }).data;
    };
    if (url) {
      try { return await tryUrl(url); } catch (e) { console.warn("CSV読込失敗、サンプルを使用", e); }
    }
    return fallback ? tryUrl(fallback) : [];
  }

  // 1サークル=複数行（2行目以降はサークル情報空欄、頒布物だけ）という形式を解釈
  function buildCircles(rows) {
    const circles = [];
    let cur = null;
    for (const r of rows) {
      if (val(r, "スペース") || val(r, "サークル名")) {
        cur = {
          cut: cutUrl(val(r, "サークルカット")),
          spaceRaw: val(r, "スペース"),
          spaces: expandSpaces(val(r, "スペース")),
          name: val(r, "サークル名"),
          owners: lines(val(r, "代表者名")),
          owner: lines(val(r, "代表者名")).join("、"),
          twitters: parseTwitters(val(r, "Twitter")),
          menu: val(r, "お品書き"),
          notice: val(r, "告知"),
          updated: val(r, "更新日時"),
          items: [],
          voices: [],
        };
        circles.push(cur);
      }
      // 音源は頒布物ごと。絞り込み用にサークル全体の一覧（重複なし）も作る
      const rowVoices = splitVoices(val(r, "音源") || val(r, "使用音源"));
      if (cur) for (const v of rowVoices) if (!cur.voices.includes(v)) cur.voices.push(v);
      if (cur && val(r, "頒布物")) {
        cur.items.push({
          name: val(r, "頒布物"), kind: val(r, "種別"), status: val(r, "新/既"),
          price: val(r, "価格"), sample: val(r, "見本等"), note: val(r, "備考"), voices: rowVoices,
        });
        if (val(r, "更新日時") > cur.updated) cur.updated = val(r, "更新日時");
      }
    }
    for (const c of circles) {
      c.hasNew = c.items.some((i) => i.status.includes("新"));
      const norm = (a) => a.join(" ").normalize("NFKC").toLowerCase();
      c.baseText = norm([c.spaceRaw, ...c.spaces, c.name, c.owner, ...c.twitters.map((t) => t.id)]);
      for (const i of c.items) i.text = norm([i.name, i.kind, i.note, ...i.voices]);
      c.text = [c.spaceRaw, ...c.spaces, c.name, c.owner, ...c.twitters.map((t) => t.id), ...c.items.flatMap((i) => [i.name, i.kind, i.note]), ...c.voices].join(" ").normalize("NFKC").toLowerCase();
    }
    return circles;
  }

  let circles = [], layout = [], bySpace = new Map();

  // ===== ピクトグラム（SVGアイコン。文字色に合わせて色が変わる） =====
  const ICON_PATHS = {
    cart: '<path d="M3 4h2.2l2.3 11h10.3l2.2-8H6.6"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="16.5" cy="19" r="1.4"/>',
    check: '<circle cx="12" cy="12" r="8.5"/><path d="M8.3 12.2l2.5 2.5 4.9-5"/>',
    trash: '<path d="M4.5 7h15M9.5 7V4.8h5V7M6.5 7l1 12.5h9l1-12.5M10.2 10.5v6M13.8 10.5v6"/>',
    plus: '<path d="M12 5.5v13M5.5 12h13"/>',
    minus: '<path d="M5.5 12h13"/>',
    star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
    pin: '<path d="M12 21s-7-6.1-7-11.5a7 7 0 0 1 14 0C19 14.9 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.3-4.3"/>',
    memo: '<path d="M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17z"/><path d="M14.5 7.5l3 3"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    menu: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M9 8.5h6M9 12h6M9 15.5h4"/>',
    notice: '<path d="M4 10v4h3l7 4.5v-13L7 10z"/><path d="M17.5 9.5a3.5 3.5 0 0 1 0 5"/>',
    info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.6v.1"/>',
    tag: '<path d="M3.5 12.2V4.5a1 1 0 0 1 1-1h7.7l8.3 8.3a1.4 1.4 0 0 1 0 2l-6.7 6.7a1.4 1.4 0 0 1-2 0z"/><circle cx="8" cy="8" r="1.3"/>',
  };
  const icon = (name, cls = "") => `<svg class="ico${cls ? " " + cls : ""}" viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[name]}</svg>`;

  // ===== お気に入り・メモ（閲覧者のブラウザにだけ保存） =====
  const STORE_KEY = "utateruno-mydata-v1";
  let mine = {};
  try { mine = JSON.parse(localStorage.getItem(STORE_KEY) || "{}") || {}; } catch { mine = {}; }
  const myKey = (c) => c.name || c.spaceRaw; // スペース番号が変わっても残るようサークル名で保存
  const my = (c) => mine[myKey(c)] || {};
  function saveMine(c, patch) {
    const k = myKey(c), v = { ...my(c), ...patch };
    if (!v.fav && !v.memo) delete mine[k]; else mine[k] = v;
    try { localStorage.setItem(STORE_KEY, JSON.stringify(mine)); return true; } catch { return false; }
  }
  // ===== カート（買いたい頒布物リスト。このブラウザにだけ保存） =====
  const CART_KEY = "utateruno-cart-v1";
  let cart = [];
  try { cart = JSON.parse(localStorage.getItem(CART_KEY) || "[]"); if (!Array.isArray(cart)) cart = []; } catch { cart = []; }
  const saveCart = () => { try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch {} updateCartCount(); };
  // 価格欄 → 選択肢 [{label, amount, text}]。「500」「セット 1,200円」「無料」など。数字のない行は説明扱い
  function priceOptions(p) {
    return lines(p).flatMap((x) => {
      const n = x.normalize("NFKC");
      if (/無料|free/i.test(n) && !/\d/.test(n)) return [{ label: n.replace(/無料|free/ig, "").trim(), amount: 0, text: x }];
      const nums = n.match(/\d[\d,]*/g);
      if (!nums) return [];
      const last = nums[nums.length - 1];
      const label = n.slice(0, n.lastIndexOf(last)).replace(/[¥￥\\:：\s]+$/, "").trim();
      return [{ label, amount: Number(last.replace(/,/g, "")), text: x }];
    });
  }
  const yen = (n) => "¥" + Number(n).toLocaleString();
  // カートの1件 → 今のスプレッドシートの情報（見つからなければ保存時の情報）
  function cartInfo(e) {
    const c = circles.find((x) => myKey(x) === e.circle) || null;
    const it = c ? c.items.find((i) => i.name === e.item) : null;
    const opts = it ? priceOptions(it.price) : [];
    const opt = opts[e.opt] || opts[0] || null;
    return { c, it, opts, opt, amount: it ? (opt ? opt.amount : null) : (e.amount ?? null) };
  }
  function addToCart(c, item) {
    const ex = cart.find((e) => e.circle === myKey(c) && e.item === item.name && !e.done);
    if (ex) ex.qty++;
    else {
      const opt = priceOptions(item.price)[0];
      cart.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), circle: myKey(c), name: c.name, space: c.spaceRaw, item: item.name, opt: 0, amount: opt ? opt.amount : null, qty: 1, done: false });
    }
    saveCart();
  }
  function removeFromCart(c, item) {
    cart = cart.filter((e) => !(e.circle === myKey(c) && e.item === item.name));
    saveCart();
  }
  // 画面下に一時的に出すお知らせ（ボタン付き）
  let toastTimer = 0;
  function toast(msg, action) {
    const t = $("#toast");
    t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="toast-go">${icon("cart")}${esc(action)}</button>` : ""}`;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 3500);
  }
  const cartQtyOf = (c, item) => cart.filter((e) => e.circle === myKey(c) && e.item === item.name).reduce((a, e) => a + e.qty, 0);
  function updateCartCount() {
    const n = cart.filter((e) => !e.done).reduce((a, e) => a + e.qty, 0);
    document.querySelectorAll(".cart-count").forEach((el) => { el.textContent = n; el.hidden = !n; });
  }
  function cartBtnHtml(c, item) {
    const q = cartQtyOf(c, item);
    return `<button class="cart-add${q ? " in" : ""}" title="${q ? t("cart.removeTitle") : t("cart.addTitle")}" data-idx="${circles.indexOf(c)}" data-item="${c.items.indexOf(item)}">${icon(q ? "check" : "cart")}${q ? `${t("cart.added")}${q > 1 ? `（${q}）` : ""}` : t("cart.add")}</button>`;
  }

  const favStar = (c) => `<button class="fav-btn${my(c).fav ? " on" : ""}" data-idx="${circles.indexOf(c)}" aria-pressed="${!!my(c).fav}" title="${t("fav")}" aria-label="${t("fav")}">${icon("star")}</button>`;

  // 今の検索・絞り込みの条件
  function filterState() {
    const q = $("#q").value.normalize("NFKC").toLowerCase().trim();
    return { words: q ? q.split(/\s+/) : [], fNew: $("#f-new").checked, fFav: $("#f-fav").checked, kind: $("#f-kind").value, voice: $("#f-voice").value };
  }
  // 頒布物単位の条件（種別・音源・新刊・検索語）に合う頒布物
  function matchItems(c, f = filterState()) {
    const memo = (my(c).memo || "").normalize("NFKC").toLowerCase();
    return c.items.filter((i) =>
      (!f.kind || i.kind === f.kind) &&
      (!f.voice || i.voices.includes(f.voice)) &&
      (!f.fNew || i.status.includes("新")) &&
      f.words.every((w) => i.text.includes(w) || c.baseText.includes(w) || memo.includes(w)) &&
      // 検索語だけのときは、頒布物そのものに当たったものだけ（サークル名で当たったときに全部並ばないように）
      (!f.words.length || f.kind || f.voice || f.fNew || f.words.some((w) => i.text.includes(w))));
  }
  const itemFilterOn = (f) => !!(f.kind || f.voice || f.fNew || f.words.length);
  function filtered() {
    const f = filterState();
    return circles.filter((c) => {
      if (f.fFav && !my(c).fav) return false;
      if (!itemFilterOn(f)) return true;
      if (matchItems(c, f).length) return true;
      const memo = (my(c).memo || "").normalize("NFKC").toLowerCase();
      // 頒布物に当たらなくても、サークル名・メモ・頒布物に結びつかない音源で当たればサークルだけ表示
      if (f.kind || f.fNew) return false;
      return (!f.voice || c.voices.includes(f.voice)) && f.words.every((w) => c.text.includes(w) || memo.includes(w));
    });
  }
  // 一覧の音源：絞り込み中の音源を先頭に、最大 HIT_VOICES 個まで。残りは「ほかN件」
  const HIT_VOICES = 3;
  function voicesShort(vs, cur) {
    if (!vs.length) return "";
    const list = cur && vs.includes(cur) ? [cur, ...vs.filter((v) => v !== cur)] : vs;
    const shown = list.slice(0, HIT_VOICES), rest = list.length - shown.length;
    return `<span class="hit-voices">${shown.map((v) => `<span${v === cur ? ' class="on"' : ""}>#${esc(v)}</span>`).join("")}${rest > 0 ? `<span class="hit-rest">${esc(t("hit.more", { n: rest }))}</span>` : ""}</span>`;
  }
  // 絞り込み中の一覧：サークルごとに、当てはまる頒布物を並べる（カートと同じ見た目）
  function hitGroupHtml(c, f) {
    const idx = circles.indexOf(c), its = matchItems(c, f);
    const row = (i) => `<li><button class="hit-item" data-idx="${idx}" data-item="${c.items.indexOf(i)}">
        <span class="hit-main">
          ${i.kind || i.status ? `<span class="cart-kind">${statusBadge(i.status)}${esc(tr(i.kind))}</span>` : ""}
          <span class="cart-item-name">${esc(i.name)}</span>
          ${voicesShort(i.voices, f.voice)}
        </span>
        ${i.price ? `<span class="hit-price">${priceHtml(i.price)}</span>` : ""}
        ${icon("down", "go")}
      </button></li>`;
    return `<section class="cart-group hit-group" style="${blockVars(blockOf(c))}">
      <div class="hit-head">${favStar(c)}<button class="cart-circle" data-idx="${idx}"><span class="space">${esc(c.spaceRaw)}</span><b>${esc(c.name)}</b>${icon("down", "go")}</button></div>
      ${its.length ? `<ul class="cart-items">${its.map(row).join("")}</ul>` : ""}
    </section>`;
  }

  // サークルカット：config.js の showCuts を true にすると表示（今は非表示）
  const cutHtml = (c) => !CFG.showCuts ? "" : c.cut
    ? `<img class="cut" src="${esc(c.cut)}" alt="${esc(c.name)} サークルカット" loading="lazy">`
    : `<div class="cut">${esc(c.spaceRaw)}</div>`;
  const statusBadge = (s) => !s ? "" : s.includes("新") ? `<span class="badge b-new">${esc(lang === "ja" ? s : t("badge.new"))}</span>` : `<span class="badge b-old">${esc(lang === "ja" ? s : t("badge.old"))}</span>`;
  const groupName = (g) => (g === "その他" ? t("list.other") : g);

  const blockOf = (c) => (c.spaces[0] || "").split("-")[0] || "";
  const spaceKey = (c) => { const [b, n] = (c.spaces[0] || "").split("-"); return [b || "\uffff", parseInt(n) || 999]; };
  function cardHtml(c) {
    return `
      <article class="card" data-idx="${circles.indexOf(c)}">
        ${favStar(c)}
        ${cutHtml(c)}
        <div class="card-body">
          <span class="space">${esc(c.spaceRaw)}</span>
          <h2>${esc(c.name)}</h2>
          <div style="font-size:.85rem">${esc(c.owner)}</div>
        </div>
      </article>`;
  }
  // ブロックのテーマカラー（CSS変数 --gc 淡い色 / --gd 濃い色）
  function blockVars(g) {
    const colors = CFG.blockColors || {}, darks = CFG.blockDarkColors || {};
    return `--gc:${esc(colors[g] || "#ece8f2")};--gd:${esc(darks[g] || "#7a7090")}`;
  }
  function renderList() {
    const list = filtered().slice().sort((x, y) => {
      const [a1, a2] = spaceKey(x), [b1, b2] = spaceKey(y);
      return a1 < b1 ? -1 : a1 > b1 ? 1 : a2 - b2;
    });
    const groups = new Map();
    for (const c of list) {
      const g = blockOf(c) || "その他";
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(c);
    }
    const gvars = blockVars;
    const f = filterState(), hitMode = itemFilterOn(f);
    const nav = groups.size > 1 ? `<nav class="group-nav">${[...groups.keys()].map((g) =>
      `<a href="#" data-group="${esc(g)}" style="${gvars(g)}">${esc(groupName(g))}<small>${groups.get(g).length}</small></a>`).join("")}</nav>` : "";
    $("#view-list").innerHTML = list.length ? nav + [...groups].map(([g, cs]) => `
      <section class="group" id="group-${esc(g)}" style="${gvars(g)}">
        <h2 class="group-title"><span class="g-letter">${esc(groupName(g))}</span>${g === "その他" ? "" : esc(t("list.block"))}<small>${esc(t("list.circles", { n: cs.length }))}</small></h2>
        ${hitMode ? `<div class="hit-list">${cs.map((c) => hitGroupHtml(c, f)).join("")}</div>` : `<div class="group-grid">${cs.map(cardHtml).join("")}</div>`}
      </section>`).join("") : `<p>${esc(t("list.none"))}</p>`;
    const nItems = hitMode ? list.reduce((a, c) => a + matchItems(c, f).length, 0) : 0;
    $("#status").textContent = t("status.count", { a: list.length, b: circles.length }) + (hitMode ? t("status.items", { n: nItems }) : "");
  }

  // ===== 配置図 =====
  const view = { base: null, vb: null, moved: 0, focus: "" };
  const svgEl = () => $("#map-svg-host svg");

  // 配置図のSVGの中身を作る（配置図ページと詳細ページのミニ配置図で共通）
  function mapContent({ hits = null, focus = [] } = {}) {
    const anyFilter = !!hits && hits.size !== circles.length;
    const minX = Math.min(...layout.map((l) => l.x)), minY = Math.min(...layout.map((l) => l.y));
    const maxX = Math.max(...layout.map((l) => l.x + l.w)), maxY = Math.max(...layout.map((l) => l.y + l.h));
    const deco = layout.filter((l) => !l.space).map((l) => {
      if (l.color === "枠") return `<rect class="m-frame" x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}"/>`;
      const cx = l.x + l.w / 2, cy = l.y + l.h / 2, size = l.size || .6;
      const fs = ` style="font-size:${size}px"`;
      const vertical = l.h > l.w * 1.5 && l.label.length > 1;
      const text = !l.label ? "" : vertical
        ? [...l.label].map((ch, i, a) => `<text x="${cx}" y="${cy + (i - (a.length - 1) / 2) * size * 1.15}"${fs}>${esc(ch === "ー" ? "｜" : ch)}</text>`).join("")
        : `<text x="${cx}" y="${cy}"${fs}>${esc(l.label)}</text>`;
      let cls = "m-label", fill = l.color && l.color !== "none" ? l.color : "transparent";
      if (l.color === "点線") { cls += " m-dashed"; fill = "#fff"; }
      else if (/^(#?f{3}(f{3})?|white)$/i.test(l.color)) cls += " m-bldg";
      return `<g class="${cls}"><rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}" rx=".12" style="fill:${esc(fill)}"/>${text}</g>`;
    }).join("");
    const spaces = layout.filter((l) => l.space).map((l) => {
      const c = bySpace.get(l.space);
      const cls = ["m-space", c && "has", c && anyFilter && hits.has(c) && "hit", c && anyFilter && !hits.has(c) && "dim",
        c && focus.some((f) => c.spaces.includes(f)) && "focus", c && my(c).fav && "fav"].filter(Boolean).join(" ");
      const label = l.label || (l.w < 2 ? (l.space.split("-")[1] || l.space) : l.space);
      return `<g class="${cls}" data-space="${esc(l.space)}"${c ? ` tabindex="0" role="button" aria-label="${esc(l.space)} ${esc(c.name)}"` : ""}>
        <rect x="${l.x}" y="${l.y}" width="${l.w}" height="${l.h}"${l.color ? ` style="fill:${esc(l.color)}"` : ""}/>
        <text x="${l.x + l.w / 2}" y="${l.y + l.h / 2}">${esc(label)}</text>
        ${c && my(c).fav ? `<path class="m-star" transform="translate(${l.x + l.w - .56} ${l.y + .02}) scale(.022)" d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>` : ""}
      </g>`;
    }).join("");
    return { html: deco + spaces, base: { x: minX - .3, y: minY - .3, w: maxX - minX + .6, h: maxY - minY + .6 } };
  }
  function renderMap() {
    if (!layout.length) { $("#map-svg-host").textContent = t("map.none"); return; }
    const { html, base } = mapContent({ hits: new Set(filtered()), focus: view.focus ? [view.focus] : [] });
    const first = !view.base;
    view.base = base;
    $("#map-svg-host").innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet">${html}</svg>`;
    if (first || !view.vb) view.vb = fitView();
    applyView();
  }

  // 表示枠（画面）の縦横比に合わせた初期表示
  function fitView(whole) {
    const b = view.base, svg = svgEl();
    const r = svg ? svg.getBoundingClientRect() : { width: 0, height: 0 };
    if (!r.width || !r.height) return { ...b };
    const ar = r.width / r.height;
    if (whole || ar >= (b.w / b.h) * .75) {
      // 全体が入るように（左右に余白）
      const h = Math.max(b.h, b.w / ar);
      return { x: b.x + b.w / 2 - (h * ar) / 2, y: b.y + b.h / 2 - h / 2, w: h * ar, h };
    }
    // 画面が縦長（スマホ）：高さに合わせ、中央のブロック付近を表示
    return { x: b.x + b.w / 2 - (b.h * ar) / 2, y: b.y, w: b.h * ar, h: b.h };
  }
  function applyView() {
    const svg = svgEl(); if (!svg || !view.vb) return;
    const b = view.base, v = view.vb;
    // 地図が画面外に行き過ぎないように
    const mx = Math.max(0, (v.w - b.w) / 2), my = Math.max(0, (v.h - b.h) / 2);
    v.x = Math.min(Math.max(v.x, b.x - mx - v.w * .3), b.x + b.w + mx - v.w * .7);
    v.y = Math.min(Math.max(v.y, b.y - my - v.h * .3), b.y + b.h + my - v.h * .7);
    svg.setAttribute("viewBox", `${v.x} ${v.y} ${v.w} ${v.h}`);
    $("#zoom-level").textContent = Math.round((fitView(true).w / v.w) * 100) + "%";
  }
  // 画面上の座標 → 地図の座標
  function toMap(clientX, clientY) {
    const r = svgEl().getBoundingClientRect(), v = view.vb;
    return { x: v.x + ((clientX - r.left) / r.width) * v.w, y: v.y + ((clientY - r.top) / r.height) * v.h };
  }
  function zoomAt(factor, clientX, clientY) {
    const svg = svgEl(); if (!svg || !view.vb) return;
    const r = svg.getBoundingClientRect(), v = view.vb;
    if (clientX == null) { clientX = r.left + r.width / 2; clientY = r.top + r.height / 2; }
    const p = toMap(clientX, clientY);
    const whole = fitView(true).w;
    const nw = Math.min(Math.max(v.w / factor, whole / 8), whole);
    const k = nw / v.w;
    view.vb = { x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k, w: nw, h: v.h * k };
    applyView();
  }
  function focusSpace(space) {
    const l = layout.find((x) => x.space === space); if (!l) return;
    view.focus = space;
    renderMap();
    const whole = fitView(true), w = whole.w / 2.5, h = whole.h / 2.5;
    view.vb = { x: l.x + l.w / 2 - w / 2, y: l.y + l.h / 2 - h / 2, w, h };
    applyView();
  }
  function setupZoom() {
    const host = $("#map-svg-host");
    const pointers = new Map();
    let pinch = null, hintTimer = 0;
    host.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) view.moved = 0;
      pinch = null;
      host.classList.add("dragging");
    });
    window.addEventListener("pointermove", (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev || !view.vb) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) {
        const r = svgEl().getBoundingClientRect();
        const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
        view.moved += Math.abs(dx) + Math.abs(dy);
        if (view.moved < 4) return; // クリックの小さなブレは無視
        view.vb.x -= (dx / r.width) * view.vb.w;
        view.vb.y -= (dy / r.height) * view.vb.h;
        applyView();
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) zoomAt(dist / pinch, (a.x + b.x) / 2, (a.y + b.y) / 2);
        pinch = dist; view.moved = 999;
      }
    });
    const up = (e) => {
      pointers.delete(e.pointerId); pinch = null;
      if (!pointers.size) host.classList.remove("dragging");
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    // PC：Ctrl(⌘)+ホイール、またはトラックパッドのピンチで拡大縮小。普通のホイールはページのスクロール
    host.addEventListener("wheel", (e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
        zoomAt(Math.exp(-Math.max(-100, Math.min(100, dy)) * .004), e.clientX, e.clientY);
      } else {
        $("#map-hint").classList.add("show");
        clearTimeout(hintTimer);
        hintTimer = setTimeout(() => $("#map-hint").classList.remove("show"), 1500);
      }
    }, { passive: false });
    // マウスでクリックしたときにフォーカス枠（青い丸枠）が出ないように
    host.addEventListener("mousedown", (e) => e.preventDefault());
    // ホバーでサークル情報をポップアップ
    const tip = $("#map-tip");
    host.addEventListener("pointermove", (e) => {
      const g = e.pointerType === "mouse" && !host.classList.contains("dragging") ? e.target.closest(".m-space") : null;
      if (!g) { tip.hidden = true; return; }
      const c = bySpace.get(g.dataset.space);
      tip.innerHTML = c
        ? `<b>${my(c).fav ? icon("star", "on") + " " : ""}${esc(c.name)}</b><span>${esc(c.spaceRaw)}${c.owner ? "　" + esc(t("map.rep")) + esc(c.owner) : ""}</span>${my(c).memo ? `<span class="tip-memo">${icon("memo")} ${esc(my(c).memo.slice(0, 60))}</span>` : ""}`
        : `<span>${esc(g.dataset.space)}${esc(t("map.noInfo"))}</span>`;
      tip.hidden = false;
      const wr = $("#map-wrap").getBoundingClientRect();
      let x = e.clientX - wr.left + 14, y = e.clientY - wr.top + 16;
      if (x + tip.offsetWidth > wr.width - 4) x = e.clientX - wr.left - tip.offsetWidth - 10;
      if (y + tip.offsetHeight > wr.height - 4) y = e.clientY - wr.top - tip.offsetHeight - 10;
      tip.style.left = x + "px"; tip.style.top = y + "px";
    });
    host.addEventListener("pointerleave", () => { tip.hidden = true; });
    host.addEventListener("dblclick", (e) => { if (!e.target.closest(".m-space.has")) zoomAt(2, e.clientX, e.clientY); });
    // フッターが見えてきたら、右下の拡大縮小ボタンをその上に押し上げる
    const liftZoom = () => {
      const f = $(".site-footer"); if (!f) return;
      const over = window.innerHeight - f.getBoundingClientRect().top;
      $(".zoom-ctrl").style.bottom = over > 0 ? `${over + 16}px` : "";
    };
    window.addEventListener("scroll", liftZoom, { passive: true });
    window.addEventListener("resize", liftZoom);
    $("#zoom-in").addEventListener("click", () => zoomAt(1.5));
    $("#zoom-out").addEventListener("click", () => zoomAt(1 / 1.5));
    $("#zoom-reset").addEventListener("click", () => { view.focus = ""; renderMap(); view.vb = fitView(true); applyView(); });
    // 画面サイズが変わったら、中心と拡大率を保ったまま縦横比だけ合わせる
    window.addEventListener("resize", () => {
      const svg = svgEl(), v = view.vb; if (!svg || !v) return;
      const r = svg.getBoundingClientRect(); if (!r.width || !r.height) return;
      const cx = v.x + v.w / 2, cy = v.y + v.h / 2, h = v.w * r.height / r.width;
      view.vb = { x: v.x, y: cy - h / 2, w: v.w, h };
      applyView();
    });
  }

  // ===== カートページ =====
  function renderCart() {
    const rows = cart.map((e) => ({ e, ...cartInfo(e) }));
    const groups = new Map();
    for (const r of rows) {
      const k = r.e.circle;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
    const sortKey = (rs) => rs[0].c ? spaceKey(rs[0].c) : ["\uffff", 999];
    const gs = [...groups.values()].sort((a, b) => { const [a1, a2] = sortKey(a), [b1, b2] = sortKey(b); return a1 < b1 ? -1 : a1 > b1 ? 1 : a2 - b2; });
    const sum = (f) => rows.filter(f).reduce((a, r) => a + (r.amount ?? 0) * r.e.qty, 0);
    const total = sum(() => true), bought = sum((r) => r.e.done), unknown = rows.filter((r) => r.amount == null).length;
    const itemRow = (r) => {
      const e = r.e;
      const sel = r.opts.length > 1
        ? `<select class="cart-opt" data-id="${e.id}" aria-label="${t("cart.opt")}">${r.opts.map((o, k) => `<option value="${k}"${k === (r.opts[e.opt] ? e.opt : 0) ? " selected" : ""}>${esc(o.label || t("cart.normal"))}　${yen(o.amount)}</option>`).join("")}</select>` : "";
      return `<li class="cart-item${e.done ? " done" : ""}">
        <div class="cart-item-main">
          ${r.it?.kind ? `<span class="cart-kind">${esc(tr(r.it.kind))}</span>` : ""}
          <h4 class="cart-item-name">${esc(e.item)}</h4>
          ${sel}
          <div class="cart-unit">${r.amount == null ? t("cart.tbd") : `${yen(r.amount)} × ${e.qty}`}${!r.it ? `<span class="cart-missing">${t("cart.missing")}</span>` : ""}</div>
        </div>
        <div class="cart-ctrl">
          <div class="qty"><button class="qty-btn" data-id="${e.id}" data-d="-1" aria-label="${t("cart.dec")}"${e.qty <= 1 ? " disabled" : ""}>${icon("minus")}</button><span>${e.qty}</span><button class="qty-btn" data-id="${e.id}" data-d="1" aria-label="${t("cart.inc")}">${icon("plus")}</button></div>
          <button class="done-btn${e.done ? " on" : ""}" data-id="${e.id}" aria-pressed="${e.done}">${icon("check")}${e.done ? t("cart.done") : t("cart.todo")}</button>
          <button class="del-btn" data-id="${e.id}" aria-label="${t("cart.del")}" title="${t("cart.del")}">${icon("trash")}</button>
        </div>
        <div class="cart-sub">${r.amount == null ? "" : yen(r.amount * e.qty)}</div>
      </li>`;
    };
    $("#view-cart").innerHTML = `
      <h2 class="memo-page-title">${icon("cart")}${t("cart.title")}<small>${t("cart.count", { n: rows.reduce((a, r) => a + r.e.qty, 0) })}</small></h2>
      <p class="hint">${t("cart.hint")}</p>
      ${rows.length ? `
        ${gs.map((rs) => {
          const c = rs[0].c, g = c ? blockOf(c) : "";
          return `<section class="cart-group" style="${blockVars(g)}">
            <button class="cart-circle" ${c ? `data-idx="${circles.indexOf(c)}"` : "disabled"}><span class="space">${esc(c ? c.spaceRaw : rs[0].e.space)}</span><b>${esc(c ? c.name : rs[0].e.name)}</b>${c ? icon("down", "go") : ""}</button>
            <ul class="cart-items">${rs.map(itemRow).join("")}</ul>
          </section>`;
        }).join("")}
        <div class="cart-summary">
          <div class="cs-row"><span>${t("cart.total")}</span><b>${yen(total)}</b></div>
          <div class="cs-row sub"><span>${t("cart.bought")}</span><span>${yen(bought)}</span></div>
          <div class="cs-row sub"><span>${t("cart.left")}</span><span>${yen(total - bought)}</span></div>
          ${unknown ? `<p class="cs-note">${t("cart.unknown", { n: unknown })}</p>` : ""}
          <button class="cart-clear">${icon("trash")}${t("cart.clear")}</button>
        </div>`
      : `<p class="memo-empty">${t("cart.empty")}</p>`}`;
  }

  // ===== メモ一覧（メモを書いたサークルだけ。スペース順） =====
  function renderMemo() {
    const list = circles.filter((c) => (my(c).memo || "").trim()).sort((x, y) => {
      const [a1, a2] = spaceKey(x), [b1, b2] = spaceKey(y);
      return a1 < b1 ? -1 : a1 > b1 ? 1 : a2 - b2;
    });
    $("#view-memo").innerHTML = `
      <h2 class="memo-page-title">${icon("memo")}${t("memo.title")}<small>${t("memo.count", { n: list.length })}</small></h2>
      <p class="hint">${t("memo.hint")}</p>
      ${list.length ? `<ul class="memo-list">${list.map((c) => `
        <li class="memo-item" data-idx="${circles.indexOf(c)}" style="${blockVars(blockOf(c))}">
          ${favStar(c)}
          <span class="space">${esc(c.spaceRaw)}</span>
          <h3>${esc(c.name)}</h3>
          <p class="memo-text">${esc(my(c).memo)}</p>
        </li>`).join("")}</ul>`
        : `<p class="memo-empty">${t("memo.empty")}</p>`}`;
  }

  // ===== 概要 =====
  function linkify(s) {
    return esc(s).replace(/https?:\/\/[^\s<>"']+/g, (u) => `<a href="${u}" target="_blank" rel="noopener">${u}</a>`).replace(/\n/g, "<br>");
  }
  let aboutRows = [];
  function renderAbout(rows = aboutRows) {
    aboutRows = rows;
    const secs = rows.map((r) => ({ h: val(r, "見出し"), b: val(r, "本文") })).filter((x) => x.h || x.b);
    let any = false;
    const html = secs.map(({ h, b }) => {
      const done = !!(trOf(h) || trOf(b));
      if (done) any = true;
      // 翻訳があるときは、その下に原文（日本語）を折りたたんで付ける
      const orig = done ? `<details class="about-orig" lang="ja"><summary>${esc(t("about.orig"))}</summary>${h ? `<p class="orig-h">${esc(h)}</p>` : ""}${b ? `<p>${linkify(b)}</p>` : ""}</details>` : "";
      return `<section class="about-sec">${h ? `<h2>${esc(tr(h))}</h2>` : ""}${b ? `<p>${linkify(tr(b))}</p>` : ""}${orig}</section>`;
    }).join("");
    const note = lang !== "ja" && secs.length ? `<p class="mt-note">${icon("info")}<span>${esc(t(any ? "about.mt" : "about.noTr"))}</span></p>` : "";
    $("#view-about").innerHTML = html ? note + html : `<p>${esc(t("about.none"))}</p>`;
  }

  // ===== 詳細 =====
  function linkList(c) {
    // 各欄に複数URL（改行区切り）が入っていてもOK
    const links = [[t("link.menu"), c.menu, "menu"], [t("link.notice"), c.notice, "notice"]].flatMap(([t, v, ic]) => {
      const ls = parseLinks(v);
      // 1件なら「お品書き」、複数なら「お品書き（代表者名）」（行頭に名前があればそれを優先）
      // 複数あるとき：行頭に名前があればそれ、合同サークルで代表者と同じ数なら代表者名、それ以外は番号
      const byOwner = c.owners.length > 1 && c.owners.length === ls.length;
      return ls.map((l, k) => [ls.length === 1 ? t : `${t}${l.label || byOwner ? `（${l.label || c.owners[k]}）` : ` ${k + 1}`}`, l.url, ic]);
    });
    if (!links.length) return "";
    return `<ul class="links">${links.map(([t, u, ic]) => `<li><a href="${esc(u)}" target="_blank" rel="noopener">${icon(ic)}${esc(t)}</a></li>`).join("")}</ul>`;
  }

  const VOICE_SHOW = 4; // 音源が5個以上なら、5個目以降を折りたたむ
  // 価格：セル内改行をそのまま反映。数字だけの行は「¥1,000」の形に
  function priceHtml(p) {
    const ls = lines(p);
    if (!ls.length) return "-";
    return ls.map((x) => {
      const n = x.normalize("NFKC").replace(/[,円¥\\\s]/g, "");
      return /^\d+$/.test(n) ? "¥" + Number(n).toLocaleString() : esc(x);
    }).join("<br>");
  }

  function voicesHtml(vs) {
    const cur = $("#f-voice").value;
    const chips = vs.map((v, k) => `<li${k >= VOICE_SHOW ? " class=more" : ""}><button class="voice-tag${v === cur ? " on" : ""}" data-voice="${esc(v)}" title="${esc(t("voice.filter", { v }))}"><span class="hash">#</span>${esc(v)}</button></li>`).join("");
    const more = vs.length > VOICE_SHOW ? `<button class="voice-more" data-rest="${vs.length - VOICE_SHOW}">${esc(t("voice.more", { n: vs.length - VOICE_SHOW }))}</button>` : "";
    return `<div class="voices"><ul class="voice-list" aria-label="${esc(t("voice.list"))}">${chips}</ul>${more}</div>`;
  }

  const NOTE_CLAMP = 6; // 備考がこれより長い行数なら「続きを読む」で折りたたむ
  function itemHtml(i) {
    const long = i.note && (lines(i.note).length > NOTE_CLAMP || i.note.length > 180);
    const sample = !i.sample ? "" : safeUrl(i.sample)
      ? `<a class="item-sample" href="${esc(i.sample)}" target="_blank" rel="noopener">${icon("search")} ${t("sample")}</a>`
      : `<span class="item-sample">${esc(i.sample)}</span>`;
    return `<li class="item">
      ${i.kind || i.status ? `<div class="item-tags">${statusBadge(i.status)}${i.kind ? `<span class="item-kind">${icon("tag")}${esc(tr(i.kind))}</span>` : ""}</div>` : ""}
      <h3 class="item-name">${esc(i.name)}</h3>
      ${i.price ? `<div class="item-price">${priceHtml(i.price)}</div>` : ""}
      ${i.voices.length ? `<div class="item-sec">${voicesHtml(i.voices)}</div>` : ""}
      ${i.note ? `<div class="item-sec item-note-wrap"><span class="item-label">${t("note")}</span><p class="item-note${long ? " clamp" : ""}">${linkify(i.note)}</p>${long ? `<button class="note-more">${icon("down")} ${t("more")}</button>` : ""}</div>` : ""}
      <div class="item-foot">${detailCircle ? cartBtnHtml(detailCircle, i) : ""}${sample}</div>
    </li>`;
  }

  let detailCircle = null;
  function renderDetail(c) {
    detailCircle = c;
    const link = (u, t) => safeUrl(u) ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(u);
    const onMap = c.spaces.find((s) => layout.some((l) => l.space === s));
    // 頒布物に結びついていない音源（頒布物のない行に書かれたもの）はサークル情報欄に出す
    const loose = c.voices.filter((v) => !c.items.some((i) => i.voices.includes(v)));
    const mini = onMap ? mapContent({ focus: c.spaces }) : null;
    $("#detail-body").innerHTML = `
      ${mini ? `<div class="mini-map" title="${t("mini.hint")}"><svg xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet">${mini.html}</svg></div>` : ""}
      <div class="d-head">
        ${cutHtml(c)}
        <div style="flex:1;min-width:200px">
          <span class="space">${esc(c.spaceRaw)}</span>
          <h2 class="d-title">${esc(c.name)} ${favStar(c)}</h2>
          <div class="d-info">
          <dl class="meta">
            <dt>${t("detail.rep")}</dt><dd>${esc(c.owner) || "-"}</dd>
            <dt>X</dt><dd>${c.twitters.length ? c.twitters.map((t, k) => {
              const who = c.twitters.length > 1 ? (t.label || c.owners[k] || "") : "";
              return link(t.url, "@" + t.id) + (who ? `<span class="tw-label">（${esc(who)}）</span>` : "");
            }).join("<br>") : "-"}</dd>
            ${loose.length ? `<dt>${t("detail.voice")}</dt><dd>${voicesHtml(loose)}</dd>` : ""}
          </dl>
          <div class="d-actions">
            ${linkList(c)}
            ${onMap ? `<button class="to-map" data-space="${esc(onMap)}">${icon("pin")} ${t("toMap")}</button>` : ""}
          </div>
          </div>
        </div>
      </div>
      <h3 class="items-title">${t("items.title")}<small>${c.items.length ? t("items.count", { n: c.items.length }) : ""}</small></h3>
      ${c.items.length ? `<ul class="item-list">${c.items.map(itemHtml).join("")}</ul>` : `<p class="no-items">${t("items.none")}</p>`}
      <div class="memo-box">
        <label for="memo-input">${icon("memo")} ${t("memo.label")} <small>${t("memo.local")}</small></label>
        <textarea id="memo-input" data-idx="${circles.indexOf(c)}" rows="3" placeholder="${esc(t("memo.ph"))}">${esc(my(c).memo || "")}</textarea>
        <span class="memo-status" aria-live="polite"></span>
      </div>
      ${c.updated ? `<p class="updated">${t("updated")}${esc(c.updated)}</p>` : ""}`;
    $("#view-detail").setAttribute("style", blockVars(blockOf(c)));
    if (mini) requestAnimationFrame(() => fitMiniMap(c));
    document.title = `${c.name}（${c.spaceRaw}）｜${siteTitle()}`;
  }

  // 詳細ページのミニ配置図：そのサークルのスペースを中心に表示
  function fitMiniMap(c) {
    const box = $("#detail-body .mini-map"), svg = box && box.querySelector("svg"); if (!svg) return;
    const cells = layout.filter((l) => l.space && c.spaces.includes(l.space)); if (!cells.length) return;
    const x1 = Math.min(...cells.map((l) => l.x)), x2 = Math.max(...cells.map((l) => l.x + l.w));
    const y1 = Math.min(...cells.map((l) => l.y)), y2 = Math.max(...cells.map((l) => l.y + l.h));
    const r = box.getBoundingClientRect(), ar = r.width / (r.height || 1);
    const h = Math.max(9, (y2 - y1) + 4), w = Math.max(h * ar, (x2 - x1) + 4);
    const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
    svg.setAttribute("viewBox", `${cx - w / 2} ${cy - (w / ar) / 2} ${w} ${w / ar}`);
  }

  // ===== 画面の切り替え（URL の # で詳細ページを表す。ブラウザの「戻る」に対応） =====
  const hashOf = (c) => "#" + encodeURIComponent(c.spaces[0] || c.name);
  function circleFromHash() {
    let h = ""; try { h = decodeURIComponent(location.hash.slice(1)); } catch { return null; }
    if (!h) return null;
    return bySpace.get(expandSpaces(h)[0]) || circles.find((x) => x.name === h) || null;
  }
  let listView = "about", inAppNav = false, focusItem = null;
  const scrollPos = {};
  function openDetail(c) {
    if (location.hash === hashOf(c)) return route();
    inAppNav = true;
    location.hash = hashOf(c); // → hashchange → route()
  }
  // 詳細ページから一覧などへ戻る（URL の # を消す）
  function leaveDetail(v) {
    if (!$("#view-detail").hidden || location.hash) history.pushState(null, "", location.pathname + location.search);
    setView(v);
  }
  function route() {
    const c = circleFromHash();
    if (c) {
      if ($("#view-detail").hidden) scrollPos[listView] = scrollY;
      renderDetail(c);
      setView("detail");
      window.scrollTo(0, 0);
      // 絞り込み結果の頒布物から来たときは、その頒布物までスクロールして目立たせる
      const el = focusItem != null && document.querySelectorAll("#detail-body .item-list > .item")[focusItem];
      focusItem = null;
      if (el) {
        const hdr = getComputedStyle($("header")).position === "sticky" ? $("header").offsetHeight : 0;
        window.scrollTo(0, el.getBoundingClientRect().top + scrollY - hdr - 12);
        el.classList.add("flash");
      }
    } else {
      const wasDetail = !$("#view-detail").hidden;
      setView(listView);
      if (wasDetail) window.scrollTo(0, scrollPos[listView] || 0);
    }
  }

  function setView(v) {
    // 詳細ページではどのタブも選択状態にしない（カート→戻る でカートが選択されたままになるのを防ぐ）
    document.querySelectorAll(".tabs button, .foot-nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === v));
    for (const k of ["about", "list", "map", "memo", "cart", "detail"]) $("#view-" + k).hidden = v !== k;
    const noFilter = v === "about" || v === "memo" || v === "cart" || v === "detail";
    $("#filter-btn").hidden = noFilter;
    $("#filters").hidden = noFilter || !filtersOpen;
    $("#status").hidden = noFilter;
    if (v !== "detail") {
      listView = v;
      detailCircle = null;
      document.title = siteTitle();
      if (v === "map") renderMap();
      if (v === "memo") renderMemo();
      if (v === "cart") renderCart();
      try { localStorage.setItem("view", v); } catch {}
    }
  }

  // ===== ハンバーガーメニュー・検索/絞り込みの開閉 =====
  let filtersOpen = false;
  function setFiltersOpen(open) {
    filtersOpen = open;
    $("#filter-btn").setAttribute("aria-expanded", open);
    $("#filter-btn").classList.toggle("on", open);
    $("#filters").hidden = !open || $("#filter-btn").hidden;
    if (open && matchMedia("(hover: hover)").matches) $("#q").focus({ preventScroll: true });
  }
  // PC（幅701px以上）はメニューを常に表示、スマホはハンバーガーメニュー
  const pcMenu = matchMedia("(min-width: 701px)");
  const isDropdown = () => !pcMenu.matches;
  function applyMenuMode() {
    $("#menu-btn").hidden = !isDropdown();
    setMenuOpen(false);
  }
  function setMenuOpen(open) {
    if (!isDropdown()) open = true;
    $("#menu").hidden = !open;
    $("#menu-btn").setAttribute("aria-expanded", open);
    $("#menu-btn").classList.toggle("on", open);
  }
  // 絞り込み中は、ボタンに印をつける
  function updateFilterDot() {
    const on = !!($("#q").value.trim() || $("#f-fav").checked || $("#f-new").checked || $("#f-kind").value || $("#f-voice").value);
    $("#filter-btn .icon-dot").hidden = !on;
    $("#filter-btn").title = t(on ? "filter.btnOn" : "filter.btn");
  }

  function updateFavCount() {
    const n = circles.filter((c) => my(c).fav).length;
    $("#fav-count").textContent = n ? `（${n}）` : "";
  }
  function rerender() {
    for (const id of ["#f-kind", "#f-voice"]) $(id).classList.toggle("active", !!$(id).value); updateFilterDot(); renderList(); if (!$("#view-map").hidden) renderMap(); if (!$("#view-memo").hidden) renderMemo(); if (!$("#view-cart").hidden) renderCart(); }

  // HTML に書いた文言（data-i18n 属性）を今の言語にする
  function applyStatic() {
    // 文言ファイル（i18n.js）が読み込めなかったときは、HTML に書いてある日本語のままにする
    if (!window.I18N) { lang = "ja"; $("#lang-sel").closest(".lang-pick").hidden = true; document.querySelector(".foot-lang").hidden = true; return; }
    document.documentElement.lang = HTML_LANG[lang];
    document.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll("[data-i18n-html]").forEach((el) => { el.innerHTML = t(el.dataset.i18nHtml); });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
    document.querySelectorAll("[data-i18n-label]").forEach((el) => { el.setAttribute("aria-label", t(el.dataset.i18nLabel)); el.title = t(el.dataset.i18nLabel); });
    $("#site-title").textContent = siteTitle();
    $("#foot-title").textContent = siteTitle();
    $("#foot-mt").hidden = lang === "ja";
    $("#lang-sel").value = lang;
    $("#lang-code").textContent = { ja: "JA", en: "EN", zh: "中", ko: "한" }[lang];
    document.querySelectorAll(".foot-lang button").forEach((b) => b.setAttribute("aria-current", b.dataset.lang === lang));
    updateFilterDot();
  }
  let kinds = [];
  function setLang(l) {
    if (!LANGS.includes(l)) return;
    lang = l;
    try { localStorage.setItem("lang", l); } catch {}
    applyStatic();
    // 種別の選択肢（値は原文のまま、表示だけ翻訳）
    $("#f-kind").querySelectorAll("option[value]").forEach((o) => { if (o.value) o.textContent = tr(o.value); });
    renderAbout();
    rerender();
    if (detailCircle && !$("#view-detail").hidden) renderDetail(detailCircle);
    else document.title = siteTitle();
  }

  async function init() {
    applyStatic();
    $("#status").textContent = t("loading");
    const [cRows, lRows, aRows, tRows] = await Promise.all([
      loadCsv(CFG.circlesCsvUrl, CFG.fallbackCirclesCsv),
      loadCsv(CFG.layoutCsvUrl, CFG.fallbackLayoutCsv).catch(() => []),
      loadCsv(CFG.aboutCsvUrl, CFG.fallbackAboutCsv).catch(() => []),
      CFG.translationsCsvUrl ? loadCsv(CFG.translationsCsvUrl, "").catch(() => []) : [],
    ]);
    // 翻訳シート：「原文」「EN」「ZH」「KO」列（大文字小文字は問わない）
    for (const r of tRows) {
      const k = normKey(val(r, "原文")); if (!k) continue;
      const get = (n) => normKey(val(r, n) || val(r, n.toLowerCase()));
      const bad = (x) => !x || /^#(VALUE|N\/A|ERROR|NAME)/i.test(x) || /^(Loading|読み込み中)/i.test(x);
      const e = {}; for (const [l, n] of [["en", "EN"], ["zh", "ZH"], ["ko", "KO"]]) { const x = get(n); if (!bad(x)) e[l] = x; }
      mt.set(k, e);
    }
    circles = buildCircles(cRows);
    for (const c of circles) for (const s of c.spaces) bySpace.set(s, c);
    layout = lRows.map((r) => ({
      space: expandSpaces(val(r, "スペース"))[0] || "",
      x: +val(r, "x") || 0, y: +val(r, "y") || 0,
      w: +val(r, "幅") || 1, h: +val(r, "高さ") || 1, label: val(r, "ラベル"), color: val(r, "色"), size: +val(r, "文字サイズ") || 0,
    }));
    renderAbout(aRows);
    kinds = [...new Set(circles.flatMap((c) => c.items.map((i) => i.kind)).filter(Boolean))];
    $("#f-kind").insertAdjacentHTML("beforeend", kinds.map((k) => `<option value="${esc(k)}">${esc(tr(k))}</option>`).join(""));
    // 音源の絞り込み：扱っているサークルが多い順
    const vc = new Map();
    for (const c of circles) for (const v of c.voices) vc.set(v, (vc.get(v) || 0) + 1);
    const voices = [...vc].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ja"));
    $("#f-voice").insertAdjacentHTML("beforeend", voices.map(([v, n]) => `<option value="${esc(v)}">${esc(v)}（${n}）</option>`).join(""));
    $("#f-voice").hidden = !voices.length;

    document.querySelectorAll(".filters input, .filters select").forEach((el) => el.addEventListener("input", rerender));
    document.querySelectorAll(".tabs button").forEach((b) => b.addEventListener("click", () => { setMenuOpen(false); leaveDetail(b.dataset.view); window.scrollTo(0, 0); }));
    applyMenuMode();
    pcMenu.addEventListener("change", applyMenuMode);
    $("#menu-btn").addEventListener("click", (e) => { e.stopPropagation(); setMenuOpen($("#menu").hidden); });
    $("#filter-btn").addEventListener("click", () => { setMenuOpen(false); setFiltersOpen(!filtersOpen); });
    // メニューの外をタップしたら閉じるだけ（下にあるボタン等は反応させない）
    document.addEventListener("click", (e) => {
      if (!isDropdown() || $("#menu").hidden || e.target.closest("#menu, #menu-btn")) return;
      e.preventDefault(); e.stopPropagation();
      setMenuOpen(false);
    }, true);
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") setMenuOpen(false); });
    $("#view-list").addEventListener("click", (e) => {
      const a = e.target.closest(".group-nav a"); if (!a) return;
      e.preventDefault();
      const sec = document.getElementById("group-" + a.dataset.group);
      const hdr = getComputedStyle($("header")).position === "sticky" ? $("header").offsetHeight : 0;
      const nav = $(".group-nav") ? $(".group-nav").offsetHeight : 0;
      if (sec) window.scrollTo({ top: sec.getBoundingClientRect().top + scrollY - hdr - nav - 8, behavior: "smooth" });
    });
    // カート：詳細ページの「カートに入れる」
    $("#view-detail").addEventListener("click", (e) => {
      const b = e.target.closest(".cart-add"); if (!b) return;
      const c = circles[b.dataset.idx], item = c.items[b.dataset.item];
      // 入っていなければ追加、入っていれば取り除く
      if (cartQtyOf(c, item)) { removeFromCart(c, item); toast(t("toast.removed", { name: item.name })); }
      else { addToCart(c, item); toast(t("toast.added"), t("toast.go")); }
      b.outerHTML = cartBtnHtml(c, item);
    });
    // ミニ配置図：他のサークルのスペースを押すとそのサークルへ、それ以外は配置図ページへ
    $("#view-detail").addEventListener("click", (e) => {
      const mm = e.target.closest(".mini-map"); if (!mm) return;
      const g = e.target.closest(".m-space.has"), other = g && bySpace.get(g.dataset.space);
      if (other && other !== detailCircle) return openDetail(other);
      const sp = detailCircle && detailCircle.spaces.find((s) => layout.some((l) => l.space === s)); if (!sp) return;
      leaveDetail("map"); focusSpace(sp);
      const hdr = getComputedStyle($("header")).position === "sticky" ? $("header").offsetHeight : 0;
      window.scrollTo({ top: $("#view-map").getBoundingClientRect().top + scrollY - hdr - 8 });
    });
    $("#toast").addEventListener("click", (e) => {
      if (!e.target.closest(".toast-go")) return;
      $("#toast").classList.remove("show");
      leaveDetail("cart"); window.scrollTo(0, 0);
    });
    document.querySelectorAll(".foot-nav button").forEach((b) => b.addEventListener("click", () => { leaveDetail(b.dataset.view); window.scrollTo(0, 0); }));
    if (CFG.officialSiteUrl) $("#foot-official").href = CFG.officialSiteUrl; else $("#foot-official").parentElement.hidden = true;
    if (CFG.officialXUrl) $("#foot-official-x").href = CFG.officialXUrl; else $("#foot-official-x").parentElement.hidden = true;
    if (CFG.adminXUrl) $("#foot-admin").href = CFG.adminXUrl; else $("#foot-admin").parentElement.hidden = true;
    // 言語の切り替え（ヘッダーのボタンとフッター）
    $("#lang-sel").addEventListener("change", (e) => setLang(e.target.value));
    document.querySelectorAll(".foot-lang button").forEach((b) => b.addEventListener("click", () => { setLang(b.dataset.lang); window.scrollTo(0, 0); }));
    // カートページの操作
    const cartEntry = (id) => cart.find((x) => x.id === id);
    $("#view-cart").addEventListener("click", (e) => {
      const t = e.target.closest("button"); if (!t) return;
      if (t.classList.contains("cart-circle") && t.dataset.idx) return openDetail(circles[t.dataset.idx]);
      if (t.classList.contains("cart-clear")) {
        if (!confirm(t("cart.confirm"))) return;
        cart = [];
      } else {
        const en = cartEntry(t.dataset.id); if (!en) return;
        if (t.classList.contains("qty-btn")) en.qty = Math.max(1, en.qty + Number(t.dataset.d));
        else if (t.classList.contains("done-btn")) en.done = !en.done;
        else if (t.classList.contains("del-btn")) cart = cart.filter((x) => x !== en);
        else return;
      }
      saveCart(); renderCart();
    });
    $("#view-cart").addEventListener("change", (e) => {
      if (!e.target.classList.contains("cart-opt")) return;
      const en = cartEntry(e.target.dataset.id); if (!en) return;
      en.opt = Number(e.target.value);
      const info = cartInfo(en); en.amount = info.amount;
      saveCart(); renderCart();
    });
    $("#cart-btn").addEventListener("click", () => { setMenuOpen(false); leaveDetail("cart"); window.scrollTo(0, 0); });
    $("#view-memo").addEventListener("click", (e) => {
      if (e.target.closest(".fav-btn")) return;
      const it = e.target.closest(".memo-item"); if (it) openDetail(circles[it.dataset.idx]);
    });
    $("#view-list").addEventListener("click", (e) => {
      if (e.target.closest(".fav-btn")) return;
      const hi = e.target.closest(".hit-item");
      if (hi) { focusItem = Number(hi.dataset.item); return openDetail(circles[hi.dataset.idx]); }
      const card = e.target.closest(".card, .hit-group .cart-circle"); if (card) openDetail(circles[card.dataset.idx]);
    });
    // お気に入りボタン（一覧・詳細どちらでも）
    document.addEventListener("click", (e) => {
      const b = e.target.closest(".fav-btn"); if (!b) return;
      e.stopPropagation();
      const c = circles[b.dataset.idx], on = !my(c).fav;
      saveMine(c, { fav: on });
      document.querySelectorAll(`.fav-btn[data-idx="${b.dataset.idx}"]`).forEach((x) => {
        x.classList.toggle("on", on); x.setAttribute("aria-pressed", on);
      });
      updateFavCount();
      rerender();
    });
    // メモ：入力したら自動保存
    let memoTimer = 0;
    $("#view-detail").addEventListener("input", (e) => {
      if (e.target.id !== "memo-input") return;
      const c = circles[e.target.dataset.idx], st = $("#view-detail .memo-status");
      st.textContent = "…";
      clearTimeout(memoTimer);
      memoTimer = setTimeout(() => {
        st.textContent = saveMine(c, { memo: e.target.value.trim() ? e.target.value : "" }) ? t("memo.saved") : t("memo.fail");
        rerender();
      }, 400);
    });
    setupZoom();
    const mapOpen = (e) => { if (e.type === "click" && view.moved >= 4) return; const g = e.target.closest(".m-space.has"); if (g) openDetail(bySpace.get(g.dataset.space)); };
    $("#map-svg-host").addEventListener("click", mapOpen);
    $("#map-svg-host").addEventListener("keydown", (e) => { if (e.key === "Enter") mapOpen(e); });
    $("#back-btn").addEventListener("click", () => {
      // サイト内から開いたときはブラウザの「戻る」と同じ（スクロール位置も戻る）。共有URLから直接来たときは一覧へ
      if (inAppNav) history.back();
      else { history.replaceState(null, "", location.pathname + location.search); route(); }
    });
    $("#view-detail").addEventListener("click", (e) => {
      const vt = e.target.closest(".voice-tag");
      if (vt) {
        $("#f-voice").value = vt.dataset.voice;
        leaveDetail(listView === "map" ? "map" : "list");
        setFiltersOpen(true);
        rerender();
        window.scrollTo({ top: 0 });
        return;
      }
      const vm = e.target.closest(".voice-more");
      if (vm) {
        const box = vm.closest(".voices"), open = box.classList.toggle("open");
        vm.textContent = open ? "－ " + t("less") : t("voice.more", { n: vm.dataset.rest });
        return;
      }
      const nm = e.target.closest(".note-more");
      if (nm) {
        const open = nm.previousElementSibling.classList.toggle("clamp") === false;
        nm.innerHTML = open ? icon("up") + " " + esc(t("less")) : icon("down") + " " + esc(t("more"));
        return;
      }
      const btn = e.target.closest(".to-map");
      if (btn) {
        leaveDetail("map");
        focusSpace(btn.dataset.space);
        const hdr = getComputedStyle($("header")).position === "sticky" ? $("header").offsetHeight : 0;
        window.scrollTo({ top: $("#view-map").getBoundingClientRect().top + scrollY - hdr - 8 });
      }
    });
    window.addEventListener("hashchange", route);
    window.addEventListener("popstate", () => { if (!location.hash) route(); });
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";

    let saved = "about"; try { saved = localStorage.getItem("view") || "about"; } catch {}
    // ヘッダーの高さを CSS 変数に（A,B,C ボタンをその下に固定するため）
    const setHdr = () => document.documentElement.style.setProperty("--hdr-h",
      (getComputedStyle($("header")).position === "sticky" ? $("header").offsetHeight : 0) + "px");
    setHdr();
    window.addEventListener("resize", setHdr);
    if (window.ResizeObserver) new ResizeObserver(setHdr).observe($("header"));
    updateFavCount();
    updateCartCount();
    renderList();
    listView = ["about", "list", "map", "memo", "cart"].includes(saved) ? saved : "about";
    // URL末尾 #A-01 で直接そのサークルのページを開ける（共有用）
    route();
  }

  init().catch((e) => { $("#status").textContent = t("loadFail") + e.message; console.error(e); });
})();
