const TOKEN_KEY = "SMMC_TOKEN";
const PUBLIC_PAGES = ["login.html"];
const OPEN_PAGES = ["captureResults.html", "captureFirestore.html"];   // browsable without login; the page asks for it once an event is opened
if (!PUBLIC_PAGES.some(p => location.pathname.endsWith(p)) && !OPEN_PAGES.some(p => location.pathname.endsWith(p)) && !localStorage.getItem(TOKEN_KEY)) {
    location.replace("login.html?next=" + encodeURIComponent(location.pathname + location.search));
}
function logout() { localStorage.clear(); location.replace("login.html"); }

const ADMIN_CACHE_KEY = "SMMC_ADMIN_DATA_v2";

function readAdminCache(...keys) {
    try {
        const all = JSON.parse(localStorage.getItem(ADMIN_CACHE_KEY));
        if (!all) return null;
        if (!keys.length) return all;
        return Object.fromEntries(keys.map(k => [k, all[k]]));
    } catch (e) {
        console.warn("Admin cache parse error", e);
        return null;
    }
}

const GATEWAY_URL = "https://script.google.com/macros/s/AKfycbzXQNKK6rbWr7MerjKjQMrF0-LUJzKij0sxTxRGehGAp3GoM7q6GXc0yMMmLVInHSR_/exec"; 
const FILE_GATEWAY_URL = "https://script.google.com/macros/s/AKfycbwHYDa3Jg-4pojZ6zCeU_fT6Xc17Rwz_B3aFl7UbafDnb61UzuzI-uY3kagrSOo77L3/exec";
const TEMPLATE_GW_URL = "https://script.google.com/macros/s/AKfycbzXAuRrP7wCHWqaDJ5m-gh0V9MOxOKMFEuKUMGvf5NAh0tgLhtyHDeX8J9CQ-5PSOE2Ng/exec";
const EMAIL_GATEWAY_URL = "https://script.google.com/macros/s/AKfycbzrdcwjXHalBizwnRw62jKiY34saRkHewG5ueuO3wr3XsjcEtK2yCfX_LvzdOUrlV3g/exec";
const RESULT_PROCESSOR_URL = "https://script.google.com/macros/s/AKfycbxNvDM21y1L77uhmd0W5JyygwHke8FrbxM_B3EhcvTGCXzx_BDxFwK1OeuI6Zn-unta/exec";
const FB_GATEWAY_URL = "https://script.google.com/macros/s/AKfycbwc6e_iM5rJqdp6n0Dki7eS4gwf6EsWn7Uvs-n0ZKas2lWfomF_l2W2nM-5ERchY64n/exec";

const DOMAIN = {
    members:   "members",
    documents: "documents",
    calendar:  "calendar",
    apps:      "apps",
    notes:     "notes",
    audit:     "audit",
    tracking:  "tracking",
    results:   "results",
    requests:  "requests",
    media:     "media",
    racing:    "racing",
    users:     "users"  
};

// ===== Event Filters / Series metadata =====
const DEFAULT_INSIGNIA = "/Home/images/classes/smmc-logo.png";

const EventFilters = {
  series: {},            // lowercase ID -> {id,key,name,classes[],insignia,spreadsheetId}
  classes: [],           // ClassNames that at least one series uses
  state: JSON.parse(localStorage.getItem("SMMC_EVF") || '{"cls":"all","series":"all"}'),
  _p: null,

  load() {
    return this._p || (this._p = (async () => {
      const safe = (d, s) => fetchSheet(d, s).catch(e => { console.warn("EventFilters:", s, e); return []; });
      const [cls, ser] = await Promise.all([safe(DOMAIN.members, "Classes"), safe(DOMAIN.racing, "Series")]);
      ser.forEach(s => {
        const id = String(s.ID || "").trim(); if (!id) return;
        this.series[id.toLowerCase()] = {
          id, key: id.toLowerCase(), name: s.SeriesName || id,
          classes: String(s.AllowedClasses || "").split(",").map(x => x.trim()).filter(Boolean),
          insignia: s.Insignia || DEFAULT_INSIGNIA,
          spreadsheetId: String(s.SpreadsheetID || s.SpreadsheetId || "").trim()
        };
      });
      const used = new Set(Object.values(this.series).flatMap(s => s.classes));
      const names = cls.map(c => String(c.ClassName || "").trim()).filter(c => used.has(c));
      this.classes = names.length ? names : [...used];
      return this;
    })().catch(e => { this._p = null; throw e; }));   // don't cache a failure
  },

  get: id => EventFilters.series[String(id || "").toLowerCase()] || null,
  all: () => Object.values(EventFilters.series),
  withResults: () => EventFilters.all().filter(s => s.spreadsheetId),
  // blank AllowedClasses = open to all classes
  forClass: c => EventFilters.all().filter(s => c === "all" || !s.classes.length || s.classes.includes(c)),
  classImage(name) {
    const n = String(name || "").trim().toLowerCase();
    const s = this.all().find(s => s.classes.length === 1 && s.classes[0].toLowerCase() === n);
     return s ? s.insignia : DEFAULT_INSIGNIA;
  },

  set(k, v) {
    this.state[k] = v;
    if (k === "cls" && this.state.series !== "all" &&
        !this.forClass(v).some(s => s.key === this.state.series)) this.state.series = "all";
    localStorage.setItem("SMMC_EVF", JSON.stringify(this.state));
  },

  // Events without a seriesId are not sailing events: shown only when unfiltered
  match(sid) {
    const { cls, series } = this.state, s = this.get(sid);
    if (!s) return cls === "all" && series === "all";
    return (series === "all" || s.key === series) &&
           (cls === "all" || !s.classes.length || s.classes.includes(cls));
  }
};

const STD_DISCARDS = { thresholds: [4, 8, 16, 24], repeat: 8 };

function parseDiscardRule(s) {
    const std = () => ({ thresholds: [...STD_DISCARDS.thresholds], repeat: STD_DISCARDS.repeat });
    if (s == null || String(s).trim() === "") return std();
    let o; try { o = typeof s === "string" ? JSON.parse(s) : s; } catch { return std(); }
    if (Array.isArray(o.thresholds))
        return { thresholds: o.thresholds.map(Number).filter(n => n > 0).sort((a, b) => a - b), repeat: Number(o.repeat) || 0 };
    if (o.drop > 0 && o.after > 0) return { thresholds: Array(Number(o.drop)).fill(Number(o.after)), repeat: 0 };
    return std();
}

function discardCount(rule, races) {
    const t = rule.thresholds;
    let n = t.filter(x => races >= x).length;
    if (rule.repeat > 0 && t.length) {
        const last = t[t.length - 1];
        if (races > last) n += Math.floor((races - last) / rule.repeat);
    }
    return n;
}

// scores = competitor's race scores; racesCompleted = races completed in the series
function applyDiscards(scores, rule, racesCompleted, scoringSystem) {
    const n = Math.min(discardCount(rule, racesCompleted), Math.max(scores.length - 1, 0)); // always keep 1
    const hi = scoringSystem === "high_point";
    const dropIdx = new Set(scores.map((v, i) => [v, i])
        .sort((a, b) => hi ? a[0] - b[0] : b[0] - a[0]).slice(0, n).map(x => x[1]));
    return { counted: scores.filter((_, i) => !dropIdx.has(i)), dropped: [...dropIdx] };
}

// READ OPERATIONS -> Switched to POST to avoid Google Apps Script redirecting GETs to HTML Auth Pages
async function fetchSheet(domain, sheetName, hexKey = null) {
    const action = hexKey ? "display" : "fetch";
    const data = await gw({ action: action, domain: domain, sheet: sheetName, hexKey: hexKey}); 
 
    const rows = data.values ?? [];
    if (rows.length > 0) registerSchema(domain, sheetName, rows); // fire-and-forget
    return rows;
}

async function searchSheet(domain, sheetName, filtersArray) {

    const data = (await gw({ action: "search", domain: domain, sheet: sheetName, filters: filtersArray  }));
    return data.values ?? [];
}

async function batchFetchSheets(requestsArray) {
     
    const data = await gw({ action: "batchFetch", requests: requestsArray });  

    // Fire-and-forget schema registration for all fetched sheets
    if (data.results) {
        Object.keys(data.results).forEach(key => {
            const [domain, sheetName] = key.split("|");
            const rows = data.results[key];
            if (Array.isArray(rows) && rows.length > 0) {
               registerSchema(domain, sheetName, rows);
            }
        });
    }
    return data.results;
}

async function viewRecordModal(domain, sheetName, encodedRowData) {
    let record;
    try {
        record = JSON.parse(decodeURIComponent(encodedRowData));
    } catch(e) {
        console.error("Could not parse record data:", e);
        alert("Invalid record data format.");
        return;
    }

    let overlay = document.getElementById("recordViewerModal");
    if (!overlay) {
        overlay = document.createElement("div");
        overlay.id = "recordViewerModal";
        overlay.className = "drawer-overlay";
        overlay.innerHTML = `
            <div class="drawer">
                <div class="drawer-header">
                    <h4 id="rvm-title">Record Details</h4>
                    <button class="drawer-close" onclick="document.getElementById('recordViewerModal').classList.remove('open')">✕</button>
                </div>
                <div class="drawer-body">
                    <div id="rvm-content" class="detail-grid"></div>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        
        overlay.addEventListener("click", e => {
            if (e.target === overlay) overlay.classList.remove("open");
        });
    }

    document.getElementById("rvm-title").textContent = `${sheetName} Record`;
    document.getElementById("rvm-content").innerHTML = `
        <div style="grid-column: 1/-1; text-align:center; padding: 20px;">
            <span class="spinner"></span> Loading layout...
        </div>`;
    
    overlay.classList.add("open");

    try {
        const data = record;
        if (data.error) throw new Error(data.error);
        
        const layoutKeys = data.layout || Object.keys(record);

        const html = layoutKeys.map(key => {
            const val = record[key];
            const displayVal = (val !== undefined && val !== null && val !== "") ? val : "—";
            return `
            <div class="detail-item">
                <span class="detail-label">${escapeHtml(key)}</span>
                <span class="detail-value">${escapeHtml(displayVal)}</span>
            </div>`;
        }).join("");

        document.getElementById("rvm-content").innerHTML = html;

    } catch (err) {
        document.getElementById("rvm-content").innerHTML = `
            <div style="grid-column: 1/-1; color: #ff6b6b; padding: 10px;">
                Failed to load layout: ${escapeHtml(err.message)}
            </div>`;
    }
}


const _schemaSent = new Set();
async function registerSchema(domain, sheetName, rows) {
    const k = domain + "|" + sheetName;
    if (_schemaSent.has(k)) return;
    _schemaSent.add(k);
    if (!Array.isArray(rows) || rows.length === 0) return;
    const columns = Object.keys(rows[0]);
    try {
        await gw({ action: "registerSchema", domain: domain, sheet: sheetName, columns:  columns, rowCount: rows.length });
        return true;
    } catch (e) {
        // Silent — schema registration must never break the calling page
        console.warn("SchemaRegistry update failed:", e);
    }
}

async function updateSheet(domain, sheetName, hexKey, updates) {
    await gw({ action: "update", domain: domain, sheet: sheetName, hexKey: hexKey, update: updates });
    return true;
}

async function appendSheet(domain, sheetName, rowData) {
    await gw({ action: "append", domain: domain, sheet: sheetName, rowData: rowData });
    return true;
}

async function deleteRow(domain, sheetName, hexKey) {    
    await gw({ action: "delete", domain: domain, sheet: sheetName, hexKey: hexKey });
    return true;
}

// RESTORED HTTP GET WRAPPER (Used strictly for external endpoints that don't support our POST structure)
async function gwGet(payload, url) {
    const params = new URLSearchParams(payload);
    params.append("_ts", String(Date.now())); // Cache buster
    const token = localStorage.getItem(TOKEN_KEY);
    if (token) params.append("token", token);
    
    const res = await fetch(`${url}?${params.toString()}`, { cache: "no-store" });
    const text = await res.text();
    let data; 
    try { 
        data = JSON.parse(text); 
    } catch(e) { 
        throw new Error("Invalid Server Response"); 
    }
    
    if (data.code === "AUTH" && !["login","requestCode","verifyCode","passwordLogin"].includes(payload.action)) {
        logout(); 
        throw new Error("Session expired");
    }
    if (data.error) throw new Error(data.error);
    return data;
}

// Drive Operations
async function fetchDriveFolder(folderKey) {
    return (await gwGet({ action: "listFolder", folder: folderKey }, FILE_GATEWAY_URL)).files || [];
}

async function fetchDriveFile(fileId) {
    return (await gwGet({ action: "readFile", file: fileId, fileId: fileId }, FILE_GATEWAY_URL)).content || null;
}

// Race results entry: the boats a series allows (the SAME roster the results validator applies) and a pre-send check.
// Both go through the File Gateway to the Race Results web app, so the capture pages hold no eligibility rules of their own.
async function loadEligibleBoats(seriesId, eventID) {
    const r = await gw({ action: "getEligibleBoats", seriesId: seriesId, eventID: eventID }, FILE_GATEWAY_URL);
    if (!r || !Array.isArray(r.boats)) throw new Error("Eligible boats unavailable");
    return r;   // { series:{id,name,rosterMode,allowedClasses,entryType}, season, generatedAt, boats:[{boatId,sailNo,member,className,hull,handicap,ghHcap,isGuest,homeClub}] }
}

async function validateResultsViaGateway(rawData) {
    const r = await gw({ action: "validateResults", rawData: rawData }, FILE_GATEWAY_URL);
    return { ok: !!r.ok, errors: r.errors || [] };   // throws if the validation service cannot be reached
}

async function triggerResultsProcessing() {
    return (await gwGet({ action: "triggerResults"}, RESULT_PROCESSOR_URL));
}

async function apiGet(action, extra = {}) {  
    return (await gw({ action, ...extra }));
}

async function gw(payload, url = GATEWAY_URL) {
    const clientPayload = {
        userAgent: navigator.userAgent.slice(0, 200),
        ...payload,
        token: localStorage.getItem(TOKEN_KEY)
    };
    const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(clientPayload)
    }); 
    const text = await res.text();
    let data; 
    try { 
        data = JSON.parse(text); 
    } catch(e) { 
        throw new Error("Invalid Server Response"); 
    }
    if (data.code === "AUTH" && !["login","requestCode","verifyCode","passwordLogin"].includes(payload.action)) {
        logout(); 
        throw new Error("Session expired");
    }
    if (data.error) throw new Error(data.error);
    return data;
}

// Level 2: Throttled Page-View Beacon
function initPageTelemetry() {
    const token = localStorage.getItem(TOKEN_KEY);
    const path = location.pathname.split("/").pop() || "index.html";
    if (!token || PUBLIC_PAGES.some(p => path.endsWith(p))) return;

    const key = "SMMC_PV_" + path;
    const last = Number(sessionStorage.getItem(key) || 0);
    const now = Date.now();
    
    // Client-side debounce: at most 1 beacon per page every 15 minutes
    if (now - last < 15 * 60 * 1000) return;

    sessionStorage.setItem(key, String(now));
    // Fire-and-forget: silently captures telemetry without hindering user execution
    gw({ action: "trackPageView", page: path }).catch(() => {});
}
document.addEventListener("DOMContentLoaded", initPageTelemetry);

// ===== Live results (Firestore): the index Live Results button and liveResults.html =====
// The capture page writes one document per event (events/{hexKey}): status, at, view (standings as JSON).
const LiveResults = {
  _p: null,

  _load(src) {
    return new Promise((ok, bad) => {
      const el = document.createElement("script");
      el.src = src; el.onload = ok; el.onerror = () => bad(new Error("Could not load " + src));
      document.head.appendChild(el);
    });
  },

  // Loads the Firebase SDK and firebaseConfig.js on first use, so pages that never show live results pay nothing
  init() {
    return this._p || (this._p = (async () => {
      const V = "https://www.gstatic.com/firebasejs/10.14.1/firebase-";
      if (!window.firebase) await this._load(V + "app-compat.js");
      if (!firebase.firestore) await this._load(V + "firestore-compat.js");
      if (!window.FIREBASE_CONFIG) await this._load("firebaseConfig.js");
      const c = window.FIREBASE_CONFIG;
      if (!c || !c.apiKey || /PASTE/.test(c.apiKey)) throw new Error("Live results are not configured");
      if (!firebase.apps.length) firebase.initializeApp(c);
      return firebase.firestore();
    })().catch(e => { this._p = null; throw e; }));
  },

  // cb(list) on every change: [{ id, final, at, view }], live events first. Events drop off after 24h (live) / 12h (final).
  // Resolves to an unsubscribe function.
  watch(cb, onError) {
    return this.init().then(db => db.collection("events")
      .where("status", "in", ["In Progress", "Closing", "Closed"])
      .onSnapshot(snap => {
        const now = Date.now();
        cb(snap.docs.map(d => {
          const x = d.data(); let view = null;
          try { view = JSON.parse(x.view); } catch (e) {}
          return { id: d.id, final: x.status === "Closed", at: Number(x.at) || 0, view };
        }).filter(e => e.view && Array.isArray(e.view.rows) && e.at && now - e.at < (e.final ? 12 : 24) * 3600e3)
          .sort((a, b) => a.final - b.final || b.at - a.at));
      }, onError || (e => console.warn("Live results:", e))));
  },

  // The signed-in member's name (from the main site login), used to highlight their row
  me() { try { return String((JSON.parse(localStorage.getItem("SMMC_USER") || "null") || {}).name || "").trim().toLowerCase(); } catch (e) { return ""; } },

  cardHTML(e) {
    const v = e.view, n = Number(v.races) || 0, me = this.me();
    const isMe = r => me && String(r.member).trim().toLowerCase() === me;
    const adj = a => a > 0 ? "+" + a : a < 0 ? String(a) : "";
    const mine = v.rows.find(isMe), sent = v.status === "sent";
    const ord = i => { const j = i % 10, k = i % 100; return i + (j === 1 && k !== 11 ? "st" : j === 2 && k !== 12 ? "nd" : j === 3 && k !== 13 ? "rd" : "th"); };
    const pills = !mine ? "" : `<div class="live-pills"><span class="live-pill"><small>Position</small>${mine.pos ? ord(mine.pos) : "–"}<small>of ${v.rows.length}</small></span>` +
      (v.handicaps && mine.hcap != null ? `<span class="live-pill"><small>${sent ? "Final handicap" : "Current handicap"}</small>${escapeHtml(mine.hcap)}${mine.adj ? `<span class="adj">${adj(mine.adj)}</span>` : ""}</span>` : "") + "</div>";
    const cols = Math.max(n, ...v.rows.map(r => (r.scores || []).length), 0);
    const t = e.at ? new Date(e.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    let h = `<section class="live-card glass">
      <div class="live-head">
        <h3>${escapeHtml(v.title || "Race results")}</h3>
        <span class="live-chip ${e.final ? "final" : "live"}">${e.final ? "FINAL" : "LIVE"}</span>
        <div class="live-meta">${escapeHtml(v.date || "")}${v.date ? " · " : ""}${n ? n + (n === 1 ? " race" : " races") + " sailed" : "Waiting for the first race"}${t ? " · updated " + t : ""}</div>
      </div>${pills}
      <div class="live-wrap"><table class="live-table"><thead><tr><th class="pos">Pos</th><th class="who">Sailor</th><th>Net</th>`;
    for (let i = 1; i <= cols; i++) h += `<th>R${i}</th>`;
    if (v.handicaps) h += `<th>${sent ? "Final hcap" : "Next hcap"}</th>`;
    h += "</tr></thead><tbody>";
    v.rows.forEach(r => {
      h += `<tr${isMe(r) ? ' class="me"' : ""}><td class="pos">${r.pos == null ? "–" : escapeHtml(r.pos)}</td>
        <td class="who"><small>${escapeHtml(r.sail)}</small>${escapeHtml(r.member)}</td>
        <td class="net">${r.net == null ? "–" : escapeHtml(r.net)}</td>`;
      for (let i = 0; i < cols; i++) {
        const x = (r.scores || [])[i];
        h += `<td${typeof x === "string" ? ' class="code"' : ""}>${x == null ? "" : escapeHtml(x)}</td>`;
      }
      if (v.handicaps) h += `<td>${r.hcap == null ? "" : escapeHtml(r.hcap)}${r.adj ? `<span class="adj">${adj(r.adj)}</span>` : ""}</td>`;
      h += "</tr>";
    });
    return h + "</tbody></table></div></section>";
  }
};

// Utilities
const ROLE_RANK = JSON.parse(localStorage.getItem("SMMC_ROLES") || "null") || { viewer: 1, coord: 2, editor: 3, admin: 4 };
async function refreshRoles() {          // ranks are configured in Users > Access > Roles
  if (!localStorage.getItem(TOKEN_KEY) || Date.now() - Number(localStorage.getItem("SMMC_ROLES_AT") || 0) < 3600000) return;
  try {
    const d = await gw({ action: "getRoles" }), r = {};
    d.roles.filter(x => x.active).forEach(x => r[x.role] = x.rank);
    localStorage.setItem("SMMC_ROLES", JSON.stringify(r)); localStorage.setItem("SMMC_ROLES_AT", String(Date.now()));
    Object.keys(ROLE_RANK).forEach(k => delete ROLE_RANK[k]); Object.assign(ROLE_RANK, r); applyRoles();
  } catch (e) {}
}
document.addEventListener("DOMContentLoaded", refreshRoles);
function applyRoles() {
  const r = ROLE_RANK[(JSON.parse(localStorage.getItem("SMMC_USER") || "{}")).role] || 0;
  document.querySelectorAll("[data-min-role]").forEach(el => { if (r < ROLE_RANK[el.dataset.minRole]) el.style.display = "none"; });
}
document.addEventListener("DOMContentLoaded", applyRoles);

function fmtTime(iso){
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    const yyyy = d.getFullYear();
    const MM = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${yyyy}/${MM}/${dd} ${hh}:${mm}`;
}

function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    return String(str).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#039;");
}

// Account badge (top-right of .nav-glass)
const Account = {
  mount() {
    const hdr = document.querySelector(".nav-glass");
    if (!hdr || hdr.querySelector(".acct")) return;
    const u = JSON.parse(localStorage.getItem("SMMC_USER") || "null");
    if (!u) return;
    const src = (u.name || u.email || "?").trim();
    const parts = src.split(/[\s@.]+/).filter(Boolean);
    const ini = ((parts[0]?.[0] || "?") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase();
    const role = u.role || "viewer", lvl = ROLE_RANK[role] || 0;
    const cap = role.charAt(0).toUpperCase() + role.slice(1);
    const el = document.createElement("div");
    el.className = "acct"; el.tabIndex = 0;
    el.innerHTML = `
      <div class="acct-icon">${escapeHtml(ini)}</div>
      <div class="acct-card">
        <strong>${escapeHtml(u.name || "—")}</strong>
        <div><span>Email</span>${escapeHtml(u.email || "—")}</div>
        <div><span>Role</span>${escapeHtml(cap)}</div>
        <div><span>Access</span>Level ${lvl} of ${Math.max(...Object.values(ROLE_RANK))}</div>
        <a href="#" onclick="logout();return false;">Sign out</a>
      </div>`;
    hdr.appendChild(el);
  }
};
document.addEventListener("DOMContentLoaded", () => Account.mount());

const _acctCss = document.createElement("style");
_acctCss.textContent = `
.acct{position:relative;padding-left:12px;flex:none}
.nav-glass .nav-links,.nav-glass .nav-toggle{margin-left:auto}
.acct-icon{width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;
  font-size:13px;font-weight:700;cursor:pointer;background:rgba(255,255,255,.15);border:1px solid rgba(255,255,255,.3);color:#fff}
.acct-card{display:none;position:absolute;right:0;top:100%;min-width:230px;padding:12px 14px;border-radius:10px;z-index:1000;
  background:#12304a;border:1px solid rgba(255,255,255,.2);box-shadow:0 8px 24px rgba(0,0,0,.4);font-size:13px;color:#fff}
.acct:hover .acct-card,.acct:focus-within .acct-card{display:block}
.acct-card strong{display:block;font-size:14px;margin-bottom:6px}
.acct-card div{margin:3px 0}
.acct-card span{display:inline-block;width:56px;opacity:.6}
.acct-card a{display:block;margin-top:8px;color:#ff8b8b;font-size:12px}`;
document.head.appendChild(_acctCss);