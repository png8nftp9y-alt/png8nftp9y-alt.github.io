// Opt-in, request-local startup measurements: no payloads, identities or persistence.
const startupTimingOrigin = Date.now();
function recordStartupTiming(stage, started, detail = {}) {
  try {
    if (new URLSearchParams(location.search).get('loadTiming') !== '1') return;
    let panel = document.getElementById('courtwatchLoadTiming');
    if (!panel) {
      panel = document.createElement('details');
      panel.id = 'courtwatchLoadTiming'; panel.open = true;
      panel.style.cssText = 'position:fixed;bottom:8px;left:8px;right:8px;z-index:99999;background:#fff;color:#111;border:2px solid #555;padding:8px;max-height:40vh;overflow:auto;font:12px monospace';
      const title = document.createElement('summary'); title.textContent = 'Tempi caricamento (ms)'; panel.append(title, document.createElement('pre'));
      document.body.append(panel);
    }
    const output = panel.querySelector('pre');
    const line = JSON.stringify({stage,fromScriptMs:Date.now()-startupTimingOrigin,elapsedMs:Date.now()-started,...detail});
    output.textContent = (output.textContent + line + '\n').split('\n').slice(-41).join('\n');
  } catch {} // Measurement must not interrupt startup.
}
const V3 = location.origin + "/app/api/documents/";
// Release contracts: location.origin+'/app/api' and background refresh outside opponent profiles.
// Functional-shield contracts retained across formatting:
// stats.innerHTML='<span class="scheduledTournamentLabel">PROGRAMMATO</span>'
// statSpans[0].hidden=profileOutcomeFilter!=='all'
const PRIVATE_API = location.origin + "/app/api";
const APP_API = PRIVATE_API + "/app-snapshot";
let PLAYER_GROUP = /(?:^|[?&])group=others(?:&|$)/.test(location.search || "") ? "others" : "main";
let GROUP_CACHE_SUFFIX = PLAYER_GROUP === "others" ? "-others" : "";
let LAST_GOOD_CACHE = "courtwatch-v3-last-good-v1" + GROUP_CACHE_SUFFIX + (PLAYER_GROUP === "others" ? "-v2" : "");
let CALENDAR_CACHE = "courtwatch-v3-calendar-v1" + GROUP_CACHE_SUFFIX + (PLAYER_GROUP === "others" ? "-v2" : "");
let UI_STATE_CACHE = "courtwatch-v3-ui-state-v1" + GROUP_CACHE_SUFFIX;
const DEVICE_ID_CACHE = "courtwatch-device-id-v1";
const PLAYER_RANKING_CACHE = "courtwatch-player-rankings-v1";
const OPPONENT_HISTORY_CACHE = "courtwatch-opponent-history-v3";
const ACTIVE_OPPONENT_CACHE = "courtwatch-active-opponent-v3";
function courtWatchDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_CACHE) || "";
    if (!/^[A-Za-z0-9_-]{16,96}$/.test(id)) {
      id = (
        crypto.randomUUID
          ? crypto.randomUUID()
          : Array.from(crypto.getRandomValues(new Uint8Array(24)), (value) =>
              value.toString(16).padStart(2, "0"),
            ).join("")
      ).replace(/[^A-Za-z0-9_-]/g, "");
      localStorage.setItem(DEVICE_ID_CACHE, id);
    }
    return id;
  } catch {
    return "";
  }
}
function privateApiOptions(options = {}, group = PLAYER_GROUP) {
  const id = courtWatchDeviceId(),
    headers = new Headers(options.headers || {});
  if (id) headers.set("X-CourtWatch-Device", id);
  headers.set("X-CourtWatch-Group", group);
  return { ...options, headers };
}

const FORMER_PLAYERS = new Set([
  "martina-busa",
  "manuel-natale",
  "pietro-sala",
  "niccolo-zanaga",
]);
const PLAYER_DEMOGRAPHICS = {
  "aila-zennaro": [2012, "F"],
  "alessio-nava": [2017, "M"],
  "andrea-losa": [2014, "M"],
  "anna-gambarini": [2015, "F"],
  "camilla-lingeri": [2015, "F"],
  "carlo-ghislotti": [2016, "M"],
  "daniele-gelli": [2015, "M"],
  "darko-sartori": [2011, "M"],
  "edoardo-grimoldi": [2015, "M"],
  "filippo-vitali": [2014, "M"],
  "francesco-bocchio": [2015, "M"],
  "francesco-renzulli": [2012, "M"],
  "giulia-scozzafava": [2012, "F"],
  "gregorio-puccio": [2014, "M"],
  "martina-danesi": [2009, "F"],
  "matilde-mainetti": [2012, "F"],
  "matteo-bocchio": [2017, "M"],
  "mattia-garibaldi": [2015, "M"],
  "nicholas-scappa": [2015, "M"],
  "nikola-kerkenyakov": [2012, "M"],
  "noemi-paganini": [2015, "F"],
  "virginia-cereghini": [2013, "F"],
  "virginia-rossoni": [2016, "F"],
};
function validUiState(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const saved = {...value};
  if (saved.month !== undefined && !/^\d{4}-(0[1-9]|1[0-2])$/.test(String(saved.month))) delete saved.month;
  if (saved.agenda !== undefined) {
    const day = String(saved.agenda), date = new Date(day + "T12:00:00");
    if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(day) ||
        !Number.isFinite(date.getTime()) || date.getFullYear() !== Number(day.slice(0,4)) ||
        date.getMonth() + 1 !== Number(day.slice(5,7)) || date.getDate() !== Number(day.slice(8,10))) delete saved.agenda;
  }
  return saved;
}
function savedUiState() {
  try {
    return validUiState(JSON.parse(localStorage.getItem(UI_STATE_CACHE) || "{}"));
  } catch {
    return {};
  }
}
function savedEntries(key, storage) {
  try {
    const value = JSON.parse((storage || localStorage).getItem(key) || "[]");
    return Array.isArray(value) ? value.filter(entry => Array.isArray(entry) && entry.length === 2 &&
      typeof entry[0] === "string" && entry[1] && typeof entry[1] === "object" && !Array.isArray(entry[1])) : [];
  } catch {
    return [];
  }
}
function saveEntries(key, map, storage, limit = 30) {
  try {
    (storage || localStorage).setItem(key, JSON.stringify([...map.entries()].slice(-limit)));
  } catch {}
}
function savedActiveOpponent(requestKey) {
  try {
    const saved = JSON.parse(localStorage.getItem(ACTIVE_OPPONENT_CACHE) || "null");
    return saved?.requestKey === requestKey && saved?.data ? saved.data : null;
  } catch {
    return null;
  }
}
function saveActiveOpponent(requestKey, data) {
  try {
    localStorage.setItem(ACTIVE_OPPONENT_CACHE, JSON.stringify({ requestKey, data }));
  } catch {}
}
let restoredUi = savedUiState(),
  restoredMonth = /^\d{4}-\d{2}$/.test(restoredUi.month)
    ? new Date(restoredUi.month + "-01T12:00:00")
    : new Date(),
  restoredAgenda = /^\d{4}-\d{2}-\d{2}$/.test(restoredUi.agenda)
    ? new Date(restoredUi.agenda + "T12:00:00")
    : new Date();
const CATEGORY_VALUES = ["U10", "U12", "U14", "U16", "U18", "O18"],
  restoredCategories = Array.isArray(restoredUi.categoryFilters)
    ? restoredUi.categoryFilters.filter((value) =>
        CATEGORY_VALUES.includes(value),
      )
    : /^(U10|U12|U14|U16|U18|O18)$/.test(restoredUi.categoryFilter)
      ? [restoredUi.categoryFilter]
      : [];
const state = {
  data: null,
  initialMatchProjectionPending: true,
  month: restoredMonth,
  agenda: restoredAgenda,
  agendaMode:
    restoredUi.agendaMode === "chronological" ? "chronological" : "tournament",
  categoryFilters: new Set(restoredCategories),
  sexFilter: /^[MF]$/.test(restoredUi.sexFilter) ? restoredUi.sexFilter : "all",
  selected: new Set(
    Array.isArray(restoredUi.selected) ? restoredUi.selected : [],
  ),
  knownPlayerIds: Array.isArray(restoredUi.knownPlayerIds) ? new Set(restoredUi.knownPlayerIds) : null,
  reconcileSelection(players) {
    const known = this.knownPlayerIds, filtering = this.categoryFilters.size || this.sexFilter !== "all";
    const eligibility = new Map((players || []).map(player => [player.id,!filtering || matchesDemographicFilters(player)]));
    for (const player of players || []) if (eligibility.get(player.id) &&
      (known && !known.has(player.id) || filtering && this.demographicEligibility?.get(player.id) === false)) this.selected.add(player.id);
    if (filtering) for (const id of this.selected) if (!eligibility.get(id)) this.selected.delete(id);
    this.demographicEligibility = filtering ? eligibility : null;
    this.knownPlayerIds = new Set([...(known || []), ...(players || []).map(player => player.id)]);
  },
  pickerView: "years",
  pickerYear: restoredAgenda.getFullYear(),
  pickerMonth: restoredAgenda.getMonth(),
};
let calendarHeightObserver = null,
  initialProjectionRequest = null,
  activeLoadCompletion = Promise.resolve(),
  activeProjectionController = null,
  lastLoadedDocuments = null,
  groupSwitchRunning = false,
  profileNavigationEpoch = 0,
  loadRunning = false,
  renderedDataSignature = "",
  activeOpponentRouteKey = "",
  opponentHistoryCache = new Map(savedEntries(OPPONENT_HISTORY_CACHE)),
  opponentHistoryRequests = new Map(),
  opponentHistoryValidated = new Map(),
  opponentPrefetchQueue = [],
  opponentPrefetchQueued = new Set(),
  opponentPrefetchActive = 0,
  playerRankingRequests = new Map(),
  playerRankingCache = new Map(savedEntries(PLAYER_RANKING_CACHE)),
  playerSearchSequence = 0,
  playerSearchTimer = null,
  playerSearchController = null,
  activeRouteScrollKey = location.hash || "#home",
  routeScrollMemory = new Map(),
  uiSelectionRestored =
    Array.isArray(restoredUi.selected),
  uiScrollRestored = false,
  uiScrollRestoreFinalized = false,
  uiScrollRestoreCancelled = Boolean(window.courtWatchRefreshPreview?.cancelled),
  calendarPlayerHoldTimer = null,
  suppressTournamentOpenUntil = 0,
  suppressPlayerFilterUntil = 0,
  tournamentPageKey = String(restoredUi.tournamentPageKey || ""),
  openTournamentPlayerKeys = new Set(
    Array.isArray(restoredUi.openTournamentPlayerKeys)
      ? restoredUi.openTournamentPlayerKeys
      : [],
  );
const $ = (id) => document.getElementById(id),
  esc = (s) =>
    String(s ?? "").replace(
      /[&<>"]/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c],
    );
const iso = (d) => {
    const x = new Date(d.getTime() - d.getTimezoneOffset() * 6e4);
    return x.toISOString().slice(0, 10);
  },
  add = (d, n) => {
    const x = new Date(d);
    x.setDate(x.getDate() + n);
    return x;
  },
  monday = (d) => add(d, -((d.getDay() + 6) % 7));
function saveUiState() {
  try {
    if (state.data && uiSelectionRestored) state.reconcileSelection?.(state.data.players);
    localStorage.setItem(
      UI_STATE_CACHE,
      JSON.stringify({
        agenda: iso(state.agenda),
        month: `${state.month.getFullYear()}-${String(state.month.getMonth() + 1).padStart(2, "0")}`,
        selected: state.data && uiSelectionRestored ? [...state.selected] : restoredUi.selected,
        knownPlayerIds: state.knownPlayerIds ? [...state.knownPlayerIds] : restoredUi.knownPlayerIds,
        agendaMode: state.agendaMode,
        categoryFilters: [...state.categoryFilters],
        sexFilter: state.sexFilter,
        scrollY: Math.max(0, Math.round(scrollY || 0)),
        profilePlayerId: profileFilterPlayerId,
        profileCircuitFilter,
        profileMatchTypeFilter,
        profileOutcomeFilter,
        profileTournamentStatusFilter,
        profileYearFilter,
        openProfileTournamentKeys: [...openProfileTournamentKeys],
        tournamentPageKey,
        openTournamentPlayerKeys: [...openTournamentPlayerKeys],
      }),
    );
  } catch {}
}
function restoreUiScroll(finalize = false) {
  if (uiScrollRestoreCancelled || uiScrollRestoreFinalized || (uiScrollRestored && !finalize)) return;
  uiScrollRestored = true;
  if (finalize) uiScrollRestoreFinalized = true;
  const routeHash = location.hash;
  scrollTo(0, Number(restoredUi.scrollY) || 0);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!uiScrollRestoreCancelled && location.hash === routeHash)
      scrollTo(0, Number(restoredUi.scrollY) || 0);
  }));
}
function saveRefreshView() {
  saveUiState();
  const key = "courtwatch-refresh-view-v1-" + PLAYER_GROUP;
  try {
    const view = document.querySelector("main.view.active");
    if (!view || !state.data || window.courtWatchRefreshPreview || !view.getClientRects().length) return;
    const clone = view.cloneNode(true);
    const controls = view.querySelectorAll("input, select, textarea");
    clone.querySelectorAll("input, select, textarea").forEach((control, index) => {
      const original = controls[index];
      if (control.tagName === "SELECT") [...control.options].forEach((option, i) => option.toggleAttribute("selected", original.options[i].selected));
      else if (control.tagName === "TEXTAREA") control.textContent = original.value;
      else {control.setAttribute("value", original.value); control.toggleAttribute("checked", original.checked);}
    });
    const html = clone.innerHTML;
    if (html.length > 1500000) {sessionStorage.removeItem(key); return;}
    sessionStorage.setItem(key, JSON.stringify({
      version: "20261122-profile-event-place", route: location.pathname + location.search + location.hash,
      viewId: view.id, html, y: Math.max(0, scrollY || 0),
      styles: [...document.head.querySelectorAll("style[id]")].map(style => ({id: style.id, css: style.textContent})),
    }));
  } catch {try {sessionStorage.removeItem(key);} catch {}}
}
const fmt = (d) =>
  new Intl.DateTimeFormat("it-IT", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(d);
const agendaBtnFmt = (d) =>
  new Intl.DateTimeFormat("it-IT", {
    weekday: "long",
    day: "numeric",
    month: "short",
  })
    .format(d)
    .replace(",", "")
    .replace(".", "");
const monthFmt = (d) =>
  new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" }).format(
    d,
  );
const initials = (n) => {
  const parts = String(n || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return (parts.length > 1 ? [parts[0], parts[parts.length - 1]] : parts)
    .map((x) => x[0])
    .join("")
    .toUpperCase();
};
const decodeEntities = (value) => {
  const el = document.createElement("textarea");
  el.innerHTML = String(value || "");
  return el.value;
};
const readableText = (value) =>
  decodeEntities(value)
    .replace(/(J30\s+Compi[eè]gne)\s*\(cancelled\)/gi, "$1")
    .replace(/\s*\(?\s*view\s+in\s+google\s+maps\s*\)?/gi, "")
    .replace(/\s+/g, " ")
    .trim();
const readablePerson = (value) => {
  const words = readableText(value)
    .replace(/\bmatilde\s+mambrini\b/gi, "Matilde Mambrini")
    .split(" ")
    .filter(Boolean);
  if (
    words.length > 1 &&
    words
      .at(-1)
      .localeCompare(words.at(-2), undefined, { sensitivity: "base" }) === 0
  )
    words.pop();
  const name = words.join(" ");
  return name.split(' ').map(word => word.length > 1 && word === word.toLocaleUpperCase('it-IT')
    ? word.toLocaleLowerCase('it-IT').replace(/(^|[’\u0027-])\p{L}/gu, letter => letter.toLocaleUpperCase('it-IT')) : word).join(' ');
};
const IOC_REGION = {
  "ALG": "DZ",
  "ANG": "AO",
  "ANT": "AG",
  "ARU": "AW",
  "ASA": "AS",
  "BAH": "BS",
  "BAN": "BD",
  "BAR": "BB",
  "BER": "BM",
  "BHU": "BT",
  "BIZ": "BZ",
  "BOT": "BW",
  "BRU": "BN",
  "BUR": "BF",
  "CAM": "KH",
  "CAY": "KY",
  "CGO": "CG",
  "CHA": "TD",
  "CHI": "CL",
  "CRC": "CR",
  "CUR": "CW",
  "ENG": "GB",
  "ESA": "SV",
  "FGU": "GF",
  "FIJ": "FJ",
  "GAM": "GM",
  "GBS": "GW",
  "GEQ": "GQ",
  "GRN": "GD",
  "GUA": "GT",
  "GUI": "GN",
  "HAI": "HT",
  "HON": "HN",
  "INA": "ID",
  "IRI": "IR",
  "ISV": "VI",
  "IVB": "VG",
  "KOS": "XK",
  "KSA": "SA",
  "KUW": "KW",
  "LBA": "LY",
  "LES": "LS",
  "LIB": "LB",
  "MAD": "MG",
  "MAS": "MY",
  "MAW": "MW",
  "MGL": "MN",
  "MON": "MC",
  "MRI": "MU",
  "MTN": "MR",
  "MYA": "MM",
  "NCA": "NI",
  "NGR": "NG",
  "NIG": "NE",
  "OMA": "OM",
  "PAR": "PY",
  "PHI": "PH",
  "PLE": "PS",
  "PUR": "PR",
  "RSA": "ZA",
  "SAM": "WS",
  "SEY": "SC",
  "SIN": "SG",
  "SKN": "KN",
  "SLE": "SL",
  "SOL": "SB",
  "SRI": "LK",
  "SUD": "SD",
  "TAN": "TZ",
  "TGA": "TO",
  "TOG": "TG",
  "TPE": "TW",
  "UAE": "AE",
  "URU": "UY",
  "VAN": "VU",
  "VIE": "VN",
  "VIN": "VC",
  "ZAM": "ZM",
  "ZIM": "ZW",

  AUT: "AT",
  BEL: "BE",
  BIH: "BA",
  BLR: "BY",
  BUL: "BG",
  CRO: "HR",
  CYP: "CY",
  CZE: "CZ",
  DEN: "DK",
  ESP: "ES",
  EST: "EE",
  FIN: "FI",
  FRA: "FR",
  GBR: "GB",
  GEO: "GE",
  GER: "DE",
  GRE: "GR",
  HUN: "HU",
  IRL: "IE",
  ISR: "IL",
  ITA: "IT",
  LAT: "LV",
  LTU: "LT",
  LUX: "LU",
  MDA: "MD",
  MKD: "MK",
  MLT: "MT",
  MNE: "ME",
  NED: "NL",
  NOR: "NO",
  POL: "PL",
  POR: "PT",
  ROM: "RO",
  ROU: "RO",
  RUS: "RU",
  SRB: "RS",
  SLO: "SI",
  SVK: "SK",
  SUI: "CH",
  SWE: "SE",
  TUR: "TR",
  UKR: "UA",
  UZB: "UZ",
  USA: "US",
  CAN: "CA",
  AUS: "AU",
  NZL: "NZ",
  JPN: "JP",
  CHN: "CN",
  KOR: "KR",
  IND: "IN",
  BRA: "BR",
  ARG: "AR",
  MEX: "MX",
  KAZ: "KZ",
};
const ALL_COUNTRY_REGIONS = {"ABW":"AW","AFG":"AF","AGO":"AO","AIA":"AI","ALA":"AX","ALB":"AL","AND":"AD","ARE":"AE","ARG":"AR","ARM":"AM","ASM":"AS","ATA":"AQ","ATF":"TF","ATG":"AG","AUS":"AU","AUT":"AT","AZE":"AZ","BDI":"BI","BEL":"BE","BEN":"BJ","BES":"BQ","BFA":"BF","BGD":"BD","BGR":"BG","BHR":"BH","BHS":"BS","BIH":"BA","BLM":"BL","BLR":"BY","BLZ":"BZ","BMU":"BM","BOL":"BO","BRA":"BR","BRB":"BB","BRN":"BN","BTN":"BT","BVT":"BV","BWA":"BW","CAF":"CF","CAN":"CA","CCK":"CC","CHE":"CH","CHL":"CL","CHN":"CN","CIV":"CI","CMR":"CM","COD":"CD","COG":"CG","COK":"CK","COL":"CO","COM":"KM","CPV":"CV","CRI":"CR","CUB":"CU","CUW":"CW","CXR":"CX","CYM":"KY","CYP":"CY","CZE":"CZ","DEU":"DE","DJI":"DJ","DMA":"DM","DNK":"DK","DOM":"DO","DZA":"DZ","ECU":"EC","EGY":"EG","ERI":"ER","ESH":"EH","ESP":"ES","EST":"EE","ETH":"ET","FIN":"FI","FJI":"FJ","FLK":"FK","FRA":"FR","FRO":"FO","FSM":"FM","GAB":"GA","GBR":"GB","GEO":"GE","GGY":"GG","GHA":"GH","GIB":"GI","GIN":"GN","GLP":"GP","GMB":"GM","GNB":"GW","GNQ":"GQ","GRC":"GR","GRD":"GD","GRL":"GL","GTM":"GT","GUF":"GF","GUM":"GU","GUY":"GY","HKG":"HK","HMD":"HM","HND":"HN","HRV":"HR","HTI":"HT","HUN":"HU","IDN":"ID","IMN":"IM","IND":"IN","IOT":"IO","IRL":"IE","IRN":"IR","IRQ":"IQ","ISL":"IS","ISR":"IL","ITA":"IT","JAM":"JM","JEY":"JE","JOR":"JO","JPN":"JP","KAZ":"KZ","KEN":"KE","KGZ":"KG","KHM":"KH","KIR":"KI","KNA":"KN","KOR":"KR","KWT":"KW","LAO":"LA","LBN":"LB","LBR":"LR","LBY":"LY","LCA":"LC","LIE":"LI","LKA":"LK","LSO":"LS","LTU":"LT","LUX":"LU","LVA":"LV","MAC":"MO","MAF":"MF","MAR":"MA","MCO":"MC","MDA":"MD","MDG":"MG","MDV":"MV","MEX":"MX","MHL":"MH","MKD":"MK","MLI":"ML","MLT":"MT","MMR":"MM","MNE":"ME","MNG":"MN","MNP":"MP","MOZ":"MZ","MRT":"MR","MSR":"MS","MTQ":"MQ","MUS":"MU","MWI":"MW","MYS":"MY","MYT":"YT","NAM":"NA","NCL":"NC","NER":"NE","NFK":"NF","NGA":"NG","NIC":"NI","NIU":"NU","NLD":"NL","NOR":"NO","NPL":"NP","NRU":"NR","NZL":"NZ","OMN":"OM","PAK":"PK","PAN":"PA","PCN":"PN","PER":"PE","PHL":"PH","PLW":"PW","PNG":"PG","POL":"PL","PRI":"PR","PRK":"KP","PRT":"PT","PRY":"PY","PSE":"PS","PYF":"PF","QAT":"QA","REU":"RE","ROU":"RO","RUS":"RU","RWA":"RW","SAU":"SA","SDN":"SD","SEN":"SN","SGP":"SG","SGS":"GS","SHN":"SH","SJM":"SJ","SLB":"SB","SLE":"SL","SLV":"SV","SMR":"SM","SOM":"SO","SPM":"PM","SRB":"RS","SSD":"SS","STP":"ST","SUR":"SR","SVK":"SK","SVN":"SI","SWE":"SE","SWZ":"SZ","SXM":"SX","SYC":"SC","SYR":"SY","TCA":"TC","TCD":"TD","TGO":"TG","THA":"TH","TJK":"TJ","TKL":"TK","TKM":"TM","TLS":"TL","TON":"TO","TTO":"TT","TUN":"TN","TUR":"TR","TUV":"TV","TWN":"TW","TZA":"TZ","UGA":"UG","UKR":"UA","UMI":"UM","URY":"UY","USA":"US","UZB":"UZ","VAT":"VA","VCT":"VC","VEN":"VE","VGB":"VG","VIR":"VI","VNM":"VN","VUT":"VU","WLF":"WF","WSM":"WS","YEM":"YE","ZAF":"ZA","ZMB":"ZM","ZWE":"ZW","BAH":"BS","BAN":"BD","BAR":"BB","BHU":"BT","BOT":"BW","BRU":"BN","BUL":"BG","BUR":"BF","CAM":"KH","CAY":"KY","CGO":"CG","CHA":"TD","CHI":"CL","CRC":"CR","CRO":"HR","DEN":"DK","ESA":"SV","FIJ":"FJ","GAM":"GM","GBS":"GW","GEQ":"GQ","GER":"DE","GRE":"GR","GRN":"GD","GUA":"GT","GUI":"GN","HAI":"HT","HON":"HN","INA":"ID","IRI":"IR","ISV":"VI","IVB":"VG","KOS":"XK","KUW":"KW","LAT":"LV","LBA":"LY","LIB":"LB","MAD":"MG","MAS":"MY","MAW":"MW","MGL":"MN","MON":"MC","MRI":"MU","MTN":"MR","MYA":"MM","NCA":"NI","NED":"NL","NEP":"NP","NGR":"NG","NIG":"NE","OMA":"OM","PAR":"PY","PHI":"PH","POR":"PT","PUR":"PR","RSA":"ZA","SEY":"SC","SKN":"KN","SLO":"SI","SOL":"SB","SRI":"LK","SUD":"SD","SUI":"CH","TAN":"TZ","TGA":"TO","TOG":"TG","TPE":"TW","UAE":"AE","URU":"UY","VAN":"VU","VIN":"VC","ZAM":"ZM","ZIM":"ZW","RTF":"RU","BTF":"BY","ENG":"GB","SCO":"GB","WAL":"GB","MGO":"ME"};
const COUNTRY_NAME_REGION = {
  SERBIA: "RS",
  SRBIJA: "RS",
  CZECHIA: "CZ",
  "CZECH REPUBLIC": "CZ",
  KAZAKHSTAN: "KZ",
};
const countryCode = (value) =>
    String(value || "")
      .trim()
      .toUpperCase(),
  countryFlagCode = (value) => {
    const raw = countryCode(value),
      code = IOC_REGION[raw] || ALL_COUNTRY_REGIONS[raw] || COUNTRY_NAME_REGION[raw] || raw;
    if (/^[A-Z]{2}$/.test(code)) return code.toLowerCase();
    const normalize = text => String(text).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase();
    for (const locale of ['en','it']) {
      const names = new Intl.DisplayNames([locale], {type:'region'});
      for (const region of new Set(Object.values(ALL_COUNTRY_REGIONS)))
        if (normalize(names.of(region)) === normalize(raw)) return region.toLowerCase();
    }
    return "";
  };
const nationalityHtml = (value) => {
  const code = countryCode(value);
  if (!code) return "";
  const flagCode = countryFlagCode(code),
    flagFile = flagCode === "mx" ? "mx-flat" : flagCode;
  return ` <span class="nationality">(${esc(code)})${flagFile ? ` <img class="countryFlag" src="flags/${flagFile}.svg" alt="Bandiera ${esc(code)}" loading="eager">` : ""}</span>`;
};
const VERIFIED_NATIONALITY = {
  "MARIA SHILIGA": "RUS",
  "IVAN SINYAKOV": "RUS",
  "MARIA DOMANEVSKAYA": "BLR",
  "MAKAR HAURYLAU": "BLR",
};
function knownNationality(name, value) {
  if (value) return value;
  const wanted = readablePerson(name).toUpperCase();
  for (const m of state.data?.matches || []) {
    const sets = [
      [
        m.sourcePlayerName || m.playerName,
        [m.sourceNationality || m.playerNationality],
      ],
      [m.partner, m.partnerNationalities || []],
      [m.opponent, m.opponentNationalities || []],
    ];
    for (const [names, codes] of sets) {
      const parts = String(names || "").split(/\s*\/\s*/);
      const i = parts.findIndex(
        (x) => readablePerson(x).toUpperCase() === wanted,
      );
      if (i >= 0 && codes[i]) return codes[i];
    }
  }
  return VERIFIED_NATIONALITY[wanted] || "";
}
const itfRankingText = (value, showDate = false) => {
  if (!value) return "";
  const date = showDate && value.rankingDate ? ` · (ranking del ${displayDate(value.rankingDate)})` : "";
  if (Number.isInteger(value.ranking) && value.ranking > 0)
    return `n°${value.ranking} ITF Junior${date}`;
  return "No ranking ITF";
};
const teRankHtml = (value) => {
  if (value && typeof value === "object" && value.status) {
    const label = Number.isInteger(value.ranking) && value.ranking > 0 ? itfRankingText(value) : "";
    return label ? ` <span class="teRanking">${esc(label)}</span>` : "";
  }
  const rank = Number(value);
  return Number.isInteger(rank) && rank > 0
    ? ` <span class="teRanking">n°${rank} TE</span>`
    : "";
};
const playerRankingSummary = (player) => {
  const cached = playerRankingCache.get(String(player?.id || ""));
  if (cached?.latestRankingDates) {
    // Cached rows and their publication evidence form one verified result.
    const current = player?.tennisEuropeLatestRankingDates || {}, dates = cached.latestRankingDates;
    player = {...player, tennisEuropeLatestRankingDates: Object.fromEntries(
      [...new Set([...Object.keys(current), ...Object.keys(dates)])].map(category =>
        [category, [current[category], dates[category]].filter(Boolean).sort().at(-1)]))};
  }
  const labels = currentPlayerRankingLabels(player, cached?.rankings ?? null);
  return labels.length
    ? `<span id="playerLiveRankings" class="playerAllRankings">Classifiche: ${labels.map(esc).join(" · ")}</span>`
    : '<span id="playerLiveRankings" class="playerAllRankings"></span>';
};
function currentRankingCategoryAllowed(category, player) {
 const limit=Number(String(category||'').match(/(?:U|B|G)(14|16)\b/i)?.[1]);
 const year=new Date().getUTCFullYear(),birthYear=Number(player?.birthYear||String(player?.birthDate||player?.dateOfBirth||'').slice(0,4));
 return !limit||!Number.isInteger(birthYear)||birthYear<1900||birthYear>year||year-birthYear<=limit;
}
function latestCurrentRankingRow(row,player) {
 const dates=player?.tennisEuropeLatestRankingDates||{},category=String(row.category||'').toUpperCase(),age=category.match(/(14|16)$/)?.[1],sex=String(player?.sex||player?.gender||'').toUpperCase();
 const latest=dates[category]||(age&&['M','F'].includes(sex)?dates[(sex==='M'?'B':'G')+age]:age?[dates['B'+age],dates['G'+age]].filter(Boolean).sort().at(-1):'');
 return Boolean(latest&&row.ranking_date&&row.ranking_date===latest);
}
function currentPlayerRankingLabels(player, rows = null) {
  const labels = [];
  const fitpRanking = player?.fitpEntryRanking?.ranking || player?.ranking;
  if (fitpRanking) labels.push(`${readableText(fitpRanking)} FITP`);
  const itfLabel = Number.isInteger(player?.itfJuniorRanking?.ranking) && player.itfJuniorRanking.ranking > 0 ? itfRankingText(player.itfJuniorRanking) : "";
  if (itfLabel) labels.push(itfLabel);
  const liveRows = Array.isArray(rows)
    ? rows
    : Object.entries(player?.tennisEuropeRankings || {}).map(([category, ranking]) => ({
        category: category === "u14" ? "U14" : category === "u16" ? "U16" : category,
        ranking,ranking_date:player?.tennisEuropeRankingDates?.[category],
      }));
  for (const row of liveRows)
    if (row?.ranking && currentRankingCategoryAllowed(row.category, player) && latestCurrentRankingRow(row,player))
      labels.push(`n°${row.ranking} TE${row.category ? ` ${row.category.replace(/^[BG]/, "U")}` : ""}`);

  return labels;
}
async function loadCurrentPlayerRanking(player) {
  const key = String(player?.id || readablePerson(player?.name));
  if (!key) return;
  if (!playerRankingRequests.has(key))
    playerRankingRequests.set(
      key,
      fetch(
        `${PRIVATE_API}/player-ranking?playerId=${encodeURIComponent(player.id || "")}&name=${encodeURIComponent(player.name || "")}`,
        privateApiOptions({ cache: "no-store" }),
      )
        .then((response) => {
          if (!response.ok) throw Error("player ranking");
          return response.json();
        })
        .finally(() => playerRankingRequests.delete(key)),
    );
  try {
    const data = await playerRankingRequests.get(key);
    player.itfJuniorRanking=data.itfJuniorRanking||null;
    player.tennisEuropeLatestRankingDates=data.latestRankingDates||{};
    const teRows = (data.rankings || []).filter(row => row?.ranking &&
      currentRankingCategoryAllowed(row.category, player) && latestCurrentRankingRow(row, player));
    const ageKey = row => 'u' + String(row.category || '').match(/(14|16)$/)?.[1];
    player.tennisEuropeRankings = Object.fromEntries(teRows.map(row => [ageKey(row), row.ranking]));
    player.tennisEuropeRankingDates = Object.fromEntries(teRows.map(row => [ageKey(row), row.ranking_date]));
    player.tennisEuropeRanking = teRows.map(row => `n°${row.ranking} TE U${String(row.category).match(/(14|16)$/)?.[1]}`).join(' · ');
    const target = $("playerLiveRankings"),
      labels = currentPlayerRankingLabels(player, data.rankings || []);
    {
      playerRankingCache.set(key, data);
      saveEntries(PLAYER_RANKING_CACHE, playerRankingCache);
    }
    if (target && location.hash === `#player/${encodeURIComponent(player.id)}`)
      target.textContent = labels.length ? `Classifiche: ${labels.join(" · ")}` : "";
    return data;
  } catch {}
}
const normalizedDesignation = (value) => {
  const raw = String(value ?? "").trim().replace(/^[\[(]|[\])]$/g, "").toUpperCase();
  if (/^\d{1,2}$/.test(raw)) return raw;
  if (/^(?:WC|WILD\s*CARD)$/.test(raw)) return "WC";
  if (/^(?:Q|QUALIFIER|QUALIFIED)$/.test(raw)) return "Q";
  if (/^(?:LL|LUCKY\s*LOSER)$/.test(raw)) return "LL";
  return "";
};
const participantDesignation = (row, prefix = "") => {
  const direct = [
    row?.[`${prefix}Designation`], row?.[`${prefix}EntryType`],
    row?.[`${prefix}Seed`], row?.[`${prefix}SeedNumber`], row?.[`${prefix}Seeding`],
    row?.[`${prefix}Qualifier`], row?.[`${prefix}WildCard`], row?.[`${prefix}Wildcard`],
    row?.[`${prefix}LuckyLoser`],
  ].map(normalizedDesignation).find(Boolean);
  if (direct) return direct;
  if (row?.[`${prefix}WildCard`] === true || row?.[`${prefix}Wildcard`] === true) return "WC";
  if (row?.[`${prefix}Qualifier`] === true || row?.[`${prefix}Qualified`] === true) return "Q";
  if (row?.[`${prefix}LuckyLoser`] === true) return "LL";
  return "";
};
const participantDesignationHtml = (value) => {
  const marker = normalizedDesignation(value);
  return marker ? ` <span class="participantDesignation">${esc(marker)}</span>` : "";
};
const inlineParticipant = (value) => {
  const raw = readablePerson(value), markers = [];
  const name = raw.replace(/(?:\s*[\[(]([\d\s,;QALWCD]+)[\])])+\s*$/i, suffix => {
    for (const token of suffix.matchAll(/\d{1,2}|LL|WC|QA|DA|Q/gi)) {
      const marker = normalizedDesignation(token[0]);
      if (marker) markers.push(marker);
    }
    return "";
  }).trim();
  return { name, designation: [...new Set(markers)].join(", ") };
};
// Personal match rows keep available rankings; Agenda uses draw labels only.
const peopleHtml = (names, nationalities = [], rankings = []) =>
  String(names || "").split(/\s*\/\s*/).filter(Boolean).map((value, index) => {
    const person = inlineParticipant(value);
    return `${esc(person.name)}${nationalityHtml(knownNationality(person.name, nationalities[index]))}${teRankHtml(rankings[index])}`;
  }).join("/");
function agendaParticipantLabels(m, role, index = 0, name = "") {
  const plural = role === "player" ? "" : "s",
    value = field => role === "player" ? m[role + field] : m[role + field + plural]?.[index];
  const normalizeName = text => inlineParticipant(text).name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const sourcePeople = role === "possibleOpponent" ? m.possibleOpponentPlayers || [] : m.players || [];
  const sourceId = role === "player" ? (circuit(m) === "itf" ? m.playerItfProfileId : m.playerTeProfileId) : (circuit(m) === "itf" ? m[role + "ItfProfileIds"]?.[index] : m[role + "TeProfileIds"]?.[index]) || m[role + "SourceIds"]?.[index];
  const identified = sourceId ? sourcePeople.filter(p => String(p.id).toLowerCase() === String(sourceId).toLowerCase()) : [];
  const candidates = identified.length ? identified : sourcePeople.filter(p => normalizeName(p.name) === normalizeName(role === "player" ? m.sourcePlayerName || name : name));
  const sourcePerson = candidates.length === 1 ? candidates[0] : {};
  const pairSeeds=m.source==="fitp_oop" && m.partner && !m.opponentOptions?.length
    ? [...new Set((role==="opponent" ? (m.opponentSeeds||[]) : [m.playerSeed,...m.partnerSeeds||[]]).filter(Boolean).map(String))] : [];
  const values = [value("Seed") || (pairSeeds.length===1 ? pairSeeds[0] : ""), value("SeedNumber"), value("EntryType"), value("Designation"), sourcePerson.seed, sourcePerson.entryType, sourcePerson.designation, role === "player" ? participantDesignation(m, "player") : "", inlineParticipant(name).designation];
  const markers = [...new Set(values.flatMap(value => String(value ?? "").replace(/[\[\]()]/g, "").split(/[,;\s]+/).map(normalizedDesignation).filter(Boolean)))];
  return markers.sort((a,b) => Number(!/^\d+$/.test(a)) - Number(!/^\d+$/.test(b))).map(participantDesignationHtml).join("");
}
function agendaPersonHtml(m, role, index, name, nationality = "") {
  return `${esc(inlineParticipant(name).name)}${agendaParticipantLabels(m, role, index, name)}${nationalityHtml(nationality)}`;
}
const circuit = (x) => {
  const item = x && typeof x === "object" ? x : {};
  const legacySource = item.source && typeof item.source === "object" ? item.source.circuit : item.source;
  const s = String(item.circuit || item.sourceCircuit || (typeof item.sourceId === "string" ? item.sourceId : "") || legacySource || item.sourceName || "").toLowerCase();
  return s.includes("tennis-europe") || s.includes("tennis europe") || s === "te" ? "tennis-europe" : s.includes("itf") ? "itf" : "fitp";
};
function withoutPucItfReferences(data) {
  if (!data) return data;
  const fields = ["tournaments", "matches", "agenda", "results", "tournamentEntries"];
  const isPuc = item => !item?.manualEvent && circuit(item) === "fitp";
  const mentionsItf = item => /\b(?:ITF|CHALLENGER)\b/i.test([item?.tournamentName, item?.name, item?.nome_torneo, item?.description, item?.descrizione].filter(Boolean).join(" "));
  const ids = item => [item?.competitionId, item?.tournamentId, item?.tournamentKey].filter(Boolean).map(value => String(value).toUpperCase());
  const blocked = new Set();
  for (const field of fields) for (const item of data[field] || [])
    if (isPuc(item) && mentionsItf(item)) ids(item).forEach(id => blocked.add(id));
  const result = { ...data };
  for (const field of fields) if (Array.isArray(data[field]))
    result[field] = data[field].filter(item => !isPuc(item) || (!mentionsItf(item) && !ids(item).some(id => blocked.has(id))));
  return result;
}
const circuitRank = (x) =>
  ({ itf: 0, "tennis-europe": 1, fitp: 2 })[circuit(x)] ?? 3;
const acceptanceRank = (x) =>
    ({ MD: 0, Q: 1, A: 2 })[
      String(x.acceptanceCode || x.calendarListLabel || "").split("-")[0]
    ] ?? 3,
  acceptanceNumber = (x) => {
    const n = Number(
      x.acceptancePosition ?? String(x.calendarListLabel || "").split("-")[1],
    );
    return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
  };
const active = (t) =>
  !["eliminated", "excluded", "withdrawn"].includes(
    String(t.status || "").toLowerCase(),
  ) && String(t.acceptanceList || "").toLowerCase() !== "withdrawn";
const overlap = (t, a, b) =>
  active(t) &&
  (!t.startDate || t.startDate <= b) &&
  (!t.endDate || t.endDate >= a);
const cityCountry = (s) => {
  let v = String(s || "")
    .replace(/^Tournaments\s+/i, "")
    .trim();
  if (v.includes("|")) v = v.split("|").pop().trim();
  const m = v.match(/([\p{L}' .-]+,\s*[\p{L}' .-]+)(?:\s|$)/u);
  const label = (m ? m[1] : v).trim();
  if (!label) return "Città/stato da pubblicare";
  const parts = label.split(",");
  if (/^[\p{Lu}' .-]+$/u.test(parts[0]) && /\p{Lu}/u.test(parts[0]))
    parts[0] = parts[0]
      .toLocaleLowerCase("it-IT")
      .replace(/(^|[\s'-])\p{Ll}/gu, (letter) => letter.toLocaleUpperCase("it-IT"));
  return parts.join(",").trim();
};
const displayDate = (value) => {
  const m = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : String(value || "");
};
function foreignPlayerCountry(player) {
 const confirmedSala = String(player?.membershipCard || '') === '4537099241' && String(player?.name || '').trim().toLowerCase().split(/\s+/).sort().join(' ') === 'pietro sala';
 const country=confirmedSala ? 'SUI' : String(player?.nationality||player?.country||'').trim().toUpperCase();
 return !country||['IT','ITA','ITALIA','ITALY'].includes(country)?'':country;
}
function foreignPlayerCountryLabel(player) {
  const raw = foreignPlayerCountry({...player, nationality: player?.nationality || player?.country || player?.countryCode || player?.nationalityCode || ''});
  if (!raw) return '';
  const region = countryFlagCode(raw).toUpperCase();
  if (region === 'IT') return '';
  if (region) {
    try { return new Intl.DisplayNames(['it'], {type: 'region'}).of(region) || raw; }
    catch {}
  }
  return raw;
}
function personalNationalityHtml(player) {
 const country=foreignPlayerCountry(player);
 return country?nationalityHtml(country):'';
}
function displayPlayerClub(value) {
 return String(value || '').replace(/\bassociazione\s+(?:culturale\s+(?:e\s+)?)?sportiva\s+dilettantistic[ao]\b/gi, '').replace(/\b(?:e\s+)?ricreativa\b/gi, "").replace(/\bdilettantistic[ao]\b/gi, '').replace(/\ba\s*\.\s*s\s*\.\s*d\b\.?|\basd\b/gi, '').replace(/\s+/g, ' ').replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, '').trim().replace(/(?:\s+e)+$/gi, '').toLocaleLowerCase('it-IT').replace(/(^|[\s’\u0027-])\p{L}/gu, letter => letter.toLocaleUpperCase('it-IT'));
}
function playerHasFitpMembership(player) {
  return Boolean(String(player?.membershipCard || '').trim()) ||
    [player?.sourceCircuit, player?.circuit].some(value => String(value || '').trim().toLowerCase() === 'fitp') ||
    (player?.circuitProfiles || []).some(profile => String(profile.circuit || '').trim().toLowerCase() === 'fitp') ||
    /^fitp[:|/]/i.test(String(player?.sourceKey || ''));
}
function personalPlayerAffiliationHtml(player) {
 const country=foreignPlayerCountry(player);
 const club=observedClubText(player);
 if(player?.membershipCard && club)
   return esc(club) + (country ? ' ·' + nationalityHtml(country) : '');
 return country ? nationalityHtml(country) : esc(club || (playerHasFitpMembership(player) ? 'Tesseramento da completare' : ''));
}
function playerBirthLabel(player) {
  if (player?.birthYearStatus === 'conflict') return '';
  const year = playerDemographics(player).birthYear;
  return Number.isInteger(year) ? `anno di nascita ${year}` : '';
}
const FITP_UPPER = new Set([
  "ASD",
  "SSD",
  "SRL",
  "SPA",
  "TC",
  "FITP",
  "CSD",
  "CRAL",
  "CUS",
  "ACSI",
  "UISP",
]);
function fitpClubCase(value) {
  const raw = readableText(value);
  if (!raw || raw !== raw.toLocaleUpperCase("it-IT")) return raw;
  return raw
    .toLocaleLowerCase("it-IT")
    .split(/(\s+|-)/)
    .map((word, index) => {
      if (!word.trim() || word === "-") return word;
      const upper = word.toUpperCase();
      if (FITP_UPPER.has(upper)) return upper;
      if (index > 0 && /^(di|del|della|dei|degli|e|a|da|in)$/.test(word))
        return word;
      return word.charAt(0).toLocaleUpperCase("it-IT") + word.slice(1);
    })
    .join("");
}
function fitpAddressCase(value) {
  const raw = readableText(value);
  if (!raw || raw !== raw.toLocaleUpperCase("it-IT")) return raw;
  return raw
    .toLocaleLowerCase("it-IT")
    .split(/(\s+|-)/)
    .map((word, index) => {
      if (!word.trim() || word === "-") return word;
      if (index > 0 && /^(di|del|della|dei|degli|e|a|da|in)$/.test(word))
        return word;
      return word.charAt(0).toLocaleUpperCase("it-IT") + word.slice(1);
    })
    .join("");
}
function fitpCityProvince(value) {
  const raw = readableText(value),
    match = raw.match(/^(.*?)(?:\s+([A-Za-z]{2}))$/);
  return match
    ? `${fitpAddressCase(match[1].trim())} ${match[2].toUpperCase()}`
    : fitpAddressCase(raw);
}
function fitpSummerCenterPlace(t) {
  if (circuit(t) !== "fitp") return "";
  const raw = readableText(
      `${t.name || t.tournamentName || ""} ${t.venueName || t.clubName || t.club || ""}`,
    ),
    match = raw.match(
      /CENTRO ESTIVO FITP\s+(.+?)(?=\s+(?:TORNEO|UNDER|U\d|DAL|DA\s+\d|\d{1,2}[\/-])\b|$)/i,
    );
  return match
    ? `Centro estivo FITP · ${fitpAddressCase(match[1].trim())}`
    : "";
}
function calendarEventCity(t) {
  if(t.locationCity)return readableText(t.locationCity);
  const parts=String(t.location||'').split(',').map(value=>value.trim()).filter(Boolean);
  // Older Photon labels stored the postcode and municipality in one segment.
  const postal=parts.find(value=>/^\d{5}\s+\p{L}/u.test(value));
  if(postal)return postal.replace(/^\d{5}\s+/,'');
  const regions=/^(?:Italia|Italy|Lombardia|Piemonte|Liguria|Veneto|Trentino[- ]Alto Adige|Friuli[- ]Venezia Giulia|Valle d’Aosta|Valle d'Aosta|Emilia[- ]Romagna|Toscana|Umbria|Marche|Lazio|Abruzzo|Molise|Campania|Puglia|Basilicata|Calabria|Sicilia|Sardegna)$/i;
  const candidates=parts.filter(value=>!regions.test(value)&&!/^\d+$/.test(value)&&!/^(?:via|viale|piazza|piazzale|corso|strada|vicolo|largo)\b/i.test(value));
  return candidates.at(-1)||'Città da pubblicare';
}
function cleanCalendarVenue(value) {
  return readableText(value).replace(/\s*[-–—]?\s*\(?camp[oi]\s+copert[oi]\)?(?=\s*[,·]|$)/gi,'').trim();
}
function calendarEventProfilePlace(t) {
  const city=calendarEventCity(t),first=String(t.location||'').split(',')[0].trim();
  const rawVenue=t.locationVenue||t.venueName||t.clubName||t.club||(!/^(?:via|viale|piazza|piazzale|corso|strada|vicolo|largo|\d+)\b/i.test(first)&&first!==city?first:'');
  const venue=cleanCalendarVenue(rawVenue);
  const known=city.replace(/[’']/g,"'").toLocaleLowerCase('it').trim();
  let province=readableText(t.locationProvince||t.province||'').replace(/^(?:Provincia di|Province of)\s+/i,'');
  if(!province&&known==="palazzolo sull'oglio")province='BS';
  if(province.toLocaleLowerCase('it')==='brescia')province='BS';
  const cityProvince=province&&!city.toLocaleLowerCase('it').endsWith(' '+province.toLocaleLowerCase('it'))?city+' '+province:city;
  return [venue,cityProvince].filter(Boolean).join(' · ');
}
function tournamentLocationLabel(t, fallback = "") {
  if(t?.manualEvent)return calendarEventCity(t);
  if (circuit(t) === "tennis-europe") {
    const venue = readableText(t?.venueName || ""),
      parts = readableText(t?.location || t?.city || fallback)
        .split(",")
        .map(readableText)
        .filter(Boolean);
    if (
      venue &&
      parts[0]?.toLocaleLowerCase("it-IT") === venue.toLocaleLowerCase("it-IT")
    )
      parts.shift();
    return parts.length > 1
      ? parts.slice(-2).join(", ")
      : parts[0] || "Città/stato da pubblicare";
  }
  return (
    fitpSummerCenterPlace(t) || cityCountry(t?.location || t?.city || fallback)
  );
}
function tennisEuropeVenueLocation(t, fallback = "") {
  const location = tournamentLocationLabel(t || {}, fallback),
    city = location.split(",")[0].trim();
  let venue = readableText(t?.venueName || t?.clubName || t?.club || "")
    .split("|")[0].replace(/[,·\s]+$/, "").trim();
  // Search results sometimes append the city to the club field itself.
  const suffix = ", " + city;
  if (city && venue.toLocaleLowerCase("it-IT").endsWith(suffix.toLocaleLowerCase("it-IT")))
    venue = venue.slice(0, -suffix.length).trim();
  if (!venue || venue.toLocaleLowerCase("it-IT") === city.toLocaleLowerCase("it-IT"))
    return location;
  return `${venue} · ${location}`;
}
function tournamentPlace(t) {
  if(t?.manualEvent)return cleanCalendarVenue(t.location||"");
  if (circuit(t) === "tennis-europe") return tennisEuropeVenueLocation(t);
  const compact = (value) => {
      const seen = new Set();
      return readableText(value)
        .split(",")
        .map((x) => x.trim())
        .filter(
          (x) => x && !seen.has(x.toLowerCase()) && seen.add(x.toLowerCase()),
        )
        .join(", ");
    },
    source = circuit(t),
    summerCenter = fitpSummerCenterPlace(t);
  if (summerCenter) return summerCenter;
  if (source === "fitp") {
    const values = [
      fitpClubCase(t.venueName || t.clubName || t.club),
      fitpAddressCase(t.address || t.clubAddress || t.venueAddress),
      fitpCityProvince(t.location || t.city),
    ]
      .map(compact)
      .filter(Boolean);
    return values.join(", ") || "Luogo da pubblicare";
  }
  const officialAddressRaw = compact(t.address || t.venueAddress),
    officialAddress = /\bitalia\b/i.test(officialAddressRaw)
      ? officialAddressRaw.replace(/,\s*Italy\s*$/i, "")
      : officialAddressRaw,
    values = (
      officialAddress
        ? [t.venueName, t.clubName, t.club, officialAddress]
        : [t.venueName, t.clubName, t.club, t.location, t.city, t.country]
    )
      .map(compact)
      .filter(Boolean),
    result = [];
  for (const value of values) {
    const key = value.toLowerCase();
    if (result.some((x) => x.toLowerCase().includes(key))) continue;
    for (let i = result.length - 1; i >= 0; i--)
      if (key.includes(result[i].toLowerCase())) result.splice(i, 1);
    result.push(value);
  }
  return result.join(", ") || "Luogo da pubblicare";
}
function agendaOrderOfPlayUrl(match) {
  const explicit = readableText(
    match?.sourceUrl ||
      match?.orderOfPlayUrl ||
      match?.oopUrl ||
      match?.scheduleUrl ||
      "",
  );
  if (/^https?:\/\//i.test(explicit)) return explicit;
  if (
    circuit(match) === "tennis-europe" &&
    match?.competitionId &&
    /^\d{4}-\d{2}-\d{2}$/.test(String(match.date || ""))
  )
    return `https://te.tournamentsoftware.com/tournament/${encodeURIComponent(match.competitionId)}/matches/${String(match.date).replaceAll("-", "")}`;
  return "";
}
function agendaVenueLocation(t, fallback = "") {
  if (circuit(t || {}) === "tennis-europe")
    return tennisEuropeVenueLocation(t || {}, fallback);
  const item = t || {},
    venue =
      circuit(item) === "fitp"
        ? fitpClubCase(item.venueName || item.clubName || item.club)
        : readableText(item.venueName || item.clubName || item.club);
  let rawLocation = readableText(item.location || item.city || fallback);
  if (
    venue &&
    rawLocation
      .toLocaleLowerCase("it-IT")
      .startsWith(readableText(venue).toLocaleLowerCase("it-IT"))
  )
    rawLocation = rawLocation
      .slice(readableText(venue).length)
      .replace(/^[,·\s-]+/, "");
  const location =
      circuit(item) === "fitp"
        ? fitpCityProvince(rawLocation || item.city || fallback)
        : cityCountry(rawLocation || item.city || fallback),
    parts = [];
  for (const value of [venue, location]) {
    const text = readableText(value);
    if (!text) continue;
    const key = text.toLocaleLowerCase("it-IT");
    if (
      parts.some(
        (x) =>
          x.toLocaleLowerCase("it-IT") === key ||
          x.toLocaleLowerCase("it-IT").includes(key) ||
          key.includes(x.toLocaleLowerCase("it-IT")),
      )
    )
      continue;
    parts.push(text);
  }
  return parts.join(" · ") || "Luogo da pubblicare";
}

async function v3json(path) {
  const started = Date.now();
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 12000);
  try {
    const r = await fetch(V3 + path, privateApiOptions({
      cache: "no-cache",
      mode: "cors",
      signal: controller.signal,
      credentials: "same-origin",
    }, PLAYER_GROUP));
    if (!r.ok) throw Error("File v3 mancante: " + path);
    return await r.json();
  } finally {
    if (typeof recordStartupTiming === "function") recordStartupTiming("document:" + path, started);
    clearTimeout(timer);
  }
}
function recordPlayerLoadTiming(stage,started,response=null){
  try {
    const value=response?.headers?.get?.('Server-Timing') || '';
    console.info('courtwatch_player_timing '+JSON.stringify({stage,elapsedMs:Math.max(0,Date.now()-started),status:response?.status??null,serverTiming:value}));
  } catch {} // Diagnostics must never interrupt a player operation.
}
function mergeProgressiveRankingFields(target, patch) {
  const playerKeys=['itfJuniorRanking','tennisEuropeRankings','tennisEuropeRankingDates','tennisEuropeRanking','tennisEuropeLatestRankingDates'];
  const matchField=key=>/^(?:player|partner|opponent)(?:Te|Itf)/.test(key);
  let changed=false;
  function replace(row,next,keys){
    const before=JSON.stringify(keys.map(key=>row[key]));
    for(const key of keys){delete row[key];if(Object.prototype.hasOwnProperty.call(next,key))row[key]=next[key];}
    if(before!==JSON.stringify(keys.map(key=>row[key])))changed=true;
  }
  const players=new Map((patch.players||[]).map(p=>[p.id,p]));
  for(const row of target.players||[]){const next=players.get(row.id);if(next)replace(row,next,playerKeys);}
  const key=row=>JSON.stringify([row.playerId,row.matchId||row.id]);
  const matches=new Map((patch.matches||[]).map(row=>[key(row),row]));
  for(const field of ['matches','agenda','results'])for(const row of target[field]||[]){
    const next=matches.get(key(row));if(next)replace(row,next,[...new Set([...Object.keys(row),...Object.keys(next)].filter(matchField))]);
  }
  return changed;
}
function applyPendingProgressiveRankings() {
  const pending=applyPendingProgressiveRankings.pending;
  if(!pending||!state.data)return;
  for(const [key,job] of pending){
    if(job.group!==PLAYER_GROUP)continue;
    const current=state.data.snapshotReadAt||'';
    if(current>job.readAt){pending.delete(key);continue;}
    if(current!==job.readAt)continue;
    pending.delete(key);
    const changed=mergeProgressiveRankingFields(state.data,job.patch);
    if(!changed&&!job.coreChanged)continue;
    if(typeof playerRankingCache!=='undefined')for(const player of job.patch.players||[]){
      const rankings=Object.entries(player.tennisEuropeRankings||{}).map(([category,ranking])=>({category:category==='u14'?'U14':category==='u16'?'U16':category,ranking,ranking_date:player.tennisEuropeRankingDates?.[category]}));
      playerRankingCache.set(String(player.id),{playerId:player.id,itfJuniorRanking:player.itfJuniorRanking||null,latestRankingDates:player.tennisEuropeLatestRankingDates||{},rankings});
    }
    const hash=location.hash,y=typeof scrollY==='number'?scrollY:null;
    if (renderIfDataChanged(true) && y !== null && scrollY !== y && location.hash === hash && typeof scrollTo === 'function')
      scrollTo({top:y, behavior:'instant'});
    Promise.resolve(saveCachedData(state.data)).catch(error=>console.warn('Archivio locale non disponibile',error));
  }
}
async function readProgressiveProjection(response,started,group,controller,timeoutMs) {
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',ended=false;
  async function packet(){
    while(true){
      const newline=buffer.indexOf('\n');
      if(newline>=0){const line=buffer.slice(0,newline);buffer=buffer.slice(newline+1);if(line.trim())return JSON.parse(line);continue;}
      if(ended){if(buffer.trim()){const line=buffer;buffer='';return JSON.parse(line)}return null;}
      const chunk=await reader.read();ended=chunk.done;buffer+=decoder.decode(chunk.value||new Uint8Array(),{stream:!ended});
    }
  }
  let initial;
  try{
    initial=await packet();
    if(initial?.type!=='snapshot'||initial.data?.group!==group||!['players','tournaments','matches'].every(key=>Array.isArray(initial.data[key])))throw Error('Proiezione progressiva incompleta');
  }catch(error){await reader.cancel().catch(()=>{});throw error;}
  const data=initial.data,readAt=new Date(started).toISOString(),selectionEpoch=state.playerSelectionEpoch||0;
  let waitingHistory=initial.historyPending===true,timer=null;
  if(waitingHistory)data.matchHistoryComplete=false;
  const armRankingTimeout=()=>{timer=setTimeout(()=>{controller.abort();reader.cancel().catch(()=>{});},timeoutMs);};
  if(!waitingHistory)armRankingTimeout();
  // Current data is usable now. Older history and rankings travel in this SAME
  // response, and may update only the group/selection/snapshot that requested it.
  (async()=>{
    while(true){
      const frame=await packet();
      if(frame?.type==='history'){
        if(!waitingHistory||frame.data?.group!==group||!['players','tournaments','matches'].every(key=>Array.isArray(frame.data[key])))throw Error('Storico progressivo incompleto');
        waitingHistory=false;Object.assign(data,frame.data,{matchHistoryComplete:true,matchHistoryRange:null});
        const historyData={...data,snapshotReadAt:readAt};
        Promise.resolve(typeof activeLoadCompletion!=='undefined'?activeLoadCompletion:null).then(()=>{
          if(PLAYER_GROUP!==group||(state.playerSelectionEpoch||0)!==selectionEpoch||state.data?.snapshotReadAt!==readAt)return;
          const manual=(state.data.tournaments||[]).filter(t=>t.manualEvent);
          return load({...historyData,tournaments:[...historyData.tournaments.filter(t=>!t.manualEvent),...manual]},typeof lastLoadedDocuments==='object'&&lastLoadedDocuments||{});
        }).catch(error=>console.warn('Storico aggiornato non applicato',error));
        armRankingTimeout();continue;
      }
      if(frame?.type!=='rankings'||waitingHistory||frame.data?.group!==group)throw Error(waitingHistory?'Storico progressivo non disponibile':'Classifiche progressive non disponibili');
      const coreChanged=mergeProgressiveRankingFields(data,frame.data);
      const pending=applyPendingProgressiveRankings.pending||(applyPendingProgressiveRankings.pending=new Map());
      pending.set(group+'|'+readAt,{group,readAt,patch:frame.data,coreChanged});
      while(pending.size>4)pending.delete(pending.keys().next().value);
      applyPendingProgressiveRankings();
      if(typeof recordStartupTiming==='function')recordStartupTiming('rankings_ready',started,{serverMs:frame.durationMs});
      break;
    }
  })().catch(error=>{
    console.warn('Completamento storico/classifiche non disponibile; dati correnti conservati',error);
    if(typeof recordStartupTiming==='function')recordStartupTiming('rankings_unavailable',started);
  }).finally(()=>{clearTimeout(timer);reader.cancel().catch(()=>{});if(typeof activeProjectionController!=='undefined'&&activeProjectionController===controller)activeProjectionController=null;});
  return data;
}
async function fetchProjection(url, timeoutMs, group = PLAYER_GROUP) {
  // A group switch and its background load must share the same live read.
  // Keep only in-flight requests: completed data is never cached here.
  if (/[?&]playerId=/.test(url)) return requestProjection(url, timeoutMs, group);
  const requests = fetchProjection.requests || (fetchProjection.requests = new Map());
  const key = group + '|' + url;
  if (requests.has(key)) return requests.get(key);
  // Full snapshots may include long native histories. Keep this one read alive
  // until completion; changing group still aborts it explicitly.
  const pending = requestProjection(url, 0, group);
  requests.set(key, pending);
  try { return await pending; }
  finally { if (requests.get(key) === pending) requests.delete(key); }
}
async function requestProjection(url, timeoutMs, group = PLAYER_GROUP) {
  const timingStarted=Date.now(),timingEnabled=/[?&]playerId=/.test(url);
  let timingResponse,streamedProjection=false;
  const controller = new AbortController(),
    timer = timeoutMs > 0 ? setTimeout(() => controller.abort(), timeoutMs) : null;
  controller.projectionUrl=url;
  if (group === PLAYER_GROUP && !timingEnabled) activeProjectionController = controller;
  try {
    const response = await fetch(
      url + (url.includes("?") ? "&" : "?") + (!timingEnabled && typeof ReadableStream === "function" && typeof TextDecoder === "function" ? "streamRankings=1&" : "") + "t=" + Date.now(),
      privateApiOptions({
        cache: "no-store",
        mode: "cors",
        credentials: "same-origin",
        signal: controller.signal,
      }, group),
    );
    timingResponse=response;
    if (typeof recordStartupTiming === "function") recordStartupTiming("snapshot_headers", timingStarted, {status:response.status,serverTiming:response.headers?.get?.("Server-Timing") || ""});
    if (!response.ok) throw Error("API Court Watch non disponibile: " + response.status);
    const streamed=/application\/x-ndjson/i.test(response.headers?.get?.("Content-Type") || "") && response.body?.getReader;
    streamedProjection=Boolean(streamed);
    const data = streamed ? await readProgressiveProjection(response,timingStarted,group,controller,timeoutMs || 45000) : await response.json();
    if (
      !Array.isArray(data.players) ||
      !Array.isArray(data.tournaments) ||
      !Array.isArray(data.matches)
    )
      throw Error("Proiezione API incompleta");
    if ((data.group && data.group !== group) || (group === "others" && data.group !== group)) throw Error("Sezione richiesta non ancora disponibile");
    // generatedAt describes the seed, not these freshly queried registrations.
    return {...data, snapshotReadAt: new Date(timingStarted).toISOString()};
  } catch(error) {
    if(controller.signal.aborted&&controller.viewSuperseded){const superseded=Error('Richiesta sostituita dalla vista aperta');superseded.name='AbortError';superseded.viewSuperseded=true;throw superseded;}
    throw error;
  } finally {
    if(timingEnabled)recordPlayerLoadTiming('snapshot_http',timingStarted,timingResponse);
    if (typeof recordStartupTiming === "function") recordStartupTiming("snapshot_body", timingStarted, {status:timingResponse?.status ?? null});
    clearTimeout(timer);
    if (!streamedProjection && activeProjectionController === controller) activeProjectionController = null;
  }
}
async function refreshPlayerMembership(group,epoch,isSnapshotComplete) {
  try {
    const list=await fetchPlayerMembership(group);
    if(group!==PLAYER_GROUP||epoch!==(state.playerSelectionEpoch||0)||isSnapshotComplete())return;
    const previous=state.data||cachedData()||{},old=new Map((previous.players||[]).map(p=>[p.id,p]));
    const players=list.players.filter(p=>(!FORMER_PLAYERS.has(p.id)||p.userAdded)&&!removedCourtWatchPlayers.has(p.id)).map(p=>old.get(p.id)||{...p,membershipPending:true});
    for(const p of confirmedCourtWatchPlayers.values())if(!players.some(r=>r.id===p.id)&&!removedCourtWatchPlayers.has(p.id))players.push(p);
    const ids=new Set(players.map(p=>p.id));
    state.data={matches:[],agenda:[],results:[],opponents:[],tournamentEntries:[],tournaments:[],...previous,group,players};
    for(const key of ['matches','agenda','results','tournamentEntries','tournaments'])state.data[key]=(state.data[key]||[]).filter(r=>ids.has(r.playerId));
    // Preserve selection when an intermediate membership list omits a player.
    for(const p of players)if(!old.has(p.id)&&matchesDemographicFilters(p))state.selected.add(p.id);
    const hash=location.hash,y=typeof scrollY==='number'?scrollY:null;
    renderIfDataChanged();
    if(y!==null&&location.hash===hash)scrollTo({top:y,behavior:'auto'});
    // On first access, the complete group snapshot already owns every history.
    // Scoped enrichment is only for new members of an existing complete projection.
    const incremental = previous.personalProjectionComplete === true && previous.membershipOnly !== true;
    for(const p of players.filter(p=>incremental&&!old.has(p.id)&&p.membershipPending))
      refreshAfterPlayerAddition(epoch,group,p.id,{membershipSync:true}).catch(error=>console.warn('Tornei del nuovo giocatore non ancora disponibili',error));
  } catch(error){console.warn('Sincronizzazione elenco non disponibile; conservo la lista precedente',error);}
}
async function fetchPlayerMembership(group) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
  try {
    const response=await fetch(PRIVATE_API+'/player-list',privateApiOptions({cache:'no-store',credentials:'same-origin',signal:controller.signal},group));
    if(!response.ok)throw Error('Elenco giocatori non disponibile: '+response.status);
    const list=await response.json();
    if(list.group!==group||!Array.isArray(list.players)||!Array.isArray(list.membershipIds)||
      list.players.some(p=>!p.id||!p.name||!list.membershipIds.includes(p.id))||
      new Set(list.players.map(p=>p.id)).size!==list.players.length)throw Error('Elenco giocatori incompleto');
    return list;
  } finally {clearTimeout(timer);}
}
function requestPlayerMembershipRefresh() {
  const group=PLAYER_GROUP,epoch=state.playerSelectionEpoch||0;
  if(state.membershipRefresh?.group===group&&state.membershipRefresh.epoch===epoch)return;
  const version=state.completeProjectionVersion||0,flight={group,epoch};
  state.membershipRefresh=flight;
  flight.promise=refreshPlayerMembership(group,epoch,()=>version!==(state.completeProjectionVersion||0))
    .finally(()=>{if(state.membershipRefresh===flight)state.membershipRefresh=null;});
}
let visibleSnapshotKey = '';
function visibleSnapshotRequest() {
  const hash=location.hash||'',player=hash.match(/^#player\/(.+)$/),group=PLAYER_GROUP,epoch=state.playerSelectionEpoch||0;
  if(player){const playerId=decodeURIComponent(player[1]);return {key:group+'|player|'+playerId+'|'+epoch,playerId};}
  const view=hash.match(/^#(agenda|calendar)$/)?.[1];if(!view)return null;
  let from,until;
  if(view==='agenda'){if(!state.agenda?.getFullYear)return null;from=until=iso(state.agenda);}
  else{if(!state.month?.getFullYear)return null;const start=monday(new Date(state.month.getFullYear(),state.month.getMonth(),1,12));from=iso(start);until=iso(add(start,41));}
  return {key:group+'|'+view+'|'+from+'|'+until+'|'+epoch,url:APP_API+'?view='+view+'&from='+from+'&until='+until};
}
function refreshVisibleData() {
  const wanted=visibleSnapshotRequest();if(!wanted){visibleSnapshotKey='';return;}
  if(!state.data||visibleSnapshotKey===wanted.key)return;
  if(wanted.playerId&&!state.data.players?.some(p=>p.id===wanted.playerId))return;
  // A full startup request already includes the player. Keep it alive during cache restore.
  if (wanted.playerId && state.initialMatchProjectionPending && activeProjectionController?.projectionUrl === APP_API) return;
  visibleSnapshotKey=wanted.key;
  const group=PLAYER_GROUP,epoch=state.playerSelectionEpoch||0,manualRevision=state.manualCalendarRevision||0;
  // Navigation owns priority: stop queued work for a view no longer requested.
  if(activeProjectionController&&activeProjectionController.projectionUrl!==wanted.url){activeProjectionController.viewSuperseded=true;activeProjectionController.abort();}
  if(wanted.playerId){
    if(addedPlayerRefreshes.has(group+'|'+wanted.playerId))return;
    refreshAfterPlayerAddition(epoch,group,wanted.playerId).catch(error=>console.warn('Scheda aggiornata non disponibile',error));return;
  }
  fetchProjection(wanted.url,0,group).then(async data=>{
    await activeLoadCompletion;
    if(PLAYER_GROUP!==group||(state.playerSelectionEpoch||0)!==epoch||visibleSnapshotKey!==wanted.key)return;
    if(manualRevision!==(state.manualCalendarRevision||0))data={...data,tournaments:[...data.tournaments.filter(t=>!t.manualEvent),...(state.data.tournaments||[]).filter(t=>t.manualEvent)]};
    return load(data,typeof lastLoadedDocuments==='object'&&lastLoadedDocuments||{});
  }).catch(error=>console.warn('Dati della vista non aggiornati',error));
}
async function apiProjection() {
  const wanted=visibleSnapshotRequest();
  if(wanted?.url){visibleSnapshotKey=wanted.key;return fetchProjection(wanted.url,0);}
  return fetchProjection(APP_API,0);
}
let durableProjectionFallback = null;
let projectionWriteQueue = Promise.resolve();
function validProjection(data) {
  return data && Array.isArray(data.players) && Array.isArray(data.tournaments);
}
function cachedData() {
  const candidates = [durableProjectionFallback];
  for (const storageName of ["localStorage", "sessionStorage"]) {
    try {
      const storage = storageName === "localStorage" ? localStorage : sessionStorage;
      for (const key of [LAST_GOOD_CACHE, CALENDAR_CACHE]) {
        try { candidates.push(JSON.parse(storage.getItem(key) || "null")); } catch {}
      }
    } catch {}
  }
  return candidates.filter(validProjection).sort((a, b) => (b.cachedAt || 0) - (a.cachedAt || 0))[0] || null;
}
function applyCachedProjection(saved) {
  if (!validProjection(saved)) return false;
  state.reconcileSelection?.(saved.players);
  state.data = saved;
  if (!uiSelectionRestored) {
    saved.players.forEach(player => state.selected.add(player.id));
    uiSelectionRestored = true;
  }
  return true;
}
function restoreCachedProjectionBeforeFirstRender() {
  return applyCachedProjection(cachedData());
}
function calendarCacheSnapshot(data, cachedAt) {
  // Store the match history once; agenda rows already in it are rebuilt on restore.
  const matches = (data.matches || []).filter(match => (circuit(match) === "tennis-europe" || ((circuit(match) === "fitp" && match.source === "fitp_oop") || (circuit(match) === "itf" && match.source === "itf_oop"))));
  const keys = new Set(matches.map(agendaKey));
  return {
    group: data.group,
    players: data.players, tournaments: data.tournaments, matches,
    agenda: (data.agenda || []).filter(match => (circuit(match) === "tennis-europe" || ((circuit(match) === "fitp" && match.source === "fitp_oop") || (circuit(match) === "itf" && match.source === "itf_oop"))) && !keys.has(agendaKey(match))),
    results: (data.results || []).filter(match => (circuit(match) === "tennis-europe" || ((circuit(match) === "fitp" && match.source === "fitp_oop") || (circuit(match) === "itf" && match.source === "itf_oop")))),
    opponents: [], tournamentEntries: [], generatedAt: data.generatedAt,
    personalProjectionComplete: data.personalProjectionComplete, matchHistoryComplete:data.matchHistoryComplete, matchHistoryRange:data.matchHistoryRange, snapshotReadAt:data.snapshotReadAt, personalEnrichedPlayerIds:data.personalEnrichedPlayerIds, cachedAt,
  };
}
function openProjectionDatabase() {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise(resolve => {
    let done = false;
    const finish = db => { if (done) { db?.close(); return; } done = true; clearTimeout(timer); resolve(db); };
    const timer = setTimeout(() => finish(null), 1500);
    try {
      const request = indexedDB.open("courtwatch-projections-v1", 2);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("snapshots")) request.result.createObjectStore("snapshots");
        if (!request.result.objectStoreNames.contains("opponents")) {
          const store = request.result.createObjectStore("opponents");
          store.createIndex("cachedAt", "cachedAt");
        }
      };
      request.onsuccess = () => finish(request.result);
      request.onerror = request.onblocked = () => finish(null);
    } catch { finish(null); }
  });
}
async function writeDurableProjection(data, key = LAST_GOOD_CACHE) {
  const db = await openProjectionDatabase();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const transaction = db.transaction("snapshots", "readwrite");
      transaction.objectStore("snapshots").put(data, key);
      transaction.oncomplete = () => { db.close(); resolve(true); };
      transaction.onerror = transaction.onabort = () => { db.close(); resolve(false); };
    } catch { db.close(); resolve(false); }
  });
}
async function readDurableProjection(key = LAST_GOOD_CACHE) {
  const db = await openProjectionDatabase();
  if (!db) return null;
  return new Promise(resolve => {
    let done = false;
    const finish = value => {if (done) return; done = true; clearTimeout(timer); db.close(); resolve(value);};
    const timer = setTimeout(() => finish(null), 1500);
    try {
      const transaction = db.transaction("snapshots", "readonly"), request = transaction.objectStore("snapshots").get(key);
      request.onsuccess = () => finish(validProjection(request.result) ? request.result : null);
      request.onerror = transaction.onerror = transaction.onabort = () => finish(null);
    } catch {finish(null);}
  });
}
async function restoreDurableProjection() {
  const group = PLAYER_GROUP, epoch = state.playerSelectionEpoch || 0,
    version = state.completeProjectionVersion || 0;
  let saved;
  try { saved = await readDurableProjection(); }
  finally { state.restoringPlayerHistory = false; }
  // An old disk read must never overwrite an API update or another group.
  if (group !== PLAYER_GROUP || epoch !== (state.playerSelectionEpoch || 0) ||
      version !== (state.completeProjectionVersion || 0)) return false;
  const current = cachedData();
  if (!saved) return false;
  const newer = current && (current.cachedAt || 0) >= (saved.cachedAt || 0) ? current : saved;
  const older = newer === current ? saved : current;
  const ids = new Set(newer.players.map(player => player.id));
  // A newer partial cache must not erase history from the durable copy.
  // Keep the newer membership so a removed player is never resurrected.
  const restored = {...newer,
    matches: mergeKnownMatches(older?.matches, newer.matches).filter(match => ids.has(match.playerId))};
  durableProjectionFallback = restored;
  const applied = applyCachedProjection(restored);
  // A fallback load may already have queued an empty snapshot while this disk
  // read was pending. Commit recovered history after that older write, using
  // the same ordered queue, so a later offline navigation cannot lose it.
  if (applied && JSON.stringify(restored.matches) !== JSON.stringify(current?.matches || []))
    Promise.resolve(saveCachedData(restored)).catch(error => console.warn("Archivio locale non disponibile", error));
  return applied;
}
function saveCachedData(data) {
  const snapshot = calendarCacheSnapshot(data, Date.now());
  const cacheKey = LAST_GOOD_CACHE;
  durableProjectionFallback = snapshot;
  const serialized = JSON.stringify(snapshot);
  try { sessionStorage.setItem(CALENDAR_CACHE, serialized); } catch {}
  try {
    localStorage.setItem(CALENDAR_CACHE, serialized);
    // Retire the duplicated full cache only after the replacement is committed.
    localStorage.removeItem(LAST_GOOD_CACHE);
  } catch (error) {
    console.warn("Cache locale piena: conservo la copia precedente e uso l’archivio persistente", error);
  }
  projectionWriteQueue = projectionWriteQueue.then(() => writeDurableProjection(snapshot, cacheKey)).catch(error => {
    console.warn("Archivio locale non disponibile", error);
    return false;
  });
  return projectionWriteQueue;
}
function durableOpponentKey(name, event = "", profileId = "") {
  return [String(profileId || ""), readablePerson(name), event || ""].join("|");
}
async function saveDurableOpponent(name, event, profileId, requestKey, data) {
  const db = await openProjectionDatabase();
  if (!db) return false;
  return new Promise(resolve => {
    try {
      const transaction = db.transaction("opponents", "readwrite"), store = transaction.objectStore("opponents");
      store.put({requestKey, data, cachedAt: Date.now()}, durableOpponentKey(name, event, profileId));
      const count = store.count();
      count.onsuccess = () => {
        let excess = count.result - 200;
        if (excess <= 0) return;
        const cursor = store.index("cachedAt").openCursor();
        cursor.onsuccess = () => {if (cursor.result && excess-- > 0) {cursor.result.delete(); cursor.result.continue();}};
      };
      transaction.oncomplete = () => {db.close(); resolve(true);};
      transaction.onerror = transaction.onabort = () => {db.close(); resolve(false);};
    } catch {db.close(); resolve(false);}
  });
}
let opponentDurableRestore = null;
async function restoreDurableOpponents() {
  const db = await openProjectionDatabase();
  if (!db) return;
  await new Promise(resolve => {
    let done = false;
    const finish = () => {if (done) return; done = true; clearTimeout(timer); db.close(); resolve();};
    const timer = setTimeout(finish, 1500);
    try {
      const transaction = db.transaction("opponents", "readonly"), request = transaction.objectStore("opponents").getAll();
      request.onsuccess = () => {
        if (done) return;
        for (const entry of request.result || []) {
          if (entry.requestKey && entry.data && !opponentHistoryCache.has(entry.requestKey))
            opponentHistoryCache.set(entry.requestKey, entry.data);
        }
        finish();
      };
      request.onerror = transaction.onerror = transaction.onabort = finish;
    } catch {finish();}
  });
}
function cachedPersonalTournaments(previous, visiblePlayers) {
  const personalIds = new Set(visiblePlayers.filter(player => player.userAdded).map(player => player.id));
  return (previous.tournaments || []).filter(tournament => personalIds.has(tournament.playerId));
}
function syncLabel(data, fallback = false) {
  // Refresh failures remain in the console; an existing projection stays usable.
  const status = $("syncStatus"), alert = $("dataAlert");
  status.hidden = true;
  status.className = "status";
  status.textContent = "";
  alert.hidden = true;
  alert.textContent = "";
}
function unavailableLabel() {
  const status = $("syncStatus"),
    alert = $("dataAlert");
  status.hidden = true;
  status.textContent = "";
  alert.hidden = false;
  alert.textContent =
    "Dati temporaneamente non disponibili. Riprova più tardi.";
}
function matchMeta(m) {
  const isDouble =
      m.matchType === "doubles" ||
      m.eventType === "doubles" ||
      /doppio|double/i.test(
        `${m.draw || ""} ${m.category || ""} ${m.eventType || ""} ${m.partner || ""}`,
      ),
    op = m.opponentOptions?.length
      ? m.opponentOptions.join(isDouble ? "/" : " oppure ")
      : m.opponent;
  return { isDouble, op, condition: m.condition || m.note || "" };
}
// AGENDA_TIME_HELPERS_START
// Pure source-clock/court calculations shared by acquisition, Worker and browser.
function agendaSourceDate(value){const s=String(value||'');return /^\d{8}$/.test(s)?s.slice(0,4)+'-'+s.slice(4,6)+'-'+s.slice(6):s.slice(0,10);}
function agendaSourceMinutes(match){
 for(const value of [match.time,match.scheduleLabel,match.scheduleQualifier,match.officialScheduleLabel]){
  const text=String(value||''),found=[...text.matchAll(/\b(\d{1,2})[:.](\d{2})(?:\s*([AP])\.?M\.?)?/gi)],times=[];
  for(const m of found){let h=Number(m[1]),n=Number(m[2]);if(h>23||n>59||m[3]&&(h<1||h>12))return Infinity;if(m[3])h=h%12+(m[3].toUpperCase()==='P'?12:0);times.push(h*60+n);}
  if(times.length)return new Set(times).size===1?times[0]:Infinity;
 }
 return Infinity;
}
function agendaSourcePosition(m){for(const v of [m.courtMatchNumber,m.matchNumber,m.orderOfPlayPosition,m.courtOrder,m.matchOrder,m.overallMatchNumber,m.relativeMatchNumber]){const n=Number(v);if(Number.isInteger(n)&&n>0)return n;}return 0;}
function agendaPositionDuration(n){return n<=2?90:n<=4?105:120;}
function agendaLocalMinutes(m){
 const explicit=agendaSourceMinutes(m);if(Number.isFinite(explicit))return explicit;
 const position=agendaSourcePosition(m);if(!position)return Infinity;
 const from=m.scheduleAnchorTime||m.relativeFromTime||m.overallFromTime||'',anchor=agendaSourceMinutes({time:from});
 const inferred=Number(m.relativeMatchNumber)>0?position-Number(m.relativeMatchNumber)+1:0;
 const start=Number(m.scheduleAnchorMatchNumber||m.relativeAnchorMatchNumber||inferred||m.overallFromMatchNumber||1);
 if(!Number.isFinite(anchor)||!Number.isInteger(start)||start<1)return Infinity;
 let estimate=anchor;for(let n=Math.min(start,position);n<Math.max(start,position);n++)estimate+=(position>=start?1:-1)*agendaPositionDuration(n);
 return estimate>=0&&estimate<1440?estimate:Infinity;
}
function agendaMinutesClock(n){return Number.isFinite(n)?String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0'):'';}
function agendaTimingInput(m){return JSON.stringify([agendaSourceDate(m.date),agendaLocalMinutes(m)]);}
function annotateCourtAnchors(rows){
 const groups=new Map();for(const m of rows){const key=JSON.stringify([m.competitionId||'',agendaSourceDate(m.date),String(m.court||'').trim().toLowerCase()]),list=groups.get(key)||[];list.push(m);groups.set(key,list);}
 for(const list of groups.values()){
  list.sort((a,b)=>agendaSourcePosition(a)-agendaSourcePosition(b));
  const timed=list.filter(m=>Number.isFinite(agendaSourceMinutes(m))&&agendaSourcePosition(m)>0),first=timed[0];let previous=null;
  for(const m of list){const pos=agendaSourcePosition(m),nearest=[...timed].sort((a,b)=>Math.abs(agendaSourcePosition(a)-pos)-Math.abs(agendaSourcePosition(b)-pos)||(agendaSourcePosition(a)>pos)-(agendaSourcePosition(b)>pos)||agendaSourcePosition(a)-agendaSourcePosition(b))[0];
   m.overallMatchNumber=pos||null;m.overallFromTime=first?agendaMinutesClock(agendaSourceMinutes(first)):'';m.overallFromMatchNumber=first?agendaSourcePosition(first):null;
   m.relativeAnchorMatchNumber=previous?agendaSourcePosition(previous):null;m.relativeFromTime=previous?agendaMinutesClock(agendaSourceMinutes(previous)):'';m.relativeMatchNumber=previous?pos-agendaSourcePosition(previous)+1:null;
   m.scheduleAnchorMatchNumber=nearest?agendaSourcePosition(nearest):null;m.scheduleAnchorTime=nearest?agendaMinutesClock(agendaSourceMinutes(nearest)):'';
   if(timed.includes(m))previous=m;
  }
 }
 return rows;
}
// AGENDA_TIME_HELPERS_END
// ITF_MATCH_DISPLAY_START
// Pure source-evidence rules shared by saved OOP projection and presentation.
// Exact match evidence from dist/v3/universal/matches.json at 766c082d48e5f7b9c48786c526dd3bc3d41136d6.
// The official draw calls 40 qualifying matches Quarter-finals, but four are round 2.
function itfArchivedQualificationRound(m={}){
 m=m||{};
 const competition=String(m.competitionId||'').toUpperCase();
 const id=String(m.sourceMatchId||m.itfOopMatchId||String(m.matchId||m.id||'').match(/_(\d+)$/)?.[1]||'');
 if(!competition||!id)return null;
 const rows=[
  ['J-J100-LAT-2026-004','B-S-Q-KO',3,['1183805494','1183805495','1183805496','1183805497']],
  ['J-J100-LAT-2026-004','G-S-Q-KO',2,['1183805561','1183805562','1183805563','1183805564']],
  ['J-J30-NCA-2026-005','B-S-Q-KO',3,['1183810252','1183810253','1183810254','1183810255']],
  ['J-J30-PAR-2026-003','B-S-Q-KO',3,['1183799885','1183799886','1183799887','1183799888']],
  ['J-J30-PAR-2026-003','G-S-Q-KO',3,['1183799944','1183799945','1183799946','1183799947']],
  ['J-J30-REU-2026-001','B-S-Q-KO',3,['1183805376','1183805377','1183805378','1183805379']],
  ['J-J60-ROU-2026-003','B-S-Q-KO',3,['1183801353','1183801354','1183801355','1183801356']],
  ['J-J60-ROU-2026-003','G-S-Q-KO',3,['1183801412','1183801413','1183801414','1183801415']],
  ['J-J60-TPE-2026-002','B-S-Q-KO',3,['1183800252','1183800253','1183800254','1183800255']],
  ['J-J60-TPE-2026-002','G-S-Q-KO',3,['1183800311','1183800312','1183800313','1183800314']]
 ];
 const row=rows.find(([c,, ,ids])=>c===competition&&ids.includes(id));
 return row?{event:row[1],number:row[2]}:null;
}
function itfNativeMatchEvent(m={}){
 m=m||{};
 const code=[m.event,m.draw,m.nativeDrawEvent,m.matchId,m.id].map(x=>String(x||'').match(/(?:^|_|\b)([BGMW]-[SD]-[MQ]-(?:KO|RR))(?=$|_|\b)/i)?.[1]).find(Boolean);
 return code?.toUpperCase()||'';
}
function itfQualifying(m={}){
 m=m||{};
 const archived=itfArchivedQualificationRound(m),native=itfNativeMatchEvent(m);
 return Boolean(archived)||/^S?Q\s*\d+$/i.test(String(m.round||m.roundName||'').trim())||/^Q(?:UAL(?:IFYING|IFICATION)?)?$/i.test(String(m.eventClassificationCode||''))||/-Q-/.test(native)||/(?:^|-)Q(?:-|$)|qualif/i.test([m.event,m.draw,m.round,m.roundName,m.phase].filter(Boolean).join(' '));
}
function itfRoundOrdinal(m={}){
 m=m||{};
 const words={first:1,second:2,third:3,fourth:4,fifth:5,sixth:6};
 for(const value of [m.round,m.roundName,m.roundGroupDesc]){
  const r=String(value||'').trim(),word=r.match(/\b(first|second|third|fourth|fifth|sixth)\s+round\b/i),n=r.match(/\b([1-9])(?:st|nd|rd|th)\s+round\b/i)||r.match(/\bround\s+([1-9])\b/i)||r.match(/^(?:S?Q|R)\s*([1-9])$/i);
  if(!/quarter|semi|final|\b[QS]F\b|^F$/i.test(r)){if(word)return words[word[1].toLowerCase()];if(n)return Number(n[1]);}
 }
 return ![m.round,m.roundName,m.roundGroupDesc].some(Boolean)&&Number.isInteger(Number(m.roundNumber))&&Number(m.roundNumber)>0?Number(m.roundNumber):0;
}
function itfQualificationStage(m={}){
 const raw=String(m.round||m.roundName||m.roundGroupDesc||'').trim();
 const size=Number(raw.match(/(?:round\s+of|\br)\s*(128|64|32|16|8|4|2)\b/i)?.[1]);
 return size||(/quarter|\bqf\b/i.test(raw)?8:/semi|\bsf\b/i.test(raw)?4:/\bfinals?\b|^f$/i.test(raw)?2:0);
}
function itfQualificationOrdinal(m={},contexts=[]){
 const archived=itfArchivedQualificationRound(m),stage=itfQualificationStage(m),explicit=itfRoundOrdinal(m),sourceNumber=Number(m.roundNumber);
 // Official draw numbers beat misleading knockout stage labels in qualifying.
 if(explicit)return explicit;
 if(archived&&(!stage||stage===8))return archived.number;
 if(Number.isInteger(sourceNumber)&&sourceNumber>=1&&sourceNumber<=9)return sourceNumber;
 if(!stage||!m.competitionId)return 0;
 const competition=String(m.competitionId).toUpperCase(),event=itfEventCode(m);
 if(!event)return 0;
 const peers=contexts.flat().filter(x=>x&&x!==m&&String(x.competitionId||'').toUpperCase()===competition&&itfEventCode(x)===event&&itfQualifying(x));
 const ownDraw=String(m.drawId||''),ownNative=itfNativeMatchEvent(m);
 const scoped=peers.filter(x=>(!ownDraw||!x.drawId||String(x.drawId)===ownDraw)&&(!ownNative||!itfNativeMatchEvent(x)||itfNativeMatchEvent(x)===ownNative));
 const known=new Set(),earlier=new Set();
 for(const x of scoped){
  const s=itfQualificationStage(x),a=itfArchivedQualificationRound(x),rawN=Number(x.roundNumber),n=itfRoundOrdinal(x)||a?.number||(Number.isInteger(rawN)&&rawN>=1&&rawN<=9?rawN:0);
  if(!n)continue;
  if(s){const delta=Math.log2(s/stage),candidate=n+delta;if(Number.isInteger(candidate)&&candidate>=1&&candidate<=9)known.add(candidate);}
  else earlier.add(n);
 }
 if(known.size===1)return [...known][0];
 if(known.size>1)return 0;
 // An observed sequential numbered phase followed by the named qualifying
 // quarter-final supports the next round; do not guess from a lone Q1.
 if(stage===8&&earlier.size===2&&earlier.has(1)&&earlier.has(2))return 3;
 return 0;
}
function itfRoundPresentation(m={},...contexts){
 m=m||{};
 if(itfQualifying(m)){const n=itfQualificationOrdinal(m,contexts);return {code:n?'SQ'+n:'Q',full:n?'Qualification round '+n:'Qualification'};}
 const n=itfRoundOrdinal(m);return n?{code:'R'+n,full:'Round '+n}:null;
}
function itfEventCode(m={}){m=m||{};const raw=[m.playerTypeCode,m.gender,m.event,m.draw,itfNativeMatchEvent(m),itfArchivedQualificationRound(m)?.event].filter(Boolean).join(' ');const female=/\b(?:G|W)(?:\b|[SD])|girls?|women|female|femmin/i.test(raw),male=!female&&/\b(?:B|M)(?:\b|[SD])|boys?|men|male|maschi/i.test(raw),doubles=m.matchType==='doubles'||m.matchTypeCode==='D'||/doubles?|doppio|(?:^|[-\s])[BGMWX]-?D(?:\b|\d)/i.test(raw),singles=m.matchType==='singles'||m.matchTypeCode==='S'||/singles?|singolare|(?:^|[-\s])[BGMW]-?S(?:\b|\d)/i.test(raw);return (female||male)&&(doubles||singles)?(female?'G':'B')+(doubles?'D':'S'):'';}
function itfWalkover(m={}){m=m||{};return m.walkover===true||/^(?:WO|W\/O|WALKOVER)$/i.test(String(m.resultStatusCode||'').replace(/[.\s]/g,''))||/\bwalk\s*over\b|\bw\s*\/\s*o\b/i.test([m.resultStatus,m.resultStatusDesc,m.resultType,m.completedBy,m.score,m.result,m.status].filter(Boolean).join(' '));}
function itfBye(m={}){m=m||{};
 if(m.bye===true||m.isBye===true||/^BYE$/i.test(String(m.resultStatusCode||'')))return true;
 const teams=m.teams||[];if(teams.some(t=>t.isBye===true||/^BYE$/i.test(String(t.entryStatus||''))||(t.players||[]).some(p=>/^BYE$/i.test(String(p?.name||[p?.givenName,p?.familyName].filter(Boolean).join(' '))))))return true;
 // A confirmed first-round advancement into an empty KO bracket slot is not
 // a future match against an unknown opponent. Never infer W/O from a blank score.
 if(itfWalkover(m)||itfRoundOrdinal(m)!==1||!/-KO\b|^KO$/i.test(String(m.event||m.draw||m.structure||'')))return false;
 // Older cached opponent projections retained the positive advancement but not
 // the raw teams. A win with no opposing person is the same empty bracket slot.
 if(teams.length!==2)return !m.score&&!m.result&&m.won===true&&Array.isArray(m.opponents)&&m.opponents.length===0;
 const populated=teams.map(t=>(t.players||[]).some(p=>p&&String(p.name||[p.givenName,p.familyName].filter(Boolean).join(' ')).trim()));
 if(populated.filter(Boolean).length!==1||m.score||m.result||teams.some(t=>String(t.score||'').trim()||(t.scores||[]).some(s=>s?.score!=null)))return false;
 const winning=teams.map((t,i)=>t.isWinner===true?i:-1).filter(i=>i>=0),winner=winning.length===1?winning[0]:Number.isInteger(m.winnerTeam)&&m.winnerTeam>=0?m.winnerTeam:-1;
 return winner>=0&&populated[winner]===true;
}
// ITF_MATCH_DISPLAY_END
function itfAgendaClockMinutes(m) { return agendaSourceMinutes(m); }
function itfAgendaEstimatedMinutes(m) { return agendaLocalMinutes(m); }
function agendaHasItalianTime(m) {
  return m.agendaTimeAnnotated === true && m.agendaTimingKey === agendaTimingInput(m) && /^\d{4}-\d{2}-\d{2}$/.test(m.italianDate || "") && /^\d{2}:\d{2}$/.test(m.italianTime || "");
}
function agendaMatchDay(m) { return agendaHasItalianTime(m) ? m.italianDate : agendaSourceDate(m.date); }
function agendaItalianTimeHtml(m) {
  return agendaHasItalianTime(m) && m.italianTimeDifferent ? `<small class="agendaItalianTime">(${esc(m.italianTime)} ora italiana)</small>` : "";
}
function itfAgendaSchedule(m) { return agendaSchedule(m); }
function agendaSchedule(m) {
  if (m.source === "fitp_oop" && m.schedulePending)
    return {hideNumber:true,numberText:"",numberDetail:"",restText:"",timeText:"Da definire"};
  if (circuit(m) === "itf") {
    const text=readableText(m.scheduleLabel || m.scheduleQualifier || ""), explicit=agendaSourceMinutes(m);
    m={...m,time:Number.isFinite(explicit)?agendaMinutesClock(explicit):"",scheduleQualifier:m.scheduleQualifier||text,
      followedBy:m.followedBy||/followed\s+by/i.test(text),afterRest:m.afterRest||/after\s+(?:suitable\s+)?rest/i.test(text),notBefore:m.notBefore||/not\s+before/i.test(text)};
  }

  const raw = readableText(m.time || ""),
    qualifier = readableText(
      m.scheduleQualifier || m.scheduleLabel || m.officialScheduleLabel || "",
    ),
    notBefore =
      Boolean(m.notBefore) ||
      /^not\s*before\b/i.test(raw) ||
      /^not before$/i.test(qualifier),
    afterRest =
      Boolean(m.afterRest) ||
      /after\s+rest/i.test(raw) ||
      /^after rest$/i.test(qualifier),
    followedBy =
      Boolean(m.followedBy) ||
      /followed\s+by/i.test(raw) ||
      /^followed by$/i.test(qualifier);
  let time = raw
    .replace(/^(?:not\s*before|starting(?:\s+at)?)\s*/i, "")
    .replace(/^orario da pubblicare$/i, "");
  if (/tba/i.test(qualifier) || /tba/i.test(time)) time = "";
  if (notBefore)
    return {
      hideNumber: false,
      numberText: "",
      numberDetail: "",
      restText: m.source === "fitp_oop" && afterRest ? "Dopo riposo" : "",
      timeText: `N.B. ${agendaMinutesClock(agendaLocalMinutes(m)) || time || "—"}`,
    };
  if (followedBy) {
    const position = Number(m.relativeMatchNumber),
      from = readableText(m.relativeFromTime || ""),
      overall = Number(m.overallMatchNumber),
      overallFrom = readableText(m.overallFromTime || ""),
      extra =
        Number.isInteger(overall) &&
        overall > 0 &&
        overall !== position &&
        overallFrom
          ? `,\n${overall}° match complessivo dalle ${overallFrom}`
          : "";
    return {
      hideNumber: true,
      numberText: "A seguire",
      numberDetail:
        Number.isInteger(position) && position > 0 && from
          ? `(${position}° match dalle ${from}${extra})`
          : "",
      restText: "",
      timeText: agendaMinutesClock(agendaLocalMinutes(m)),
    };
  }
  if (afterRest) {
    const position = Number(m.overallMatchNumber || m.courtMatchNumber),
      from = readableText(m.overallFromTime || "");
    return {
      hideNumber: true,
      numberText: "",
      numberDetail: "",
      restText: "Dopo riposo",
      restDetail:
        Number.isInteger(position) && position > 2 && from
          ? `${position}° match dalle ${from}`
          : "",
      timeText: agendaMinutesClock(agendaLocalMinutes(m)),
    };
  }
  return {
    hideNumber: false,
    numberText: "",
    numberDetail: "",
    restText: "",
    timeText: time || "—",
  };
}
function agendaClockMinutes(value) {
  const match = readableText(value || "").match(/\b(\d{1,2}):(\d{2})\b/);
  if (!match) return Number.POSITIVE_INFINITY;
  const hours = Number(match[1]),
    minutes = Number(match[2]);
  return hours >= 0 && hours < 24 && minutes >= 0 && minutes < 60
    ? hours * 60 + minutes
    : Number.POSITIVE_INFINITY;
}
function agendaEstimatedMinutes(m) {
  return agendaHasItalianTime(m) ? agendaClockMinutes(m.italianTime) : agendaLocalMinutes(m);
}
function agendaChronologicalCompare(a, b) {
  return (
    agendaEstimatedMinutes(a) - agendaEstimatedMinutes(b) ||
    agendaCourtMatchNumber(a) - agendaCourtMatchNumber(b) ||
    String(a.playerName || "").localeCompare(String(b.playerName || ""), "it")
  );
}
function agendaTime(m) {
  const schedule = agendaSchedule(m);
  return schedule.timeText || schedule.numberText || "—";
}
function agendaCourtMatchNumber(m) {
  for (const value of [
    m.courtMatchNumber,
    m.matchNumber,
    m.orderOfPlayPosition,
    m.courtOrder,
    m.matchOrder,
  ]) {
    const number = Number(value);
    if (Number.isInteger(number) && number > 0) return number;
  }
  return 0;
}
function agendaCourtName(m) {
  if (m.source === "fitp_oop" && m.courtPending) return "Campo da definire";
  const value = readableText(m.court || "");
  if (!value) return "";
  return /\b(?:campo|court)(?=\b|\d)/i.test(value) || /^(?:c(?:c)?(?:[\s.:-]|\d))/i.test(value)
    ? value
    : "Court " + value;
}
function agendaLongCourt(m) {
  return agendaCourtName(m).length > 17;
}
function pendingOpponentHtml(m, agenda = false) {
  if(agenda&&m.source==='fitp_oop'&&m.opponentEntryTypes?.[0]==='Q')return 'Avversario da definire'+participantDesignationHtml('Q');
  if (m.agendaOnly === true) return "Avversario non definito";
  const possible = Array.isArray(m.possibleOpponents)
    ? m.possibleOpponents.map(readablePerson).filter(Boolean)
    : [];
  return possible.length === 2
    ? `Avversario da definire · Possibili: ${possible.map((name,index) => agenda && circuit(m) === "tennis-europe" ? agendaPersonHtml(m, "possibleOpponent", index, name, m.possibleOpponentNationalities?.[index] || "") : esc(inlineParticipant(name).name)).join(" / ")}`
    : "Avversario da definire";
}
function courtWatchPlayerByName(name) {
  const wanted = readablePerson(name), compareNames = new Intl.Collator("it", {sensitivity: "base"}).compare;
  return (state.data?.players || []).find(
    (player) =>
      compareNames(readablePerson(player.name), wanted) === 0,
  );
}
function participantLinkHtml(m, role, name, index, content, courtWatchClass = "") {
  const profileIds =
      role === "partner"
        ? (circuit(m) === "itf" ? m.partnerItfProfileIds || m.partnerSourceIds || [] : m.partnerTeProfileIds || m.partnerSourceIds || [])
        : (circuit(m) === "itf" ? m.opponentItfProfileIds || m.opponentSourceIds || [] : m.opponentTeProfileIds || m.opponentSourceIds || []);
  const native = profileIds[index] || (role === "partner" ? m.partnerSourceIds?.[index] : m.opponentSourceIds?.[index]) || "", byName = courtWatchPlayerByName(name),
    monitored = (circuit(m) === "itf" || m.source==="fitp_oop") && native
      ? (typeof monitoredOpponentPlayer === "function" ? monitoredOpponentPlayer(native) : null)
      : byName;
  return monitored
    ? `<button class="inlinePlayerLink ${courtWatchClass}" data-open-player="${esc(monitored.id)}">${content}</button>`
    : `<button class="inlinePlayerLink opponentPlayerLink${role === "partner" ? " doublesPartnerLink" : ""}" data-open-current-opponent="${esc(profileIds[index] || (role === "partner" ? m.partnerSourceIds?.[index] : m.opponentSourceIds?.[index]) || "")}" data-opponent-name="${esc(readablePerson(name))}" data-opponent-event="${esc(m.event || m.draw || "")}">${content}</button>`;
}
function partnerHtml(m, tournament = false) {
  const names = String(m.partner || "")
      .split(/\s*\/\s*/)
      .map(readablePerson)
      .filter(Boolean),
    nationalities = m.partnerNationalities || [],
    rankings = circuit(m) === "itf" ? m.partnerItfRankings || [] : m.partnerTeRankings || [],
    designations = m.partnerDesignations || m.partnerEntryTypes || m.partnerSeeds || [];
  return names
    .map((name, index) =>
      participantLinkHtml(
        m,
        "partner",
        name,
        index,
        playerLabelHtml(name, nationalities[index] || "", rankings[index], designations[index], tournament || circuit(m) !== "tennis-europe"),
      ),
    )
    .join('<span class="teamSeparator">/</span>');
}
function opponentHtml(m, x, agenda = false) {
  if (!x.op || (m.source==="fitp_oop" && m.opponentPending && m.opponentEntryTypes?.[0]==="Q")) return pendingOpponentHtml(m, agenda);
  const club = m.opponentClub
      ? ` · circolo ${esc(displayPlayerClub(m.opponentClub))}`
      : "",
    names = m.opponentOptions?.length
      ? m.opponentOptions
      : String(x.op).split(/\s*\/\s*|\s+oppure\s+/i),
    nationalities = m.opponentNationalities?.length
      ? m.opponentNationalities
      : m.opponentNationality
        ? [m.opponentNationality]
        : [],
    rankings = circuit(m) === "itf" ? m.opponentItfRankings || [] : m.opponentTeRankings || [],
    designations = m.opponentDesignations || m.opponentEntryTypes || m.opponentSeeds || [],
    people = names
      .map((name, index) => {
        const content = agenda === true && (m.source === "fitp_oop" || ["tennis-europe", "itf"].includes(circuit(m))) ? agendaPersonHtml(m, "opponent", index, name, nationalities[index] || "") : playerLabelHtml(
          name,
          nationalities[index] || "",
          rankings[index],
          designations[index],
          agenda === "tournament" || circuit(m) !== "tennis-europe",
        );
        return participantLinkHtml(
          m,
          "opponent",
          name,
          index,
          content+(agenda===false&&m.source==='fitp_oop'&&m.opponentFitpRankings?.[index]?' <span class="teRanking">· '+esc(m.opponentFitpRankings[index])+' FITP</span>':''),
          courtWatchPlayerByName(name)
            ? "opponentPlayerLink courtWatchOpponent"
            : "",
        );
      })
      .join(m.source==='fitp_oop'&&m.opponentOptions?.length>1?' oppure ':'<span class="teamSeparator">/</span>');
  const sharedPair = agenda === true && names.length === 2 &&
    (x.isDouble || m.matchType === "doubles" || m.eventType === "doubles" || m.partner) &&
    names.some((name,i)=>{
      const id=(circuit(m)==="itf"?m.opponentItfProfileIds:m.opponentTeProfileIds)?.[i]||m.opponentSourceIds?.[i];
      if(id && typeof monitoredOpponentPlayer==="function" && monitoredOpponentPlayer(id))return true;
      if(id && circuit(m)==="itf")return false;
      const person=courtWatchPlayerByName(name),known=person?.profileSync?.tennisEurope?.profileId;
      return !!person && !(id && known && circuit(m)==="tennis-europe" && String(id).toLowerCase()!==String(known).toLowerCase());
    });
  return `vs <span class="opponentName${sharedPair ? " agendaSharedPair" : ""}">${people}</span><span class="opponentClub">${club}</span>`;
}
function agendaResultHtml(m, x) {
  if (!matchResultText(m)) return "";
  const doubles = !!(x.isDouble || m.matchType === "doubles" || m.eventType === "doubles" || m.partner),
    names = (m.opponentOptions?.length ? m.opponentOptions : [x.op || ""])
      .flatMap(n => String(n).split(/\s*\/\s*|\s+oppure\s+/i)).map(n=>n.trim()).filter(Boolean),
    opponents = names.map((name,i) => {
      const id = (circuit(m)==="itf" ? m.opponentItfProfileIds : m.opponentTeProfileIds)?.[i] || m.opponentSourceIds?.[i];
      const byId = id && typeof monitoredOpponentPlayer==="function" ? monitoredOpponentPlayer(id) : null;
      if (byId || (id && circuit(m)==="itf")) return byId;
      const byName = courtWatchPlayerByName(name);
      const known = byName?.profileSync?.tennisEurope?.profileId;
      return id && known && circuit(m)==="tennis-europe" && String(id).toLowerCase()!==String(known).toLowerCase() ? null : byName;
    }),
    shared = names.length === (doubles ? 2 : 1) && opponents.some(Boolean) && !/\boppure\b/i.test(x.op || ""),
    observedWon = typeof m.advances === "boolean" ? m.advances : m.won,
    team = observedWon ? [m.playerName,m.partner] : names.map((n,i)=>opponents[i]?.name||n),
    winner = shared && typeof observedWon==="boolean" ? team.filter(Boolean).map(n=>readablePerson(n)).join(" / ") : "";
  return winner
    ? `<p class="result sharedCourtWatchResult">${doubles ? "Vincitori" : "Vincitore"}: ${esc(winner)} · Risultato: ${esc(matchResultText(m))}</p>`
    : `<p class="result${m.advances === false ? " loss" : m.advances === true ? " win" : ""}">Risultato: ${esc(matchResultText(m))}</p>`;
}
function plainOpponentHtml(m, x) {
  if (!x.op) return pendingOpponentHtml(m);
  const club = m.opponentClub
      ? ` · circolo ${esc(displayPlayerClub(m.opponentClub))}`
      : "",
    ranking = m.opponentRanking
      ? ` · classifica ${esc(readableText(m.opponentRanking))}`
      : "";
  return `vs <span class="opponentName">${esc(readableText(x.op))}</span>${ranking}<span class="opponentClub">${club}</span>`;
}
function monitoredNationality(playerId, fallback = "") {
  const player = (state.data?.players || []).find((p) => p.id === playerId);
  return (
    player?.nationality || player?.country || player?.countryCode || fallback
  );
}
function playerLabelHtml(player, nationality, ranking, designation = "", showDesignation = false) {
  const person = inlineParticipant(player);
  return `${esc(person.name)}${nationalityHtml(nationality)}${teRankHtml(ranking)}`;
}
function playerTeamHtml(m) {
  const source = circuit(m),
    person = inlineParticipant(m.playerName),
    base = esc(person.name);
  if (source === "fitp") {
    const club =
      (state.data?.players || []).find((p) => p.id === m.playerId)?.club || "";
    return club
      ? `${base} <span class="playerClub">· ${esc(displayPlayerClub(club))}</span>`
      : base;
  }
  const player = playerLabelHtml(
    m.playerName,
    m.sourceNationality ||
      m.playerNationality ||
      monitoredNationality(m.playerId),
    circuit(m) === "itf" ? m.playerItfRanking : m.playerTeRanking,
    participantDesignation(m, "player"),
  );
  return m.partner
    ? `${player}/${peopleHtml(m.partner, m.partnerNationalities || [], (circuit(m) === "itf" ? m.partnerItfRankings : m.partnerTeRankings) || [], m.partnerDesignations || m.partnerEntryTypes || m.partnerSeeds || [])}`
    : player;
}
function analysisKey(m) {
  return String(m.matchId || m.id || agendaKey(m));
}
let matchAnalysisKeys = new Set();
function matchAnalysisButton(m) {
  const key = analysisKey(m),
    has = matchAnalysisKeys.has(key),
    label = has ? "Modifica analisi partita" : "Inserisci analisi partita";
  return `<button type="button" class="matchAnalysisButton${has ? " hasAnalysis" : ""}" data-match-analysis="${esc(key)}" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5V22l2.5-1.5H19a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v13a1.5 1.5 0 0 0 1 1.5ZM7 8h10M7 12h10M7 16h6"/></svg></button>`;
}
function accountInitials(name, email) {
  const parts = readableText(name).split(/\s+/).filter(Boolean);
  if (parts.length > 1) return (parts[0][0] + parts.at(-1)[0]).toUpperCase();
  if (parts.length) return parts[0][0].toUpperCase();
  return String(email || "?")[0].toUpperCase();
}
async function loadAccount() {
  try {
    const response = await fetch(
      PRIVATE_API + "/session",
      privateApiOptions({ cache: "no-store" }),
    );
    if (!response.ok) throw Error("session");
    const data = await response.json(),
      user = data.user || {},
      initials = accountInitials(user.displayName, user.email),
      button = $("accountMenuButton");
    $("accountInitials").textContent = initials;
    button.title = user.displayName || user.email || "Account";
    button.setAttribute(
      "aria-label",
      "Account " + (user.displayName || user.email || ""),
    );
  } catch {
    $("accountInitials").textContent = "FQ";
  }
}
function wireAccount() {
  const control = $("accountControl"),
    button = $("accountMenuButton"),
    menu = $("accountMenu"),
    close = () => {
      menu.hidden = true;
      button.setAttribute("aria-expanded", "false");
    };
  button.onclick = (event) => {
    event.stopPropagation();
    const open = menu.hidden;
    menu.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  };
  $("accountLogout").onclick = () => {
    location.href = location.origin + "/cdn-cgi/access/logout";
  };
  menu.onclick = (event) => event.stopPropagation();
  document.addEventListener("click", close);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") close();
  });
}
function refreshAnalysisButtons() {
  document.querySelectorAll("[data-match-analysis]").forEach((button) => {
    const has = matchAnalysisKeys.has(button.dataset.matchAnalysis);
    button.classList.toggle("hasAnalysis", has);
    const label = has
      ? "Modifica analisi partita"
      : "Inserisci analisi partita";
    button.setAttribute("aria-label", label);
    button.title = label;
  });
}
async function refreshMatchAnalysisStatus() {
  try {
    const response = await fetch(PRIVATE_API + "/match-analysis-status", {
        cache: "no-store",
      }),
      data = await response.json();
    matchAnalysisKeys = new Set(
      (data.matches || []).map((x) => String(x.matchKey)),
    );
    refreshAnalysisButtons();
  } catch {}
}
function analysisEditor() {
  let editor = $("matchAnalysisEditor");
  if (editor) return editor;
  document.body.insertAdjacentHTML(
    "beforeend",
    '<div id="matchAnalysisEditor" class="analysisEditor" hidden><div class="analysisEditorPanel" role="dialog" aria-modal="true" aria-labelledby="matchAnalysisTitle"><div class="analysisEditorHead"><h2 id="matchAnalysisTitle">Analisi della partita</h2><button type="button" class="analysisEditorClose" aria-label="Chiudi">×</button></div><textarea class="analysisEditorText" rows="12" aria-label="Testo analisi"></textarea><p class="analysisEditorError" role="alert" hidden></p><div class="analysisEditorActions"><button type="button" class="btn analysisEditorDelete">Elimina</button><span></span><button type="button" class="btn analysisEditorCancel">Annulla</button><button type="button" class="btn analysisEditorSave">Salva</button></div></div></div>',
  );
  return $("matchAnalysisEditor");
}
function editMatchAnalysis(initial, canDelete, title = 'Analisi della partita') {
  const editor = analysisEditor(),
    text = editor.querySelector(".analysisEditorText"),
    error = editor.querySelector(".analysisEditorError"),
    save = editor.querySelector(".analysisEditorSave"),
    remove = editor.querySelector(".analysisEditorDelete"),
    cancel = editor.querySelector(".analysisEditorCancel"),
    close = editor.querySelector(".analysisEditorClose");
  editor.querySelector('#matchAnalysisTitle').textContent=title;
  text.value = initial || "";
  error.hidden = true;
  error.textContent = "";
  remove.hidden = !canDelete;
  editor.hidden = false;
  text.focus();
  text.setSelectionRange(text.value.length, text.value.length);
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => {
        if (done) return;
        done = true;
        editor.hidden = true;
        document.removeEventListener("keydown", onKey);
        resolve(value);
      },
      onKey = (e) => {
        if (e.key === "Escape") finish(null);
      };
    save.onclick = () => {
      const value = text.value.trim();
      if (!value) {
        error.textContent =
          "Inserisci il testo dell’analisi oppure usa Elimina.";
        error.hidden = false;
        return;
      }
      finish({ action: "save", analysis: value });
    };
    remove.onclick = () => finish({ action: "delete" });
    cancel.onclick = close.onclick = () => finish(null);
    editor.onclick = (e) => {
      if (e.target === editor) finish(null);
    };
    document.addEventListener("keydown", onKey);
  });
}
async function openMatchAnalysis(key) {
  const loading = analysisEditor(),
    loadingText = loading.querySelector(".analysisEditorText"),
    loadingError = loading.querySelector(".analysisEditorError");
  loading.hidden = false;
  loadingText.value = "Caricamento…";
  loadingText.disabled = true;
  loadingError.hidden = true;
  for (const button of loading.querySelectorAll(
    ".analysisEditorActions button",
  ))
    button.disabled = true;
  loading.querySelector(".analysisEditorClose").onclick = () => {
    loading.hidden = true;
  };
  let response;
  try {
    response = await fetch(
      PRIVATE_API + "/match-analysis?matchKey=" + encodeURIComponent(key),
      { cache: "no-store" },
    );
  } catch {
    loadingText.value = "";
    loadingError.textContent = "Analisi temporaneamente non disponibile.";
    loadingError.hidden = false;
    loading.querySelector(".analysisEditorClose").disabled = false;
    return;
  }
  if (response.status === 401) {
    location.href = location.origin + "/app";
    return;
  }
  if (!response.ok) {
    loadingText.value = "";
    loadingError.textContent = "Analisi temporaneamente non disponibile.";
    loadingError.hidden = false;
    loading.querySelector(".analysisEditorClose").disabled = false;
    return;
  }
  const current = await response.json();
  loading.hidden = true;
  loadingText.disabled = false;
  for (const button of loading.querySelectorAll(
    ".analysisEditorActions button",
  ))
    button.disabled = false;
  const edit = await editMatchAnalysis(
    current.analysis || "",
    Boolean(current.analysis),
  );
  if (!edit) return;
  if (edit.action === "delete") {
    response = await fetch(
      PRIVATE_API + "/match-analysis?matchKey=" + encodeURIComponent(key),
      { method: "DELETE" },
    );
    if (response.ok) matchAnalysisKeys.delete(key);
  } else {
    response = await fetch(PRIVATE_API + "/match-analysis", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ matchKey: key, analysis: edit.analysis }),
    });
    if (response.ok) matchAnalysisKeys.add(key);
  }
  if (!response.ok) {
    alert("Salvataggio non riuscito.");
    return;
  }
  refreshAnalysisButtons();
}

function agendaKey(m) {
  return `${m.playerId || ""}|${m.matchId || m.id || ""}`;
}
function mergeAgenda(agenda, matches) {
  const hasEurope = matches.some((m) => circuit(m) === "tennis-europe"),
    byKey = new Map(matches.map((m) => [agendaKey(m), m]));
  for (const a of agenda || []) {
    if (hasEurope && circuit(a) === "tennis-europe" && !a.manual && !a.agendaOnly) continue;
    const key = agendaKey(a),
      base = byKey.get(key) || {};
    if(base.source==='fitp_oop'&&((base.outcomeConfirmed&&!a.outcomeConfirmed)||(!base.opponentPending&&a.opponentPending)||(base.roundLabel&&!a.roundLabel&&!a.outcomeConfirmed)))continue;
    byKey.set(key, { ...base, ...a });
  }
  // Draw and OOP use different local IDs for the same official ITF match.
  // Reconcile by verified tournament/native identity, never by names or score.
  const itfIdentity = m => {
    if (circuit(m) !== 'itf' || m.manual || m.manualEvent || m.agendaOnly || !m.playerId) return null;
    const competition = String(m.competitionId || '').toLowerCase();
    const date = String(m.date || '').replaceAll('-', '');
    if (!/^j-[a-z0-9-]+$/.test(competition) || !/^\d{8}$/.test(date)) return null;
    const id = String(m.matchId || m.id || '').toLowerCase();
    const oopPrefix = 'match_itf_oop_' + competition + '_';
    const drawPrefix = 'match_itf_' + competition + '_';
    let native, oop = false;
    if (id.startsWith(oopPrefix)) { native = id.slice(oopPrefix.length); oop = true; }
    else if (id.startsWith(drawPrefix)) native = id.slice(drawPrefix.length).match(/^[a-z]-[sd]-[a-z0-9-]+_(\d+)$/)?.[1];
    if (!/^\d+$/.test(native || '')) return null;
    return {key: [m.playerId, competition, date, native].join('|'), oop};
  };
  const sourceRows = [...byKey.values()], official = new Map(), drawRankings = new Map();
  for (const m of sourceRows) {
    const identity = itfIdentity(m);
    if (!identity) continue;
    if (identity.oop) official.set(identity.key, m);
    else drawRankings.set(identity.key, m);
  }
  const rows = sourceRows.filter(m => {
    const identity = itfIdentity(m);
    return !identity || identity.oop || !official.has(identity.key);
  }).map(m => {
    const identity = itfIdentity(m), draw = identity?.oop && drawRankings.get(identity.key);
    if (!draw) return m;
    const enriched = {...m};
    for (const [field, value] of Object.entries(draw)) {
      if (/^(?:player|partner|opponent)ItfRanking(?:s|Date|Dates|Category|Categories)?$/.test(field) &&
          (enriched[field] == null || enriched[field] === '' || Array.isArray(enriched[field]) && !enriched[field].length)) enriched[field] = value;
    }
    return enriched;
  });
  const token = value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const doubles = m => m.matchType === 'doubles' || /doubles|doppio|\b[bg]d\d*/i.test(m.event || m.draw || '') || Boolean(m.partner);
  const resolved = m => !m.opponentPending && Boolean(String(m.opponent || '').trim()) && !/da definire/i.test(m.opponent);
  const pendingValue = value => !token(value) || /^(scheduled|programmat[oa]|not started|pending|da disputare)$/.test(token(value));
  // The slot and the assigned draw match can have different IDs, times or courts.
  const assigned=new Set(rows.filter(r=>r.source==='fitp_oop'&&r.fitpDrawMatch&&resolved(r)&&!r.manual&&!r.manualEvent)
    .map(r=>[r.competitionId,r.playerId,r.date,r.fitpDrawMatch].join('|')));
  return reconcileEuropeDoublesCopies(rows).filter(m => {
    if(m.source==='fitp_oop'&&m.fitpDrawMatch&&m.opponentPending&&!m.manual&&!m.manualEvent&&!m.score&&!m.result&&
       assigned.has([m.competitionId,m.playerId,m.date,m.fitpDrawMatch].join('|')))return false;
    if(m.source==='fitp_oop'&&!m.manual&&!m.manualEvent&&m.playerId&&m.competitionId&&m.date&&m.court&&m.courtMatchNumber&&
       (m.opponentPending||!resolved(m))&&pendingValue(m.result)&&pendingValue(m.score)){
      const confirmed=rows.filter(r=>r!==m&&r.source===m.source&&r.playerId===m.playerId&&token(r.competitionId)===token(m.competitionId)&&
        r.date===m.date&&token(r.court)===token(m.court)&&Number(r.courtMatchNumber)===Number(m.courtMatchNumber)&&doubles(r)===doubles(m)&&resolved(r));
      if(new Set(confirmed.map(r=>r.matchId||r.id||token(r.opponent))).size===1)return false;
      if(!confirmed.length&&m.time&&m.opponentOptions?.length){
        const names=v=>token(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/\s+/).sort().join(' ');
        const resolvedAtTime=rows.filter(r=>r.source===m.source&&r.playerId===m.playerId&&token(r.competitionId)===token(m.competitionId)&&r.date===m.date&&r.time===m.time&&doubles(r)===doubles(m)&&resolved(r)&&m.opponentOptions.some(n=>names(n)===names(r.opponent)));
        if(resolvedAtTime.length===1)return false;
      }
    }
    if (m.manual || resolved(m) || !pendingValue(m.result) || !pendingValue(m.score)) return true;
    return !rows.some(other => other !== m && resolved(other) &&
      circuit(m) === 'tennis-europe' && circuit(other) === circuit(m) &&
      doubles(m) === doubles(other) && m.playerId && m.playerId === other.playerId &&
      token(m.competitionId) && token(m.competitionId) === token(other.competitionId) &&
      token(m.date) && token(m.date).replaceAll('-', '') === token(other.date).replaceAll('-', '') &&
      token(m.event || m.draw) && token(m.event || m.draw) === token(other.event || other.draw) &&
      token(m.round) && token(m.round) === token(other.round) &&
      (!m.partner || !other.partner || token(m.partner) === token(other.partner)));
  });
}
function retainedMatchRankingFields(previous, current) {
  const norm = name => String(name || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const names = (m, role) => role === "player" ? [m.sourcePlayerName || m.playerName] : role === "partner" ? String(m.partner || "").split(/\s*\/\s*/).filter(Boolean) : m.opponentOptions || String(m.opponent || "").split(/\s*\/\s*/).filter(Boolean);
  const old = [];
  for (const role of ["player", "partner", "opponent"]) names(previous, role).forEach((name, index) => old.push({role,index,name:norm(name),id:String(role === "player" ? previous.playerTeProfileId || "" : previous[role+"SourceIds"]?.[index] || previous[role+"TeProfileIds"]?.[index] || "").toLowerCase()}));
  const out = {};
  for (const role of ["player", "partner", "opponent"]) {
    const people = role === "player" ? [current.sourcePlayerName || current.playerName || previous.sourcePlayerName || previous.playerName] : names({...previous,...current}, role);
    for (const suffix of ["TeRanking", "TeRankingDate", "TeProfileId", "TeRankingCategory"]) {
      const target = role + suffix + (role === "player" ? "" : "s");
      if (!(target in current) && !(target in previous)) continue;
      const values = people.map((name,index) => {
        const id = String(role === "player" ? current.playerTeProfileId || "" : current[role+"SourceIds"]?.[index] || current[role+"TeProfileIds"]?.[index] || "").toLowerCase();
        const identified = id ? old.filter(p => p.id === id) : [];
        const candidates = identified.length ? identified : old.filter(p => p.name === norm(name) && (!id || !p.id || p.id === id));
        const candidate = candidates.length === 1 ? candidates[0] : null;
        const value = role === "player" ? current[target] : current[target]?.[index];
        const rank = role === "player" ? current.playerTeRanking : current[role+"TeRankings"]?.[index];
        const retained = field => candidate ? (candidate.role === "player" ? previous["player"+field] : previous[candidate.role+field+"s"]?.[candidate.index]) : null;
        if (Number(rank)>0 && value !== undefined && value !== null && value !== "") return value;
        if (Number(rank)>0 && Number(rank)!==Number(retained("TeRanking")) && suffix==="TeRankingDate") return "";
        if (Number(retained("TeRanking"))>0) return retained(suffix);
        return value ?? null;
      });
      out[target] = role === "player" ? values[0] : values;
    }
  }
  return out;
}
function reconcileEuropeDoublesCopies(items) {
  const text = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const person = (name, id) => ({name:text(name).split(' ').sort().join(' '),id:String(id || '').toLowerCase()});
  const uuid = value => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
  const same = (a,b) => uuid(a.id) && uuid(b.id) ? a.id === b.id : a.name.split(' ').length >= 2 && a.name === b.name;
  const list = (value, ids=[]) => (Array.isArray(value)?value:String(value || '').split(/\s*\/\s*/)).filter(Boolean).map((name,i)=>person(name,ids[i]));
  const facts = items.map(m => {
    const event = [m.event,m.draw,m.eventType,m.categoryCode,m.eventCode].filter(Boolean).join(' '), code = event.match(/\b[BG]D(?:10|12|14|16|18)\b/i)?.[0]?.toUpperCase() || (event.match(/\b(Boys|Girls)\s+Doubles\s+(?:Under\s+)?(10|12|14|16|18)\b/i)||[]).slice(1).map((v,i)=>i?v:v[0].toUpperCase()+'D').join('');
    const value = text(m.round), round = ({f:'final',finals:'final',sf:'semi final',semifinal:'semi final',semifinals:'semi final',qf:'quarter final',quarterfinal:'quarter final',quarterfinals:'quarter final'})[value] || value;
    const knockout = /^(?:final|semi final|quarter final|round of (?:128|64|32|16|8|4|2))$/.test(round) && !m.roundRobin && !m.isRoundRobin && !/robin|girone|group|pool/i.test([event,m.round,m.format,m.drawFormat].join(' '));
    const date = String(m.date || '').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3'), competition = String(m.competitionId || '').toUpperCase();
    const scope = m.circuit === 'tennis-europe' && m.playerId && code && knockout && competition && /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date+'T00:00:00Z')) && new Date(date+'T00:00:00Z').toISOString().slice(0,10) === date ? JSON.stringify([m.playerId,competition,date,code,/qualif/i.test(event)?'qualifying':'main',round]) : '';
    let draw = String(m.drawId || '');try { const u = new URL(m.drawUrl || m.drawSourceUrl);draw ||= u.searchParams.get('draw') || u.pathname.match(/\/draws?\/([^/]+)/i)?.[1] || ''; } catch {}
    const partners = list(m.partner,m.partnerTeProfileIds || m.partnerSourceIds), opponents = list(m.opponentOptions?.length ? m.opponentOptions : m.opponent,m.opponentTeProfileIds || m.opponentSourceIds);
    const score = String(m.score || m.result || '').trim(), empty = !score || /^(scheduled|pending|programmat[oa]|not started|da disputare|[—-])$/i.test(score);
    const complete = scope && !m.manual && !m.manualEvent && partners.length === 1 && opponents.length === 2 && /\d\s*-\s*\d|W\/?O/i.test(score) && (m.status === 'completed' || m.outcomeConfirmed === true);
    const pending = scope && !m.manual && !m.manualEvent && (!m.agendaOnly || (!partners.length && opponents.length===1 && !m.outcomeConfirmed)) && empty && (!m.status || /^(scheduled|pending|planned|not_started)$/i.test(m.status));
    return {m,scope,draw,partners,opponents,score,complete,pending};
  });
  const results = new Map();for (const fact of facts) if (fact.complete) {const rows=results.get(fact.scope)||[];rows.push(fact);results.set(fact.scope,rows);}
  return facts.filter(fact => {
    if (!fact.pending) return true;
    const proofs=(results.get(fact.scope)||[]).filter(proof => (!fact.draw || !proof.draw || fact.draw === proof.draw) &&
      (fact.partners.length === 0 && fact.opponents.length === 1 && same(fact.opponents[0],proof.partners[0]) ||
       fact.partners.length === 1 && fact.opponents.length === 2 && same(fact.partners[0],proof.partners[0])));
    // Duplicate representations of the same result are one proof; conflicting
    // results or known native identities never justify dropping a pending row.
    const distinct=new Set(proofs.map(p=>JSON.stringify([p.partners.map(x=>x.name).sort(),p.opponents.map(x=>x.name).sort(),p.score.replace(/\s/g,''),p.draw,p.m.won])));
    return distinct.size !== 1;
  }).map(fact=>fact.m);
}
function reconcileOpponentDoublesHistory(data) {
  if (!data) return data;
  return {...data,tournaments:(data.tournaments||[]).map(t=>{
    const originals=new Map(),rows=(t.matches||[]).map((m,index)=>{
      const key=String(index);originals.set(key,m);
      return {...m,_copyKey:key,circuit:m.circuit||circuit(t),competitionId:t.competitionId,playerId:'opponent',
        partner:(m.partners||[]).map(p=>p.name).join(' / '),partnerTeProfileIds:(m.partners||[]).map(p=>p.profileId||''),
        opponentOptions:(m.opponents||[]).map(p=>p.name),opponentTeProfileIds:(m.opponents||[]).map(p=>p.profileId||'')};
    });
    return {...t,matches:reconcileEuropeDoublesCopies(rows).map(m=>originals.get(m._copyKey))};
  })};
}

function mergeKnownMatches(...sources) {
  const matches = new Map();
  for (const rows of sources) for (const match of rows || []) {
    if (circuit(match) !== "tennis-europe" && !((circuit(match) === "fitp" && match.source === "fitp_oop") || (circuit(match) === "itf" && match.source === "itf_oop"))) continue;
    const key = agendaKey(match), previous = matches.get(key) || {};
    if(previous.source==='fitp_oop'&&previous.outcomeConfirmed&&!match.outcomeConfirmed)continue;
    // A partial response cannot erase already acquired score/participant fields.
    const update = Object.fromEntries(Object.entries(match).filter(([, value]) =>
      value !== undefined && value !== null && value !== "" &&
      (!Array.isArray(value) || value.length > 0)));
    if (match.agendaTimeAnnotated === true) for (const key of ["agendaTimeAnnotated","agendaTimingKey","italianDate","italianTime","italianTimeDifferent","agendaTimeZone","agendaTimeStatus"]) if (Object.hasOwn(match,key)) update[key]=match[key];
    if(match.source==="fitp_oop"){
      const changed=previous.fitpDrawMatch&&match.fitpDrawMatch&&previous.fitpDrawMatch!==match.fitpDrawMatch;
      for(const field of ["playerSeed","playerEntryType","partnerSeeds","partnerEntryTypes","opponentSeeds","opponentEntryTypes"])
        if(changed||Object.hasOwn(match,field))update[field]=match[field];
    }
    if (match.source === "itf_oop") for (const key of ["playerSeed","playerEntryType","partnerSeeds","partnerEntryTypes","opponentSeeds","opponentEntryTypes"]) if (Object.hasOwn(match,key)) update[key]=match[key];
    const merged = { ...previous, ...update, ...retainedMatchRankingFields(previous, match) };
    if(match.source==='fitp_oop'&&match.opponentPending&&!match.opponentOptions)delete merged.opponentOptions;
    if(match.source==='fitp_oop'&&previous.conditionalFitp&&!match.conditionalFitp){
      delete merged.conditionalFitp;
      if(!match.condition)delete merged.condition;
    }
    // The API explicitly checked the participants: no winning team exists yet.
    // Clear an obsolete cached loss without treating partial responses as resets.
    if (match.outcomeConfirmed === false) {
      delete merged.advances;
      delete merged.won;
    }
    matches.set(key, merged);
  }
  return mergeAgenda([], [...matches.values()]);
}
function clearDemographicFilters() {
  state.categoryFilters.clear();
  state.sexFilter = "all";
}
function isolatePlayer(playerId) {
  if (
    !playerId ||
    !state.data?.players?.some((player) => player.id === playerId)
  )
    return;
  suppressTournamentOpenUntil = Date.now() + 1000;
  suppressPlayerFilterUntil = Date.now() + 1000;
  clearDemographicFilters();
  state.selected = new Set([playerId]);
  saveUiState();
  renderHome();
}
// A selection elsewhere on the page must never disable navigation.
function hasLocalMouseSelection(event, element) {
  if (event?.detail === 0 || event?.pointerType === "touch" || event?.pointerType === "pen" ||
      (event?.detail > 0 && matchMedia("(pointer: coarse)").matches)) return false;
  const selection = window.getSelection();
  return Boolean(selection && !selection.isCollapsed && String(selection).trim() &&
    (element.contains(selection.anchorNode) || element.contains(selection.focusNode)));
}
function bindPlayerHold(element, playerId) {
  let active = false, startX = 0, startY = 0;
  const cancel = () => {
    if (calendarPlayerHoldTimer) {
      clearTimeout(calendarPlayerHoldTimer);
      calendarPlayerHoldTimer = null;
    }
    active = false;
    element.classList.remove("holding");
  };
  element.onpointerdown = (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.stopPropagation();
    cancel();
    active = true;
    startX = event.clientX; startY = event.clientY;
    element.classList.add("holding");
    calendarPlayerHoldTimer = setTimeout(() => {
      calendarPlayerHoldTimer = null;
      if (!active) return;
      element.classList.remove("holding");
      isolatePlayer(playerId);
    }, 550);
  };
  element.onpointermove = event => {
    if (active && Math.hypot(event.clientX - startX, event.clientY - startY) > 10) cancel();
  };
  element.onpointerleave = cancel;
  element.onpointerup = cancel;
  element.onpointercancel = cancel;
  element.oncontextmenu = (event) => {
    if (active || Date.now() < suppressPlayerFilterUntil)
      event.preventDefault();
  };
}
function playerDemographics(player) {
  const stored = PLAYER_DEMOGRAPHICS[player?.id] || [];
  return {
    birthYear: Number(player?.birthYear || String(player?.birthDate || player?.dateOfBirth || "").match(/^(\d{4})-\d{2}-\d{2}/)?.[1] || stored[0]),
    sex: [player?.sex,player?.gender,stored[1],Number(player?.itfJuniorRanking?.ranking)>0?player.itfJuniorRanking.category:''].map(v=>String(v||'').trim().toUpperCase()).map(v=>/^(M|MALE|MASCHILE|MASCHIO|BOYS?|B|UOMO)$/.test(v)?'M':/^(F|FEMALE|FEMMINILE|FEMMINA|GIRLS?|G|DONNA|WOMEN|W)$/.test(v)?'F':'').find(Boolean)||singlesSex(player?.id),
  };
}
function singlesSex(id) {
  const d=typeof state==='undefined'?null:state.data;
  if(!id||!d)return '';
  let cache=singlesSex.cache;
  if(!cache||cache.data!==d||cache.matches!==d.matches||cache.agenda!==d.agenda||cache.tournaments!==d.tournaments){
    const byId=new Map();
    for(const rows of [d.matches,d.agenda,d.tournaments])for(const m of rows||[]){
      if(!m.playerId||m.matchType==='doubles'||m.partner)continue;
      const native=String(m.matchId||m.id||'').match(/(?:^|_)([BGMW])-S-[MQ]-(?:KO|RR)(?:_|$)/i)?.[1];
      const single=m.matchType==='singles'||m.matchTypeCode==='S'||/\b(?:singles?|singolare)\b/i.test([m.event,m.draw].join(' '));
      const gender=single?String(m.playerTypeCode||m.gender||'').trim().toUpperCase():'';
      const code=/^(?:B|M|BOYS?|MALE|MEN)$/.test(gender)?'BS':/^(?:G|W|F|GIRLS?|FEMALE|WOMEN)$/.test(gender)?'GS':'';
      const raw=[native?native+'S':'',code,m.event,m.draw,m.categoryCode,m.eventCode,m.playerTypeCode,m.tournamentDescription].filter(Boolean).join(' ').toUpperCase().replace(/\b([BGMW])-S\b/g,'$1S');
      if(/\b(?:MIXED|MISTO|DOPPIO|DOUBLES?|[BGMWX]D\d*|D[MFX]\d*)\b/.test(raw))continue;
      const f=/\b(?:SF(?:U?\d+|O\d+)|[GW]S(?:U?\d+)?|SINGOLARE FEMMINILE|(?:GIRLS?|WOMEN|FEMALE)\s+SINGLES?)\b/.test(raw)||/^SF$/.test(m.event)&&m.source==='fitp_oop';
      const b=/\b(?:SM(?:U?\d+|O\d+)?|[BM]S(?:U?\d+)?|SINGOLARE MASCHILE|(?:BOYS?|MEN|MALE)\s+SINGLES?)\b/.test(raw);
      if(!f&&!b)continue;
      const value=f===b?'':f?'F':'M';
      byId.set(m.playerId,byId.has(m.playerId)&&byId.get(m.playerId)!==value?'':value);
    }
    cache=singlesSex.cache={data:d,matches:d.matches,agenda:d.agenda,tournaments:d.tournaments,byId};
  }
  return cache.byId.get(id)||'';
}
function playerAgeCategory(player, year = state.month.getFullYear()) {
  const birthYear = playerDemographics(player).birthYear;
  if (!Number.isInteger(birthYear)) {
    // User-confirmed category for 2026; do not infer a birth year or carry it forward.
    const nameKey = String(player?.name || '').normalize('NFKD').toLowerCase().split(/\s+/).sort().join(' ');
    if (year === 2026 && String(player?.membershipCard || player?.sourcePlayerId || '') === '6562748855' && nameKey === 'busa martina') return 'U10';
    return '';
  }
  const age = year - birthYear;
  return age <= 10
    ? "U10"
    : age <= 12
      ? "U12"
      : age <= 14
        ? "U14"
        : age <= 16
          ? "U16"
          : age <= 18
            ? "U18"
            : "O18";
}
function matchesDemographicFilters(player) {
  return (!state.categoryFilters.size || state.categoryFilters.has(playerAgeCategory(player))) &&
    (state.sexFilter === "all" || playerDemographics(player).sex === state.sexFilter);
}
function calendarEligiblePlayers() {
  return (state.data?.players || []).filter(matchesDemographicFilters);
}
function applyDemographicSelection() {
  state.selected = new Set(
    calendarEligiblePlayers().map((player) => player.id),
  );
}
function renderFilters() {
  state.reconcileSelection?.(state.data.players);
  const compareNames = new Intl.Collator("it", {sensitivity: "base"}).compare;
  const all = [...(state.data.players || [])].sort((a, b) =>
      compareNames(readablePerson(a.name), readablePerson(b.name)),
    ),
    eligibleIds = new Set(calendarEligiblePlayers().map((player) => player.id));
  $("calendarSex").value = state.sexFilter;
  $("categoryFilterLabel").textContent = state.categoryFilters.size
    ? [...state.categoryFilters].join(", ")
    : "Tutte";
  document
    .querySelectorAll("[data-category-filter]")
    .forEach(
      (input) => (input.checked = state.categoryFilters.has(input.value)),
    );
  $("playerFilters").innerHTML = all
    .map(
      (p) =>
        `<button class="chip ${state.selected.has(p.id) ? "selected" : eligibleIds.has(p.id) ? "" : "filteredOut"}" data-filter="${esc(p.id)}">${esc(readablePerson(p.name))}</button>`,
    )
    .join("");
  $("toggleAll").textContent =
    state.selected.size > eligibleIds.size - state.selected.size
      ? "Deseleziona tutti"
      : "Seleziona tutti";
  document.querySelectorAll("[data-filter]").forEach((b) => {
    b.disabled=!eligibleIds.has(b.dataset.filter);
    if(b.disabled)return;
    bindPlayerHold(b, b.dataset.filter);
    b.onclick = () => {
      if (Date.now() < suppressPlayerFilterUntil) return;
      const selecting = !state.selected.has(b.dataset.filter);
      if (selecting && !eligibleIds.has(b.dataset.filter)) return;
      selecting
        ? state.selected.add(b.dataset.filter)
        : state.selected.delete(b.dataset.filter);
      saveUiState();
      renderHome();
    };
  });
  renderAgendaFilters(all, eligibleIds);
}
function renderAgendaFilters(players, eligibleIds) {
  const options = $("agendaPlayerOptions");
  if (!options) return;
  const selectedCount = players.filter((player) => state.selected.has(player.id)).length;
  $("agendaPlayerFilterLabel").textContent = !selectedCount ? "Nessuno" : selectedCount === players.length ? "Tutti" : `${selectedCount} di ${players.length}`;
  $("agendaDemographicFilterLabel").textContent = [
    state.categoryFilters.size ? [...state.categoryFilters].join(", ") : "Tutte le categorie",
    state.sexFilter === "M" ? "Maschile" : state.sexFilter === "F" ? "Femminile" : "Tutti i sessi",
  ].join(" · ");
  $("agendaSex").value = state.sexFilter;
  const markup = players.map((player) => `<label class="${eligibleIds.has(player.id) ? "" : "filteredOut"}"><input type="checkbox" data-agenda-player="${esc(player.id)}" ${state.selected.has(player.id) ? "checked" : ""} /> <span>${esc(readablePerson(player.name))}</span></label>`).join("") || '<p class="empty">Nessun giocatore presente.</p>';
  // Keep the focused checkbox in place during periodic data refreshes.
  if (options.courtWatchFilterMarkup !== markup) {
    const focused = options.contains?.(document.activeElement) ? document.activeElement.dataset.agendaPlayer : null;
    const scrollTop = options.scrollTop;
    options.innerHTML = markup;
    options.courtWatchFilterMarkup = markup;
    options.scrollTop = scrollTop;
    if (focused) [...options.querySelectorAll("[data-agenda-player]")].find((input) => input.dataset.agendaPlayer === focused)?.focus({preventScroll: true});
  }
  document.querySelectorAll("[data-agenda-player]").forEach((input) => {
    input.disabled=!eligibleIds.has(input.dataset.agendaPlayer);
    input.onchange = () => {
      if (input.checked && !eligibleIds.has(input.dataset.agendaPlayer)) {input.checked=false;return;}
      input.checked ? state.selected.add(input.dataset.agendaPlayer) : state.selected.delete(input.dataset.agendaPlayer);
      saveUiState();
      renderHome();
    };
  });
}
function wireAgendaFilters() {
  $("agendaSelectAll").onclick = () => {
    applyDemographicSelection();
    saveUiState();
    renderHome();
  };
  $("agendaDeselectAll").onclick = () => {
    state.selected.clear();
    saveUiState();
    renderHome();
  };
  $("agendaSex").onchange = () => {
    state.sexFilter = $("agendaSex").value;
    applyDemographicSelection();
    saveUiState();
    renderHome();
  };
  $("agendaResetDemographics").onclick = () => {
    clearDemographicFilters();
    applyDemographicSelection();
    saveUiState();
    renderHome();
  };
  const menus = [...document.querySelectorAll(".agendaFilter")];
  for (const menu of menus) menu.addEventListener("toggle", () => {
    if (menu.open) for (const other of menus) if (other !== menu) other.open = false;
  });
  document.addEventListener("click", (event) => {
    for (const menu of menus) if (!menu.contains(event.target)) menu.open = false;
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    for (const menu of menus) if (menu.open) {
      menu.open = false;
      menu.querySelector("summary").focus();
    }
  });
}
function createMatchTournamentResolver(tournaments = groups(false)) {
  const byId = new Map(), byName = new Map(), missingIdByName = new Map();
  const rememberFirst = (map, key, value) => {if (!map.has(key)) map.set(key, value);};
  tournaments.forEach((tournament, index) => {
    const source = circuit(tournament), nameKey = JSON.stringify([source, readableText(tournament.name)]), entry = {tournament, index};
    rememberFirst(byName, nameKey, entry);
    if (tournament.competitionId) rememberFirst(byId, JSON.stringify([source, String(tournament.competitionId)]), entry);
    else rememberFirst(missingIdByName, nameKey, entry);
  });
  return (match) => {
    const source = circuit(match), nameKey = JSON.stringify([source, readableText(match.tournamentName)]);
    if (!match.competitionId) return byName.get(nameKey)?.tournament;
    const exact = byId.get(JSON.stringify([source, String(match.competitionId)])), fallback = missingIdByName.get(nameKey);
    return (!exact || (fallback && fallback.index < exact.index) ? fallback : exact)?.tournament;
  };
}
function matchTournament(m) {
  return groups(false).find(
    (x) =>
      circuit(x) === circuit(m) &&
      (m.competitionId && x.competitionId
        ? String(x.competitionId) === String(m.competitionId)
        : readableText(x.name) === readableText(m.tournamentName)),
  );
}
function matchTournamentKey(m) {
  const t = matchTournament(m);
  return t ? tournamentKey(t) : "";
}
function agendaGenderClass(m) {
  if(m.source==='fitp_oop')return agendaEventCode(m)[1]==='F'?'girls':agendaEventCode(m)[1]==='M'?'boys':'';
  const code = agendaEventCode(m).toUpperCase();
  return /^[GW]/.test(code) ? "girls" : /^[BM]/.test(code) ? "boys" : "";
}
function agendaEventCode(m) {
  if(m.source==='fitp_oop'){
    const event=fitpObservedCategoryKey(m.event),draw=fitpObservedCategoryKey(m.draw);
    return event.length>2 ? event : draw && (!event||draw.startsWith(event)) ? draw : event;
  }
  if (m.circuit === "itf") return itfEventCode(m);
  const raw = readableText(`${m.event || ""} ${m.draw || ""}`),
    direct = raw.match(/\b(BS|GS|BD|GD|XD)\s*U?(\d{2})\b/i);
  if (direct) return direct[1].toUpperCase() + direct[2];
  const age =
    (raw.match(/\b(?:U|UNDER\s*)(\d{2})\b/i) ||
      raw.match(/\b(12|14|16|18)\b/))?.[1] || "";
  if (!age) return "";
  const gender = /\bgirls?|female|donne?\b/i.test(raw)
    ? "G"
    : /\bboys?|male|uomini?\b/i.test(raw)
      ? "B"
      : "";
  const kind = /\bdoubles?|doppio\b/i.test(raw)
    ? "D"
    : /\bsingles?|singolare\b/i.test(raw)
      ? "S"
      : "";
  return gender && kind ? gender + kind + age : "";
}
function agendaRoundCode(m) {
  if (m.source === 'fitp_oop') {
    const label = x => [x.roundLabel,x.roundName,x.roundCode,x.round]
      .map(value => String(value || '').trim().toUpperCase().replace(/^TABELLONE\s+/,'TAB. '))
      .find(value => value && !/^\d+$/.test(value));
    if (label(m)) return label(m);
    if (m.competitionId && m.fitpDrawMatch && typeof state !== 'undefined' && Array.isArray(state.data?.matches)) {
      const labels = new Set(state.data.matches.filter(x => x.source === m.source &&
        x.competitionId === m.competitionId && x.fitpDrawMatch === m.fitpDrawMatch).map(label).filter(Boolean));
      if (labels.size === 1) return [...labels][0];
    }
    const phase = [m.phase,m.drawPhase,m.draw].join(' ');
    if (/\biniziale\b/i.test(phase)) return 'TAB. INIZIALE';
    if (/\bintermedio\b/i.test(phase)) return 'TAB. INTERMEDIO';
    return /\b(finale|unico)\b/i.test(phase) && /^[1-9]\d*$/.test(m.round) ? m.round+'° TURNO' : '';
  }
  if (m.circuit === "itf") { const round=itfRoundPresentation(m, typeof state === 'undefined' ? [] : state.data?.matches || []); if(round)return round.code; }
  const raw = readableText([m.round, m.roundName, m.stage, m.phase, m.group, m.format, m.drawFormat].filter(Boolean).join(" ")),
    source = readableText(`${m.event || ""} ${m.draw || ""}`),
    bonus = /bonus\s*draw/i.test(source),
    upper = raw.toUpperCase();
  if (m.roundRobin || m.isRoundRobin || /round\s*robin|robin|(?:^|\b)rr(?:\b|$)|group|girone|pool/i.test(`${raw} ${source}`))
    return "RR";
  if (m.circuit === 'tennis-europe' && /junior[\s-]+masters/i.test(String(m.tournamentName || m.tournament?.name || '')) && /^round\s*1$/i.test(readableText(m.round || m.roundName || '')))
    return 'Playoff';
  const ordinals = {FIRST:1,SECOND:2,THIRD:3,FOURTH:4,FIFTH:5,SIXTH:6},
    ordinalWord = upper.match(/\b(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH)\s+ROUND\b/),
    ordinalNumber = upper.match(/\b([1-9])(?:ST|ND|RD|TH)\s+ROUND\b/) || upper.match(/\bROUND\s+([1-9])\b/) || upper.match(/^R([1-9])$/);
  if (ordinalWord || ordinalNumber) return "R" + (ordinalWord ? ordinals[ordinalWord[1]] : ordinalNumber[1]);
  let code = "";
  const explicit = raw.match(/\bS?Q\s*(\d+)\b/i),
    qualSize = (raw.match(
      /QUALIF(?:YING|ICATION)?\s+ROUND\s+OF\s+(64|32|16|8)/i,
    ) || [])[1];
  if (explicit) code = "SQ" + explicit[1];
  else if (qualSize) {
    const sizes = [
      ...new Set(
        (state.data.matches || [])
          .filter(
            (x) =>
              String(x.competitionId || "") === String(m.competitionId || "") &&
              readableText(x.event || x.draw || "") ===
                readableText(m.event || m.draw || ""),
          )
          .map(
            (x) =>
              (readableText(x.round || "").match(
                /QUALIF(?:YING|ICATION)?\s+ROUND\s+OF\s+(64|32|16|8)/i,
              ) || [])[1],
          )
          .filter(Boolean)
          .map(Number),
      ),
    ].sort((a, b) => b - a);
    code = "SQ" + (Math.max(0, sizes.indexOf(Number(qualSize))) + 1);
  } else {
    const ordinal = raw.match(
      /(\d+)\D*(?:ST|ND|RD|TH)?\s+(?:ROUND\s+OF\s+)?QUAL/i,
    );
    if (ordinal) code = "SQ" + ordinal[1];
    else if (/QUARTER/.test(upper) || /\bQF\b/.test(upper)) code = "QF";
    else if (/SEMI/.test(upper) || /\bSF\b/.test(upper)) code = "SF";
    else if (/FINAL/.test(upper) || /^F$/.test(upper)) code = "F";
    else {
      const round =
        upper.match(/\bR(?:OUND)?\s*(64|32|16|8)\b/) ||
        upper.match(/ROUND\s+OF\s+(64|32|16|8)/);
      if (round) code = "R" + round[1];
    }
  }
  return bonus ? (code ? `BONUS ${code}` : "BONUS") : code;
}
function agendaGenderLabel(m) {
  const raw = readableText(
    `${m.gender || ""} ${m.event || ""} ${m.draw || ""} ${m.category || ""}`,
  ).toUpperCase();
  if (/\\b(GS|GD)\\d{0,2}\\b|GIRLS?|FEMALE|FEMMINILE|DONNE?/.test(raw))
    return "Femminile";
  if (/\\b(BS|BD)\\d{0,2}\\b|BOYS?|MALE|MASCHILE|UOMINI?/.test(raw))
    return "Maschile";
  return "";
}
function tournamentDisplayName(t, fallback = "Torneo") {
  const item = t || {};
  return readableText(
    circuit(item) === "tennis-europe"
      ? item.tournamentName || item.searchTournamentName || item.name || fallback
      : item.name || item.tournamentName || fallback,
  );
}
function agendaCircuitLabel(value) {
  const source = circuit(value);
  if (source === "tennis-europe") return "TENNIS EUROPE";
  return source === "itf"
    ? "ITF"
    : "FITP";
}
function agendaTournamentCategoryPlan(matches, tournament) {
  const category = readableText(tournament?.tournamentCategory || matches.find(m => m.tournamentCategory)?.tournamentCategory || ""),
    pairs = category.split(" / ");
  if (circuit(matches[0]) !== "tennis-europe" || pairs.length === 1)
    return { header: category, matchCategories: new Map() };
  const matchCategories = new Map();
  if (!pairs.every(pair => /^U(?:12|14|16|18) · /.test(pair)))
    return { header: "", matchCategories };
  const represented = new Set();
  for (const match of matches) {
    const evidence = readableText([match.event, match.draw, match.ageGroup, match.ageCategory, match.category].filter(Boolean).join(" ")),
      ages = new Set([...evidence.matchAll(/\b(?:(?:U|[BG][SD])\s*(12|14|16|18)|(12|14|16|18)\s*(?:&\s*U|&\s*Under))\b/gi)].map(age => age[1] || age[2]));
    if (ages.size !== 1) continue;
    const age = [...ages][0];
    represented.add(age);
    const pair = pairs.find(pair => pair.startsWith("U" + age + " · "));
    if (pair) matchCategories.set(match, pair.split(" · ")[1]);
  }
  if (represented.size === 1 && matchCategories.size === matches.length)
    return { header: pairs.find(pair => pair.startsWith("U" + [...represented][0] + " · ")) || "", matchCategories: new Map() };
  return { header: "", matchCategories };
}
function agendaTournamentCategoryBadge(category) {
  return category ? `<span class="type tennisEuropeCategory">${esc(category)}</span>` : "";
}
function agendaCircuitBadges(value, tournament = value, category = "", group = []) {
  const source = circuit(value),
    circuitBadge = `<span class="type ${source}">${esc(agendaCircuitLabel(value))}</span>`;
  if(source==='fitp'){
    const labels=new Set();
    for(const row of group.length?group:[value]){
      const raw=tournamentSurfaceLabel(tournament,true,row)||tournamentSurfaceLabel(row,true);
      for(const token of raw.split(' · '))if(token)labels.add(token);
    }
    const parts=[...labels].flatMap(x=>x.split(' / '));
    const unique=[...new Set(parts)],isVenue=x=>/^(INDOOR|OUTDOOR)$/.test(x);
    const label=[unique.filter(isVenue).join(' / '),unique.filter(x=>!isVenue(x)).join(' / ')].filter(Boolean).join(' · ');
    return label?circuitBadge+'<span class="type tournamentConditions">'+esc(label)+'</span>':circuitBadge;
  }
  if (!["tennis-europe", "itf"].includes(source)) return circuitBadge;
  let conditions = tournamentSurfaceLabel(tournament, true);
  if(source==="tennis-europe"){
    const rows=[tournament,value,...group].filter(Boolean);
    const get=keys=>rows.flatMap(row=>keys.map(k=>row[k])).find(v=>typeof v==="string"&&v.trim());
    conditions=tournamentSurfaceLabel({...tournament,surface:get(["surface","courtSurface","playingSurface"]),environment:get(["environment","indoorOutdoor","courtEnvironment"])||rows.map(r=>r.indoor===true?"Indoor":r.outdoor===true?"Outdoor":"").find(Boolean)},true);
    if(!conditions)return circuitBadge+agendaTournamentCategoryBadge(category);
  }
  return `${circuitBadge}${source === "tennis-europe" ? agendaTournamentCategoryBadge(category) : ""}<span class="type tournamentConditions">${esc(conditions || "SUPERFICIE/AMBIENTE NON PUBBLICATI")}</span>`;
}
function agendaTournamentLocation(t, m) {
  const source = circuit(t || m),
    venue = readableText(t?.venueName || t?.clubName || t?.club || ""),
    raw = readableText(t?.location || t?.city || m.location || m.city || "");
  let parts = raw.split(",").map(readableText).filter(Boolean);
  if (
    venue &&
    parts[0] &&
    parts[0].toLocaleLowerCase("it") === venue.toLocaleLowerCase("it")
  )
    parts.shift();
  parts = parts.filter(
    (part, index) =>
      !index ||
      part.toLocaleLowerCase("it") !== parts[index - 1].toLocaleLowerCase("it"),
  );
  if (source === "fitp")
    return parts[0] || readableText(t?.city || m.city || "");
  return parts.length > 1 ? parts.slice(-2).join(", ") : parts[0] || "";
}
function agendaPlayerTeamHtml(m) {
  if ((m.source === "fitp_oop" || ["tennis-europe", "itf"].includes(circuit(m)))) return agendaPersonHtml(m, "player", 0, m.playerName, m.sourceNationality || m.playerNationality || monitoredNationality(m.playerId)) + (m.partner ? "/" + String(m.partner).split(/\s*\/\s*/).map((name,index) => agendaPersonHtml(m, "partner", index, name, m.partnerNationalities?.[index] || "")).join("/") : "");
  if (circuit(m) !== "fitp") return playerTeamHtml(m);
  const player = esc(readablePerson(m.playerName));
  return m.partner ? `${player}/${esc(readablePerson(m.partner))}` : player;
}
function agendaPlayerTeamLinksHtml(m) {
  const playerName = readablePerson(m.playerName),
    playerContent =
      circuit(m) === "fitp"
        ? esc(playerName)+(m.source==="fitp_oop"?agendaParticipantLabels(m,"player",0,playerName):"")
        : (m.source === "fitp_oop" || ["tennis-europe", "itf"].includes(circuit(m))) ? agendaPersonHtml(m, "player", 0, playerName, m.sourceNationality || m.playerNationality || monitoredNationality(m.playerId)) : playerLabelHtml(
            playerName,
            m.sourceNationality ||
              m.playerNationality ||
              monitoredNationality(m.playerId),
            circuit(m) === "itf" ? m.playerItfRanking : m.playerTeRanking,
          ),
    player = `<button class="inlinePlayerLink" data-open-player="${esc(m.playerId)}">${playerContent}</button>`,
    partnerName = readablePerson(m.partner || "");
  if (!partnerName) return player;
  const partnerNative = circuit(m) === "itf" ? m.partnerItfProfileIds?.[0] || m.partnerSourceIds?.[0] || "" : "",
    partnerRecord = partnerNative ? monitoredOpponentPlayer(partnerNative) : (state.data?.players || []).find(
      (p) =>
        readablePerson(p.name).localeCompare(partnerName, "it", {
          sensitivity: "base",
        }) === 0,
    ),
    partnerContent =
      circuit(m) === "fitp"
        ? esc(partnerName)+(m.source==="fitp_oop"?agendaParticipantLabels(m,"partner",0,partnerName):"")
        : (m.source === "fitp_oop" || ["tennis-europe", "itf"].includes(circuit(m))) ? String(partnerName).split(/\s*\/\s*/).map((name,index) => agendaPersonHtml(m, "partner", index, name, m.partnerNationalities?.[index] || "")).join("/") : peopleHtml(
            partnerName,
            m.partnerNationalities || [],
            (circuit(m) === "itf" ? m.partnerItfRankings : m.partnerTeRankings) || [],
          );
  return partnerRecord
    ? `${player}<span class="teamSeparator">/</span><button class="inlinePlayerLink" data-open-player="${esc(partnerRecord.id)}">${partnerContent}</button>`
    : `${player}<span class="teamSeparator">/</span>${participantLinkHtml(m, "partner", partnerName, 0, partnerContent)}`;
}
function agendaTeamNames(m) {
  return [
    readablePerson(m.playerName),
    ...(Array.isArray(m.partner) ? m.partner : [m.partner]),
  ]
    .filter(Boolean)
    .map((name) => readablePerson(name).toLocaleUpperCase("it-IT"))
    .sort();
}
function sameAgendaMatch(a, b) {
  if (circuit(a) !== circuit(b) || a.date !== b.date) return false;
  const aid = String(a.matchId || ""),
    bid = String(b.matchId || "");
  if (aid && bid) return aid === bid;
  if (!matchMeta(a).isDouble || !matchMeta(b).isDouble) return false;
  if (
    String(a.competitionId || a.tournamentName || "") !==
    String(b.competitionId || b.tournamentName || "")
  )
    return false;
  const at = agendaTeamNames(a),
    bt = agendaTeamNames(b);
  return (
    at.length >= 2 &&
    at.length === bt.length &&
    at.every((name, index) => name === bt[index]) &&
    [a.court, a.time, a.round, agendaCourtMatchNumber(a)].join("|") ===
      [b.court, b.time, b.round, agendaCourtMatchNumber(b)].join("|")
  );
}
// Reconcile completed Europe results from draw and OOP sources without deleting source evidence.
function dedupeVerifiedEuropeResults(items) {
  const text = value => String(value || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const list = value => (Array.isArray(value) ? value : String(value || '').split(/\s*\/\s*/)).map(text).filter(Boolean).sort();
  const date = m => {
    const value = String(m.date || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10) === value ? value : '';
  };
  const score = m => {
    const value = String(m.score || m.result || '').trim().toUpperCase();
    if (/^(?:W[\s.\/-]*O\.?|WALK[\s-]*OVER)$/.test(value)) return 'WO';
    return /\d\s*-\s*\d/.test(value) ? value.replace(/[\s\[\]]/g,'') : '';
  };
  const round = m => {
    const value = text(m.round);
    return ({qf:'quarter final',quarterfinal:'quarter final',quarterfinals:'quarter final','quarter finals':'quarter final',sf:'semi final',semifinal:'semi final',semifinals:'semi final','semi finals':'semi final',f:'final',finals:'final'})[value] || value;
  };
  const event = m => {
    const raw = [m.event,m.draw,m.eventType].filter(Boolean).join(' '),code = raw.match(/\b[BG][SD]\d{2}\b/i)?.[0];
    return code ? code.toUpperCase() : '';
  };
  const draw = m => {
    if (m.drawId) return String(m.drawId).toLowerCase();
    try { const u = new URL(m.drawUrl || m.drawSourceUrl); return String(u.searchParams.get('draw') || u.pathname.match(/\/draws?\/([^/]+)\/?$/i)?.[1] || '').toLowerCase(); } catch { return ''; }
  };
  const phase = m => { const value=text([m.event,m.draw,m.phase].filter(Boolean).join(' '));return /qualif/.test(value)?'qualifying':/main draw|main|principale/.test(value)?'main':''; };
  const group = m => text(m.groupName || m.group || m.pool || '');
  const native = values => (Array.isArray(values)?values:[]).map(v=>String(v||'').toLowerCase()).filter(v=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)).sort();
  const agreeIds = (a,b,field) => { const x=native(a[field]),y=native(b[field]);return !x.length || !y.length || x.join('|')===y.join('|'); };
  const compatible = (a,b) => {
    if (phase(a) && phase(b) && phase(a)!==phase(b) || draw(a) && draw(b) && draw(a)!==draw(b) || group(a) && group(b) && group(a)!==group(b)) return false;
    if (!agreeIds(a,b,'partnerTeProfileIds') || !agreeIds(a,b,'opponentTeProfileIds')) return false;
    for (const field of ['won','advances']) if (typeof a[field]==='boolean' && typeof b[field]==='boolean' && a[field]!==b[field]) return false;
    // A generic round-robin label cannot identify one encounter, even with the same score.
    if (/round robin|group|girone/.test(round(a)) && !(draw(a) && draw(a)===draw(b) && group(a) && group(a)===group(b))) return false;
    return true;
  };
  const quality = m => (date(m)?10000:0) + (m.sourceKind==='official_oop_result'?100:0) + Object.values(m).filter(v=>v!==undefined&&v!==null&&v!==''&&(!Array.isArray(v)||v.length)).length;
  const buckets=new Map();
  for (const m of items) {
    if (circuit(m)!=='tennis-europe' || m.manual || m.manualEvent || m.agendaOnly || !m.playerId || !m.competitionId || !score(m) || !round(m) || !event(m)) continue;
    // Invalid nonempty dates are not treated as an undated source.
    if (m.date && !date(m)) continue;
    const partners=list(m.partner),opponents=list(m.opponentOptions?.length?m.opponentOptions:m.opponent);
    const doubles=/^[BG]D/.test(event(m));
    if (doubles ? partners.length!==1 || opponents.length!==2 : partners.length!==0 || opponents.length!==1) continue;
    if ([...partners,...opponents].some(n=>n.split(' ').length<2)) continue;
    const key=JSON.stringify([m.playerId,String(m.competitionId).toLowerCase(),event(m),round(m),partners,opponents,score(m)]);
    const rows=buckets.get(key)||[];rows.push(m);buckets.set(key,rows);
  }
  const replacement=new Map();
  for (const rows of buckets.values()) {
    const clusters=[];
    for (const m of rows.filter(date).sort((a,b)=>quality(b)-quality(a))) {
      const candidates=clusters.filter(c=>date(c.best)===date(m)&&c.rows.every(other=>compatible(other,m)));
      if (candidates.length===1) { const c=candidates[0];c.rows.push(m);replacement.set(m,c.best); }
      else clusters.push({best:m,rows:[m]});
    }
    for (const m of rows.filter(m=>!date(m))) {
      const candidates=clusters.filter(c=>c.rows.every(other=>compatible(other,m)));
      if (candidates.length===1) replacement.set(m,candidates[0].best);
    }
  }
  const seen=new Set(),result=[];
  for (const m of items) { const row=replacement.get(m)||m;if(!seen.has(row)){seen.add(row);result.push(row);} }
  return result;
}

function agendaOopRows(items) {
 const text=v=>String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
 const day=m=>String(m.date||'').replaceAll('-','');
 const oop=m=>m.source==='itf_oop'||m.sourceKind==='official_oop_result'||/tennis.europe.*oop|^oop$/i.test(m.source||'');
 const round=m=>text(m.round).replace(/quarter finals?|quarterfinals?|^qf$/,'quarter final').replace(/semi finals?|semifinals?|^sf$/,'semi final').replace(/^finals?$|^f$/,'final');
 const teams=m=>[m.playerName,m.partner,...(m.opponentOptions?.length?m.opponentOptions:String(m.opponent||'').split('/'))].map(text).filter(Boolean).sort();
 const kind=m=>/double|doppio|\b[bg]d\d*/i.test([m.matchType,m.event,m.draw].join(' '))?'D':'S';
 const same=(a,b)=>{
  if(a.manual||a.manualEvent||a.agendaOnly||b.manual||!a.playerId||a.playerId!==b.playerId||circuit(a)!==circuit(b)||!a.competitionId||text(a.competitionId)!==text(b.competitionId)||!day(a)||day(a)!==day(b)||kind(a)!==kind(b))return false;
  if(a.drawId&&b.drawId&&a.drawId!==b.drawId)return false;
  if(a.phase&&b.phase&&text(a.phase)!==text(b.phase))return false;
  if(a.sourceMatchId&&b.sourceMatchId)return String(a.sourceMatchId)===String(b.sourceMatchId);
  const x=teams(a),y=teams(b);return round(a)&&round(a)===round(b)&&x.length>=(kind(a)==='D'?4:2)&&x.every(n=>n.split(' ').length>=2)&&JSON.stringify(x)===JSON.stringify(y);
 };
 // A mobile cache can still contain the provisional OOP row after the draw is resolved.
 const kept=new Map(),output=items.slice(0,0);
 for(const m of items){
   if(m.source!=='fitp_oop'||m.manual||m.manualEvent||!m.playerId||!m.competitionId||!day(m)){output.push(m);continue;}
   const draw=m.fitpDrawMatch;
   const slot=m.court&&m.courtMatchNumber?[text(m.court),m.courtMatchNumber,m.time||'',text(m.opponent).split(' ').sort().join(' ')]:null;
   if(!draw&&(!slot||!m.opponent)){output.push(m);continue;}
   const k=JSON.stringify([m.playerId,m.competitionId,day(m),kind(m),draw||[slot,text(m.event),text(m.round)]]);
   const weight=r=>Number(!!r.outcomeConfirmed)*16+Number(!!r.score)*8+Number(!r.opponentPending)*4+Number(!r.conditionalFitp)*2+Number(!!r.opponent);
   if(!kept.has(k)){kept.set(k,output.length);output.push(m);continue;}
   const index=kept.get(k);
   if(weight(m)>=weight(output[index]))output[index]=m;
 }
 const slotKey=m=>JSON.stringify([m.competitionId,m.playerId,day(m),kind(m),text(m.court),String(m.courtMatchNumber)]);
 const timed=m=>m.source==='fitp_oop'&&!m.manual&&!m.manualEvent&&m.playerId&&m.competitionId&&day(m)&&m.court&&m.courtMatchNumber;
 const slots=new Map();
 for(const r of output)if(timed(r)&&!r.opponentPending&&!r.conditionalFitp&&r.opponent){
   const k=slotKey(r);
   slots.set(k,slots.has(k)?null:r);
 }
 // A qualified opponent can replace a provisional Q after court order changes.
 const movedQ=m=>{
   if(!timed(m)||kind(m)!=='S'||!m.opponentPending||m.score||m.outcomeConfirmed||
      !/^Q\d*$/i.test(m.opponentEntryTypes?.[0]||'')||!m.time||!(m.round||m.roundLabel))return false;
   const category=r=>{
     const v=String(r.categoryCode||r.event||r.draw||'').toUpperCase();
     const sex=/FEMMINILE|\bSF/.test(v)?'F':/MASCHILE|\bSM/.test(v)?'M':'';
     return sex+(v.match(/(?:S[MF]U?|UNDER\s*|\bU)(\d{1,2})\b/)?.[1]||'');
   };
   const candidates=output.filter(r=>timed(r)&&!r.opponentPending&&!r.conditionalFitp&&r.opponent&&
     r.playerId===m.playerId&&r.competitionId===m.competitionId&&day(r)===day(m)&&kind(r)==='S'&&
     text(r.court)===text(m.court)&&r.time===m.time&&category(r)&&category(r)===category(m)&&
     (!r.drawUrl||!m.drawUrl||r.drawUrl===m.drawUrl)&&
     (!r.fitpDrawMatch||!m.fitpDrawMatch||r.fitpDrawMatch===m.fitpDrawMatch)&&
     (m.round&&r.round?round(r)===round(m):m.roundLabel&&text(r.roundLabel)===text(m.roundLabel))&&
     (/^Q\d*$/i.test(r.opponentEntryTypes?.[0]||'')||r.walkover||r.outcomeConfirmed));
   return candidates.length===1;
 };
 items=output.filter(m=>{
   if(movedQ(m))return false;
   if(!timed(m)||!(m.conditionalFitp||m.opponentPending)||m.score||m.outcomeConfirmed)return true;
   const r=slots.get(slotKey(m));
   if(!r||m.fitpDrawMatch&&r.fitpDrawMatch&&m.fitpDrawMatch!==r.fitpDrawMatch)return true;
   const code=x=>String(x.event||x.draw||'').toUpperCase().match(/\b(?:[SD][MFX]|UNDER\s*|U)(\d{1,2})\b/)?.[1];
   return !!(code(m)&&code(r)&&code(m)!==code(r));
 });
 const authoritative=items.filter(oop);
 return dedupeAgendaMatches(items.filter(m=>oop(m)||!authoritative.some(o=>same(m,o))));
}
function dedupeAgendaMatches(items, agendaOnly = false) {
  if(agendaOnly)return agendaOopRows(items);
  const name = v => String(v || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const opponents = match => (match.opponentOptions?.length ? match.opponentOptions : String(match.opponent || '').split(/\s*\/\s*/)).map(name).filter(Boolean);
  const doubles = match => /\b[bg]d\d+\b|doubles|doppio/i.test([match.event,match.draw,match.matchType,match.eventType].join(' '));
  const slot = match => {
    const tournament = String(match.competitionId || '').toLowerCase();
    const date = String(match.date || '').replaceAll('-', '');
    const court = name(match.court).replace(/^(court|campo)\s*/, '');
    const number = agendaCourtMatchNumber(match);
    return tournament && date && court && number ? [tournament,date,court,number].join('|') : '';
  };
  const complete = items.filter(match => circuit(match) === 'tennis-europe' && doubles(match) && match.partner && opponents(match).length === 2);
  const unique = [], buckets = new Map();
  for (const match of items) {
    const key = slot(match), op = opponents(match);
    const wrong = !match.manual && !match.partner && !match.score && !match.result &&
      circuit(match) === 'tennis-europe' && doubles(match) && op.length === 1 && key &&
      complete.some(full => full.playerId === match.playerId && slot(full) === key && name(full.partner) === op[0]);
    // Confirmed obsolete Marsa row: the completed double moved from Court 2 to Court 3.
    // Keep this repair scoped to the owner's reported 13 October occurrence.
    const obsoleteCereghiniRow = !match.manual && !match.partner && !match.score && !match.result &&
      circuit(match) === 'tennis-europe' && match.playerId === 'virginia-cereghini' &&
      String(match.competitionId || '').toLowerCase() === '04da84af-89e2-4623-aee5-eb00e7e6c90c' &&
      String(match.date || '').replaceAll('-', '') === '20261013' &&
      /\bgd14\b/i.test([match.event, match.draw].join(' ')) &&
      name(match.round) === 'round of 16' && !match.opponentPending &&
      name(match.court).replace(/^(court|campo)\s*/, '') === '2' && agendaCourtMatchNumber(match) === 5 &&
      op.length === 1 && /^(?:ivona dirnbek)(?: dirnbek)?$/.test(op[0]);
    if (wrong || obsoleteCereghiniRow) continue;
    const bucketKey = JSON.stringify([circuit(match), match.date]);
    let bucket = buckets.get(bucketKey);
    if (!bucket) {
      bucket = {rows: [], byId: new Map(), withoutId: []};
      buckets.set(bucketKey, bucket);
    }
    const id = String(match.matchId || "");
    const exact = id ? bucket.byId.get(id) : null;
    const candidates = id
      ? (exact ? [exact, ...bucket.withoutId] : bucket.withoutId)
      : bucket.rows;
    if (!candidates.some(existing => sameAgendaMatch(existing, match))) {
      unique.push(match);
      bucket.rows.push(match);
      if (id) bucket.byId.set(id, match);
      else bucket.withoutId.push(match);
    }
  }
  return dedupeVerifiedEuropeResults(unique);
}
function canonicalPlayerMatches(items) {
  const players = new Map();
  for (const match of (items || []).filter(match => (circuit(match) === "tennis-europe" || ((circuit(match) === "fitp" && match.source === "fitp_oop") || (circuit(match) === "itf" && match.source === "itf_oop"))))) {
    const rows = players.get(match.playerId) || [];
    rows.push(match);
    players.set(match.playerId, rows);
  }
  return [...players.values()].flatMap(rows =>
    dedupeAgendaMatches(mergeAgenda([], rows)));
}
function normalizeMatchProjection(data) {
  if (!data) return data;
  const matches = canonicalPlayerMatches((data.matches || []).filter(m => !m.agendaOnly));
  const advances = (data.matches || []).filter(m => m.agendaOnly === true);
  return { ...data, matches,
    agenda: canonicalPlayerMatches(mergeAgenda([...(data.agenda || []), ...advances], matches)),
    results: (data.results || []).filter(match => (circuit(match) === "tennis-europe" || ((circuit(match) === "fitp" && match.source === "fitp_oop") || (circuit(match) === "itf" && match.source === "itf_oop"))) && !match.agendaOnly) };
}
function agendaMatchRows(matches) {
  const groups = [];
  for (const match of matches) {
    const estimated = agendaEstimatedMinutes(match),
      key = Number.isFinite(estimated) ? String(estimated) : agendaTime(match),
      group = groups.find((item) => item.key === key);
    if (group) group.matches.push(match);
    else groups.push({ key, matches: [match] });
  }
  return groups.flatMap((group) => {
    const rows = [];
    for(let i=0;i<group.matches.length;){
      const size=group.matches.length-i===4?2:3;
      rows.push(group.matches.slice(i,i+size));
      i+=size;
    }
    return rows;
  });
}
function syncWeeklyAgendaVisibility(tournamentGroups) {
  const visible = weeklyAgendaTournaments(tournamentGroups).length > 0;
  $("weeklyAgendaToggle").hidden = !visible;
  if (!visible) {
    $("weeklyAgendaPanel").hidden = true;
    $("weeklyAgendaContent").innerHTML = "";
    $("weeklyAgendaToggle").setAttribute("aria-expanded", "false");
  }
  return visible;
}
function weeklyAgendaTournaments(tournamentGroups) {
  if (!state.data) return [];
  const today = iso(new Date());
  return (tournamentGroups || groups(false))
    .map(t => weeklyActiveTournament(t, today))
    .filter(Boolean)
    .filter(t => overlap(t, today, today));
}
function renderWeeklyAgenda(tournamentGroups) {
  tournamentGroups=tournamentGroups||groups(false);
  if (!syncWeeklyAgendaVisibility(tournamentGroups)) return;
  const tournaments = weeklyAgendaTournaments(tournamentGroups).sort(
        (a, b) =>
          String(a.startDate || "").localeCompare(String(b.startDate || "")) ||
          String(a.name || a.tournamentName || "").localeCompare(
            String(b.name || b.tournamentName || ""),
            "it",
          ),
      );
  $("weeklyAgendaTitle").textContent = "Tornei in corso";
  $("weeklyAgendaContent").innerHTML = tournaments.length
    ? `<div class="weeklyTournamentList">${tournaments
        .map(
          (tournament) =>
            `<button type="button" class="weeklyTournament ${circuit(tournament)}" data-event-color="${esc(tournament.eventColor || '')}" data-weekly-tournament="${esc(tournamentKey(tournament))}"><span class="weeklyTournamentCircuit">${esc(tournament.manualEvent ? calendarEventType(tournament) : circuit(tournament) === "tennis-europe" ? "Tennis Europe" : circuit(tournament).toUpperCase())}</span><strong>${esc(tournamentDisplayName(tournament))}</strong><small>${esc(tournamentLocationLabel(tournament))}</small><span>${tournament.players.map((player) => `<b>${esc(player)}</b>`).join(", ")}</span></button>`,
        )
        .join("")}</div>`
    : '<div class="empty">Nessun giocatore in tornei in corso.</div>';
  document
    .querySelectorAll("[data-weekly-tournament]")
    .forEach(
      (button) =>
        (button.onclick = () => {
          location.hash =
            "tournament/" + encodeURIComponent(button.dataset.weeklyTournament);
        }),
    );
}
// STABLE_MATCH_DOM_START
// Patch the existing tree: unchanged flag images stay connected and keep their src.
function updateMatchContent(container, markup) {
  const template = document.createElement("template");
  template.innerHTML = markup;
  if (container.childNodes.length === template.content.childNodes.length &&
      [...container.childNodes].every((node, i) => node.isEqualNode(template.content.childNodes[i]))) return false;
  const keyOf = node => {
    if (node.nodeType !== 1) return "";
    for (const attr of ["id", "data-stable-match", "data-profile-tournament", "data-opponent-tournament", "data-tournament-player", "data-profile", "data-weekly-tournament"])
      if (node.hasAttribute(attr)) return attr + ":" + node.getAttribute(attr);
    if (node.matches("img.countryFlag")) return "flag:" + node.getAttribute("src");
    return "";
  };
  const compatible = (a, b) => a && a.nodeType === b.nodeType &&
    (a.nodeType !== 1 || (a.namespaceURI === b.namespaceURI && a.tagName === b.tagName &&
      keyOf(a) === keyOf(b) && (a.getAttribute("class") || "").split(/\s+/)[0] === (b.getAttribute("class") || "").split(/\s+/)[0]));
  function patch(parent, desired) {
    let cursor = parent.firstChild;
    for (const next of [...desired.childNodes]) {
      let current = compatible(cursor, next) ? cursor : null;
      if (!current && keyOf(next))
        for (let candidate = cursor; candidate; candidate = candidate.nextSibling)
          if (compatible(candidate, next)) { current = candidate; break; }
      if (!current) {
        parent.insertBefore(document.importNode(next, true), cursor);
        continue;
      }
      if (current !== cursor) parent.insertBefore(current, cursor);
      if (!current.isEqualNode(next)) {
        if (current.nodeType === 1) {
          for (const attr of [...current.attributes])
            if (!next.hasAttributeNS(attr.namespaceURI, attr.localName)) current.removeAttributeNode(attr);
          for (const attr of [...next.attributes])
            if (current.getAttributeNS(attr.namespaceURI, attr.localName) !== attr.value)
              current.setAttributeNS(attr.namespaceURI, attr.name, attr.value);
          patch(current, next);
        } else if (current.nodeValue !== next.nodeValue) current.nodeValue = next.nodeValue;
      }
      cursor = current.nextSibling;
    }
    while (cursor) { const next = cursor.nextSibling; cursor.remove(); cursor = next; }
  }
  patch(container, template.content);
  return true;
}
function updateDailyAgenda(dailyAgenda, markup) {
  return updateMatchContent(dailyAgenda, markup);
}
// STABLE_MATCH_DOM_END
function renderAgenda() {
  refreshVisibleData();
  const agendaTournaments = groups(false),
    resolveTournament = createMatchTournamentResolver(agendaTournaments),
    key = iso(state.agenda),
    eligibleIds = state.categoryFilters?.size || /^[MF]$/.test(state.sexFilter) ? new Set(calendarEligiblePlayers().map(player => player.id)) : null,
    items = dedupeAgendaMatches(
      (state.data.agenda || []).filter(
        (m) => agendaMatchDay(m) === key && state.selected.has(m.playerId) && (!eligibleIds || eligibleIds.has(m.playerId)) && !(circuit(m) === "itf" && itfBye(m)),
      ),
      true,
    );
  items.sort(agendaChronologicalCompare);
  $("agendaToday").textContent =
    key === iso(new Date()) ? "Oggi" : agendaBtnFmt(state.agenda);
  $("agendaGoToday").hidden = key === iso(new Date());

  if ($("agendaMode")) $("agendaMode").value = state.agendaMode;
  const tournamentGroups = new Map();
  for (const m of items) {
    const tournament = resolveTournament(m),
      identity = [
        circuit(m),
        m.competitionId ||
          tournament?.competitionId ||
          m.tournamentName ||
          tournament?.name,
      ].join("|"),
      group = tournamentGroups.get(identity) || {
        tournament,
        matches: [],
        firstOrder: agendaEstimatedMinutes(m),
      };
    group.matches.push(m);
    group.matches.sort(agendaChronologicalCompare);
    group.firstOrder = Math.min(group.firstOrder, agendaEstimatedMinutes(m));
    tournamentGroups.set(identity, group);
  }
  const categoryPlans = new Map();
  for (const { tournament, matches } of tournamentGroups.values()) {
    const plan = agendaTournamentCategoryPlan(matches, tournament);
    for (const match of matches) categoryPlans.set(match, {...plan,group:matches});
  }
  const sourceRank = { itf: 0, "tennis-europe": 1, fitp: 2 };
  const tournamentBlocks = [...tournamentGroups.values()].sort(
    (a, b) =>
      (sourceRank[circuit(a.matches[0])] ?? 9) -
        (sourceRank[circuit(b.matches[0])] ?? 9) ||
      a.firstOrder - b.firstOrder ||
      String(
        a.tournament?.name || a.matches[0]?.tournamentName || "",
      ).localeCompare(
        String(b.tournament?.name || b.matches[0]?.tournamentName || ""),
        "it",
      ),
  );
  const isChronological = state.agendaMode === "chronological";
  let blocks = tournamentBlocks;
  if (isChronological) {
    const byMatch = new Map();
    tournamentBlocks.forEach((group, rank) => {
      for (const match of group.matches) byMatch.set(match, {group,rank});
    });
    const timeline = items.map(m => {
      const time = agendaEstimatedMinutes(m);
      return {...byMatch.get(m), m, at: Number.isFinite(time) ? time : Infinity};
    });
    timeline.sort((a,b) => a.at - b.at || a.rank - b.rank);
    blocks = [];
    const remaining=new Map();
    for(const {at} of timeline)remaining.set(at,(remaining.get(at)||0)+1);
    for (const {group,m,at} of timeline) {
      if (!Number.isFinite(at) || blocks.at(-1)?.at !== at || blocks.at(-1).size === blocks.at(-1).limit)
        blocks.push({at,size:0,limit:remaining.get(at)===4?2:3,groups:[]});
      remaining.set(at,remaining.get(at)-1);
      const slot = blocks.at(-1);
      slot.size++;
      if (slot.groups.at(-1)?.group !== group)
        slot.groups.push({group,tournament:group.tournament,matches:[]});
      slot.groups.at(-1).matches.push(m);
    }
  }
  const renderGroup = ({ tournament, matches }) => {
          const sample = matches[0],
            blockTournament = tournament || resolveTournament(sample),
            tKey = blockTournament ? tournamentKey(blockTournament) : "",
            name = tournamentDisplayName(
              blockTournament,
              sample.tournamentName || "Torneo",
            ),
            place = agendaTournamentLocation(blockTournament, sample),
            courtConditions = tournamentSurfaceLabel(blockTournament || sample),
            source = circuit(sample),
            rows = isChronological ? [matches] : agendaMatchRows(matches);
          return `<section class="agendaTournamentBlock ${source}${isChronological ? ` chronologicalAgendaBlock simultaneous-${matches.length}` : ""}"><header class="agendaTournamentHead"><div><h3>${tKey ? `<button data-open-tournament="${esc(tKey)}">${esc(name)}</button>` : `<span>${esc(name)}</span>`}<small>${esc([place, ["tennis-europe", "itf", "fitp"].includes(source) ? "" : courtConditions].filter(Boolean).join(" · "))}</small></h3></div><div class="agendaTournamentBadges">${agendaCircuitBadges(sample, blockTournament || sample, categoryPlans.get(sample).header, categoryPlans.get(sample).group)}</div></header><div class="agendaTournamentMatches">${rows
            .map(
              (row) =>
                `<div class="agendaMatchRow matches-${row.length}">${row
                  .map((m) => {
                    const x = matchMeta(m),
                      loss = m.advances === false ? " loss" : "",
                      win = m.advances === true ? " win" : "",
                      number = agendaCourtMatchNumber(m),
                      round = agendaRoundCode(m),
                      schedule = agendaSchedule(m),
                      showNumber = number && !schedule.hideNumber,
                      numberText =
                        schedule.numberText ||
                        (showNumber ? `Match n°${number}` : ""),
                      oopUrl = agendaOrderOfPlayUrl(m),
                      whenTag = oopUrl ? "a" : "div",
                      whenAttrs = oopUrl
                        ? ` href="${esc(oopUrl)}" target="_blank" rel="noopener" aria-label="Apri l'ordine di gioco ufficiale di ${esc(readableText(m.tournamentName || "questo torneo"))} per il ${esc(displayDate(m.date))}"`
                        : "",
                      itemTournament = resolveTournament(m),
                      omitSchedule = m.source === "fitp_oop" && m.date === "2026-12-28" &&
                        /^(carlotta arginelli|arginelli carlotta)$/i.test(String(m.playerName || "").trim()) &&
                        m.schedulePending &&
                        (m.courtPending || !m.court || /campo da definire/i.test(m.court)) &&
                        !schedule.restText && !numberText;
                    return `<article class="agendaItem${loss}${win}${agendaLongCourt(m) ? " agendaLongCourt" : ""}" data-stable-match="${esc(m.id || [m.playerId,m.competitionId || m.tournamentName,m.date,m.event,m.round,m.opponent].join("|"))}"><div class="agendaWhen"><div class="agendaRoundLabels${m.source==='fitp_oop'?' fitpAgendaLabels':''}">${round ? (oopUrl && m.source!=='fitp_oop' ? `<a class="type roundCode agendaRoundOopLink" ${whenAttrs.trim()}>${esc(round)}</a>` : `<span class="type roundCode">${esc(round)}</span>`) : ""}${agendaDrawCodeHtml(m, itemTournament)}</div>${categoryPlans.get(m).matchCategories.has(m) ? `<div class="agendaRoundLabels">${agendaTournamentCategoryBadge(categoryPlans.get(m).matchCategories.get(m))}</div>` : ""}${omitSchedule ? "" : `<${whenTag} class="agendaWhenDetails${oopUrl ? " agendaWhenLink" : ""}"${whenAttrs}><small class="agendaCourtField${m.court ? "" : " agendaFieldEmpty"}">${m.court ? esc(agendaCourtName(m)) : "—"}</small>${schedule.restText ? `<small class="agendaRestLabel"><span>${esc(schedule.restText)}</span>${schedule.restDetail ? `<em>${esc(schedule.restDetail)}</em>` : ""}</small>` : ""}<small class="agendaCourtMatch${numberText ? "" : " agendaFieldEmpty"}">${numberText ? `<span>${esc(numberText)}</span>${schedule.numberDetail ? `<em>${esc(schedule.numberDetail)}</em>` : ""}` : "—"}</small><time class="${schedule.timeText ? "" : "agendaFieldEmpty"}">${schedule.timeText ? esc(schedule.timeText) : "—"}</time>${agendaItalianTimeHtml(m)}</${whenTag}>`}</div><div class="agendaMatchBody"><div class="agendaTitle">${agendaPlayerTeamLinksHtml(m)}</div><p class="versus">${opponentHtml(m, x, true)}</p>${agendaResultHtml(m, x)}${x.condition ? `<p class="condition">${esc(readableText(x.condition))}</p>` : ""}</div></article>`;
                  })
                  .join("")}</div>`,
            )
            .join("")}</div></section>`;
  };
  const markup = blocks.length
    ? `<div class="agendaList">${blocks.map(block => isChronological
        ? `<div class="agendaTimeSlot slots-${block.size}">${block.groups.map(renderGroup).join("")}</div>`
        : renderGroup(block)).join("")}</div>`
    : '<div class="empty">Nessuna partita confermata per questa giornata.</div>';
  const dailyAgenda = $("dailyAgenda");
  const manualMarkup=manualCalendarAgendaHtml(key, agendaTournaments);
  const combinedMarkup=manualMarkup ? (blocks.length ? markup.replace('<div class="agendaList">','<div class="agendaList">'+manualMarkup) : '<div class="agendaList">'+manualMarkup+'</div>') : markup;
  if (!updateDailyAgenda(dailyAgenda, combinedMarkup) && dailyAgenda.querySelector?.('[data-open-player]')?.onclick) return;
  dailyAgenda.querySelectorAll("[data-open-tournament]").forEach(
    (x) =>
      (x.onclick = (event) => {
        if (hasLocalMouseSelection(event, x)) return;
        location.hash =
          "tournament/" + encodeURIComponent(x.dataset.openTournament);
      }),
  );
  bindParticipantNavigation(dailyAgenda);
}
function tournamentKey(t) {
  const identity =
    t.competitionId ||
    t.itfTournamentKey ||
    t.teTournamentId ||
    String(t.name)
      .toUpperCase()
      .replace(/[^A-Z0-9]+/g, "-");
  return `${identity}|${cityCountry(t.location)}|${circuit(t)}`;
}
function tournamentConcluded(t, today = iso(new Date())) {
  const end = String(t?.endDate || t?.officialEndDate || t?.startDate || "").slice(0,10);
  return (/^\d{4}-\d{2}-\d{2}$/.test(end) && end < today) || /^(finished|completed|concluso)$/i.test(String(t?.status || ""));
}
function tournamentCancelled(t) {
  return t?.cancelled === true || t?.canceled === true || t?.source?.cancelled === true ||
    /cancelled|canceled|annullat/i.test([t?.status,t?.tournamentStatus,t?.source?.status].filter(Boolean).join(" "));
}
// Preserve positive ITF and Tennis Europe draw evidence through later acceptance projections.
function verifiedItfTournament(t, today = iso(new Date())) {
  const start = String(t?.qualificationStartDate || t?.startDate || t?.officialStartDate || '').slice(0,10);
  return Boolean(t?.playerId && t?.competitionId && ['itf','tennis-europe'].includes(t.circuit) && (t.drawConfirmed === true || /draw_confirmed|official_draw|confirmed_in_official_draw/i.test([t.calendarState,t.entryStatus].join(' '))));
}
function mergeVerifiedItfTournamentRows(rows, today = iso(new Date())) {
  const merged = new Map();
  for (const row of rows || []) {
    const key = [row.playerId, row.circuit || row.sourceId || '', String(row.competitionId || row.id || row.name).toUpperCase()].join('|');
    const old = merged.get(key);
    const proof = t => Boolean(t && (t.drawConfirmed === true || /draw_confirmed|official_draw|confirmed_in_official_draw/i.test([t.calendarState,t.entryStatus].join(' '))));
    const start = String(old?.qualificationStartDate || old?.startDate || old?.officialStartDate || '').slice(0,10);
    if (row.playerId && row.competitionId && ['itf','tennis-europe'].includes(row.circuit) && old && proof(old)) {
      const next = {...old,...row,calendarState:'draw_confirmed',entryStatus:'official_draw',drawConfirmed:true,cancelled:false,canceled:false,acceptanceCode:'',acceptancePosition:null,acceptanceList:'',calendarListLabel:''};
      if (/withdrawn|removed|excluded|ritirat|cancelled|canceled/i.test(next.status || '')) next.status = 'detected';
      merged.set(key,next);
    } else merged.set(key,row);
  }
  return [...merged.values()];
}
function playerTournamentEligible(t) {
  if (['itf','tennis-europe'].includes(t?.circuit) && (t.drawConfirmed === true || /draw_confirmed|official_draw|confirmed_in_official_draw/i.test([t.calendarState,t.entryStatus].join(' ')))) return true;
  if (tournamentCancelled(t)) return false;
  if (/withdrawn|removed|excluded|ritirat/i.test([t?.entryStatus,t?.status,t?.acceptanceList].join(" ")) || /^W(?:-|$)/i.test(String(t?.acceptanceCode || ""))) return false;
  const confirmed = /draw_confirmed|official_draw/i.test([t?.calendarState,t?.entryStatus].join(" ")) || t?.drawConfirmed === true;
  if (tournamentConcluded(t) && confirmed) return true;
  const code = String(t?.acceptanceCode || t?.acceptanceList || t?.entryStatus || "").split("-")[0].toUpperCase();
  if (tournamentConcluded(t) && /^(A|ALTERNATE|ALTERNATES)$/.test(code) && !confirmed) return false;
  return active(t);
}

function effectiveAcceptanceLabel(entry) {
  if (tournamentConcluded(entry)) return "";
  return /(?:draw_confirmed|official_draw)/i.test(`${entry?.calendarState || ""} ${entry?.entryStatus || ""}`) ? "" : entry?.calendarListLabel || "";
}
function groups(selectedOnly = true) {
  const map = new Map();
  const demographicFilterActive = state.categoryFilters?.size || /^[MF]$/.test(state.sexFilter);
  const compareNames = new Intl.Collator("it", {sensitivity: "base"}).compare;
  const players = new Map();
  for (const player of state.data.players || []) if (!players.has(player.id)) players.set(player.id, player);
  for (const t of state.data.tournaments || []) {
    if ((selectedOnly && (!state.selected.has(t.playerId) || demographicFilterActive && !matchesDemographicFilters(players.get(t.playerId)))) || !active(t))
      continue;
    const entry = {...t, calendarListLabel: effectiveAcceptanceLabel(t), playerName: readablePerson(players.get(t.playerId)?.name || t.playerName || "")};
    const key = tournamentKey(t),
      g = map.get(key) || {
        ...t,
        people: [],
        players: [],
        playerIds: [],
        labels: [],
      };
    if (!g.people.some((p) => p.playerId === t.playerId)) g.people.push(entry);
    if (entry.calendarListLabel && !g.labels.includes(entry.calendarListLabel))
      g.labels.push(entry.calendarListLabel);
    map.set(key, g);
  }
  for (const g of map.values()) {
    g.people.sort((a, b) =>
      compareNames(readablePerson(a.playerName), readablePerson(b.playerName)),
    );
    g.players = g.people.map((t) =>
      t.calendarListLabel
        ? `${t.playerName} ${t.calendarListLabel}`
        : t.playerName,
    );
    g.playerIds = g.people.map((t) => t.playerId);
  }
  return [...map.values()].sort(
    (a, b) =>
      circuitRank(a) - circuitRank(b) ||
      String(a.name).localeCompare(String(b.name)),
  );
}
function renderCalendar() {
  refreshVisibleData();
  if (state.initialMatchProjectionPending && window.courtWatchRefreshPreview?.route === location.pathname + location.search + location.hash) return;
  const first = new Date(
      state.month.getFullYear(),
      state.month.getMonth(),
      1,
      12,
    ),
    last = new Date(
      state.month.getFullYear(),
      state.month.getMonth() + 1,
      0,
      12,
    ),
    start = monday(first),
    monthLabel = monthFmt(first);
  if ($("calendarMonthLabel"))
    $("calendarMonthLabel").textContent =
      monthLabel.charAt(0).toLocaleUpperCase("it-IT") + monthLabel.slice(1);
  if ($("calendarGoToday")) {
    const today = new Date();
    $("calendarGoToday").hidden =
      state.month.getFullYear() === today.getFullYear() &&
      state.month.getMonth() === today.getMonth();
  }
  let html =
    '<div class="weekdays">' +
    ["Lun", "Mar", "Mer", "Gio", "Ven", "Sab", "Dom"]
      .map((x) => `<b>${x}</b>`)
      .join("") +
    "</div>";
  const all = groups();
  for (let ws = new Date(start); ws <= last; ws = add(ws, 7)) {
    const we = add(ws, 6),
      a = iso(ws),
      b = iso(we),
      bars = all.filter((t) => overlap(t, a, b));
    html += `<section class="calWeek"><div class="dates">${[0, 1, 2, 3, 4, 5, 6]
      .map((i) => {
        const d = add(ws, i),
          k = iso(d),
          inCurrent = d.getMonth() === first.getMonth();
        return `<button type="button" class="calDay ${inCurrent ? "" : "out"} ${k === iso(new Date()) ? "today" : ""}" data-date="${k}" aria-label="Apri agenda del ${fmt(d)}">${d.getDate()}</button>`;
      })
      .join("")}</div><div class="bands">${bars
      .map((t) => {
        const rawS = Math.round(
            (new Date((t.startDate || a) + "T12:00:00") - ws) / 864e5,
          ),
          rawE = Math.round(
            (new Date((t.endDate || b) + "T12:00:00") - ws) / 864e5,
          ),
          s = Math.max(0, rawS),
          e = Math.min(6, rawE),
          loc = tournamentLocationLabel(t),
          players = t.players.join(", "),
          playerNamesHtml = t.players
            .map((name) => `<b>${esc(name)}</b>`)
            .join(", ");
        if (e < 0 || s > 6) return "";
        const span = e - s + 1,
          outFlags = Array.from(
            { length: span },
            (_, j) => add(ws, s + j).getMonth() !== first.getMonth(),
          ),
          fadeLeft =
            outFlags.findIndex((x) => !x) === -1
              ? span
              : outFlags.findIndex((x) => !x),
          fadeRight =
            [...outFlags].reverse().findIndex((x) => !x) === -1
              ? span
              : [...outFlags].reverse().findIndex((x) => !x),
          fullyOut = fadeLeft === span,
          fadeStyle = fullyOut
            ? ""
            : `;--fade-left:${(fadeLeft / span) * 100}%;--fade-right:${(fadeRight / span) * 100}%`,
          cls = [
            circuit(t),
            rawS >= 0 && rawS <= 6 ? "rangeStart" : "",
            rawE >= 0 && rawE <= 6 ? "rangeEnd" : "",
            rawS >= 0 && rawS <= 6 && add(ws, s).getMonth() !== first.getMonth()
              ? "startOutMonth"
              : "",
            rawE >= 0 && rawE <= 6 && add(ws, e).getMonth() !== first.getMonth()
              ? "endOutMonth"
              : "",
            fullyOut ? "outMonth" : "",
          ]
            .filter(Boolean)
            .join(" ");
        const displayName = tournamentDisplayName(t);
        return `<button class="tourBand ${cls}" data-event-color="${esc(t.eventColor || '')}" style="grid-column:${s + 1}/${e + 2}${fadeStyle}" data-tournament="${esc(tournamentKey(t))}" title="${esc(displayName + " · " + loc + " · " + players + (t.playerIds.length > 3 ? " (" + t.playerIds.length + ")" : ""))}"><strong>${esc(displayName)}</strong><span>${esc(loc)} · ${playerNamesHtml}</span></button>`;
      })
      .join("")}</div></section>`;
  }
  $("calendar").innerHTML = html;
  document.querySelectorAll(".calDay[data-date]").forEach(
    (x) =>
      (x.onclick = () => {
        state.agenda = new Date(x.dataset.date + "T12:00:00");
        syncMonthFromAgenda();
        saveUiState();
        routeScrollMemory.delete("#agenda");
        location.hash = "agenda";
      }),
  );
  document.querySelectorAll(".tourBand[data-tournament]").forEach(
    (x) =>
      (x.onclick = (event) => {
        if (
          Date.now() < suppressTournamentOpenUntil ||
          hasLocalMouseSelection(event, x)
        )
          return;
        location.hash =
          "tournament/" + encodeURIComponent(x.dataset.tournament);
      }),
  );
  saveRefreshView();
}
function syncPlayersColumnHeight() {
  const calendar = $("calendarCard"),
    card = $("playersCard");
  if (!calendar || !card) return;
  const height = Math.ceil(calendar.getBoundingClientRect().height);
  card.style.maxHeight = height > 0 ? height + "px" : "";
}
function wirePlayersColumnHeight() {
  const calendar = $("calendarCard");
  if (!calendar || typeof ResizeObserver === "undefined") return;
  calendarHeightObserver?.disconnect();
  calendarHeightObserver = new ResizeObserver(syncPlayersColumnHeight);
  calendarHeightObserver.observe(calendar);
  addEventListener("resize", syncPlayersColumnHeight);
  requestAnimationFrame(syncPlayersColumnHeight);
}
let playerRemovalMode = false;
const removedCourtWatchPlayers = new Set();
const confirmedCourtWatchPlayers = new Map();
function removePlayerFromLocalView(playerId) {
  confirmedCourtWatchPlayers.delete(playerId);
  removedCourtWatchPlayers.add(playerId);
  state.data.players = (state.data.players || []).filter((p) => p.id !== playerId);
  for (const key of ['tournaments', 'matches', 'agenda', 'results', 'tournamentEntries'])
    if (Array.isArray(state.data[key])) state.data[key] = state.data[key].filter((item) => item.playerId !== playerId);
  state.selected.delete(playerId);
  saveUiState();
  saveCachedData(state.data);
  playerRemovalMode = false;
  const control = $('removePlayer');
  control.setAttribute('aria-pressed', 'false');
  control.title = 'Rimuovi giocatore';
  location.hash = 'players';
  renderHome();
}
function requestPlayerRemoval(playerId) {
  const player = (state.data?.players || []).find((p) => p.id === playerId);
  if (!player || document.getElementById('playerRemovalDialog')) return;
  const trigger = document.activeElement;
  const dialog = document.createElement('dialog');
  dialog.id = 'playerRemovalDialog';
  dialog.className = 'playerRemovalDialog';
  dialog.setAttribute('aria-labelledby', 'playerRemovalQuestion');
  dialog.innerHTML = `<div class="playerRemovalIcon" aria-hidden="true">⚠️</div><h2 id="playerRemovalQuestion">Sei davvero sicuro di voler rimuovere ${esc(readablePerson(player.name))} dall’elenco Courtwatch.</h2><p class="playerRemovalError" role="alert" hidden></p><div class="playerRemovalActions"><button type="button" class="btn" data-removal-no autofocus>No</button><button type="button" class="btn" data-removal-yes>Sì</button></div>`;
  document.body.append(dialog);
  const yes = dialog.querySelector('[data-removal-yes]');
  const no = dialog.querySelector('[data-removal-no]');
  const error = dialog.querySelector('.playerRemovalError');
  let pending = false;
  const close = () => { if (pending) return; dialog.close(); dialog.remove(); if (trigger?.isConnected) trigger.focus(); };
  no.onclick = close;
  dialog.oncancel = (event) => { event.preventDefault(); close(); };
  yes.onclick = async () => {
    if (pending) return;
    pending = true; yes.disabled = no.disabled = true; error.hidden = true;
    yes.textContent = 'Rimozione…';
    try {
      const response = await fetch(`${PRIVATE_API}/courtwatch-player?playerId=${encodeURIComponent(playerId)}`,
        privateApiOptions({method: 'DELETE', credentials: 'same-origin', cache: 'no-store'}));
      if (!response.ok) throw new Error('remove_player_http_' + response.status);
      const result = await response.json();
      if (result.removed !== true || result.playerId !== playerId) throw new Error('remove_player_not_confirmed');
      pending = false; close(); removePlayerFromLocalView(playerId);
    } catch (failure) {
      pending = false; yes.disabled = no.disabled = false; yes.textContent = 'Sì';
      error.textContent = 'Rimozione non riuscita. Riprova.'; error.hidden = false;
    }
  };
  dialog.showModal();
  no.focus();
}
function togglePlayerRemovalMode() {
  playerRemovalMode = !playerRemovalMode;
  const control = $('removePlayer');
  control.setAttribute('aria-pressed', String(playerRemovalMode));
  control.title = playerRemovalMode ? 'Annulla rimozione' : 'Rimuovi giocatore';
  renderPlayers();
}

// Shared presentation state: no source rows are removed or rewritten.
function playerTournamentInProgress(t, matches = [], today = iso(new Date())) {
  const day=v=>{const d=String(v||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d?d:'';};
  const start=day(t.qualificationStartDate||t.startDate||t.officialStartDate),end=day(t.endDate||t.officialEndDate||t.startDate);
  if(t.manualEvent||!start||!end||!day(today)||today<start||today>end||tournamentCancelled(t))return false;
  const code=String(t.acceptanceCode||'').toUpperCase();
  if(/withdrawn|excluded|removed|ritirat/i.test([t.status,t.entryStatus].join(' '))||/^W(?:-|$)/.test(code))return false;
  const identity=x=>String(x.competitionId||x.sourceCompetitionId||x.tournamentId||'').toUpperCase();
  const rows=matches.filter(m=>m.playerId===t.playerId&&circuit(m)===circuit(t)&&identity(t)&&identity(m)===identity(t)&&!m.manualEvent&&!/pending_official|order_of_play_pending/.test(String(m.status||'')));
  // Acquired personal registrations use different native labels across circuits.
  // International acceptance must be an admitted place, never an alternate slot.
  const entryState=String(t.entryStatus||'').trim();
  const fitpRegistered=circuit(t)==='fitp'&&/^iscritto$/i.test(entryState);
  const admittedAcceptance=['itf','tennis-europe'].includes(circuit(t))&&/^(?:MD|Q|WC|LL)$/.test(code)&&/^(?:iscritto|confirmed_on_(?:official_)?acceptance_list)$/i.test(entryState);
  const verified=fitpRegistered||admittedAcceptance||t.drawConfirmed===true||/draw_confirmed|official_draw|confirmed_in_official_draw|entry_confirmed|participation_confirmed/i.test([t.calendarState,t.entryStatus].join(' '))||rows.length>0;
  if(!verified)return false;
  if(!rows.length)return true;
  const disciplines=new Map();
  for(const m of rows){
    const text=String(circuit(t)==='fitp'?[m.event,m.categoryCode,m.draw].join(' '):m.event||m.draw||'').toUpperCase(),doubles=m.matchType==='doubles'||(m.partners||[]).length>0||/\b(?:[BGMWX]?D\d*|DOUBLES|DOPPIO)\b|\b[BGMWX]D\d|(?:^|-)D(?:-|$)/.test(text),singles=m.matchType==='singles'||/\b(?:[BGMW]?S\d*|SINGLES|SINGOL[OE])\b|\b[BGMW]S\d|(?:^|-)S(?:-|$)/.test(text);
    // Unknown or undated evidence cannot certify an elimination.
    if((!doubles&&!singles)||!day(m.date))return true;
    const age=(text.match(/(?:[SD][MFX]U?|[BGMWX][SD]|UNDER\s*|U)(\d{1,2})\b/)||[])[1]||'';
    const key=(doubles?(/\bXD|MIXED|MIST/.test(text)?'XD':'D'):'S')+age,list=disciplines.get(key)||[];list.push(m);disciplines.set(key,list);
  }
  if(circuit(t)==='fitp'){
    const registered=new Set();
    for(const reg of t.subscriptionRegistrations||[]){
      if(!reg||reg.withdrawn||/ritirat|withdraw|excluded|removed/i.test([reg.status,reg.entryStatus].join(' ')))continue;
      const label=[reg.categoryCode,reg.category,reg.draw,reg.event].join(' ').toUpperCase();
      const type=/\b(?:D[FMX]\d*|DOPPIO|DOUBLES?)\b/.test(label)?(/MISTO|\bDX/.test(label)?'XD':'D'):/\b(?:S[FM]\d*|SINGOLARE|SINGLES?)\b/.test(label)?'S':'';
      const age=label.match(/\b(?:[SD][MFX]U?|UNDER\s*|U)(\d{1,2})\b/)?.[1];
      if(type&&age)registered.add(type+age);
    }
    for(const key of registered)if(!disciplines.has(key)&&
      (registered.size>1||!disciplines.has(key.replace(/\d+$/,''))))return true;
  }
  // A participant-specific confirmed event can precede its first scheduled match.
  if(t.drawConfirmed===true&&t.event){
    const event=String(t.event).toUpperCase(),isD=/\b[BGMWX]?D\d|DOUBLES|DOPPIO|(?:^|-)D(?:-|$)/.test(event),isS=/\b[BGMW]?S\d|SINGLES|SINGOL|(?:^|-)S(?:-|$)/.test(event),age=(event.match(/(?:[BGMWX][SD]|UNDER\s*|U)(\d{2})\b/)||[])[1]||'';
    const key=(isD?(/\bXD|MIXED|MIST/.test(event)?'XD':'D'):'S')+age;
    if((isD||isS)&&!disciplines.has(key))return true;
  }
  for(const list of disciplines.values()){
    const rank=m=>{const v=String(m.round||'').toUpperCase().trim();if(m.source==='fitp_oop'&&/^\d+$/.test(v))return Number(v);if(/^(F|FINAL|FINALE|FINALS)$/.test(v))return 100;if(/SEMI|^SF$/.test(v))return 90;if(/QUART|^QF$/.test(v))return 80;const n=v.match(/(?:ROUND OF |^R)(\d+)/),word=v.match(/\b(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH)\s+ROUND\b/),ordinal=v.match(/\b([1-9])(?:ST|ND|RD|TH)\s+ROUND\b/);return n?70-Math.log2(Number(n[1])):word?10+['FIRST','SECOND','THIRD','FOURTH','FIFTH','SIXTH'].indexOf(word[1]):ordinal?9+Number(ordinal[1]):0;};
    const qualifier=m=>/^S?Q\d/i.test(String(m.round||''))||String(m.eventClassificationCode||'').toUpperCase()==='Q'||/(?:^|-)Q(?:-|$)/i.test(String(m.event||m.draw||''))||/QUALIF|(?:^|[-\s])QUAL(?:$|[-\s])|^Q\d/i.test([m.event,m.draw,m.round].join(' '));
    const ordered=[...list].sort((a,b)=>day(b.date).localeCompare(day(a.date))||Number(qualifier(a))-Number(qualifier(b))||rank(b)-rank(a));
    const last=ordered[0],status=String(last.status||'').toLowerCase(),round=String(last.round||'').trim();
    if(day(last.date)>today||last.roundRobin||/round\s*robin|girone|group|pool|(?:^|-)RR(?:-|$)/i.test([last.event,last.draw,last.round,last.format].join(' ')))return true;
    if(last.outcomeConfirmed!==true||typeof last.won!=='boolean'||!/^(completed|finished|played|retired|walkover|w\/?o)$/.test(status)||(!round&&!(last.source==='fitp_oop'&&last.won===false)))return true;
    // A win only closes participation in a final; qualifying wins can lead to the main draw.
    const qualifying=qualifier(last);
    if(last.won!==false&&!(last.won===true&&!qualifying&&/^(f|final|finale|finals)$/i.test(round)))return true;
    // Contradictory final outcomes on the same day are not an elimination proof.
    if(ordered.some(m=>day(m.date)===day(last.date)&&rank(m)===rank(last)&&m.outcomeConfirmed===true&&typeof m.won==='boolean'&&m.won!==last.won))return true;
  }
  return false;
}
function participationEvidence(){
  const rows=state.data.matches||[];
  const confirmed=new Map((state.data.agenda||[]).filter(m=>m.source==='fitp_oop'&&m.outcomeConfirmed&&m.playerId&&(m.matchId||m.id)).map(m=>[agendaKey(m),m]));
  if(!confirmed.size)return rows;
  const result=rows.map(m=>{
    if(m.source!=='fitp_oop')return m;
    const k=agendaKey(m),a=confirmed.get(k);
    confirmed.delete(k);
    return a&&!m.outcomeConfirmed?a:m;
  });
  return result.concat([...confirmed.values()]);
}
function activeTournamentPlayers(today = iso(new Date())) {
  const matches=participationEvidence();
  return new Set((state.data.tournaments||[]).filter(t=>playerTournamentInProgress(t,matches,today)).map(t=>t.playerId));
}
function weeklyActiveTournament(tournament, today = iso(new Date())) {
  if(tournament.manualEvent)return tournament;
  const matches=participationEvidence();
  const people=(tournament.people||[]).filter(person=>playerTournamentInProgress(person,matches,today));
  if(!people.length)return null;
  return {...tournament,people,playerIds:people.map(p=>p.playerId),players:people.map(p=>p.calendarListLabel?`${p.playerName} ${p.calendarListLabel}`:p.playerName)};
}

function observedClubText(player) {
 if(!player?.fitpClubCity&&!player?.fitpClubRegion&&!player?.fitpClubProvince)return displayPlayerClub(player?.club);
 return opponentFitpClubText({club:player.club,clubCity:player.fitpClubCity,clubProvince:player.fitpClubProvince,clubRegion:player.fitpClubRegion});
}
function renderPlayers() {
  const competingPlayers=activeTournamentPlayers();
  if($("weeklyAgendaToggle")?.setAttribute){
    $("weeklyAgendaToggle").hidden=!competingPlayers.size;
    if(!$("weeklyAgendaPanel").hidden)renderWeeklyAgenda();
  }
  const compareNames = new Intl.Collator("it", {sensitivity: "base"}).compare;
  const ps = [...(state.data.players || [])].sort((a, b) =>
    compareNames(readablePerson(a.name), readablePerson(b.name)),
  );
  $("playerTotal").textContent = ps.length;
  $("playersList").innerHTML = ps
    .map((p) => {
      return `<div class="playerRow" role="link" tabindex="0" data-profile="${esc(p.id)}"><div class="avatar${competingPlayers.has(p.id) ? ' avatarCompeting' : ''}"${competingPlayers.has(p.id) ? ' title="In gara in un torneo" aria-label="In gara in un torneo"' : ''}>${initials(p.name)}</div><div><strong>${esc(readablePerson(p.name))}</strong></div>${playerRemovalMode ? `<button type="button" class="playerRowRemove btn" data-remove-player="${esc(p.id)}" aria-label="Rimuovi ${esc(readablePerson(p.name))}">Rimuovi</button>` : ""}</div>`;
    })
    .join("") || '<div class="empty">Nessun giocatore. Premi + per aggiungerne uno.</div>';
  document.querySelectorAll("[data-profile]").forEach(
    (x) => {
      const player = ps.find((item) => item.id === x.dataset.profile),
        preloadRanking = () => player && loadCurrentPlayerRanking(player);
      x.onkeydown = event => {
        if (event.target === x && (event.key === "Enter" || event.key === " ")) {event.preventDefault(); x.click();}
      };
      x.addEventListener("pointerenter", preloadRanking, { once: true });
      x.addEventListener("touchstart", preloadRanking, { once: true, passive: true });
      (x.onclick = (event) => {
        if (hasLocalMouseSelection(event, x)) return;
        if (playerRemovalMode) requestPlayerRemoval(x.dataset.profile);
        else openProfile(x.dataset.profile);
      });
    },
  );
}
async function searchPlayerPage(query, cursor = '', signal) {
  const started=Date.now();let response;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, {once:true});
  const timer = setTimeout(abort, 12000);
  try {
    response = await fetch(`${PRIVATE_API}/player-search?q=${encodeURIComponent(query)}${cursor?'&cursor='+encodeURIComponent(cursor):''}`,
      privateApiOptions({cache:'no-store', signal:controller.signal}));
    if (!response.ok) throw Error('player search');
    const data = await response.json();
    if (!Array.isArray(data.results)) throw Error('player search incomplete');
    return data;
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort', abort);
    recordPlayerLoadTiming('search_http',started,response);
  }
}
async function searchPlayers(query, signal) {return (await searchPlayerPage(query, '', signal)).results;}
function playerCircuitLinksHtml(profiles=[], person={}, season=Number(new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'Europe/Rome'}).format(new Date()))) {
  const birth=Number(person?.birthYear||String(person?.birthDate||person?.dateOfBirth||'').slice(0,4));
  const hideEurope=person?.birthYearStatus!=='conflict'&&Number.isInteger(birth)&&birth>=1900&&season-birth>16;
  const labels={'fitp':'FITP','tennis-europe':'Tennis Europe','itf':'ITF'};
  return profiles.filter(p=>labels[p.circuit]&&!(hideEurope&&p.circuit==="tennis-europe")).map(p=>{
    let valid=false;try{const u=new URL(p.url);valid=u.protocol==='https:'&&!u.username&&!u.password&&(['fitp.it','www.fitp.it','te.tournamentsoftware.com','itftennis.com','www.itftennis.com','world.tennis','www.world.tennis'].includes(u.hostname))}catch{}
    return valid?`<a class="playerCircuitBadge ${esc(p.circuit)}" href="${esc(p.url)}" target="_blank" rel="noopener noreferrer" aria-label="Profilo ${esc(labels[p.circuit])}">${esc(labels[p.circuit])}</a>`:`<span class="playerCircuitBadge unavailable ${esc(p.circuit)}" title="Profilo ufficiale non ancora identificato">${esc(labels[p.circuit])}</span>`;
  }).join('');
}
const playerAdditionsInFlight = new Map();
const addedPlayerRefreshes = new Map();
async function refreshAfterPlayerAddition(epoch, group, playerId, {membershipSync=false} = {}) {
  if (!playerId || group !== PLAYER_GROUP) return;
  const key = group + '|' + playerId, token = {};
  if(membershipSync&&addedPlayerRefreshes.has(key))return;
  const completeVersion=state.completeProjectionVersion||0;
  addedPlayerRefreshes.set(key, token);
  try {
    let data = await fetchProjection(PRIVATE_API + '/app-snapshot?playerId=' + encodeURIComponent(playerId), 45000, group);
    // During rollout an older Worker can still return its full authorized snapshot.
    if (data.playerId === undefined) data = {...data,playerId,
      players:data.players.filter(p => p.id === playerId),
      tournaments:data.tournaments.filter(t => t.playerId === playerId),
      matches:data.matches.filter(m => m.playerId === playerId)};
    if(membershipSync&&(epoch!==(state.playerSelectionEpoch||0)||completeVersion!==(state.completeProjectionVersion||0)))return;
    if (group !== PLAYER_GROUP || addedPlayerRefreshes.get(key) !== token ||
        removedCourtWatchPlayers.has(playerId) || !state.data?.players?.some(p => p.id === playerId)) return;
    if (data.playerId !== playerId || data.group !== group ||
        data.players.length !== 1 || data.players[0].id !== playerId ||
        data.tournaments.some(t => t.playerId !== playerId) || data.matches.some(m => m.playerId !== playerId))
      throw Error('Snapshot del giocatore errato');
    const renderStarted=Date.now();
    const previous = state.data, today = iso(new Date());
    // A scoped refresh owns this player's ongoing/future registrations too.
    // Preserve confirmed past history and every other player's tournaments.
    const retained = (previous.tournaments || []).filter(t => {
      if (t.playerId !== playerId) return true;
      if (verifiedItfTournament(t, today)) return true;
      const end = String(t.endDate || t.officialEndDate || t.startDate || '').slice(0,10);
      return !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < today;
    });
    const tournaments = mergeVerifiedItfTournamentRows([...retained, ...data.tournaments]);
    const hash = location.hash, y = typeof scrollY === 'number' ? scrollY : null;
    state.data = normalizeMatchProjection(applyKnownResultUpdates({...previous,
      players: previous.players.map(p => {if(p.id!==playerId)return p;const enriched={...p,...data.players[0]};delete enriched.membershipPending;return enriched;}),
      tournaments, matches: mergeKnownMatches(previous.matches || [], data.matches),
      personalEnrichedPlayerIds: [...new Set([...(previous.personalEnrichedPlayerIds || []),playerId])],
    }, group));
    confirmedCourtWatchPlayers.delete(playerId);
    renderIfDataChanged();
    recordPlayerLoadTiming('snapshot_render',renderStarted);
    if (y !== null && location.hash === hash) scrollTo({top:y,behavior:'auto'});
    Promise.resolve(saveCachedData(state.data)).catch(error => console.warn('Archivio locale non disponibile', error));
  } finally {
    if (addedPlayerRefreshes.get(key) === token) addedPlayerRefreshes.delete(key);
  }
}

async function addCourtWatchPlayerFromUi(result, button) {
  const key = result.sourceKey || result.courtwatchId || result.identity;
  if (!key || playerAdditionsInFlight.has(key)) return;
  const original = button.textContent, routeHash = location.hash, additionGroup = PLAYER_GROUP;
  let addedPlayerId = '';
  const root = button.closest('dialog') || button.parentElement || $('profileContent');
  root.querySelector('[data-player-add-error]')?.remove();
  button.disabled = true;
  button.textContent = 'Aggiunta…';
  const operation = (async () => {
    const saveStarted=Date.now();
    const response = await fetch(`${PRIVATE_API}/courtwatch-player`, privateApiOptions({
      method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json'},body:JSON.stringify(result),
    }));
    if (response.status === 401 || response.status === 403) throw Error('player_access_required');
    let data;
    try { data = await response.json(); } catch { throw Error('player_response_invalid'); }
    if (!response.ok || data.added !== true || !data.player?.id || data.playerId !== data.player.id)
      throw Error(data.error || 'player_addition_not_confirmed');
    recordPlayerLoadTiming('addition_http',saveStarted,response);
    const renderStarted=Date.now();
    if (!state.data) state.data = {players:[],tournaments:[],matches:[]};
    state.playerSelectionEpoch = (state.playerSelectionEpoch || 0) + 1;
    // Durable POST confirmation is sufficient to make membership usable.
    // Keep the existing projection while its enrichment refreshes in background.
    state.data = {...state.data, personalProjectionComplete:false,
      personalEnrichedPlayerIds:(state.data.personalEnrichedPlayerIds || []).filter(id => id !== data.playerId)};
    addedPlayerId = data.playerId;
    removedCourtWatchPlayers.delete(data.playerId);
    confirmedCourtWatchPlayers.set(data.playerId,data.player);
    state.data.players = [...(state.data.players || []).filter(p => p.id !== data.playerId),data.player];
    state.selected.add(data.playerId);
    // Start the HTTP read before synchronous cache serialization and rendering.
    // An older full load cannot overwrite this selection epoch.
    // Enrich only this player immediately, without waiting for that load.
    refreshAfterPlayerAddition(state.playerSelectionEpoch, additionGroup, data.playerId).catch(error => {
      console.warn('player_addition_refresh_failed', error);
    });
    saveUiState();
    Promise.resolve(saveCachedData(state.data)).catch(error => console.warn("Archivio locale non disponibile", error));
    playerRemovalMode = false;
    const dialog = document.getElementById('addPlayerDialog');
    if (dialog && dialog === root) { dialog.close();dialog.remove(); }
    renderHome();
    if (location.hash === routeHash) {
      const target='#player/'+encodeURIComponent(data.playerId);
      if (/^#(?:opponent(?:-profile)?|player-search)\//.test(routeHash)) {
        history.replaceState(history.state,'',(location.href||'').split('#')[0]+target);
        activeRouteScrollKey=target;route();saveUiState();
      } else openProfile(data.playerId);
    }
    recordPlayerLoadTiming('addition_render',renderStarted);
  })();
  playerAdditionsInFlight.set(key,operation);
  try { await operation; }
  catch (error) {
    if (button.isConnected) {
      const message = document.createElement('p');message.dataset.playerAddError='';message.setAttribute('role','alert');
      message.textContent = error.message === 'player_identity_ambiguous'
        ? 'Identità non univoca. Usa + e seleziona il profilo del circuito corretto.'
        : error.message === 'player_club_unavailable'
          ? 'Scheda FITP temporaneamente non disponibile: riprova per aggiungere il giocatore con il suo circolo.'
        : error.message === 'player_snapshot_not_ready'
          ? 'Iscrizioni non ancora disponibili nella vista: riprova per completare l’apertura del giocatore.'
        : error.message === 'player_not_found'
          ? 'Profilo non trovato nella sorgente selezionata. Cerca nuovamente il giocatore.'
        : error.message === 'player_access_required'
          ? 'Accesso scaduto o non autorizzato. Accedi nuovamente a Court Watch.'
        : error.message === 'player_response_invalid'
          ? 'Il server non ha restituito la conferma di aggiunta. Riprova.'
        : `Aggiunta non riuscita (${error.message || 'errore di connessione'}). Riprova.`;
      root.append(message);
    }
  } finally {
    playerAdditionsInFlight.delete(key);
    if (button.isConnected && button.textContent === 'Aggiunta…') {
      button.disabled = false;
      if (addedPlayerId) {
        button.textContent = 'Apri giocatore';
        button.onclick = () => openProfile(addedPlayerId);
      } else button.textContent = original;
    }
  }
}
function openAddPlayerDialog() {
  if (document.getElementById('addPlayerDialog')) return;
  const dialog=document.createElement('dialog');dialog.id='addPlayerDialog';dialog.className='card';
  dialog.setAttribute('aria-labelledby','addPlayerTitle');
  dialog.innerHTML='<h2 id="addPlayerTitle">Aggiungi giocatore</h2><form data-add-player-search role="search"><label for="addPlayerQuery">Nome del giocatore</label><input id="addPlayerQuery" type="search" minlength="2" autocomplete="off" required><button type="submit" class="btn">Cerca</button></form><div data-add-player-results aria-live="polite"></div><button type="button" class="btn" data-close-add-player>Chiudi</button>';
  document.body.append(dialog);
  let sequence=0,timer,controller;
  const input=dialog.querySelector('input'),results=dialog.querySelector('[data-add-player-results]');
  const close=()=>{clearTimeout(timer);sequence++;controller?.abort();dialog.close();dialog.remove();$('addPlayer')?.focus()};
  dialog.querySelector('[data-close-add-player]').onclick=close;
  dialog.oncancel=event=>{event.preventDefault();close()};
  const search=async()=>{
    clearTimeout(timer);controller?.abort();controller=new AbortController();const query=input.value.trim(),request=++sequence;
    dialog.querySelector('[data-player-add-error]')?.remove();
    if(query.length<2){results.textContent='';return}
    results.textContent='Ricerca in corso…';
    try{
      const found=await searchPlayers(query,controller.signal);
      if(request!==sequence||!dialog.isConnected)return;
      results.innerHTML=found.length?found.map(result=>playerSearchResultHtml(result,'playerSearchResult')).join(''):'Nessun giocatore trovato.';
      bindPlayerSearchResults(results,found,true);
    }catch{if(request===sequence&&dialog.isConnected)results.textContent='Ricerca temporaneamente non disponibile. Riprova.'}
  };
  input.oninput=()=>{clearTimeout(timer);sequence++;controller?.abort();timer=setTimeout(search,220)};
  dialog.querySelector('form').onsubmit=event=>{event.preventDefault();search()};
  dialog.showModal();input.focus();
}
function dismissPlayerSearch() {
  clearTimeout(playerSearchTimer); ++playerSearchSequence; playerSearchController?.abort();
  const suggestions = $("playerSearchSuggestions"), input = $("playerSearchInput");
  if (suggestions) suggestions.hidden = true;
  input?.setAttribute("aria-expanded", "false");
}
function openPlayerSearchResult(result) {
  // Start the next search empty and discard suggestions still in flight.
  clearTimeout(playerSearchTimer);
  ++playerSearchSequence;
  playerSearchController?.abort();
  const searchInput = $("playerSearchInput"),
    searchSuggestions = $("playerSearchSuggestions");
  if (searchInput) {
    searchInput.blur();
    searchInput.value = "";
    searchInput.setAttribute("aria-expanded", "false");
  }
  if (searchSuggestions) {
    searchSuggestions.hidden = true;
    searchSuggestions.innerHTML = "";
  }
  const followed = result.courtwatchId && (state.data?.players || []).some(
    (player) => player.id === result.courtwatchId && player.active !== false,
  );
  if (followed) openProfile(result.courtwatchId);
  else openCurrentOpponent(result.sourceKey || result.identity || result.courtwatchId, result.name, "");
}
function playerSearchResultHtml(result, className) {
  const sourceLabels = (result.sources || [])
      .map((source) => source === "tennis-europe" ? "Tennis Europe" : source.toUpperCase()),
    detail = [result.courtwatchId ? "Court Watch" : "", ...sourceLabels]
      .filter(Boolean)
      .join(" · ") || readableText(result.circuit || "Giocatore");
  return `<button type="button" class="${className}" data-search-player="${esc(result.sourceKey || result.identity || result.courtwatchId)}" data-search-name="${esc(result.name)}" data-search-courtwatch="${esc(result.courtwatchId || "")}"><span><b>${esc(readablePerson(result.name))}</b>${result.nationality ? nationalityHtml(result.nationality) : ""}${result.club ? `<small>${esc(displayPlayerClub(result.club))}</small>` : ""}</span><small>${esc(detail)}</small></button>`;
}
function bindPlayerSearchResults(root, results, adding = false) {
  let prepared = 0;
  root.querySelectorAll("[data-search-player]").forEach((button) => {
    const result = results.find(item =>
      String(item.sourceKey || item.identity || item.courtwatchId) === button.dataset.searchPlayer &&
      readablePerson(item.name) === readablePerson(button.dataset.searchName));
    if (!result) return;
    const prepare = () => {
      if (adding) return;
      const identity = result.sourceKey || result.identity || result.courtwatchId;
      const followed = result.courtwatchId && (state.data?.players || []).some(
        player => player.id === result.courtwatchId && player.active !== false);
      if (!followed && !monitoredOpponentPlayer(identity)) queueOpponentPreload(result.name, "", identity, () => button.isConnected && !root.hidden);
    };
    // Bounded preparation starts while the user reads results; no recurring refresh.
    if (!adding && prepared++ < 2) prepare();
    button.onpointerenter = prepare;
    button.onfocus = prepare;
    button.ontouchstart = prepare;
    button.onclick = () => {
      if (adding) addCourtWatchPlayerFromUi(result, button);
      else openPlayerSearchResult(result);
    };
  });
}
async function renderPlayerSearchPage(query) {
  activeOpponentRouteKey='';$('removeProfilePlayer').hidden=true;
  $('profileContent').innerHTML=`<section class="card playerSearchResults"><div class="cardHead"><div><h2>Risultati giocatori</h2><p>Ricerca: ${esc(query)}</p></div></div><div id="playerSearchPageContent"></div><button type="button" id="playerSearchMore">Caricamento…</button><p id="playerSearchError" role="status"></p></section>`;
  $('profileView').classList.add('active');const routeHash=location.hash,results=[];let cursor='',busy=false;
  async function loadPage(){if(busy||location.hash!==routeHash)return;busy=true;const button=$('playerSearchMore');button.disabled=true;button.textContent='Caricamento…';$('playerSearchError').textContent='';
    try{const page=await searchPlayerPage(query,cursor);if(location.hash!==routeHash)return;results.push(...(page.results||[]));cursor=page.nextCursor||'';const body=$('playerSearchPageContent');body.innerHTML=results.length?results.map(r=>playerSearchResultHtml(r,'playerSearchResult')).join(''):'<div class="empty">Nessun giocatore trovato.</div>';bindPlayerSearchResults(body,results);button.hidden=!cursor;button.textContent='Mostra altri';}
    catch{if(location.hash===routeHash){$('playerSearchError').textContent='Ricerca temporaneamente non disponibile. Riprova.';button.textContent='Riprova';}}
    finally{busy=false;if(location.hash===routeHash)button.disabled=false;}
  }
  $('playerSearchMore').onclick=loadPage;await loadPage();
}

function statusEmoji(s) {
  return s === "green" ? "🟢" : s === "red" ? "🔴" : "🟡";
}
function renderDiagnostics() {
  if (!$("motorLight") || !$("miniStatus")) return;
  const diag = state.data.diagnostics || {},
    items = diag.items || [],
    overall = diag.overall || "yellow";
  $("motorLight").textContent = statusEmoji(overall);
  $("miniStatus").innerHTML =
    `<div class="diagLights">${items.length ? items.map((x) => `<div class="diagLight ${esc(x.status)}"><span aria-hidden="true">${statusEmoji(x.status)}</span><b>${esc(x.label)}</b></div>`).join("") : `<div class="diagLight ${esc(overall)}"><span aria-hidden="true">${statusEmoji(overall)}</span><b>Motore V3</b></div>`}</div>`;
}
function renderHome() {
  // Startup helpers can render outside route(); retain the reload view there too.
  if (location.hash === '#calendar' && state.initialMatchProjectionPending &&
      window.courtWatchRefreshPreview?.route === location.pathname + location.search + location.hash) return;
  const section = location.hash.match(/^#(agenda|calendar|players)$/)?.[1] || "home";
  if (section === "agenda" || section === "calendar") renderFilters();
  if(state.data?.membershipOnly&&(section==='agenda'||section==='calendar')){
    $(section==='agenda'?'dailyAgenda':'calendar').innerHTML='<div class="empty" role="status">Caricamento tornei…</div>';
    renderDiagnostics();
    return;
  }
  if (section === "agenda") renderAgenda();
  else if (section === "calendar") renderCalendar();
  else if (section === "players") renderPlayers();
  renderDiagnostics();
}
function renderDataSignature(data) {
  return JSON.stringify(
    {
      today: iso(new Date()),
      personalProjectionComplete: data?.personalProjectionComplete,
      players: data?.players || [],
      tournaments: data?.tournaments || [],
      matches: data?.matches || [],
      agenda: data?.agenda || [],
      results: data?.results || [],
      opponents: data?.opponents || [],
      tournamentEntries: data?.tournamentEntries || [],
    },
    (key, value) =>
      /(?:generated|updated|checked|observed|fetched|lastSeen)At$/i.test(key)
        ? undefined
        : value,
  );
}
let lastPageScrollAt = -Infinity;
let deferredProjectionRender;

function renderIfDataChanged(background = false) {
  if (background) {
    const remaining = 180 - (Date.now() - lastPageScrollAt);
    if (remaining > 0) {
      clearTimeout(deferredProjectionRender);
      deferredProjectionRender = setTimeout(() => {
        const y = scrollY;
        if (renderIfDataChanged(true) && scrollY !== y)
          scrollTo({top:y, behavior:"instant"});
      }, remaining);
      return false;
    }
    clearTimeout(deferredProjectionRender);
  }
  state.data = normalizeMatchProjection(state.data);
  const signature = renderDataSignature(state.data);
  if (signature === renderedDataSignature) {
    renderDiagnostics();
    return false;
  }
  renderedDataSignature = signature;
  if (/^#opponent(?:-profile)?\//.test(location.hash)) {
    renderDiagnostics();
    return false;
  }
  if (/^#player-search\//.test(location.hash)) {
    renderDiagnostics();
    return false;
  }
  route();
  return true;
}
function shouldKeepPlayerRefreshPreview(id) {
  const preview = typeof window === "undefined" ? null : window.courtWatchRefreshPreview;
  return Boolean(state.initialMatchProjectionPending && preview &&
    preview.route === location.pathname + location.search + location.hash &&
    !state.data?.matches?.some(match => match.playerId === id));
}
function hasAvailablePlayerProfile(id) {
  return !removedCourtWatchPlayers.has(id) && Boolean(state.data?.players?.some(player => player.id === id));
}
async function openProfile(id) {
  const epoch = ++profileNavigationEpoch, previousHash = location.hash;
  if (!hasAvailablePlayerProfile(id)) await (initialProjectionRequest || load());
  if (epoch !== profileNavigationEpoch || location.hash !== previousHash || !hasAvailablePlayerProfile(id)) return;
  location.hash = "player/" + encodeURIComponent(id);
}
async function openCurrentOpponent(profileId, name, event = "") {
  const identity = profileId || readablePerson(name);
  const monitored = monitoredOpponentPlayer(identity);
  if (monitored) return openProfile(monitored.id);
  ++profileNavigationEpoch;
  location.hash =
    "opponent-profile/" +
    encodeURIComponent(identity) +
    "/" +
    encodeURIComponent(readablePerson(name)) +
    "/" +
    encodeURIComponent(event || "-");
}
function bindParticipantNavigation(root) {
  root.querySelectorAll("[data-open-player]").forEach(
    (element) =>
      (element.onclick = (event) => {
        event.stopPropagation();
        openProfile(element.dataset.openPlayer);
      }),
  );
  const opponentLinks = [...root.querySelectorAll("[data-open-current-opponent]")];
  if (root.courtWatchOpponentObserver) root.courtWatchOpponentObserver.disconnect();
  const observer = typeof IntersectionObserver === "function" ? new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      const element = entry.target;
      queueOpponentPreload(element.dataset.opponentName, element.dataset.opponentEvent || "", element.dataset.openCurrentOpponent || "");
      observer.unobserve(element);
    }
  }) : null;
  root.courtWatchOpponentObserver = observer;
  opponentLinks.forEach(
    (element) => {
      if (!element.courtWatchPreloadBound) {
      const preload = () =>
        queueOpponentPreload(
          element.dataset.opponentName,
          element.dataset.opponentEvent || "",
          element.dataset.openCurrentOpponent || "",
        );
      element.addEventListener("pointerenter", preload, { once: true });
      element.addEventListener("focus", preload, { once: true });
      element.addEventListener("touchstart", preload, { once: true, passive: true });
        element.courtWatchPreloadBound = true;
      }
      observer?.observe(element);
      (element.onclick = (event) => {
        event.stopPropagation();
        openCurrentOpponent(
          element.dataset.openCurrentOpponent,
          element.dataset.opponentName,
          element.dataset.opponentEvent || "",
        );
      });
    },
  );
}
function incompleteCompletedScore(value, status, decided = false) {
  const sets = String(value || "").match(/\d+(?:\(\d+\))?-\d+(?:\(\d+\))?/g) || [];
  if (!sets.length) return false;
  // Short-set formats cannot establish retirement from the score alone.
  if (sets.every(set => Math.max(...set.replace(/\(\d+\)/g, "").split("-").map(Number)) <= 5)) return false;
  let left = 0, right = 0;
  for (const set of sets) {
    const points = set.match(/^(\d+)(?:\(\d+\))?-(\d+)/);
    if (!points) continue;
    const a = Number(points[1]), b = Number(points[2]), high = Math.max(a, b), low = Math.min(a, b), completeSet = high >= 6 && (high - low >= 2 || (high === 7 && low === 6));
    if (!completeSet) continue;
    a > b ? left++ : right++;
  }
  return Math.max(left, right) < 2;
}
function matchResultText(match) {
  if (itfWalkover(match)) return "W/O";
  const playerScore = readableText(match?.result || match?.score || ""),
    lost = typeof match?.advances === "boolean" ? !match.advances : match?.won === false,
    // The TE app projection already normalizes scores to the winner. Personal
    // and opponent history still return scores from the viewed player's side.
    winnerFirst = match?.scorePerspective === "winner" ||
      (!match?.scorePerspective && /^te-app:/.test(String(match?.id || "")) && Number.isInteger(match?.winnerTeamIndex)),
    value = lost && !winnerFirst
      ? playerScore.replace(/(\d+(?:\(\d+\))?)\s*([-–])\s*(\d+(?:\(\d+\))?)/g, "$3$2$1")
      : playerScore;
  const evidence = [match?.status, match?.reason, match?.resultStatus, match?.scoreStatus, match?.retirementReason, match?.retirementStatus, match?.resultDetail, match?.resultType, match?.completedBy, match?.notes, value].filter(Boolean).join(" ");
  const retired = Boolean(match?.retired || match?.retirement || /retir|withdraw|abandon|ritir|\bret\.?\b/i.test(evidence) || (match?.retirementChecked !== true && incompleteCompletedScore(value, match?.status, typeof match?.advances === "boolean" || typeof match?.won === "boolean")));
  return value + (retired && !/\brit\.?\b/i.test(value) ? " Rit." : "");
}
function opponentHistoryRanking(person) {
  if(person?.fitpRanking)return String(person.fitpRanking)+' FITP';
  if(person?.itfJuniorRanking)return Number.isInteger(person.itfJuniorRanking.ranking)&&person.itfJuniorRanking.ranking>0?itfRankingText(person.itfJuniorRanking):"";
  if (!person?.ranking) return "";
  const category = /14$/.test(person.rankingCategory || "")
    ? " U14"
    : /16$/.test(person.rankingCategory || "")
      ? " U16"
      : "";
  return `n°${person.ranking} TE${category}`;
}
function opponentHistoryRoundLabel(value, roundRobin = false) {
  const round = readableText(value || "");
  if (roundRobin || /^round\s*\d+$/i.test(round)) return "RR";
  return /round\s*robin|robin|(?:^|\b)rr(?:\b|$)|group|girone|pool/i.test(round)
    ? "RR"
    : round || "—";
}
function fullMatchRoundLabel(match, contextMatches = []) {
  if(match?.source==='fitp_oop'&&match.roundLabel)return match.roundLabel;
  if(match?.source==='fitp_oop'&&/^\d+$/.test(String(match.round)))return '—';
  if (match?.circuit === "itf" || /^([BGMW]-[SD]-[MQ]-)/i.test(String(match?.event||""))) { const round=itfRoundPresentation(match, contextMatches, typeof state === 'undefined' ? [] : state.data?.matches || []); if(round)return round.full; }
  const raw = readableText(
      match?.round || match?.roundName || match?.stage || match?.phase || match?.group || "",
    ),
    source = `${raw} ${match?.event || ""} ${match?.draw || ""}`,
    bonus = /bonus\s*draw/i.test(source),
    label = (value) => bonus ? `Bonus ${value}` : value;
  if (match?.roundRobin || match?.isRoundRobin || /round\s*robin|robin|(?:^|\b)rr(?:\b|$)|group|girone|pool/i.test(source))
    return label("Round robin");
  if (match?.circuit === 'tennis-europe' && /junior[\s-]+masters/i.test(String(match?.tournamentName || match?.tournament?.name || '')) && /^round\s*1$/i.test(raw))
    return 'Playoff';
  const explicitQualification = raw.match(/\bS?Q\s*(\d+)\b/i) || raw.match(/(?:qualification|qualifying)\s*round\s*(\d+)/i);
  if (explicitQualification) return label(`Qualification round ${explicitQualification[1]}`);
  const qualificationSizeOf = (item) => {
    const round = readableText(item?.round || item?.roundName || item?.stage || item?.phase || item?.group || "");
    const evidence = `${round} ${item?.event || ""} ${item?.draw || ""}`;
    if (!/\bqualif(?:ication|ying|icazioni)\b/i.test(evidence)) return 0;
    const size = Number((round.match(/(?:round\s+of|\br)\s*(128|64|32|16|8)\b/i) || [])[1]);
    return size || (/quarter|\bqf\b/i.test(round) ? 8 : /semi|\bsf\b/i.test(round) ? 4 : /\bfinal\b|^f$/i.test(round) ? 2 : 0);
  };
  const qualificationSize = qualificationSizeOf(match);
  if (qualificationSize) {
    const code = (String(match?.event || match?.draw || "").match(/\b[BG][SD]\d{2}\b/i) || [])[0];
    const peers = contextMatches.filter(item => {
      const other = (String(item?.event || item?.draw || "").match(/\b[BG][SD]\d{2}\b/i) || [])[0];
      return !code || !other || code.toUpperCase() === other.toUpperCase();
    });
    const sizes = [...new Set([qualificationSize, ...peers.map(qualificationSizeOf)].filter(Boolean))].sort((a, b) => b - a);
    return label(`Qualification round ${Math.max(0, sizes.indexOf(qualificationSize)) + 1}`);
  }
  if (/quarter|\bqf\b/i.test(raw)) return label("Quarter final");
  if (/semi|\bsf\b/i.test(raw)) return label("Semi final");
  if (/^f$|\bfinal\b/i.test(raw)) return label("Final");
  const mainSize = (raw.match(/(?:round\s+of|\br)\s*(128|64|32|16|8)\b/i) || [])[1];
  return label(mainSize ? `Round of ${mainSize}` : raw || "—");
}
function opponentTournamentDateLabel(tournament) {
  const start = displayDate(tournament.startDate),
    end = displayDate(tournament.endDate);
  if (start && end && start !== end) return `${start} – ${end}`;
  return start || end || "";
}
function opponentTournamentEventLinks(tournament) {
  const events = new Map();
  for (const match of tournament.matches || []) {
    const code = agendaEventCode(match);
    if (code && !events.has(code))
      events.set(code, {
        url: match.drawUrl || "",
        gender: agendaGenderClass(match),
      });
  }
  return [...events]
    .map(([code, event]) =>
      event.url
        ? `<a class="type drawCode ${esc(event.gender)} opponentTournamentDraw" href="${esc(event.url)}" target="_blank" rel="noopener">${esc(code)}</a>`
        : `<span class="type drawCode ${esc(event.gender)}">${esc(code)}</span>`,
    )
    .join("");
}
function opponentHistoryPersonHtml(person, event = "") {
  const courtWatchPlayer = courtWatchPlayerByName(person.name),
    name = courtWatchPlayer
      ? `<button type="button" class="opponentHistoryCourtWatch" data-open-player="${esc(courtWatchPlayer.id)}"><b>${esc(inlineParticipant(person.name).name)}</b></button>`
      : `<button type="button" class="opponentHistoryPersonLink" data-open-current-opponent="${esc(person.profileId || "")}" data-opponent-name="${esc(inlineParticipant(person.name).name)}" data-opponent-event="${esc(event)}"><b>${esc(inlineParticipant(person.name).name)}</b></button>`;
  return `<span class="opponentHistoryPerson">${name}${nationalityHtml(person.nationality)}${opponentHistoryRanking(person) ? ` <span class="opponentHistoryRanking">${esc(opponentHistoryRanking(person))}</span>` : ""}</span>`;
}
function opponentHistoryResultText(match) {
  return matchResultText(match);
}
function opponentHistoryMatchRowHtml(match, contextMatches = []) {
  if ((match.circuit === "itf" || /-[SD]-[MQ]-/.test(match.event||"")) && itfBye(match)) return "";
  const stableId = match.matchId || match.id || JSON.stringify([match.date,match.event,match.draw,match.round,(match.opponents||[]).map(p=>p.profileId||p.id||p.name),(match.partners||[]).map(p=>p.profileId||p.id||p.name)]);
  const opponents = (match.opponents || [])
      .map((person) => opponentHistoryPersonHtml(person, match.event || ""))
      .join(" / "),
    matchup = `vs ${opponents || "Avversario da definire"}`,
    outcome =
      match.status === "completed" || match.retired || match.score
        ? opponentHistoryResultText(match) || "—"
        : readableText(match.status || "Programmato");
  return `<div class="opponentHistoryMatch unifiedMatchRow" data-stable-match="${esc(stableId)}"><span class="opponentHistoryRound unifiedMatchMeta"><time>${esc(displayDate(match.date) || "data da pubblicare")}</time><span class="matchRoundFull">${esc(fullMatchRoundLabel(match, contextMatches))}</span></span><span class="opponentHistoryOpponent unifiedMatchOpponent"><span class="opponentHistoryMatchup">${matchup}</span></span><strong class="${match.won === true ? "win" : match.won === false ? "loss" : ""}">${esc(outcome)}</strong></div>`;
}
function doublesPartnerGroupKey(names) {
  // Group participants by plain names; rendered links, flags and rankings can differ per match.
  return (names || []).map(name => readablePerson(name).normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('it-IT').replace(/\s+/g, ' ').trim())
    .filter(Boolean).sort().join('|');
}
function groupedMatchSections(matches, rowHtml, doublesKey, doublesIdentity = doublesKey) {
  const singles = matches.filter((match) => !doublesKey(match)),
    doubles = new Map();
  for (const match of matches.filter(doublesKey)) {
    const label = doublesKey(match) || "__double__",
      key = doublesIdentity(match) || label,
      group = doubles.get(key) || {label, rows: []};
    group.rows.push(match);
    doubles.set(key, group);
  }
  const sections = [];
  const byAge=new Map();
  for(const m of singles){
    let age=0;
    if(m.circuit==='fitp'||m.source==='fitp_oop'){
      const ages=new Set([m.categoryCode,m.event,m.category,m.draw,m.phase].flatMap(value=>
        Array.from(String(value||'').toUpperCase().matchAll(/\b(?:S[MF]U?|UNDER\s*|U[. ]*)(10|12|14|16|18)\b/g),x=>Number(x[1]))));
      if(ages.size===1)age=[...ages][0];
    }
    if(!byAge.has(age))byAge.set(age,[]);
    byAge.get(age).push(m);
  }
  for(const [age,rows] of [...byAge].sort(([a],[b])=>(a||99)-(b||99)))
    sections.push(
      `<section class="matchTypeSection singlesMatches"><h5 class="matchTypeHeading">Singolare${byAge.size>1&&age?" Under "+age:""}</h5>${rows.map(rowHtml).join("")}</section>`,
    );
  for (const {label: partner, rows} of doubles.values())
    sections.push(
      `<section class="matchTypeSection doublesMatches"><h5 class="matchTypeHeading">Doppio${partner === "__double__" ? "" : ` con ${partner}`}</h5>${rows.map(rowHtml).join("")}</section>`,
    );
  return sections.join("");
}
function opponentHistoryMatchSectionsHtml(matches, tournament = {}) {
  // This renderer receives one player's matches within one tournament.
  const scoped = matches.map((match,index) => ({...match,
    id:`history-${index}`,matchId:`history-${index}`,historyIndex:index,
    circuit:'tennis-europe',playerId:'current-profile',competitionId:'current-tournament',
    opponent:(match.opponents || []).map(person=>person.name).filter(Boolean).join(' / '),
    partner:(match.partners || []).map(person=>person.name).filter(Boolean).join(' / '),
  }));
  matches = mergeAgenda([],scoped).map(match=>matches[match.historyIndex]);
  // Sort after merging: cached rows can precede newly acquired older matches.
  const dateKey = match => {
    const value = String(match.date || '').replaceAll('-', '').slice(0, 8);
    return /^\d{8}$/.test(value) ? value : '99999999';
  };
  const timeKey = match => /^\d{2}:\d{2}$/.test(String(match.time || '')) ? match.time : '99:99';
  matches.sort((a, b) => dateKey(a).localeCompare(dateKey(b)) || timeKey(a).localeCompare(timeKey(b)));
  return groupedMatchSections(
    matches.map(m=>m.circuit||!tournament.circuit?m:{...m,circuit:tournament.circuit}),
    (match) => opponentHistoryMatchRowHtml({...match,
      circuit: match.circuit || tournament.circuit || 'tennis-europe',
      tournamentName: match.tournamentName || tournament.name || '',
    }, matches),
    (match) =>
      (match.partners || []).length
        ? (match.partners || [])
            .map((person) => opponentHistoryPersonHtml(person, match.event || ""))
            .join(" / ")
        : "",
    (match) => doublesPartnerGroupKey((match.partners || []).map(person => person.name)),
  );
}
function opponentTournamentWindow(tournaments,today){
 const key=t=>(t.circuit||'tennis-europe')+'|'+String(t.competitionId||t.id||'').toUpperCase(),unique=new Map();
 for(const t of tournaments){
  const k=key(t),old=unique.get(k),fields=Object.fromEntries(Object.entries(t).filter(([,v])=>v!==''&&v!==null&&v!==undefined)),matches=new Map();
  for(const m of [...(old?.matches||[]),...(t.matches||[])])matches.set(m.matchId||m.id||JSON.stringify(m),m);
  unique.set(k,{...old,...fields,circuit:t.circuit||old?.circuit||'tennis-europe',matches:[...matches.values()],historyMatchCount:Math.max(Number(old?.historyMatchCount)||0,Number(t.historyMatchCount)||0,matches.size)});
 }
 // A player finishes before the event end only on explicit, completed knockout outcomes.
 // Unknown outcomes, pending doubles, round robins and qualifying-only evidence keep the date fallback.
 const playerFinish=t=>{
  const rows=(t.matches||[]),events=new Map();
  const eventKey=m=>{
   const raw=String(m.event||m.draw||t.event||'').toUpperCase();
   const doubles=/^(?:B|G|M|W|X)?D(?:\d|\b|-)|DOUBLES|DOPPIO/.test(raw)||(m.partners||[]).length>0||/-D-/.test(raw)||m.matchType==='doubles';
   const singles=/^(?:B|G|M|W)?S(?:\d|\b|-)|SINGLES|SINGOL/.test(raw)||/-S-/.test(raw)||m.matchType==='singles';
   return doubles?'D':singles?'S':'';
  };
  const roundRank=m=>{
   const r=String(m.round||'').toLowerCase().trim();
   if(/^(?:f|final|finale|finals)$/.test(r))return 8;
   if(/semi|^sf$/.test(r))return 7;
   if(/quarter|quarti|^qf$/.test(r))return 6;
   const size=r.match(/(?:round\s+of|\br)\s*(128|64|32|16|8)\b/);
   if(size)return 8-Math.log2(Number(size[1]));
   const number=r.match(/^(\d+)(?:st|nd|rd|th)?(?:\s*(?:round|turno))?$/);
   return number?Number(number[1]):0;
  };
  for(const m of rows){
   const kind=eventKey(m);if(!kind)return '';
   const list=events.get(kind)||[];list.push(m);events.set(kind,list);
  }
  if(!events.size)return '';
  const expected=String(t.event||t.acceptanceEvent||'').toUpperCase();
  if((/(?:^|[\s,;/])(?:B|G|M|W)?D(?:\d|\b|-)/.test(expected)||/-D-/.test(expected))&&!events.has('D'))return '';
  if((/(?:^|[\s,;/])(?:B|G|M|W)?S(?:\d|\b|-)/.test(expected)||/-S-/.test(expected))&&!events.has('S'))return '';
  let finished='';
  for(const list of events.values()){
   const main=list.filter(m=>!/(?:^|-)(?:Q|QUAL)(?:-|$)|QUALIF/i.test(String(m.event||m.draw||''))&&!/^Q\d|qualif/i.test(String(m.round||'')));
   if(!main.length||main.some(m=>!/^\d{4}-\d{2}-\d{2}$/.test(String(m.date||'').slice(0,10))||String(m.date).slice(0,10)>today))return '';
   const ordered=[...main].sort((a,b)=>String(b.date||'').localeCompare(String(a.date||''))||roundRank(b)-roundRank(a));
   const last=ordered[0],day=String(last.date||'').slice(0,10),status=String(last.status||'').toLowerCase();
   if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>today||last.roundRobin||/round\s*robin|girone|group|pool|(?:^|-)RR(?:-|$)/i.test([last.event,last.draw,last.round,last.format].join(' ')))return '';
   if(last.outcomeConfirmed!==true||typeof last.won!=='boolean'||!/^(?:completed|finished|played|retired|walkover|w\/?o)$/.test(status))return '';
   if(last.won!==false&&!(last.won===true&&/^(?:f|final|finale|finals)$/i.test(String(last.round||'').trim())))return '';
   if(day>finished)finished=day;
  }
  return finished;
 };
 const all=[...unique.values()].filter(t=>t.circuit!=='fitp'||!/\b(?:ITF|CHALLENGER)\b/i.test([t.tournamentName,t.name,t.nome_torneo,t.description,t.descrizione].filter(Boolean).join(' '))),valid=t=>/^\d{4}-\d{2}-\d{2}$/.test(String(t.startDate||'')),end=t=>String(t.endDate||t.startDate).slice(0,10);
 // Past acceptance lists are intentions, not evidence of a played tournament.
 // ITF and Europe history must select match-backed tournaments before taking its three slots.
 const finished=new Map(all.map(t=>[key(t),playerFinish(t)]));
 const isPast=t=>end(t)<today||Boolean(finished.get(key(t)));
 const past=all.filter(t=>valid(t)&&isPast(t)&&(!['tennis-europe','itf'].includes(t.circuit||'tennis-europe')||t.matches.length>0||t.historyMatchCount>0||(t.circuit==='itf'&&t.historyEvidence==='acquired_itf_draw_presence'&&t.drawConfirmed===true))).sort((a,b)=>(finished.get(key(b))||end(b)).localeCompare(finished.get(key(a))||end(a))||key(a).localeCompare(key(b))).slice(0,3).map(t=>({...t,historyKind:'past'}));
 const eligible=all.filter(t=>valid(t)&&!['W','WITHDRAWN','CANCELLED','CANCELED'].includes(String(t.acceptanceCode||'').toUpperCase())&&!/withdraw|ritirat|cancel|excluded/i.test(String(t.entryStatus||'')));
 const current=eligible.filter(t=>t.startDate<=today&&!isPast(t)).sort((a,b)=>String(b.startDate).localeCompare(String(a.startDate))||key(a).localeCompare(key(b)));
 const future=eligible.filter(t=>t.startDate>today).sort((a,b)=>String(a.startDate).localeCompare(String(b.startDate))||key(a).localeCompare(key(b)));
 return[...current.map(t=>({...t,historyKind:'current'})),...(!current.length&&future[0]?[{...future[0],historyKind:'upcoming'}]:[]),...past];
}
function opponentHistoryProjection(data) {
  // Legacy unlabelled tournament histories were produced by the Europe reader.
  data = {...data, tournaments: (data.tournaments || []).map(t => ({...t, circuit: t.circuit || t.sourceCircuit || 'tennis-europe'}))};
  data = withoutPucItfReferences(data);
  return {...data, tournaments: opponentTournamentWindow(data.tournaments.map(t => ({...t, historyMatchCount: Math.max(Number(t.historyMatchCount)||0, (t.matches || []).filter(m => circuit({...m, circuit: m.circuit || circuit(t)}) === circuit(t)).length), matches: (t.matches || []).filter(m => (['tennis-europe','itf'].includes(circuit(t)) || (circuit(t)==='fitp'&&m.source==='fitp_oop')) && circuit({...m, circuit: m.circuit || circuit(t)}) === circuit(t))})), iso(new Date()))};
}
function opponentTournamentInProgress(tournament, today = iso(new Date())) {
  const id=tournament.playerId||"opponent:"+String(tournament.competitionId||tournament.id||""),competitionId=tournament.competitionId||tournament.id||"";
  const rows=(tournament.matches||[]).map(m=>({...m,playerId:id,competitionId,circuit:m.circuit||circuit(tournament)}));
  return playerTournamentInProgress({...tournament,playerId:id,competitionId,drawConfirmed:tournament.drawConfirmed===true||rows.length>0},rows,today);
}
function opponentTournamentStatusHtml(tournament, today = iso(new Date())) {
  const start=String(tournament.qualificationStartDate||tournament.startDate||"").slice(0,10),end=String(tournament.endDate||tournament.officialEndDate||"").slice(0,10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(start) && start>today)
    return '<span class="scheduledTournamentLabel">PROGRAMMATO</span>';
  if (/^\d{4}-\d{2}-\d{2}$/.test(end) && end<today)
    return '<span class="completedTournamentLabel">CONCLUSO</span>';
  return '';
}
function opponentFitpRankingText(metadata) {
  if (!metadata?.ranking) return '';
  const archived = metadata.source === 'observed' && metadata.observedAt
    ? ` · (dato osservato il ${displayDate(metadata.observedAt)})` : '';
  return `${metadata.ranking} FITP${archived}`;
}
function opponentFitpClubText(metadata) {
  const name = displayPlayerClub(metadata?.club || "").replace(/\bsociet[aà]['’]?\s+sportiva(?:\s+dilettantistica)?\b/gi, '').replace(/\bs\s*\.\s*r\s*\.\s*l\b\.?|\bsrl\b/gi, '').replace(/\s+/g, ' ').trim();
  if (!name) return "";
  const city = String(metadata?.clubCity || "").trim();
  const region = String(metadata?.clubRegion || "").trim();
  const words = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('it-IT').replace(/[^a-z0-9]+/g, ' ').trim();
  const province=String(metadata?.clubProvince||'').trim().toUpperCase();
  const loc=[city && !(` ${words(name)} `).includes(` ${words(city)} `)?city:'',/^[A-Z]{2}$/.test(province)?province:'',region.toLocaleUpperCase('it-IT')].filter(Boolean);
  return loc.length?`${name} (${loc.join(', ')})`:name;
}
function opponentAgeLabel(profile,year=new Date().getFullYear()){
  const birth=Number(profile?.birthYear||String(profile?.birthDate||profile?.dateOfBirth||'').slice(0,4));
  if(!Number.isInteger(birth)||birth<1900||birth>year||profile?.birthYearStatus==='conflict')return '';
  const age=year-birth;
  if(age>=35)return 'O'+Math.min(90,5*Math.floor(age/5));
  return age>18?'O18':'U'+[10,12,14,16,18].find(limit=>age<=limit);
}
function opponentSeasonAge(data,today=iso(new Date())){
  const year=Number(today.slice(0,4)),known=opponentAgeLabel(data.profile,year);
  if(known)return known;
  const meta=data.fitpMetadata||{};
  const official=String(meta.ageCategory||data.profile?.fitpAgeCategory||'').trim().toUpperCase().replace(/^UNDER\s*/,'U').replace(/^OVER\s*/,'O').replace(/\s/g,'');
  if((!meta.ageCategoryYear||Number(meta.ageCategoryYear)===year)&&/^(?:U(?:10|12|14|16|18)|O(?:18|35|40|45|50|55|60|65|70|75|80|85|90))$/.test(official))return official;
  const under=[],over=[];
  function collect(m){
    for(const field of [m.event,m.categoryCode,m.draw,m.category,m.ageCategory]){
      const raw=String(field||'').toUpperCase();
      const values=new Set([...raw.matchAll(/\b(?:(?:[SD][MFX]|[BGX][SD])\s*(U|O)?|([UO])(?:NDER|VER)?)\s*[- ]?(10|12|14|16|18|35|40|45|50|55|60|65|70|75|80|85|90)\b/g)].map(x=>(x[1]||x[2]||'U')+x[3]));
      if(values.size>1||/\b(?:UNDER|U)\s*\d{2}\s*[/,&-]\s*\d{2}\b/.test(raw))break;
      if(!values.size)continue;
      const code=[...values][0],age=Number(code.slice(1));
      if(code[0]==='U'&&age<=18)under.push(age);
      if(code[0]==='O'&&age>=18)over.push(age);
      break;
    }
  }
  for(const t of data.ageEntries||[]){
    if(/^\d{4}-\d{2}-\d{2}/.test(t.startDate||'')&&t.startDate.slice(0,4)===today.slice(0,4)){
      collect(t);
      for(const entry of t.subscriptionRegistrations||[])if(entry&&!entry.withdrawn&&!/ritirat|withdraw|excluded|removed/i.test([entry.status,entry.entryStatus].join(' ')))collect(entry);
    }
  }
  const sources=data.ageMatches?[{matches:data.ageMatches}]:data.tournaments||[];
  for(const t of sources)for(const m of t.matches||[]){
    const date=String(m.date||m.matchDate||t.startDate||'').slice(0,10);
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||date.slice(0,4)!==today.slice(0,4)||date>today)continue;
    if(m.walkover||m.bye||m.cancelled||m.opponentPending||/scheduled|cancel|postpon|walkover|withdraw|\bbye\b|\bw\s*\/?\s*o\b/i.test([m.status,m.score,m.result].join(' ')))continue;
    if(!(m.score||m.result||m.outcomeConfirmed||typeof m.won==='boolean'||/completed|finished/i.test(m.status||'')))continue;
    collect(m);
  }
  if(under.length&&!over.length)return 'U'+Math.min(...under)+'*';
  if(over.length&&!under.length)return 'O'+Math.min(...over)+'*';
  const sexes=new Set();
  for(const raw of [data.profile?.sex,data.profile?.gender,meta.sex,meta.gender]){
    const v=String(raw||'').trim().toUpperCase();
    if(/^(M|MALE|MASCHILE|MASCHIO|BOYS?|B|UOMO|MEN)$/.test(v))sexes.add('M');
    if(/^(F|FEMALE|FEMMINILE|FEMMINA|GIRLS?|G|DONNA|WOMEN|W)$/.test(v))sexes.add('F');
  }
  if(!sexes.size){
    const inspect=m=>{
      if(!m||m.withdrawn||m.cancelled||m.opponentPending)return;
      for(const field of [m.categoryCode,m.event,m.draw,m.category]){
        const v=String(field||'').trim().toUpperCase();
        if(/\b(?:MISTO|MIXED|DX|XD)\b|\b(?:SM|SF)\s*\/\s*(?:SM|SF)\b/.test(v))continue;
        if(/^(?:[SD]M(?:[UO]?\d{1,2})?|(?:SINGOLARE|DOPPIO)\s+MASCHILE)(?:\s|$)/.test(v))sexes.add('M');
        if(/^(?:[SD]F(?:[UO]?\d{1,2})?|(?:SINGOLARE|DOPPIO)\s+FEMMINILE)(?:\s|$)/.test(v))sexes.add('F');
      }
    };
    for(const entry of [...(data.ageEntries||[]),...(data.ageMatches||[]),...(data.tournaments||[])]){
      inspect(entry);
      for(const r of entry.subscriptionRegistrations||[])inspect(r);
      for(const m of entry.matches||[])inspect(m);
    }
  }
  return sexes.size===1?(sexes.has('M')?'NOR':'NOF'):'';
}
function opponentEuropeRankingText(profile) {
  if (!profile) return '';
  const itf = profile.itfJuniorRanking;
  const hasEurope = Number(profile.ranking) > 0;
  const hasItf = Number.isInteger(itf?.ranking) && itf.ranking > 0;
  const europeDate = String(profile.ranking_date || '').slice(0, 10);
  const itfDate = String(itf?.rankingDate || '').slice(0, 10);
  const dateValue = value => /^\d{4}-\d{2}-\d{2}$/.test(value)
    ? Date.parse(value + 'T00:00:00Z') : NaN;
  const sharedDate = hasEurope && hasItf &&
    Number.isFinite(dateValue(europeDate)) && Number.isFinite(dateValue(itfDate)) &&
    Math.abs(dateValue(europeDate) - dateValue(itfDate)) <= 10 * 86400000;
  const labels = [];
  if (hasEurope) {
    const category = /14$/.test(profile.category || '') ? ' U14' : /16$/.test(profile.category || '') ? ' U16' : '';
    labels.push(`n°${profile.ranking} TE${category}${!sharedDate && profile.ranking_date ? ` · (ranking del ${displayDate(profile.ranking_date)})` : ''}`);
  } else if (!itf) {
    const absent = profile.europeRankingStatus === 'unranked-u12' ? 'No ranking Europe U12'
      : profile.europeRankingStatus === 'unranked' ? 'No ranking Europe' : '';
    if (absent) labels.push(absent);
  }
  if (itf) labels.push(itfRankingText(itf, !sharedDate));
  if (sharedDate) {
    const latest = europeDate > itfDate ? europeDate : itfDate;
    labels.push(`(ranking Europe e ITF del ${displayDate(latest)})`);
  }
  return labels.filter(Boolean).join('\n');
}
function opponentTournamentAcceptanceLabel(tournament) {
  if (!['itf', 'tennis-europe'].includes(circuit(tournament)) || tournamentConcluded(tournament) ||
      tournamentCancelled(tournament) || tournament.drawConfirmed === true ||
      /draw_confirmed|official_draw/i.test(`${tournament.calendarState || ''} ${tournament.entryStatus || ''}`) ||
      /withdrawn|removed|excluded|ritirat|cancelled|canceled|annullat/i.test(`${tournament.status || ''} ${tournament.entryStatus || ''}`) ||
      (tournament.matches || []).length) return '';
  const raw = String(tournament.acceptanceCode || tournament.calendarListLabel || '').trim().toUpperCase();
  const parts = raw.split('-');
  const code = ({MAIN:'MD', QUALIFYING:'Q', ALTERNATE:'A', ALTERNATES:'A'})[parts[0]] || parts[0];
  if (!['MD', 'Q', 'A', 'WC', 'LL'].includes(code)) return '';
  const position = tournament.acceptancePosition ?? tournament.entryPosition ??
    parts[1] ?? String(tournament.calendarListLabel || '').split('-')[1];
  const valid = String(position ?? '').trim() !== '' && Number.isInteger(Number(position)) && Number(position) > 0;
  return code + (valid ? '-' + Number(position) : '');
}
function renderOpponentHistory(data) {
  data = opponentHistoryProjection(data);
  const badges=$("opponentCircuitProfiles");if(badges)badges.innerHTML=playerCircuitLinksHtml(data.circuitProfiles||[],data.profile);
  const tournaments = data.tournaments || [],
    body = $("opponentTournamentHistory");
  const profileRanking = $("opponentProfileRanking"),
    profile = data.profile || null;
  const profileClub = $("opponentProfileClub");
  if (profileClub) {
    const club = opponentFitpClubText(data.fitpMetadata);
    profileClub.textContent = club;
    profileClub.hidden = !club;
  }
  if (profileRanking) {
    const teLinked=(data.circuitProfiles||[]).some(p=>p.circuit==='tennis-europe')||tournaments.some(t=>t.circuit==='tennis-europe');
    const fitpOnly=!teLinked&&(data.fitpMetadata||(data.circuitProfiles||[]).some(p=>p.circuit==='fitp')||tournaments.some(t=>t.circuit==='fitp'));
    profileRanking.textContent = [opponentFitpRankingText(data.fitpMetadata), opponentEuropeRankingText(fitpOnly&&profile?{...profile,europeRankingStatus:'unknown'}:profile)].filter(Boolean).join('\n');
    profileRanking.hidden = !profileRanking.textContent;
    const rankingLines = profileRanking.textContent.split('\n').filter(Boolean);
    const commonDate = rankingLines.at(-1);
    const row = (label, fitp = false) => `<span class="opponentRankingRow${fitp ? ' opponentRankingFitp' : ''}">${esc(label)}</span>`;
    if (/^\(ranking Europe e ITF del /.test(commonDate || '')) {
      const fitp = rankingLines.slice(0, -3);
      const international = rankingLines.slice(-3, -1);
      profileRanking.innerHTML = fitp.map(label => row(label, true)).join('') +
        `<span class="opponentRankingShared"><span class="opponentRankingPair">${international.map(label => row(label)).join('')}</span><span class="opponentRankingSharedDate">${esc(commonDate)}</span></span>`;
    } else {
      profileRanking.innerHTML = rankingLines.map((label, index) => row(label, index === 0 && Boolean(data.fitpMetadata?.ranking))).join('');
    }
  }
  if(profileRanking){
    const age=opponentSeasonAge(data);
    if(age){
      const hint=age.endsWith('*')?' title="Categoria presunta da gare e iscrizioni della stagione in corso" aria-label="'+esc(age.slice(0,-1))+' categoria presunta"':'';
      profileRanking.innerHTML='<span class="opponentAgeBadge"'+hint+'>'+esc(age.replace(/\*$/, ''))+'</span>'+profileRanking.innerHTML;
      profileRanking.hidden=false;
    }
  }
  const nationality = $("opponentProfileCurrentNationality");
  if (nationality && profile?.nationality) {
    updateMatchContent(nationality, nationalityHtml(profile.nationality));
    nationality.hidden = false;
  }
  if (!body) return;
  body.setAttribute("aria-busy", data.historyPending ? "true" : "false");
  if (data.historyPending && !tournaments.length) return;
  const historyMarkup = tournaments.length
    ? tournaments
        .map(
          (tournament) => {
            const source = circuit(tournament),
              home = tournamentOfficialUrl(tournament);
            const projectedTournament = (state.data?.tournaments || []).find(
                (item) =>
                  String(item.competitionId || item.sourceTournamentId || "") ===
                  String(tournament.competitionId || ""),
              ),
              courtConditions =
                tournamentSurfaceLabel(tournament.fitpConditions?tournament:projectedTournament || tournament) ||
                tournamentSurfaceLabel(tournament);
            const acceptanceLabel = opponentTournamentAcceptanceLabel(tournament);
            return `<section data-opponent-tournament="${esc(JSON.stringify([source,tournament.competitionId||tournament.sourceTournamentId||tournament.id||[tournament.name,tournament.startDate].join("|")]))}" class="opponentHistoryTournament${opponentTournamentInProgress(tournament) ? " ongoingTournament" : ""}"><header class="opponentHistoryTournamentHead"><div class="opponentTournamentTitle">${opponentTournamentStatusHtml(tournament)}<h4><i class="sourceDot ${esc(source)}"></i>${home ? `<a href="${esc(home)}" target="_blank" rel="noopener">${esc(readableText(tournament.name))}</a>` : esc(readableText(tournament.name))}${courtConditions ? ` <small class="tournamentSurface">${esc(courtConditions)}</small>` : ""}</h4></div><span class="opponentTournamentEvents">${opponentTournamentEventLinks(tournament)}</span><span class="opponentTournamentMeta">${acceptanceLabel ? ` <span class="acceptanceLiveLabel">Acceptance list: ${esc(acceptanceLabel)}</span>` : ""}${opponentTournamentDateLabel(tournament) ? `<time class="opponentTournamentDates">${esc(opponentTournamentDateLabel(tournament))}</time>` : ""}</span></header><div class="opponentHistoryMatches">${opponentHistoryMatchSectionsHtml(tournament.matches || [], tournament)}</div></section>`;
          },
        )
        .join("")
    : '<div class="empty">Nessun torneo precedente disponibile prima di questo incontro.</div>';
  updateMatchContent(body, (data.itfDocumentHistoryComplete === false ? '<p class="opponentHistoryIncomplete" role="status">Storico ITF parzialmente disponibile.</p>' : '') + historyMarkup);
  bindParticipantNavigation(body);
}
function opponentHistoryKey(name, event = "", profileId = "") {
  const asOf = iso(new Date()),
    requestKey = [profileId || "", readablePerson(name), asOf, event || "", "played-history-v12-fitp-draw"].join("|");
  return { asOf, requestKey };
}
function preparedOpponentHistory(name, event = "", profileId = "") {
  const {requestKey} = opponentHistoryKey(name, event, profileId);
  const exact = opponentHistoryCache.get(requestKey) || savedActiveOpponent(requestKey);
  if (exact) return reconcileOpponentDoublesHistory(exact);
  // Historical match evidence remains valid after the daily ranking key changes.
  const prefix = [profileId || "", readablePerson(name)].join("|") + "|";
  for (const [key, data] of [...opponentHistoryCache.entries()].reverse()) {
    if (key.startsWith(prefix) && key.split("|")[3] === (event || "")) return reconcileOpponentDoublesHistory(data);
  }
  return null;
}
function mergeOpponentHistory(previous, next) {
  if (!previous) return reconcileOpponentDoublesHistory(next);
  const tournaments = new Map();
  for (const tournament of [...(previous.tournaments || []), ...(next.tournaments || [])]) {
    const key = [circuit(tournament), tournament.competitionId || tournament.id || tournament.name, tournament.startDate || ""].join("|");
    const known = tournaments.get(key), matches = new Map();
    for (const match of [...(known?.matches || []), ...(tournament.matches || [])]) {
      const matchKey = match.matchId || match.id || [match.date, match.event, match.round, JSON.stringify(match.opponents || [])].join("|");
      const update = Object.fromEntries(Object.entries(match).filter(([, value]) => value !== "" && value !== null && value !== undefined && (!Array.isArray(value) || value.length)));
      const prior = matches.get(matchKey), merged = {...prior, ...update};
      // A partial refresh cannot discard a known historical participant rank.
      for (const role of ["partners", "opponents"]) if (Array.isArray(match[role])) {
        const norm = value => String(value || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
        merged[role] = match[role].map(person => {
          const known = (prior?.[role] || []).filter(p => person.profileId && p.profileId ? String(p.profileId).toLowerCase() === String(person.profileId).toLowerCase() : norm(p.name) === norm(person.name));
          if (known.length !== 1 || person.ranking) return person;
          const old = known[0];
          return old.ranking ? {...person,ranking:old.ranking,rankingDate:old.rankingDate,rankingCategory:old.rankingCategory} : person;
        });
      }
      if (match.outcomeConfirmed === false) {delete merged.won; delete merged.advances;}
      matches.set(matchKey, merged);
    }
    tournaments.set(key, {...known, ...tournament, matches: [...matches.values()]});
  }
  const profileUpdate = Object.fromEntries(Object.entries(next.profile || {}).filter(([, value]) => value !== "" && value !== null && value !== undefined));
  // An explicit missing current rank is authoritative, unlike an omitted field.
  if (next.profile && Object.hasOwn(next.profile, "ranking"))
    profileUpdate.ranking = next.profile.ranking;
  if(next.profile && Object.hasOwn(next.profile,"itfJuniorRanking"))profileUpdate.itfJuniorRanking=next.profile.itfJuniorRanking;
  const profile = next.profile === null ? null : {...previous.profile, ...profileUpdate};
  return reconcileOpponentDoublesHistory({...previous, ...next, profile, tournaments: [...tournaments.values()]});
}
function opponentHistoryEpoch() {
  return String(state.data?.generatedAt || "") + "|" + String(state.data?.schemaVersion || "");
}
function opponentHistoryIsFresh(requestKey) {
  return opponentHistoryCache.has(requestKey) && opponentHistoryValidated.get(requestKey) === opponentHistoryEpoch();
}
async function fetchOpponentHistory(name, event = "", profileId = "", refresh = false) {
  const { asOf, requestKey } = opponentHistoryKey(name, event, profileId), epoch = opponentHistoryEpoch();
  if (!refresh && opponentHistoryIsFresh(requestKey))
    return opponentHistoryCache.get(requestKey);
  if (!opponentHistoryRequests.has(requestKey)) {
    const started = Date.now();
    const controller = new AbortController(),
      timer = setTimeout(() => controller.abort(), 15000);
    opponentHistoryRequests.set(requestKey, fetch(
      PRIVATE_API +
        "/opponent-profile?name=" +
        encodeURIComponent(name) +
        "&profileId=" +
        encodeURIComponent(profileId || "") +
        "&asOf=" +
        encodeURIComponent(asOf) +
        "&event=" +
        encodeURIComponent(event || "") + (/^\d{6,12}$/.test(String(profileId))&&/^(?:[SD][MFX]|singolare|doppio)/i.test(event||'')?'&sourceCircuit=fitp':'') + (typeof TextDecoder === "function" ? "&streamProfile=1" : ""),
      privateApiOptions({ cache: "no-store", signal: controller.signal }),
    ).then(async (response) => {
    if (!response.ok) throw Error("opponent history");
    let incoming;
    if (response.headers?.get('content-type')?.includes('application/x-ndjson') && response.body?.getReader) {
      const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',complete=false;
      const receive=line=>{
        if(!line.trim())return;
        const packet=JSON.parse(line);
        if(packet.type==='error')throw Error('opponent history unavailable');
        if(packet.type==='profile'){
          const partial=mergeOpponentHistory(preparedOpponentHistory(name,event,profileId),packet.data);
          opponentHistoryCache.set(requestKey,partial);
          if(typeof recordStartupTiming==='function')recordStartupTiming('opponent_profile',started,{serverMs:packet.durationMs});
          const routeKey=[profileId||readablePerson(name),readablePerson(name),event].join('|');
          if(typeof activeOpponentRouteKey!=='undefined'&&activeOpponentRouteKey===routeKey)renderOpponentHistory(partial);
        } else if(packet.type==='history'){
          incoming=packet.data;complete=true;
          if(typeof recordStartupTiming==='function')recordStartupTiming('opponent_history',started,{serverMs:packet.durationMs,serverTiming:packet.serverTiming||''});
        }
      };
      try{
        while(true){const {value,done}=await reader.read();buffer+=decoder.decode(value||new Uint8Array(),{stream:!done});let split;while((split=buffer.indexOf('\n'))>=0){receive(buffer.slice(0,split));buffer=buffer.slice(split+1);}if(done)break;}
        if(buffer.trim())receive(buffer);
        if(!complete)throw Error('opponent history incomplete');
      }catch(error){await reader.cancel().catch(()=>{});throw error;}
      finally{reader.releaseLock();}
    } else incoming=await response.json();
    if (!incoming || !Array.isArray(incoming.tournaments)) throw Error("opponent history incomplete");
    incoming.historyPending = false;
    const data = mergeOpponentHistory(preparedOpponentHistory(name, event, profileId), incoming);
    opponentHistoryCache.set(requestKey, data);
    opponentHistoryValidated.set(requestKey, epoch);
    // Navigation needs the received data, not completion of local disk writes.
    const persist = () => {
      const latest = opponentHistoryCache.get(requestKey) || data;
      saveEntries(OPPONENT_HISTORY_CACHE, opponentHistoryCache, undefined, 20);
      Promise.resolve(saveDurableOpponent(name, event, profileId, requestKey, latest))
        .catch(error => console.warn("Salvataggio locale avversario non disponibile", error));
    };
    if (typeof requestIdleCallback === "function") requestIdleCallback(persist, {timeout:1000});
    else setTimeout(persist, 0);
      return data;
    }).finally(() => {
      clearTimeout(timer);
      opponentHistoryRequests.delete(requestKey);
    }));
  }
  return opponentHistoryRequests.get(requestKey);
}
function preloadOpponentHistory(name, event = "", profileId = "") {
  if (!readablePerson(name)) return;
  fetchOpponentHistory(name, event, profileId).catch(() => {});
}
function runOpponentPrefetchQueue() {
  while (opponentPrefetchActive < 2 && opponentPrefetchQueue.length) {
    const item = opponentPrefetchQueue.shift(),
      { requestKey } = opponentHistoryKey(item.name, item.event, item.profileId);
    opponentPrefetchQueued.delete(requestKey);
    if ((item.isCurrent && !item.isCurrent()) || opponentHistoryIsFresh(requestKey)) continue;
    opponentPrefetchActive++;
    fetchOpponentHistory(item.name, item.event, item.profileId)
      .catch(() => {})
      .finally(() => {
        opponentPrefetchActive--;
        runOpponentPrefetchQueue();
      });
  }
}
function queueOpponentPreload(name, event = "", profileId = "", isCurrent = null) {
  if (!readablePerson(name)) return;
  const { requestKey } = opponentHistoryKey(name, event, profileId);
  if (
    opponentHistoryIsFresh(requestKey) ||
    opponentHistoryRequests.has(requestKey) ||
    opponentPrefetchQueued.has(requestKey)
  )
    return;
  opponentPrefetchQueued.add(requestKey);
  opponentPrefetchQueue.push({ name, event, profileId, isCurrent });
  runOpponentPrefetchQueue();
}
async function loadOpponentHistory(name, event = "", profileId = "", refresh = false) {
  const body = $("opponentTournamentHistory"),
    routeKey = activeOpponentRouteKey,
    { requestKey } = opponentHistoryKey(name, event, profileId),
    cached = preparedOpponentHistory(name, event, profileId);
  if (cached) renderOpponentHistory(cached);
  try {
    const data = await fetchOpponentHistory(name, event, profileId, refresh);
    if (activeOpponentRouteKey === routeKey) {
      saveActiveOpponent(requestKey, data);
      renderOpponentHistory(data);
    }
  } catch {
    // A fast failed API is not evidence of empty history while IndexedDB opens.
    if (typeof opponentDurableRestore !== 'undefined' && opponentDurableRestore)
      await opponentDurableRestore.catch(() => {});
    if (activeOpponentRouteKey !== routeKey) return;
    const recovered = preparedOpponentHistory(name, event, profileId);
    if (recovered && !recovered.historyPending) {
      saveActiveOpponent(requestKey, recovered);
      renderOpponentHistory(recovered);
      return;
    }
    if (body) {
      body.setAttribute("aria-busy", "false");
    }
    if (body && (!cached || cached.historyPending))
      body.innerHTML =
        `<div class="empty">Storico temporaneamente non disponibile. <button type="button" class="btn" data-retry-opponent>Riprova</button></div>`;
    body?.querySelector("[data-retry-opponent]")?.addEventListener("click", () =>
      loadOpponentHistory(name, event, profileId, true),
    );
  }
}
function opponentFromMatchDetails(identity, matchId, index, role = "opponent") {
  const sources = [...(state.data.matches || []), ...(state.data.agenda || [])],
    match =
      sources.find(
        (row) => String(row.matchId || row.id || "") === String(matchId),
      ) || null;
  if (!match) {
    return null;
  }
  const partner = role === "partner",
    names = partner
      ? String(match.partner || "").split(/\s*\/\s*/)
      : match.opponentOptions?.length
        ? match.opponentOptions
        : String(match.opponent || "").split(/\s*\/\s*/),
    name = readablePerson(names[index] || names[0] || identity),
    nationality = partner
      ? (match.partnerNationalities || [])[index] || ""
      : (match.opponentNationalities || [match.opponentNationality || ""])[index] || "",
    event = match.event || match.draw || "";
  return {identity, name, event, nationality};
}
function renderOpponentFromMatch(identity, matchId, index, role = "opponent") {
  const details = opponentFromMatchDetails(identity, matchId, index, role);
  if (!details) {location.hash = ""; return;}
  renderOpponentProfile(details.identity, details.name, details.event, details.nationality);
}
function monitoredOpponentPlayer(identity) {
  return (state.data?.players || []).find(player =>
    [player.id,player.sourceKey,player.sourcePlayerId,player.worldTennisId,player.membershipCard,player.profileSync?.tennisEurope?.profileId].filter(Boolean).map(String).includes(String(identity)));
}
function renderOpponentProfile(identity, name, event = "", initialNationality = "") {
  const monitored = monitoredOpponentPlayer(identity);
  if (monitored) { history.replaceState(history.state,'',(location.href||'').split('#')[0]+'#player/'+encodeURIComponent(monitored.id));route();return; }
  const routeKey = [identity, readablePerson(name), event].join("|");
  if (activeOpponentRouteKey === routeKey && $("profileView").classList.contains("active") && $("opponentTournamentHistory")) return;
  activeOpponentRouteKey = routeKey;
  const { requestKey } = opponentHistoryKey(name, event, identity),
    prepared = preparedOpponentHistory(name, event, identity),
    flag = nationalityHtml(initialNationality || prepared?.profile?.nationality),
    follow = $("removeProfilePlayer");
  follow.hidden = false;
  follow.disabled = false;
  follow.onclick = () => addCourtWatchPlayerFromUi({identity,name}, follow);
  follow.textContent = "Aggiungi giocatore";
  follow.title = "Aggiungi giocatore";
  follow.setAttribute("aria-label", "Aggiungi giocatore");
  $("profileContent").innerHTML =
    `<div class="card opponentProfileHero"><div class="opponentProfileIdentity"><h2>${esc(readablePerson(name))}</h2><span id="opponentCircuitProfiles" class="playerCircuitProfiles"></span><span id="opponentProfileCurrentNationality" class="opponentProfileNationality"${flag ? "" : " hidden"}>${flag}</span><span id="opponentProfileRanking" class="opponentProfileRanking" hidden></span></div><p id="opponentProfileClub" class="playerClub" hidden></p></div><div class="card opponentHistoryPlaceholder"><div class="cardHead"><h3>Tornei</h3></div><div id="opponentTournamentHistory" aria-busy="true"></div><p class="opponentFollowHint"><button type="button" data-follow-opponent>Aggiungi giocatore</button></p></div>`;
  $("homeView").classList.remove("active");
  $("profileView").classList.add("active");
  $("profileContent").querySelector("[data-follow-opponent]")?.addEventListener("click", (event) => {
    event.preventDefault();
    addCourtWatchPlayerFromUi({identity,name}, event.currentTarget);
  });
  if (prepared) {
    renderOpponentHistory(prepared);
  }
  loadOpponentHistory(name, event, identity);
}
function playerTournamentsEmptyHtml(playerId) {
  const pending = state.data?.players?.some(p=>p.id===playerId&&p.membershipPending) || !state.data?.personalEnrichedPlayerIds?.includes(playerId) &&
    (confirmedCourtWatchPlayers.has(playerId) ||
    (state.data?.personalProjectionComplete === false &&
      state.data?.players?.some(player => player.id === playerId && player.userAdded)));
  return pending
    ? '<div class="empty" role="status">Giocatore aggiunto. Tornei e partite in aggiornamento.</div>'
    : '<div class="empty">Nessun torneo pubblicato.</div>';
}
function renderProfile(id) {
  activeOpponentRouteKey = "";
  const p = state.data.players.find((x) => x.id === id);
  if (!p) {
    location.hash = "";
    return;
  }
  const ts = (state.data.tournaments || []).filter(
      (t) => t.playerId === id && playerTournamentEligible(t),
    ),
    ms = (state.data.matches || []).filter((m) => m.playerId === id && !m.manualEvent),
    keyOf = (x) =>
      circuit(x) +
      "|" +
      String(x.competitionId || x.tournamentName || x.name || ""),
    byTournament = new Map();
  for (const t of ts) byTournament.set(keyOf(t), { t, matches: [] });
  for (const m of ms) {
    // Acquired match evidence remains visible even if acceptance metadata is partial.
    const key = keyOf(m),
      group = byTournament.get(key) || {
        t: {
          name: m.tournamentName,
          competitionId: m.competitionId,
          location: m.location || "",
          startDate: m.date,
          endDate: m.date,
          circuit: m.circuit,
          playerId: id,
        },
        matches: [],
      };
    group.matches.push(m);
    byTournament.set(key, group);
  }
  const sections = [...byTournament.values()]
    .sort(
      (a, b) =>
        String(b.t.startDate || b.matches[0]?.date || "").localeCompare(
          String(a.t.startDate || a.matches[0]?.date || ""),
        ) || String(a.t.name || "").localeCompare(String(b.t.name || ""), "it"),
    )
    .map(({ t, matches }) => {
      matches.sort(
        (a, b) =>
          String(a.date || "").localeCompare(String(b.date || "")) ||
          String(a.time || "99:99").localeCompare(String(b.time || "99:99")),
      );
      const tKey = (state.data.tournaments || []).includes(t)
          ? tournamentKey({
              ...t,
              people: [t],
              players: [p.name],
              playerIds: [id],
            })
          : "",
        summerCenter = fitpSummerCenterPlace(t),
        place = t.manualEvent ? calendarEventProfilePlace(t) : summerCenter || agendaVenueLocation(t),
        courtConditions = t.manualEvent ? '' : tournamentSurfaceLabel(t);
      return `<section class="profileTournament" data-profile-tournament="${esc(keyOf(t))}" data-federal-camp="${t.manualEvent&&t.eventColor==='purple'?'true':'false'}" data-event-color="${esc(t.eventColor || '')}"><div class="profileTournamentHead">${tKey ? `<h3><i class="sourceDot ${circuit(t)}"></i><button data-open-tournament="${esc(tKey)}">${esc(t.name || "Torneo")}</button></h3>` : `<h3><i class="sourceDot ${circuit(t)}"></i>${esc(t.name || "Torneo")}</h3>`}<p>${esc([place, courtConditions].filter(Boolean).join(" · "))} · ${esc(eventDateLabel(t))}${effectiveAcceptanceLabel(t) ? ` · ${circuit(t) === "tennis-europe" ? "Acceptance list: " : ""}${esc(effectiveAcceptanceLabel(t))}` : ""}</p>${t.manualEvent&&t.eventColor==='purple'?`<div class="calendarEventProfileActions">${calendarEventAnalysisButton(t,id)}</div>`:''}</div><div class="profileTournamentMatches">${
        matches.length
          ? matchHistorySectionsHtml(matches)
          : '<div class="empty">Nessuna partita pubblicata.</div>'
      }</div></section>`;
    })
    .join("");
  const activeCircuits=playerCircuitLinksHtml(p.circuitProfiles||[],p);
  updateMatchContent($("profileContent"),
    `<div class="card profileHero"><div class="avatar big">${initials(p.name)}</div><div><div class="playerNameWithCircuits"><h2>${esc(readablePerson(p.name))}</h2></div>${activeCircuits?`<div class="playerCircuitProfiles" style="margin:.35rem 0"><span style="font-size:.875rem;font-weight:600;color:var(--muted)">Circuiti in cui è attivo</span>${activeCircuits}</div>`:""}<p><span class="observedDetails">${[esc(playerBirthLabel(p)),personalPlayerAffiliationHtml(p)].map((line,i)=>line?`<span class="${i?"profileClub":"profileBirth"}">${line}</span>`:"").join("")}${playerRankingSummary(p)}</span></p></div></div><div class="card profileTournamentList"><div class="cardHead"><h3>Tornei</h3><span>${byTournament.size}</span></div>${sections || playerTournamentsEmptyHtml(id)}</div>`);
  loadCurrentPlayerRanking(p);
  $("profileContent")
    .querySelectorAll("[data-open-tournament]")
    .forEach(
      (x) =>
        (x.onclick = () =>
          (location.hash =
            "tournament/" + encodeURIComponent(x.dataset.openTournament))),
    );
  bindParticipantNavigation($("profileContent"));
  $("homeView").classList.remove("active");
  $("profileView").classList.add("active");
}
function matchHistoryRowHtml(m, contextMatches = [], tournamentLabels = false) {
  if (circuit(m) === "itf" && itfBye(m)) return "";
  const x = matchMeta(m),
    result = matchResultText(m),
    outcome = m.advances === true ? "win" : m.advances === false ? "loss" : "",
    round = fullMatchRoundLabel(m, contextMatches);
  return `<div class="opponentHistoryMatch unifiedMatchRow matchWithAnalysis" data-stable-match="${esc(m.id || [m.playerId,m.competitionId || m.tournamentName,m.date,m.event,m.round,m.opponent].join("|"))}">${matchAnalysisButton(m)}<span class="opponentHistoryRound unifiedMatchMeta"><time>${esc(displayDate(m.date) || "data da pubblicare")}</time><span class="matchRoundFull">${esc(round)}</span></span><span class="opponentHistoryOpponent unifiedMatchOpponent"><span>${opponentHtml(m, x, tournamentLabels ? "tournament" : false)}</span></span><strong class="result ${outcome}">${result ? esc(result) : ""}</strong></div>`;
}
function matchHistorySectionsHtml(matches, tournamentLabels = false) {
  matches = mergeAgenda([], matches);
  return groupedMatchSections(
    matches,
    (match) => matchHistoryRowHtml(match, matches, tournamentLabels),
    (match) =>
      matchMeta(match).isDouble
        ? match.partner
          ? partnerHtml(match, tournamentLabels)
          : "__double__"
        : "",
    (match) => doublesPartnerGroupKey(String(match.partner || '').split(/\s*\/\s*/)),
  );
}
function tournamentOfficialUrl(t) {
  if (t?.manualEvent) return "";
  const source = circuit(t),
    id = String(t.competitionId || "").trim(),
    url = String(t.sourceUrl || t.drawsResultsUrl || t.source?.url || "").trim();
  if (source === "tennis-europe" && id)
    return `https://te.tournamentsoftware.com/tournament/${encodeURIComponent(id)}`;
  return url;
}
function tournamentDrawUrl(t, m) {
  const explicit = readableText(
    m?.drawUrl || m?.drawsUrl || m?.eventUrl || m?.drawSourceUrl || "",
  );
  if (/^https?:\/\//i.test(explicit)) return explicit;
  const source = readableText(m?.sourceUrl || "");
  if (/^https?:\/\//i.test(source) && /(?:draw|tabellon)/i.test(source))
    return source;
  const official = tournamentOfficialUrl(t);
  if (circuit(t) === "itf" && official)
    return official.replace(/\/(?:draws-and-results|acceptance-list)\/?(?:[?#].*)?$/, "/").replace(/\/?$/, "/draws-and-results/");
  return official;
}
function drawCodeOrder(code) {
  const kind = String(code || "")
    .toUpperCase()
    .charAt(1);
  return kind === "S" ? 0 : kind === "D" ? 1 : 2;
}
function agendaDrawCodeHtml(m, t) {
  const code = agendaEventCode(m);
  if (!code) return "";
  const url = tournamentDrawUrl(t || matchTournament(m) || m, m),
    gender = agendaGenderClass(m);
  return url
    ? `<a class="type drawCode ${esc(gender)} tournamentDrawLink" href="${esc(url)}" target="_blank" rel="noopener" aria-label="Apri tabellone ${esc(code)}">${esc(code)}</a>`
    : `<span class="type drawCode ${esc(gender)}">${esc(code)}</span>`;
}
// TOURNAMENT_OBSERVED_DRAW_SCOPE_START
function tournamentObservedDrawScope(t, fallbackMatches = []) {
  if (typeof state === "undefined" || !state.data) return {hasObserved:!t.catalogueOnly,tournament:t,matches:fallbackMatches};
  const source=circuit(t),id=String(t.competitionId||"").toUpperCase();
  const same=row=>circuit(row)===source&&String(row.competitionId||"").toUpperCase()===id;
  const observed=new Set((state.data.players||[]).filter(player=>player.active!==false).map(player=>String(player.id)));
  const people=(state.data.tournaments||[]).filter(row=>same(row)&&observed.has(String(row.playerId))&&active(row));
  const matches=(state.data.matches||[]).filter(row=>same(row)&&observed.has(String(row.playerId)));
  return {hasObserved:people.length>0||matches.length>0,tournament:{...t,...(people[0]||{}),draws:people[0]?.draws||[],event:people[0]?.event||"",draw:people[0]?.draw||"",categoryCode:people[0]?.categoryCode||"",people,playerIds:[...new Set([...people,...matches].map(row=>row.playerId))]},matches};
}
// TOURNAMENT_OBSERVED_DRAW_SCOPE_END
// INTERNATIONAL_TOURNAMENT_DRAW_LINKS_START
const internationalDrawCatalogueCache = new Map();
const internationalDrawCatalogueRequests = new Map();
function internationalDrawCatalogueKey(t) {return circuit(t)+"|"+String(t.competitionId||"").toUpperCase();}

// Acceptance placement is not an acquired draw assignment (Sesti/Girona).
function europeAcceptanceOnlyDrawEntry(row){
 const status=String(row.calendarState||'')+' '+String(row.entryStatus||'');
 if(row.drawConfirmed===true||/(?:draw_confirmed|official_draw|confirmed_in_official_draw)/i.test(status))return false;
 return /pre_tournament_acceptance|confirmed_on_acceptance_list|(?:^|\s)iscritto(?:\s|$)/i.test(status)
   || /^(?:MD|Q|A|W|WC|LL)$/i.test(String(row.acceptanceCode||'').trim())
   || /\/acceptance-?list(?:\.aspx)?(?:[/?#]|$)/i.test(String(row.sourceUrl||row.acceptanceListUrl||''));
}
function internationalDrawDescriptor(t, row) {
  const source = circuit(t), raw = readableText(`${row.event || ""} ${row.draw || ""} ${row.categoryCode || ""}`);
  const native = raw.match(/\b([BG])-([SD])-([MQ])(?:-(KO|RR))?\b/i);
  const compact = raw.match(/\b(BS|GS|BD|GD|XD)\s*U?(\d{2})?\b/i);
  const legacy = agendaEventCode(row);
  const gender = native ? native[1].toUpperCase() : compact ? compact[1][0].toUpperCase() : /\b(?:girls?|female|femminile|women)\b/i.test(raw) ? "G" : /\b(?:boys?|male|maschile|men)\b/i.test(raw) ? "B" : /\b(?:mixed|misto)\b/i.test(raw) ? "X" : "";
  const kind = native ? native[2].toUpperCase() : compact ? compact[1][1].toUpperCase() : /\b(?:doubles?|doppio)\b/i.test(raw) ? "D" : /\b(?:singles?|singolare)\b/i.test(raw) ? "S" : "";
  const ageText = `${t.tournamentCategory || ""} ${t.ageCategory || ""} ${t.category || ""}`;
  const categoryAges = [...new Set([...ageText.matchAll(/\b(?:UNDER\s*|U)?(10|12|14|16|18)\b/gi)].map(match => Number(match[1])))];
  const age = Number(legacy.match(/(\d{2})$/)?.[1] || compact?.[2] || raw.match(/\b(?:singles?|doubles?)\s*(10|12|14|16|18)\b/i)?.[1] || (source === "itf" && /^J-/i.test(String(t.competitionId || "")) ? 18 : categoryAges.length === 1 ? categoryAges[0] : 0));
  if (!gender || !kind || ![10,12,14,16,18].includes(age)) return null;
  const qualifying = native ? native[3].toUpperCase() === "Q" : /\b(?:qualifying|qualifications?|qualificazioni|qualif)\b/i.test(raw);
  const group = [row.groupName,row.groupDesc,row.group,row.groupNumber,row.groupId,raw.match(/\b(?:group|gruppo|pool|girone)\s+([A-Z0-9]+)\b/i)?.[1]].map(x=>String(x??" ").trim()).find(Boolean)||"";
  const structure = native?.[4]?.toUpperCase() || (group || /\b(?:round\s*robin|RR|girone)\b/i.test(raw) ? "RR" : "KO");
  if(structure === "RR" && !group && source!=="itf")return null;
  const phase = qualifying ? "Qualificazioni" : /\b(?:playoff|play-off)\b/i.test(raw) ? "Playoff" : /\b(?:consolation|consolazione)\b/i.test(raw) ? "Consolazione" : /\bbonus\b/i.test(raw) ? "Bonus" : "Tabellone principale";
  const category = kind + (gender === "G" ? "F" : gender === "B" ? "M" : "X") + age;
  let url = "";
  try {
    const candidate = new URL(tournamentDrawUrl(t, row), typeof location === "undefined" ? "https://courtwatch.invalid" : location.origin);
    const hosts = source === "itf" ? ["www.itftennis.com","itftennis.com"] : ["te.tournamentsoftware.com","www.tenniseurope.org","tenniseurope.org"];
    if(candidate.protocol==='https:'&&hosts.includes(candidate.hostname)&&!candidate.username&&!candidate.password)url=candidate.href;
  } catch {}
  if (!url) return null;
  if(structure==='RR'){
    const target=new URL(url);
    if(source==='itf'&&!['www.itftennis.com','itftennis.com'].includes(target.hostname))return null;
    if(source==='tennis-europe'&&!/\/draw\/\d+\/?$/i.test(target.pathname)&&!(/\/draw\.aspx$/i.test(target.pathname)&&target.searchParams.has('draw')))return null;
  }
  return {age, category, gender, kind, phase, structure, group, url,
    key: category + "|" + phase + "|" + structure + "|" + (structure === "RR" ? group || row.drawId || url : row.catalogueDraw ? row.drawId || "" : ""),
    kindOrder: ["SM","SF","DM","DF","DX"].indexOf(category.slice(0,2)),
    phaseOrder: qualifying ? 0 : phase === "Tabellone principale" ? 1 : 2,
    explicitUrl: Boolean(row.drawUrl || row.drawsUrl || row.eventUrl || row.drawSourceUrl), specificUrl:/\/draws-and-results\/print\//.test(url)};
}
function internationalTournamentDrawHtml(t, matches) {
  const rows = [...(matches || [])];
  // Entry draw names are already acquired evidence, including ITF entries without a match.
  for (const person of [t, ...(t.people || [])]) {
    if(circuit(t)==='tennis-europe'&&europeAcceptanceOnlyDrawEntry(person))continue;
    if (person.event || person.draw || person.categoryCode) rows.push(person);
    for (const draw of Array.isArray(person.draws) ? person.draws : []) {
      if (!draw || (typeof draw !== "string" && typeof draw !== "object")) continue;
      rows.push(typeof draw === "string" ? {event:draw} : {...draw, event:draw.event || draw.draw || draw.label || draw.name || ""});
    }
  }
  const draws = new Map();
  for (const row of rows) {
    const draw = internationalDrawDescriptor(t, row);
    if (!draw) continue;
    if(draw.structure === "RR" && !draw.group && rows.some(other=>{const d=internationalDrawDescriptor(t,other);return d?.group && d.category===draw.category && d.phase===draw.phase;}))continue;
    if(row.event && !/\b[BG]-[SD]-[MQ]-KO\b/i.test(row.event) && !row.drawUrl && !row.drawsUrl && !row.drawSourceUrl && draw.structure==='KO' && rows.some(other=>{const d=internationalDrawDescriptor(t,other);return d?.structure==='RR'&&d.group&&d.category===draw.category&&d.phase===draw.phase;}))continue;
    const previous = draws.get(draw.key);
    if (!previous || (!previous.explicitUrl && draw.explicitUrl)||(!previous.specificUrl&&draw.specificUrl)) draws.set(draw.key, draw);
  }
  // Public catalogue: one RR link per category, opening the complete official listing.
  if(circuit(t)==='tennis-europe'&&t.collapseUnobservedRR){
    const collapsed=new Map();
    for(const draw of draws.values()){
      const key=draw.structure==='RR'?draw.category+'|'+draw.phase+'|RR':draw.key;
      if(collapsed.has(key))continue;
      collapsed.set(key,draw.structure==='RR'?{...draw,key,group:'',url:'https://te.tournamentsoftware.com/sport/draws.aspx?id='+encodeURIComponent(t.competitionId)}:draw);
    }
    draws.clear();for(const [key,draw] of collapsed)draws.set(key,draw);
  }
  const ages = [...new Set([...draws.values()].map(draw => draw.age))].sort((a,b) => a-b);
  const html = ages.map(age => {
    const ordered=[...draws.values()].filter(draw=>draw.age===age).sort((a,b)=>a.kindOrder-b.kindOrder||a.phaseOrder-b.phaseOrder||(a.structure==='RR'?-1:1)-(b.structure==='RR'?-1:1)||String(a.group).localeCompare(String(b.group),undefined,{numeric:true})||a.url.localeCompare(b.url,undefined,{numeric:true}));
    const categories=[...new Set(ordered.map(d=>d.gender))];
    const links=categories.map(category=>'<span class="internationalDrawCategoryRow" data-international-draw-category="'+esc(ordered.filter(draw=>draw.gender===category).map(draw=>draw.category).filter((value,index,array)=>array.indexOf(value)===index).join(' '))+'">'+ordered.filter(draw=>draw.gender===category).map(draw=>{
      const color=draw.gender==='G'?'fitpDrawFemale':draw.gender==='X'?'fitpDrawMixed':'fitpDrawMale';
      const group=draw.group.replace(/^(?:group|gruppo|pool|girone)\s*/i,'');
      const label=draw.structure==='RR'?`${draw.category} RR${group?' Group '+group:''}`:draw.phase==='Qualificazioni'?`${draw.kind}Q${draw.age}`:draw.phase==='Tabellone principale'?draw.category:`${draw.category} ${draw.phase==='Consolazione'?'Cons.':draw.phase}`;
      const fullLabel=`${draw.category} ${draw.structure==='RR'?'Round Robin':draw.phase}${draw.group?' Group '+group:''}`;
      return `<a class="type tournamentDrawLink ${color}" href="${esc(draw.url)}" target="_blank" rel="noopener noreferrer" title="${esc(fullLabel)}" aria-label="Apri tabellone ${esc(fullLabel)}">${esc(label)}</a>`;
    }).join('')+'</span>').join('');
    return `<span class="fitpDrawAgeRow" data-international-draw-age="U${age}">${ages.length>1 ? `<b class="fitpDrawAgeLabel">Under ${age}</b>` : ""}${links}</span>`;
  }).join("");
  return `<span data-international-draw-links="${esc(internationalDrawCatalogueKey(t))}">${html}</span>`;
}
// INTERNATIONAL_TOURNAMENT_DRAW_LINKS_END
function observedCatalogueDraws(scope,draws){
  const norm = v=>String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().split(' ').sort().join(' ');
  const people=(scope.tournament.people||[]), ids=new Set([...people,...scope.matches].map(p=>String(p.playerId)));
  const players=typeof state==='undefined'?[]:(state.data?.players||[]).filter(p=>ids.has(String(p.id)));
  const known=[...scope.matches,...people.filter(p=>circuit(scope.tournament)!=='tennis-europe'||!europeAcceptanceOnlyDrawEntry(p)).flatMap(p=>[p,...(p.draws||[]).map(d=>typeof d==='string'?{event:d}:d)])];
  return draws.filter(draw=>{
    const d=internationalDrawDescriptor(scope.tournament,draw);if(!d)return false;
    if((draw.participants||[]).some(person=>{
      const native=String(person.id||'').toLowerCase(),name=norm(person.name);
      return players.some(p=>{
        const source=circuit(scope.tournament),refs=[...(source==='itf'?[p.worldTennisId,p.profileSync?.itf?.profileId]:[p.profileSync?.tennisEurope?.profileId]),...(circuit(p)===source?[p.sourcePlayerId]:[]),...(p.circuitProfiles||[]).filter(x=>x.circuit===source).flatMap(x=>[x.profileId,x.url?.match(/(?:player-profile\/|\/)(800\d{6}|[a-f0-9-]{36})(?:\/|$)/i)?.[1]])].filter(Boolean).map(x=>String(x).toLowerCase());
        if(refs.length&&native&&refs.includes(native))return true;
        if(refs.length&&native&&/^(?:800\d{6}|[a-f0-9-]{36})$/i.test(native))return false;
        return name&&norm(p.name)===name&&players.filter(x=>norm(x.name)===name).length===1&&new Set(draws.flatMap(x=>x.participants||[]).filter(x=>norm(x.name)===name).map(x=>x.id||name)).size===1;
      });
    }))return true;
    return known.some(row=>{
      const k=internationalDrawDescriptor(scope.tournament,row);if(!k)return false;
      if(k.category!==d.category||k.phase!==d.phase)return false;
      if(d.structure==='RR')return k.structure==='RR'&&((d.group&&k.group===d.group)||k.explicitUrl&&k.url===d.url);
      return k.category===d.category&&k.phase===d.phase&&k.structure===d.structure;
    });
  }).map(row=>({...row,catalogueDraw:false}));
}
function itfTournamentDrawLink(t){
  const candidates=[t.drawsResultsUrl,t.sourceUrl,t.source?.url,t.homepageUrl];
  for(const value of candidates){try{
    const u=new URL(value);
    if(u.protocol!=='https:'||!['www.itftennis.com','itftennis.com'].includes(u.hostname)||u.username||u.password)continue;
    if(!u.pathname.toUpperCase().split('/').includes(String(t.competitionId||'').toUpperCase()))continue;
    u.pathname=u.pathname.replace(/\/(?:draws-and-results|acceptance-list|order-of-play)\/?$/i,'/').replace(/\/?$/,'/draws-and-results/');u.search='';u.hash='';
    return `<a class="tournamentDrawLink itfAllDrawsLink" href="${esc(u.href)}" target="_blank" rel="noopener noreferrer">Tabelloni</a>`;
  }catch{}}
  return '';
}
function tournamentDrawLinks(t, matches) {
  if (t?.manualEvent) return "";
  if (circuit(t) === "itf") return itfTournamentDrawLink(t);
  if (circuit(t) === "fitp") return fitpInlineDrawSlot(t);
  if (["tennis-europe", "itf"].includes(circuit(t))) {
    const scope=tournamentObservedDrawScope(t,matches);
    const saved=internationalDrawCatalogueCache.get(internationalDrawCatalogueKey(t));
    if(scope.hasObserved){
      const acquired = saved && Date.now()-saved.savedAt<300000 ? observedCatalogueDraws(scope,saved.draws) : [];
      return internationalTournamentDrawHtml(scope.tournament,[...scope.matches,...acquired]);
    }
    // The official public draw index is known from the tournament ID: never
    // hide the entire draw section while the individual draw inventory loads.
    const id=String(t.competitionId||'').trim();
    const indexLink=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
      ? `<a class="tournamentDrawLink europeAllDrawsLink" href="https://te.tournamentsoftware.com/sport/draws.aspx?id=${esc(encodeURIComponent(id))}" target="_blank" rel="noopener noreferrer">Tabelloni</a>` : '';
    if(saved&&Date.now()-saved.savedAt<300000){
      const html=internationalTournamentDrawHtml({...t,people:[],draws:[],event:"",draw:"",categoryCode:"",collapseUnobservedRR:true},saved.draws.map(row=>({...row,catalogueDraw:true})));
      if(/<a\s/i.test(html))return html;
    }
    return `<span data-international-draw-links="${esc(internationalDrawCatalogueKey(t))}">${indexLink}</span>`;
  }
  return "";
}
async function loadInternationalTournamentDrawLinks(t) {
  if(circuit(t)!=="tennis-europe")return;
  const key=internationalDrawCatalogueKey(t);
  const slot=()=>[...document.querySelectorAll('[data-international-draw-links]')].find(node=>node.dataset.internationalDrawLinks===key);
  const refresh=()=>{const target=slot(),host=target?.closest?.('.tournamentDraws');if(target)target.outerHTML=tournamentDrawLinks(t,[]);if(host)host.hidden=!host.querySelector('a.tournamentDrawLink');};
  const withParticipants=tournamentObservedDrawScope(t).hasObserved;
  const saved=internationalDrawCatalogueCache.get(key);
  if(saved&&Date.now()-saved.savedAt<300000&&(!withParticipants||saved.participantsLoaded)){refresh();return;}
  const requestKey=key+'|'+withParticipants;
  let pending=internationalDrawCatalogueRequests.get(requestKey);
  if(!pending){
    pending=(async()=>{
      const params=new URLSearchParams({circuit:circuit(t),competitionId:t.competitionId,...(withParticipants?{withParticipants:'1'}:{})});
      const response=await fetch(PRIVATE_API+'/tournament-draw-links?'+params,privateApiOptions({cache:'no-store',signal:AbortSignal.timeout(20000)}));
      if(!response.ok)throw Error('draw_catalogue_unavailable');
      const data=await response.json();
      if(data.circuit!==circuit(t)||String(data.competitionId||'').toUpperCase()!==String(t.competitionId).toUpperCase()||!Array.isArray(data.draws)||typeof data.complete!=='boolean')throw Error('draw_catalogue_invalid');
      if(withParticipants||!internationalDrawCatalogueCache.get(key)?.participantsLoaded)internationalDrawCatalogueCache.set(key,{draws:data.draws,complete:data.complete,participantsLoaded:withParticipants,savedAt:Date.now()});
      if(internationalDrawCatalogueCache.size>40)internationalDrawCatalogueCache.delete(internationalDrawCatalogueCache.keys().next().value);
    })();internationalDrawCatalogueRequests.set(requestKey,pending);
  }
  try{await pending;refresh();}
  catch{
    if(tournamentObservedDrawScope(t).hasObserved){refresh();return;}
    // Keep the native public link usable after timeout/offline; do not blank it.
    refresh();
  }finally{if(internationalDrawCatalogueRequests.get(requestKey)===pending)internationalDrawCatalogueRequests.delete(requestKey);}
}
function tournamentAcceptanceUrl(t) {
  if (t?.manualEvent) return '';
  if (circuit(t) === 'itf') { if(t.itfAcceptanceAvailable!==true)return '';const id=String(t.competitionId||'').trim().toUpperCase();return /^J-[A-Z0-9]+-[A-Z]{3}-\d{4}-\d{3}$/.test(id)?'/app/api/tournament-acceptance-list?competitionId='+encodeURIComponent(id):''; }
  if (circuit(t) !== 'tennis-europe') return '';
  const id=String(t.competitionId||'').trim();
  for(const value of [t.acceptanceListUrl,t.sourceUrl]){
    if(!value)continue;
    try{
      const u=new URL(String(value),'https://te.tournamentsoftware.com');
      if(u.protocol!=='https:'||u.hostname!=='te.tournamentsoftware.com'||u.username||u.password)continue;
      if(/^\/sport\/acceptancelist(?:\.aspx)?\/?$/i.test(u.pathname)){
        if(id&&String(u.searchParams.get('id')||'').toUpperCase()!==id.toUpperCase())continue;
        u.pathname='/sport/acceptancelist.aspx';return u.href;
      }
      if(id&&u.pathname.toUpperCase().startsWith('/TOURNAMENT/'+id.toUpperCase()+'/')&&/\/acceptance-?list\/?$/i.test(u.pathname))return u.href;
    }catch{}
  }
  return id?'https://te.tournamentsoftware.com/sport/acceptancelist.aspx?id='+encodeURIComponent(id):'';
}
function itfAcceptanceListUrl(t, entry) {
  if (circuit(t) !== "itf") return "";
  const status =
    `${entry?.calendarState || ""} ${entry?.entryStatus || ""}`.toLowerCase();
  if (
    status.includes("draw_confirmed") ||
    status.includes("official_draw") ||
    entry?.acceptanceListPublished === false
  )
    return "";
  const start = String(
    entry?.qualificationStartDate ||
      t?.qualificationStartDate ||
      entry?.startDate ||
      t?.startDate ||
      "",
  ).slice(0, 10);
  if (
    /^\d{4}-\d{2}-\d{2}$/.test(start) &&
    iso(new Date()) >= iso(add(new Date(start + "T12:00:00"), -1))
  )
    return "";
  const explicit = String(
      entry?.acceptanceListUrl || t?.acceptanceListUrl || "",
    ).trim(),
    source = String(entry?.sourceUrl || t?.sourceUrl || "").trim(),
    base =
      explicit || (source ? source.replace(/\/?$/, "/acceptance-list/") : "");
  if (!base) return "";
  const matchingEntry = (state.data?.tournamentEntries || []).find(
      (item) =>
        String(item.competitionId || "") === String(t?.competitionId || "") &&
        String(item.playerId || "") ===
          String(entry?.playerId || t?.playerId || ""),
    ),
    gender = readableText(entry?.gender || matchingEntry?.gender || "");
  if (!/^girls?$/i.test(gender)) return base;
  try {
    const url = new URL(base);
    url.searchParams.set("entryType", "Girls");
    return url.toString();
  } catch {
    return base;
  }
}
function tournamentMapsUrl(place) {
  const query = readableText(place);
  return query
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
    : "";
}

function tournamentSurfaceLabel(t, includeNameDuplicates = false, focus=null) {
  const uid=String(t.sourceCompetitionId||t.competitionId||t.sourceTournamentId||'').toUpperCase();
  const fitp=t.circuit==='fitp'||t.source==='fitp_oop';
  let venue=t.fitpEnvironment;
  if(fitp&&uid&&!venue){
    venue=t.matches?.find(m=>m.fitpEnvironment)?.fitpEnvironment;
    if(!venue&&typeof state!=='undefined'&&state.data){
      const d=state.data;
      let cache=tournamentSurfaceLabel.fitp;
      if(!cache||cache.matches!==d.matches||cache.agenda!==d.agenda){
        const byId=new Map();
        for(const rows of [d.matches,d.agenda])for(const m of rows||[])
          if(m.fitpEnvironment&&m.competitionId)byId.set(String(m.competitionId).toUpperCase(),m.fitpEnvironment);
        cache=tournamentSurfaceLabel.fitp={matches:d.matches,agenda:d.agenda,byId};
      }
      venue=cache.byId.get(uid);
    }
  }
  let selected='';
  const rules=focus?.fitpConditions||t.fitpConditions;
  if(rules){
    const labels=new Set();
    const chosen=focus||t;
    const registrations=chosen.subscriptionRegistrations||[];
    const items=focus?[focus]:registrations.length?registrations:[chosen];
    for(const entry of items){
      const code=[entry.categoryCode,entry.event,entry.draw,entry.category,entry.tournamentDescription,entry.label].map(fitpObservedCategoryKey).filter(Boolean).sort((a,b)=>b.length-a.length)[0];
      const age=String(entry.ageCategory||entry.category||entry.event||'').trim().match(/^(?:U|UNDER\s*)(\d{1,2})$/i)?.[1];
      const choices=age?new Set(Object.entries(rules.byEvent||{}).filter(([k])=>k.slice(2)===age).map(([,v])=>v)):new Set();
      if(rules.byEvent?.[code])labels.add(rules.byEvent[code]);
      else if(choices.size===1)labels.add([...choices][0]);
      else if(rules.surface)labels.add(rules.surface);
    }
    selected=labels.size===1?[...labels][0]:rules.surface;
  }
  const surface = readableText(selected || t.surface || t.courtSurface || t.playingSurface || ""),
    environment = readableText(venue || t.environment || t.indoorOutdoor || t.courtEnvironment || (t.indoor === true ? "Indoor" : t.outdoor === true ? "Outdoor" : "")),
    name = readableText(t.name || t.tournamentName || ""),
    parts = [surface, environment]
      .filter((value, index, list) => value && list.findIndex(x => x.toLowerCase() === value.toLowerCase()) === index)
      .filter(
        (value) =>
          includeNameDuplicates ||
          (environment &&
            value.toLowerCase() === environment.toLowerCase()) ||
          !name.toLowerCase().includes(value.toLowerCase()),
      );
  return fitp?parts.reverse().join(" · ").toUpperCase():parts.join(" · ");
}

function fitpTournamentSubscriptionHtml(entry = {}) {
  if (circuit(entry) !== "fitp") return "";
  const registrations = Array.isArray(entry.subscriptionRegistrations) ? entry.subscriptionRegistrations : [];
  const pairs = [...new Map(registrations.filter(row => row && String(row.category || "").trim()).map(row => {
    const category = String(row.category).trim(), date = /^20\d{2}-\d{2}-\d{2}$/.test(String(row.subscriptionDate || "")) ? row.subscriptionDate : "";
    return [JSON.stringify([category,date]), {category,date}];
  })).values()];
  if (pairs.length) return `<span class="fitpSubscriptionDate">${pairs.map(({category,date}) => `${esc(category)} · ${date ? `<time datetime="${esc(date)}">${esc(displayDate(date))}</time>` : "Data iscrizione non disponibile"}`).join("; ")}</span>`;
  const dates = [...new Set([
    ...(Array.isArray(entry.subscriptionDates) ? entry.subscriptionDates : []),
    entry.subscriptionDate,
  ].filter(value => /^20\d{2}-\d{2}-\d{2}$/.test(String(value || ""))))].sort();
  if (!dates.length) return '<span class="fitpSubscriptionDate">Data iscrizione non disponibile</span>';
  return `<span class="fitpSubscriptionDate">${dates.map(date => `<time datetime="${esc(date)}">${esc(displayDate(date))}</time>`).join(" · ")}</span>`;
}

function futureTournamentEuropeRanking(player, data, categories = []) {
  if (!data) return '';
  const current = {...player, tennisEuropeLatestRankingDates:data.latestRankingDates || {}};
  const allowed = new Set(categories);
  const rows = (data.rankings || []).filter(row => allowed.has(String(row.category || '').toUpperCase().match(/(?:U|B|G)(14|16)$/)?.[1]));
  const labels = currentPlayerRankingLabels(current, rows).filter(label => label.includes(' TE'));
  return labels.length ? labels.join(' · ') : 'NR';
}
async function loadFutureTournamentEuropeRankings(key, players) {
  // Reuse the existing in-flight player ranking requests; no timers or polling.
  for (const player of players) {
    const data = await loadCurrentPlayerRanking(player);
    if (location.hash !== '#tournament/' + encodeURIComponent(key)) return;
    if (!data) continue; // A failed request is not evidence of no ranking.
    for (const target of $('profileContent').querySelectorAll('[data-future-europe-ranking]'))
      if (target.dataset.futureEuropeRanking === player.id)
        target.textContent = ' · ' + futureTournamentEuropeRanking(player, data, String(target.dataset.futureEuropeCategories || '').split(','));
  }
}
function futureTournamentEuropeCategories(entry, rows = [], tournament = {}) {
  const read = item => [...new Set(['acceptanceEvent','eventSourceId','category','ageCategory','ageGroup','categoryCode','event','draw','eventType'].flatMap(field => {
    const text = String(item?.[field] || '').toUpperCase();
    return [...text.matchAll(/(?:\b(?:U|UNDER)\s*[- ]?|\b[BG](?:S|D)?\s*[- ]?)(10|12|14|16)\b|\b(10|12|14|16)\s*(?:&\s*UNDER|AND\s*UNDER|ANS)\b|^(10|12|14|16)$/g)].map(match => match[1] || match[2] || match[3]);
  }))];
  const registered = read(entry);
  if (registered.length) return registered;
  const played = [...new Set(rows.flatMap(read))];
  return played.length ? played : read(tournament);
}
const catalogueTournamentPages = new Map();
const catalogueTournamentRequests = new Map();
const catalogueTournamentSummaries = new Map();
function rememberTournamentSearchResults(rows) {
 for (const t of rows || []) {
  if (!t.competitionId || !t.circuit) continue;
  const key=t.circuit+'|'+String(t.competitionId).toUpperCase();
  catalogueTournamentSummaries.set(key,{...t,people:[],playerIds:[],catalogueOnly:true});
  if(catalogueTournamentSummaries.size>200)catalogueTournamentSummaries.delete(catalogueTournamentSummaries.keys().next().value);
 }
}
async function tournamentSearchRequest(query='',cursor='',signal,detail) {
 const params=new URLSearchParams(detail||{q:query,cursor});
 const response=await fetch(PRIVATE_API+'/tournament-search?'+params,privateApiOptions({cache:'no-store',signal:signal||AbortSignal.timeout(30000)}));
 if(!response.ok)throw Error('tournament_search_unavailable');const data=await response.json();rememberTournamentSearchResults(data.results);return data;
}
function tournamentSearchRow(t){
 return `<button type="button" class="playerSearchSuggestion tournamentSearchResult" data-catalogue-circuit="${esc(t.circuit)}" data-catalogue-id="${esc(t.competitionId)}"><strong>${esc(t.name)}</strong><small>${esc([t.circuit==='tennis-europe'?'Tennis Europe':String(t.circuit).toUpperCase(),t.venueName,t.location,eventDateLabel(t)].filter(Boolean).join(' · '))}</small></button>`;
}
function bindTournamentSearchRows(root){
 root.querySelectorAll('[data-catalogue-id]').forEach(button=>button.onclick=()=>{hideTournamentSearch();const input=$('tournamentSearchInput');if(input)input.value='';location.hash='#catalog-tournament/'+encodeURIComponent(button.dataset.catalogueCircuit)+'/'+encodeURIComponent(button.dataset.catalogueId);});
}
function hideTournamentSearch(){const box=$('tournamentSearchSuggestions');if(box)box.hidden=true;$('tournamentSearchInput')?.setAttribute('aria-expanded','false');}
async function renderCatalogueTournament(circuitName,id){
 const hash=location.hash,requestKey=circuitName+'|'+id.toUpperCase();
 $('removeProfilePlayer').hidden=true;$('profileView').classList.add('active');
 const same=t=>circuit(t)===circuitName&&String(t.competitionId||'').toUpperCase()===id.toUpperCase();
 const local=groups(false).find(same);
 if(local){renderTournament(tournamentKey(local));return;}
 const cached=[...catalogueTournamentPages.values()].find(same);
 if(cached && cached!==catalogueTournamentSummaries.get(requestKey)){renderTournament(tournamentKey(cached));return;}
 const summary=catalogueTournamentSummaries.get(requestKey);
 if(summary){const key=tournamentKey(summary);catalogueTournamentPages.set(key,summary);renderTournament(key);}
 // Projection refreshes revisit this route: keep the current page and share its request.
 if(catalogueTournamentRequests.has(requestKey))return catalogueTournamentRequests.get(requestKey);
 if(!summary)$('profileContent').innerHTML='<div class="empty" role="status">Caricamento torneo…</div>';
 const pending=(async()=>{
 try{
  const data=await tournamentSearchRequest('','',undefined,{circuit:circuitName,competitionId:id});if(location.hash!==hash)return;
  // The live snapshot may have arrived while metadata was loading.
  const current=groups(false).find(same);
  if(current){renderTournament(tournamentKey(current));return;}
  if(!data.tournament){if(!summary)$('profileContent').innerHTML='<div class="empty">Torneo non trovato nel catalogo.</div>';return;}
  const t={...data.tournament,people:[],playerIds:[],catalogueOnly:true},key=tournamentKey(t);catalogueTournamentPages.set(key,t);
  if(catalogueTournamentPages.size>40)catalogueTournamentPages.delete(catalogueTournamentPages.keys().next().value);
  renderTournament(key);
 }catch{if(location.hash===hash&&!summary){$('profileContent').innerHTML='<div class="empty">Torneo temporaneamente non disponibile. <button type="button" id="retryCatalogueTournament">Riprova</button></div>';$('retryCatalogueTournament').onclick=()=>renderCatalogueTournament(circuitName,id);}}
 })();
 catalogueTournamentRequests.set(requestKey,pending);
 try{await pending;}finally{if(catalogueTournamentRequests.get(requestKey)===pending)catalogueTournamentRequests.delete(requestKey);}
}
async function renderTournamentSearchPage(query){
 hideTournamentSearch();$('removeProfilePlayer').hidden=true;$('profileView').classList.add('active');
 $('profileContent').innerHTML=`<section class="card"><div class="cardHead"><div><h2>Risultati tornei</h2><p>Ricerca: ${esc(query)}</p></div></div><div id="tournamentSearchPageRows"></div><button type="button" class="btn" id="tournamentSearchMore">Caricamento…</button><p id="tournamentSearchPageError" role="status"></p></section>`;
 const hash=location.hash;let cursor='',busy=false,results=[];
 async function next(){if(busy||location.hash!==hash)return;busy=true;const button=$('tournamentSearchMore');button.disabled=true;$('tournamentSearchPageError').textContent='';
 try{const data=await tournamentSearchRequest(query,cursor);if(location.hash!==hash)return;results.push(...data.results);cursor=data.nextCursor||'';$('tournamentSearchPageRows').innerHTML=results.length?results.map(tournamentSearchRow).join(''):'<div class="empty">Nessun torneo trovato.</div>';bindTournamentSearchRows($('tournamentSearchPageRows'));button.hidden=!cursor;button.textContent='Mostra altri';}
 catch{if(location.hash===hash){$('tournamentSearchPageError').textContent='Ricerca temporaneamente non disponibile.';button.hidden=false;button.textContent='Riprova';}}
 finally{busy=false;if(location.hash===hash)button.disabled=false;}}
 $('tournamentSearchMore').onclick=next;await next();
}
function wireTournamentSearch(){
 const form=$('tournamentSearchForm'),input=$('tournamentSearchInput'),box=$('tournamentSearchSuggestions');if(!form||!input||!box)return;
 let timer,controller,sequence=0;
 const reset=()=>{clearTimeout(timer);++sequence;controller?.abort();input.value='';box.innerHTML='';hideTournamentSearch();};
 reset();window.addEventListener('pageshow',reset);
 input.oninput=()=>{clearTimeout(timer);controller?.abort();const seq=++sequence,q=input.value.trim();if(q.length<2){hideTournamentSearch();return;}
 timer=setTimeout(async()=>{controller=new AbortController();box.hidden=false;input.setAttribute('aria-expanded','true');box.innerHTML='<div class="empty" role="status">Ricerca in corso…</div>';
 try{const data=await tournamentSearchRequest(q,'',controller.signal);if(sequence!==seq)return;box.innerHTML=data.results.length?data.results.slice(0,10).map(tournamentSearchRow).join(''):'<div class="empty">Nessun torneo trovato.</div>';bindTournamentSearchRows(box);}
 catch(e){if(sequence===seq&&e.name!=='AbortError'){box.innerHTML='<button type="button" class="playerSearchSuggestion" data-tournament-search-retry>Ricerca non disponibile. Riprova.</button>';box.querySelector('button').onclick=input.oninput;}}
 },300);};
 form.onsubmit=event=>{event.preventDefault();const q=input.value.trim();if(q.length<2)return;clearTimeout(timer);++sequence;controller?.abort();hideTournamentSearch();input.value='';location.hash='#tournament-search/'+encodeURIComponent(q);};
 input.onkeydown=event=>{if(event.key==='Escape'){clearTimeout(timer);++sequence;controller?.abort();hideTournamentSearch();}if(event.key==='ArrowDown'&&!box.hidden){event.preventDefault();box.querySelector('button')?.focus();}};
 box.onkeydown=event=>{const buttons=[...box.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);if(event.key==='Escape'){hideTournamentSearch();input.focus();}else if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();buttons[(i+(event.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length]?.focus();}};
 document.addEventListener('click',event=>{if(!form.contains(event.target))reset();});
}

function renderTournament(key) {
  $("removeProfilePlayer").hidden = true;
  const t = groups(false).find((x) => tournamentKey(x) === key) || (typeof catalogueTournamentPages !== 'undefined' ? catalogueTournamentPages.get(key) : null);
  if (!t) {
    location.hash = "";
    return;
  }
  if (tournamentPageKey !== key) {
    tournamentPageKey = key;
    openTournamentPlayerKeys.clear();
    saveUiState();
  }
  const startFitp=String(t.qualificationStartDate||t.startDate||t.officialStartDate||'').slice(0,10);
  const startedFitp=circuit(t)==='fitp'&&!t.manualEvent&&!!startFitp&&startFitp<=iso(new Date());
  const playedFitp=m=>!m.bye&&!m.cancelled&&!m.opponentPending&&(
    m.outcomeConfirmed===true||m.walkover||m.retired||/^(completed|finished|played|retired|walkover|w\/?o)$/i.test(m.status||'')||
    /\d\s*[-:]\s*\d|w\s*\/?\s*o\b|n\.\s*d\./i.test(m.score||m.result||'')&&!/live|progress|suspended/i.test(m.status||''));
  const source = circuit(t),
    matches = (state.data.matches || [])
      .filter(
        (m) =>
          (!startedFitp||playedFitp(m))&&
          circuit(m) === source &&
          (t.competitionId && m.competitionId
            ? String(m.competitionId) === String(t.competitionId)
            : readableText(m.tournamentName) === readableText(t.name)),
      )
      .sort(
        (a, b) =>
          String(a.playerName || "").localeCompare(
            String(b.playerName || ""),
          ) ||
          String(a.date || "").localeCompare(String(b.date || "")) ||
          String(a.time || "99:99").localeCompare(String(b.time || "99:99")),
      ),
    byPlayer = new Map();
  for (const person of t.people || [])
    byPlayer.set(person.playerId, {
      playerId: person.playerId,
      playerName: person.playerName,
      entry: person,
      matches: [],
    });
  for (const m of matches) {
    const group = byPlayer.get(m.playerId) || {
      playerId: m.playerId,
      playerName: m.playerName,
      matches: [],
    };
    group.matches.push(m);
    byPlayer.set(m.playerId, group);
  }
  const futureEurope = !t.manualEvent && source === 'tennis-europe' && String(t.startDate || '') > iso(new Date());
  const multiPlayer = (t.playerIds || []).length > 1 || byPlayer.size > 1;
  const sections = [...byPlayer.values()]
    .map((group) => {
      const rows = group.matches.map(m=>m.fitpConditions?{...m,fitpConditions:null}:m);
      const playerKey = key + "|" + group.playerId,
        open = !multiPlayer || openTournamentPlayerKeys.has(playerKey),
        liveLabel =
          ["itf", "tennis-europe"].includes(source) &&
          group.entry?.calendarListLabel &&
          !String(group.entry?.calendarState || "")
            .toLowerCase()
            .includes("draw_confirmed") &&
          !String(group.entry?.entryStatus || "")
            .toLowerCase()
            .includes("official_draw")
            ? group.entry.calendarListLabel
            : "",
        itfAcceptanceUrl = liveLabel
          ? itfAcceptanceListUrl(t, group.entry)
          : "";
      const playerRecord = (state.data.players || []).find(
          (player) => player.id === group.playerId,
        ),
        playerNationality =
          group.entry?.nationality ||
          rows.find((row) => row.sourceNationality)?.sourceNationality ||
          rows.find((row) => row.playerNationality)?.playerNationality ||
          monitoredNationality(group.playerId),
        tournamentTeRanking = [...rows]
          .sort((a, b) =>
            String(a.date || "").localeCompare(String(b.date || "")),
          )
          .find((row) => row.playerTeRanking)?.playerTeRanking,
        playerRanking =
          source === "tennis-europe"
            ? tournamentTeRanking
            : source === "fitp"
              ? playerRecord?.ranking
              : source === "itf" ? rows.find(row=>row.playerItfRanking)?.playerItfRanking||playerRecord?.itfJuniorRanking : "";
      const europeCategories = futureTournamentEuropeCategories(group.entry, rows, t);
      const matchRows = matchHistorySectionsHtml(rows);
      const playerHeading = `<button class="inlinePlayerLink" data-open-player="${esc(group.playerId)}">${esc(readablePerson(group.playerName))}${nationalityHtml(playerNationality)}${futureEurope ? `<span class="teRanking" data-future-europe-ranking="${esc(group.playerId)}" data-future-europe-categories="${esc(europeCategories.join(","))}">${playerRankingCache.has(String(group.playerId)) ? esc(" · " + futureTournamentEuropeRanking(playerRecord, playerRankingCache.get(String(group.playerId)), europeCategories)) : ""}</span>` : ""}${!futureEurope && playerRanking ? (["tennis-europe", "itf"].includes(source) ? teRankHtml(playerRanking) : ` <span class="playerRanking">· classifica ${esc(readableText(playerRanking))}</span>`) : ""}</button>`;
      return `<section class="tournamentPlayer" data-tournament-player="${esc(playerKey)}"><div class="playerSectionHead${multiPlayer ? " expandableTournamentPlayer" : ""}">${playerHeading}<span>${liveLabel ? `<b class="acceptanceLiveLabel">${itfAcceptanceUrl ? `<a class="acceptanceListTextLink" href="${esc(itfAcceptanceUrl)}" target="_blank" rel="noopener">Acceptance list</a>` : "Acceptance list"}: ${esc(liveLabel)}</b>` : rows.length ? `${rows.length} ${rows.length === 1 ? "partita" : "partite"}` : t.manualEvent ? "" : startedFitp ? "0 partite" : "Iscritto"}${!startedFitp && !t.manualEvent && source === "fitp" ? ` · ${fitpTournamentSubscriptionHtml({...group.entry, circuit:source})}` : ""}</span>${multiPlayer && rows.length ? '<button class="tournamentToggle tournamentPlayerToggle" type="button" aria-expanded="' + String(open) + '" aria-label="' + (open ? "Nascondi partite" : "Mostra partite") + '">⌄</button>' : ""}</div><div class="tournamentPlayerMatches"${open ? "" : " hidden"}>${matchRows}</div></section>`;
    })
    .join("");
  const officialUrl = tournamentOfficialUrl(t),
    acceptanceUrl = tournamentAcceptanceUrl(t),
    place = tournamentPlace(t, matches),
    mapsUrl = t.manualEvent && Number.isFinite(t.locationLat) && Number.isFinite(t.locationLon) ? `https://www.google.com/maps/search/?api=1&query=${t.locationLat},${t.locationLon}` : tournamentMapsUrl(place),
    title = officialUrl
      ? `<a class="tournamentOfficialTitle" href="${esc(officialUrl)}" target="_blank" rel="noopener">${esc(t.name)}</a>`
      : esc(t.name),
    acceptanceLink = acceptanceUrl
      ? `<a class="btn tournamentAcceptanceLink" href="${esc(acceptanceUrl)}" target="_blank" rel="noopener" aria-label="Apri Acceptance List"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h12M8 12h12M8 18h12M3 6h.01M3 12h.01M3 18h.01"/></svg><span>Acceptance List</span></a>`
      : "",
    drawLinks = tournamentDrawLinks(t, matches),
    surfaceLabel = tournamentSurfaceLabel(t.fitpConditions?{...t,event:"",draw:"",category:"",categoryCode:"",subscriptionRegistrations:[],surface:t.fitpConditions.surface}:t),
    category = source === "tennis-europe" ? readableText(t.tournamentCategory || "") : "";
  updateMatchContent($("profileContent"),
    `<div class="card tournamentHero" data-event-color="${esc(t.eventColor || '')}"><div><h2>${title}</h2>${category ? `<p>${esc(category)}</p>` : ""}${surfaceLabel ? `<p class="tournamentSurface">${esc(surfaceLabel)}</p>` : ""}<p>📍 ${mapsUrl ? `<a class="tournamentMapsLink" href="${esc(mapsUrl)}" target="_blank" rel="noopener">${esc(place)}</a>` : esc(place)}</p><p>📅 ${esc(eventDateLabel(t))}</p></div><div class="tournamentHeroActions">${acceptanceLink}${t.manualEvent && ["purple","gray"].includes(t.eventColor) ? "" : `<div class="tournamentDraws"${/<a\s/i.test(drawLinks) ? "" : " hidden"}>${source === "itf" ? "" : "<b>Tabelloni:</b>"}<span>${drawLinks}</span></div>`}</div></div><div class="card tournamentMatches">${sections || '<div class="empty">Nessun match ancora pubblicato per i nostri giocatori.</div>'}</div>`);
  if(t.catalogueOnly){$('profileContent').querySelector('.tournamentMatches')?.remove();}
  const remove=$('removeProfilePlayer'),edit=$('editCalendarEventParticipants');
  if(edit)edit.hidden=!t.manualEvent;
  if(t.manualEvent){remove.hidden=false;remove.disabled=false;remove.textContent='Rimuovi evento';remove.title='Rimuovi evento';remove.setAttribute('aria-label','Rimuovi evento');remove.onclick=()=>requestCalendarEventRemoval(t);if(edit)edit.onclick=()=>openCalendarParticipants(t);}
  if (futureEurope) loadFutureTournamentEuropeRankings(key, [...byPlayer.keys()].map(id => (state.data.players || []).find(player => player.id === id)).filter(Boolean));
  if (!t.manualEvent && source === "fitp") loadInlineFitpDrawLinks(t);
  if (!t.manualEvent && source === "tennis-europe") loadInternationalTournamentDrawLinks(t);
  bindParticipantNavigation($("profileContent"));
  if (multiPlayer)
    $("profileContent")
      .querySelectorAll("[data-tournament-player]:has(.tournamentPlayerToggle)")
      .forEach((section) => {
        const head = section.querySelector(".playerSectionHead"),
          body = section.querySelector(".tournamentPlayerMatches"),
          toggle = section.querySelector(".tournamentPlayerToggle"),
          playerKey = section.dataset.tournamentPlayer,
          setOpen = (open) => {
            body.hidden = !open;
            if (open) openTournamentPlayerKeys.add(playerKey);
            else openTournamentPlayerKeys.delete(playerKey);
            toggle.setAttribute("aria-expanded", String(open));
            toggle.setAttribute(
              "aria-label",
              open ? "Nascondi partite" : "Mostra partite",
            );
            saveUiState();
          };
        toggle.onclick = (e) => {
          e.stopPropagation();
          setOpen(body.hidden);
        };
        head.tabIndex = 0;
        head.setAttribute("role", "button");
        head.setAttribute(
          "aria-label",
          "Mostra o nascondi le partite del giocatore",
        );
        head.onclick = (e) => {
          if (e.target.closest("button,a")) return;
          setOpen(body.hidden);
        };
        head.onkeydown = (e) => {
          if (
            (e.key === "Enter" || e.key === " ") &&
            !e.target.closest("button,a")
          ) {
            e.preventDefault();
            setOpen(body.hidden);
          }
        };
      });
  $("homeView").classList.remove("active");
  $("profileView").classList.add("active");
}
const renderProfileWithoutStats = renderProfile;
let profileCircuitFilter = ["all", "fitp", "tennis-europe", "itf"].includes(restoredUi.profileCircuitFilter) ? restoredUi.profileCircuitFilter : "all",
  profileMatchTypeFilter = ["all", "singles", "doubles"].includes(restoredUi.profileMatchTypeFilter) ? restoredUi.profileMatchTypeFilter : "all",
  profileOutcomeFilter = ["all", "win", "loss"].includes(restoredUi.profileOutcomeFilter) ? restoredUi.profileOutcomeFilter : "all",
  profileFilterPlayerId = String(restoredUi.profilePlayerId || "");
let openProfileTournamentKeys = new Set(
  Array.isArray(restoredUi.openProfileTournamentKeys)
    ? restoredUi.openProfileTournamentKeys
    : [],
);
renderProfile = function (id) {
  const edit=$("editCalendarEventParticipants");if(edit)edit.hidden=true;
  const remove = $("removeProfilePlayer");
  remove.hidden = false;
  remove.disabled = false;
  remove.onclick = () => requestPlayerRemoval(id);
  remove.textContent = "Rimuovi giocatore";
  remove.title = "Rimuovi giocatore";
  remove.setAttribute("aria-label", "Rimuovi giocatore");
  if (profileFilterPlayerId !== id) {
    profileCircuitFilter = "all";
    profileMatchTypeFilter = "all";
    profileOutcomeFilter = "all";
    openProfileTournamentKeys.clear();
    profileFilterPlayerId = id;
  }
  renderProfileWithoutStats(id);
  const matches = (state.data.matches || []).filter((m) => m.playerId === id && !m.manualEvent),
    hero = $("profileContent").querySelector(".profileHero"),
    list = $("profileContent").querySelector(".profileTournamentList"),
    head = list?.querySelector(".cardHead");
  if (!document.querySelector("#profileStatsStyle"))
    document.head.insertAdjacentHTML(
      "beforeend",
      '<style id="profileStatsStyle">.profileStats{margin-left:auto;display:grid;grid-template-columns:repeat(3,minmax(66px,1fr));gap:8px}.profileStats button{min-width:66px;padding:8px 10px;border:1px solid var(--line);border-radius:9px;background:#fafafa;text-align:center;cursor:pointer}.profileStats button.active{border-color:var(--blue);box-shadow:0 0 0 2px var(--blueSoft)}.profileStats strong,.profileStats span{display:block}.profileStats strong{font-size:20px;line-height:1.1}.profileStats span{margin-top:2px;color:var(--muted);font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.04em}.profileStats .won strong{color:var(--green)}.profileStats .lost strong{color:var(--red)}.profileMatchFilter{margin-left:auto;display:flex;align-items:center;gap:7px;flex-wrap:wrap}.profileMatchFilter label{font-size:11px;color:var(--muted)}.profileMatchFilter select{border:1px solid var(--line);border-radius:8px;background:#fff;padding:6px 28px 6px 9px;font:inherit}.profileTournamentHead{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 12px;align-items:center}.profileTournamentHead>p{grid-column:1}.tournamentStats{grid-column:2;grid-row:1/span 2;display:flex;align-items:center;gap:8px}.tournamentStats span{font-size:10px;color:var(--muted);white-space:nowrap}.tournamentStats b{font-size:12px;color:var(--ink)}.tournamentToggle{width:30px;height:30px;border:1px solid var(--line);border-radius:8px;background:#fff;cursor:pointer;font-size:16px}.tournamentToggle[aria-expanded="true"]{transform:rotate(180deg)}@media(max-width:650px){.profileHero{align-items:flex-start;flex-wrap:wrap}.profileStats{width:100%;margin-left:0}.profileStats button{min-width:0}.profileTournamentList>.cardHead{align-items:flex-start;flex-wrap:wrap}.profileMatchFilter{width:100%;margin-left:0}.profileMatchFilter select{flex:1;min-width:120px}.profileTournamentHead{grid-template-columns:1fr}.profileTournamentHead>p,.tournamentStats{grid-column:1;grid-row:auto}.tournamentStats{justify-content:space-between}}</style>',
    );
  if (hero)
    hero.insertAdjacentHTML(
      "beforeend",
      '<div class="profileStats" aria-label="Filtra le partite per esito"><button data-outcome="all"><strong data-stat="all">0</strong><span>Tutte</span></button><button class="won" data-outcome="win"><strong data-stat="won">0</strong><span>Vinte</span></button><button class="lost" data-outcome="loss"><strong data-stat="lost">0</strong><span>Perse</span></button></div>',
    );
  if (head)
    head.insertAdjacentHTML(
      "beforeend",
      '<div class="profileMatchFilter"><label for="profileCircuitFilter">Circuito</label><select id="profileCircuitFilter"><option value="all">Tutti</option><option value="fitp">FITP</option><option value="tennis-europe">Tennis Europe</option><option value="itf">ITF</option></select><label for="profileMatchTypeFilter">Partita</label><select id="profileMatchTypeFilter"><option value="all">Singolo e doppio</option><option value="singles">Singolo</option><option value="doubles">Doppio</option></select></div>',
    );
  for (const section of list?.querySelectorAll(".profileTournament") || []) {
    const items = [...section.querySelectorAll(".unifiedMatchRow")],
      wins = items.filter((x) => x.querySelector(".result.win")).length,
      losses = items.filter((x) => x.querySelector(".result.loss")).length,
      body = section.querySelector(".profileTournamentMatches"),
      sectionHead = section.querySelector(".profileTournamentHead"),
      sectionKey = section.dataset.profileTournament || "";
    if(section.dataset.federalCamp==='true'){if(body)body.hidden=true;continue;}
    if (body) body.hidden = !openProfileTournamentKeys.has(sectionKey);
    if (sectionHead)
      sectionHead.insertAdjacentHTML(
        "beforeend",
        `<div class="tournamentStats" aria-label="Statistiche del torneo"><span><b>${wins + losses}</b> giocate</span><span><b>${wins}</b> vinte</span><span><b>${losses}</b> perse</span><button class="tournamentToggle" type="button" aria-expanded="false" aria-label="Mostra partite">⌄</button></div>`,
      );
    const toggle = section.querySelector(".tournamentToggle"),
      setOpen = (open) => {
        if (!body || !toggle) return;
        body.hidden = !open;
        if (sectionKey) {
          if (open) openProfileTournamentKeys.add(sectionKey);
          else openProfileTournamentKeys.delete(sectionKey);
        }
        toggle.setAttribute("aria-expanded", String(open));
        toggle.setAttribute(
          "aria-label",
          open ? "Nascondi partite" : "Mostra partite",
        );
        saveUiState();
      };
    if (toggle && body) {
      setOpen(!body.hidden);
      toggle.onclick = (e) => {
        e.stopPropagation();
        setOpen(body.hidden);
      };
    }
    if (sectionHead && body) {
      sectionHead.classList.add("expandableTournamentRow");
      sectionHead.tabIndex = 0;
      sectionHead.setAttribute("role", "button");
      sectionHead.setAttribute(
        "aria-label",
        "Mostra o nascondi le partite del torneo",
      );
      sectionHead.onclick = (e) => {
        if (e.target.closest("button,a,select")) return;
        setOpen(body.hidden);
      };
      sectionHead.onkeydown = (e) => {
        if (
          (e.key === "Enter" || e.key === " ") &&
          !e.target.closest("button,a,select")
        ) {
          e.preventDefault();
          setOpen(body.hidden);
        }
      };
    }
  }
  const circuitSelect = $("profileCircuitFilter"),
    typeSelect = $("profileMatchTypeFilter"),
    applyFilter = () => {
      profileCircuitFilter = circuitSelect?.value || "all";
      profileMatchTypeFilter = typeSelect?.value || "all";
      let visibleTournaments = 0;
      for (const section of list?.querySelectorAll(".profileTournament") ||
        []) {
        const source =
            [...(section.querySelector(".sourceDot")?.classList || [])].find(
              (x) => x === "fitp" || x === "tennis-europe" || x === "itf",
            ) || "",
          circuitVisible =
            profileCircuitFilter === "all" || source === profileCircuitFilter,
          items = [...section.querySelectorAll(".unifiedMatchRow")];
        let visibleMatches = 0;
        for (const item of items) {
          const isDouble = /Doppio/i.test(
              item.querySelector(".matchType")?.textContent || "",
            ),
            typeVisible =
              profileMatchTypeFilter === "all" ||
              (profileMatchTypeFilter === "doubles" && isDouble) ||
              (profileMatchTypeFilter === "singles" && !isDouble),
            outcomeVisible =
              profileOutcomeFilter === "all" ||
              (profileOutcomeFilter === "win" &&
                Boolean(item.querySelector(".result.win"))) ||
              (profileOutcomeFilter === "loss" &&
                Boolean(item.querySelector(".result.loss")));
          item.hidden = !(typeVisible && outcomeVisible);
          if (!item.hidden) visibleMatches++;
        }
        section.querySelectorAll(".matchTypeSection").forEach(
          (matchSection) =>
            (matchSection.hidden = ![
              ...matchSection.querySelectorAll(".unifiedMatchRow"),
            ].some((row) => !row.hidden)),
        );
        const visible =
          circuitVisible &&
          (visibleMatches > 0 ||
            (items.length === 0 &&
              profileMatchTypeFilter === "all" &&
              profileOutcomeFilter === "all"));
        section.hidden = !visible;
        if (visible) visibleTournaments++;
      }
      const base = matches.filter(
          (m) =>
            (profileCircuitFilter === "all" ||
              circuit(m) === profileCircuitFilter) &&
            (profileMatchTypeFilter === "all" ||
              (profileMatchTypeFilter === "doubles" && matchMeta(m).isDouble) ||
              (profileMatchTypeFilter === "singles" && !matchMeta(m).isDouble)),
        ),
        wins = base.filter((m) => m.advances === true).length,
        losses = base.filter((m) => m.advances === false).length;
      hero
        ?.querySelector('[data-stat="all"]')
        ?.replaceChildren(String(base.length));
      hero?.querySelector('[data-stat="won"]')?.replaceChildren(String(wins));
      hero
        ?.querySelector('[data-stat="lost"]')
        ?.replaceChildren(String(losses));
      hero
        ?.querySelectorAll("[data-outcome]")
        .forEach((x) =>
          x.classList.toggle(
            "active",
            x.dataset.outcome === profileOutcomeFilter,
          ),
        );
      const count = head?.querySelector(":scope > span");
      if (count) count.textContent = String(visibleTournaments);
    };
  if (circuitSelect) {
    circuitSelect.value = profileCircuitFilter;
    circuitSelect.onchange = applyFilter;
  }
  if (typeSelect) {
    typeSelect.value = profileMatchTypeFilter;
    typeSelect.onchange = applyFilter;
  }
  hero?.querySelectorAll("[data-outcome]").forEach(
    (x) =>
      (x.onclick = () => {
        profileOutcomeFilter = x.dataset.outcome;
        applyFilter();
      }),
  );
  applyFilter();
};
// Adaptive back navigation: track only entries created inside this app.
let adaptiveNavigation = null;
let adaptiveReplaceState = null;
function adaptiveNavigationUrl() {
  return location.pathname + location.search + location.hash;
}
function adaptiveTournamentBackText(tournament, heading = "") {
  const base = "← Torna al torneo";
  const source = circuit(tournament || {});
  if (source === "tennis-europe") {
    const city = readableText(tournament?.city || tournamentLocationLabel(tournament || {}))
      .split(",")[0].trim();
    return base + " TE" + (city && !/da pubblicare/i.test(city) ? " " + city : "");
  }
  if (source === "fitp" && !/\b(?:super\s+next\s+gen|junior\s+next\s+gen|master|road\s+to\s+bologna|kinder|campionati)\b/i.test(tournament?.name || heading))
    return base;
  return heading ? base + " " + heading : base;
}
function adaptiveBackText() {
  const hash = location.hash;
  const names = {"":"alla Home","#home":"alla Home","#agenda":"all’Agenda","#calendar":"al Calendario","#players":"ai Giocatori"};
  if (Object.prototype.hasOwnProperty.call(names, hash)) return "← Torna " + names[hash];
  const heading = document.querySelector("#profileView.active .tournamentHero h2, #profileView.active .profileHero h2, #profileView.active .opponentProfileHero h2")?.textContent?.trim();
  if (/^#tournament\//.test(hash)) {
    const key = decodeURIComponent(hash.slice("#tournament/".length));
    const tournament = groups(false).find(item => tournamentKey(item) === key);
    return adaptiveTournamentBackText(tournament, heading);
  }
  if (/^#player-search\//.test(hash)) return "← Torna alla ricerca giocatori";
  return heading ? "← Torna a " + heading : "← Torna al profilo";
}
function writeAdaptiveNavigation() {
  try {
    adaptiveReplaceState.call(history, {...(history.state || {}), courtwatchNavigation: adaptiveNavigation}, "", location.href);
  } catch {}
}
function syncAdaptiveNavigation() {
  if (!adaptiveReplaceState) {
    adaptiveReplaceState = history.replaceState;
    history.replaceState = function(value, title, url) {
      const result = adaptiveReplaceState.call(this, value, title, url);
      if (adaptiveNavigation) {
        adaptiveNavigation = {...adaptiveNavigation, url: adaptiveNavigationUrl()};
        writeAdaptiveNavigation();
      }
      return result;
    };
  }
  const url = adaptiveNavigationUrl();
  const saved = history.state?.courtwatchNavigation;
  if (saved?.url === url && Array.isArray(saved.trail)) {
    adaptiveNavigation = {...saved, trail: saved.trail.slice(-40)};
  } else if (!adaptiveNavigation || adaptiveNavigation.url !== url) {
    const trail = adaptiveNavigation ? [...adaptiveNavigation.trail, {
      url: adaptiveNavigation.url,
      label: adaptiveNavigation.label || "← Torna alla Home"
    }].slice(-40) : [];
    adaptiveNavigation = {url, trail, label: "← Torna alla Home"};
  }
  writeAdaptiveNavigation();
  updateAdaptiveBackButton();
}
function updateAdaptiveBackButton() {
  const button = $("backHome");
  if (!button || !adaptiveNavigation) return;
  const previous = adaptiveNavigation.trail.at(-1);
  button.textContent = previous?.label || "← Torna alla Home";
  button.setAttribute("aria-label", button.textContent);
  button.title = button.textContent;
}
function finishAdaptiveNavigation() {
  if (!adaptiveNavigation || adaptiveNavigation.url !== adaptiveNavigationUrl()) return;
  adaptiveNavigation.label = adaptiveBackText();
  writeAdaptiveNavigation();
  updateAdaptiveBackButton();
}
function adaptiveGoBack() {
  syncAdaptiveNavigation();
  if (adaptiveNavigation.trail.length) history.back();
  else location.hash = "";
}

function route() {
  const eventEdit=$("editCalendarEventParticipants");if(eventEdit)eventEdit.hidden=true;
  const eventError=$("removeCurrentCalendarEventError");if(eventError)eventError.textContent="";
  const requestedGroup = /(?:^|[?&])group=others(?:&|$)/.test(location.search) ? "others" : "main";
  if (groupSwitchRunning && requestedGroup !== PLAYER_GROUP) return;
  syncAdaptiveNavigation();
  state.data = normalizeMatchProjection(withoutPucItfReferences(state.data));
  const player = location.hash.match(/^#player\/(.+)$/),
    currentOpponent = location.hash.match(
      /^#opponent-profile\/([^/]+)\/([^/]+)\/([^/]+)$/,
    ),
    opponent = location.hash.match(
      /^#opponent\/(opponent|partner)\/([^/]+)\/([^/]+)\/(\d+)$/,
    ),
    legacyOpponent = location.hash.match(
      /^#opponent\/([^/]+)\/([^/]+)\/(\d+)$/,
    ),
    tournamentSearch = location.hash.match(/^#tournament-search\/(.+)$/),
    catalogueTournament = location.hash.match(/^#catalog-tournament\/([^/]+)\/(.+)$/),
    playerSearch = location.hash.match(/^#player-search\/(.+)$/),
    tournament = location.hash.match(/^#tournament\/(.+)$/),
    primaryView = location.hash.match(/^#(agenda|calendar|players)$/)?.[1] || "home";
  const requestedHash = location.hash;
  if(!player&&!/^#(?:agenda|calendar)$/.test(requestedHash))visibleSnapshotKey='';
  const calendarPreview = primaryView === "calendar" && window.courtWatchRefreshPreview;
  if (calendarPreview && calendarPreview.route === location.pathname + location.search + location.hash &&
      state.initialMatchProjectionPending) {
    Promise.resolve(initialProjectionRequest || load()).then(() => {
      if (location.hash === requestedHash && !state.initialMatchProjectionPending) route();
    });
    return;
  }
  if (player && state.restoringPlayerHistory && state.initialMatchProjectionPending &&
      !state.data?.matches?.some(m => m.playerId === decodeURIComponent(player[1]))) return;
  if (player && (!state.data || (state.initialMatchProjectionPending &&
      (!hasAvailablePlayerProfile(decodeURIComponent(player[1])) || shouldKeepPlayerRefreshPreview(decodeURIComponent(player[1])))))) {
    Promise.resolve(initialProjectionRequest || load()).then(() => {
      if (location.hash === requestedHash && (!state.initialMatchProjectionPending || (hasAvailablePlayerProfile(decodeURIComponent(player[1])) && !shouldKeepPlayerRefreshPreview(decodeURIComponent(player[1]))))) route();
    });
    return;
  }
  if (opponent || legacyOpponent) {
    const match = opponent || legacyOpponent;
    const details = opponentFromMatchDetails(decodeURIComponent(match[opponent ? 2 : 1]), decodeURIComponent(match[opponent ? 3 : 2]), Number(match[opponent ? 4 : 3]), opponent ? match[1] : "opponent");
    if (!details && state.initialMatchProjectionPending) {
      Promise.resolve(initialProjectionRequest || load()).then(() => {if (location.hash === requestedHash && !state.initialMatchProjectionPending) route();});
      return;
    }
  }
  const isHomeRoute = !location.hash;
  $("quickSectionNav").hidden = isHomeRoute;
  $("homeOthers").hidden = false;
  document.querySelectorAll("#quickSectionNav [data-home-route]").forEach(
    (button) =>
      button.classList.toggle(
        "active",
        location.hash === `#${button.dataset.homeRoute}`,
      ),
  );
  document.querySelectorAll(".view").forEach((view) => view.classList.remove("active"));
  if (!player) {
    profileYearFilter = String(new Date().getFullYear());
    profileStatusPlayerId = "";
  }
  if (!tournament && !catalogueTournament && tournamentPageKey) {
    tournamentPageKey = "";
    openTournamentPlayerKeys.clear();
    saveUiState();
  }
  if (tournamentSearch) renderTournamentSearchPage(decodeURIComponent(tournamentSearch[1]));
  else if(catalogueTournament) renderCatalogueTournament(decodeURIComponent(catalogueTournament[1]),decodeURIComponent(catalogueTournament[2]));
  else if (playerSearch) renderPlayerSearchPage(decodeURIComponent(playerSearch[1]));
  else if (player && state.data) {renderProfile(decodeURIComponent(player[1]));refreshVisibleData();}
  else if (currentOpponent)
    renderOpponentProfile(
      decodeURIComponent(currentOpponent[1]),
      decodeURIComponent(currentOpponent[2]),
      decodeURIComponent(currentOpponent[3]) === "-"
        ? ""
        : decodeURIComponent(currentOpponent[3]),
    );
  else if ((opponent || legacyOpponent) && state.data) {
    const routeMatch = opponent || legacyOpponent;
    renderOpponentFromMatch(
      decodeURIComponent(routeMatch[opponent ? 2 : 1]),
      decodeURIComponent(routeMatch[opponent ? 3 : 2]),
      Number(routeMatch[opponent ? 4 : 3]),
      opponent ? routeMatch[1] : "opponent",
    );
  }
  else {
    if (profileFilterPlayerId) {
      profileFilterPlayerId = "";
      openProfileTournamentKeys.clear();
      saveUiState();
    }
    if (tournament && state.data)
      renderTournament(decodeURIComponent(tournament[1]));
    else {
      $(`${primaryView}View`).classList.add("active");
      if (state.data) renderHome();
    }
  }
  delete document.documentElement.dataset.cwRoutePending;
  const preview = window.courtWatchRefreshPreview;
  if (preview && preview.route === location.pathname + location.search + location.hash && !preview.cancelled)
    scrollTo(0, preview.y);
  delete document.documentElement.dataset.cwRefreshPreview;
  delete window.courtWatchRefreshPreview;
  finishAdaptiveNavigation();
  if (primaryView === 'calendar') saveRefreshView();
}
function syncMonthFromAgenda() {
  state.month = new Date(
    state.agenda.getFullYear(),
    state.agenda.getMonth(),
    1,
    12,
  );
}
function moveBothToMonth(year, month) {
  const day = Math.min(
    state.agenda.getDate(),
    new Date(year, month + 1, 0).getDate(),
  );
  state.month = new Date(year, month, 1, 12);
  state.agenda = new Date(year, month, day, 12);
}
function renderSynchronizedDates() {
  saveUiState();
  renderHome();
}
function renderDatePopover() {
  const pop = $("datePopover"),
    year = state.pickerYear,
    month = state.pickerMonth;
  if (state.pickerView === "years") {
    const start = Math.floor(year / 12) * 12,
      past = start - 1,
      future = start + 12;
    pop.innerHTML = `<div class="pickerHead"><button class="btn icon" data-range="-12">‹</button><strong>${start}–${future - 1}</strong><button class="btn icon" data-range="12">›</button></div><div class="pickerGrid years">${Array.from({ length: 12 }, (_, i) => `<button class="pickerChoice${start + i === state.agenda.getFullYear() ? " selected" : ""}" data-year="${start + i}">${start + i}</button>`).join("")}</div><div class="pickerEdges"><button data-year="${past}">${past}</button><button data-year="${future}">${future}</button></div>`;
  } else if (state.pickerView === "months") {
    pop.innerHTML = `<div class="pickerHead"><button class="pickerBack">← Anni</button><strong>${year}</strong><span></span></div><div class="pickerGrid months">${Array.from({ length: 12 }, (_, i) => `<button class="pickerChoice${year === state.agenda.getFullYear() && i === state.agenda.getMonth() ? " selected" : ""}" data-month="${i}">${new Intl.DateTimeFormat("it-IT", { month: "long" }).format(new Date(year, i, 1))}</button>`).join("")}</div>`;
  } else {
    const first = new Date(year, month, 1, 12),
      start = monday(first),
      last = new Date(year, month + 1, 0, 12);
    pop.innerHTML = `<div class="pickerHead"><button class="pickerBack">← Mesi</button><strong>${monthFmt(first)}</strong><span></span></div><div class="pickerWeekdays">${["L", "M", "M", "G", "V", "S", "D"].map((x) => `<b>${x}</b>`).join("")}</div><div class="pickerGrid days">${Array.from(
      { length: 42 },
      (_, i) => {
        const d = add(start, i),
          outside = d.getMonth() !== month;
        if (i > 27 && d > last && d.getDay() === 1) return "";
        return `<button class="pickerDay${outside ? " outside" : ""}${iso(d) === iso(state.agenda) ? " selected" : ""}" data-date="${iso(d)}">${d.getDate()}</button>`;
      },
    ).join("")}</div>`;
  }
  pop.querySelectorAll("[data-range]").forEach(
    (x) =>
      (x.onclick = () => {
        state.pickerYear += Number(x.dataset.range);
        renderDatePopover();
      }),
  );
  pop.querySelectorAll("[data-year]").forEach(
    (x) =>
      (x.onclick = () => {
        state.pickerYear = Number(x.dataset.year);
        state.pickerView = "months";
        renderDatePopover();
      }),
  );
  pop.querySelectorAll("[data-month]").forEach(
    (x) =>
      (x.onclick = () => {
        state.pickerMonth = Number(x.dataset.month);
        state.pickerView = "days";
        renderDatePopover();
      }),
  );
  pop.querySelectorAll("[data-date]").forEach(
    (x) =>
      (x.onclick = () => {
        state.agenda = new Date(x.dataset.date + "T12:00:00");
        syncMonthFromAgenda();
        pop.hidden = true;
        renderSynchronizedDates();
      }),
  );
  const back = pop.querySelector(".pickerBack");
  if (back)
    back.onclick = () => {
      state.pickerView = state.pickerView === "days" ? "months" : "years";
      renderDatePopover();
    };
}
function toggleDatePopover() {
  const pop = $("datePopover");
  if (!pop.hidden) {
    pop.hidden = true;
    return;
  }
  state.pickerView = "years";
  state.pickerYear = state.agenda.getFullYear();
  state.pickerMonth = state.agenda.getMonth();
  renderDatePopover();
  pop.hidden = false;
}
function switchPlayerGroup() {
  return changePlayerGroup(PLAYER_GROUP === "main" ? "others" : "main");
}
async function changePlayerGroup(targetGroup, fromHistory = false) {
  if (targetGroup === PLAYER_GROUP || groupSwitchRunning || playerAdditionsInFlight.size || document.getElementById('playerRemovalDialog')) return;
  groupSwitchRunning = true;
  saveUiState();
  if (!fromHistory) saveRefreshView();
  const target = new URL(location.href);
  const requestedHash = location.hash, previousY = scrollY;
  if (targetGroup === "others") target.searchParams.set("group", "others");
  else target.searchParams.delete("group");
  // Transfer the view, dates and common filters; player selections belong to each group.
  try {
    const targetKey = "courtwatch-v3-ui-state-v1" + (targetGroup === "others" ? "-others" : "");
    const current = validUiState(JSON.parse(localStorage.getItem(UI_STATE_CACHE) || "{}"));
    const mirrored = validUiState(JSON.parse(localStorage.getItem(targetKey) || "{}"));
    for (const key of ["agenda", "month", "agendaMode", "categoryFilters", "sexFilter", "scrollY"])
      if ((!fromHistory || key !== "scrollY") && Object.prototype.hasOwnProperty.call(current, key)) mirrored[key] = current[key];
    localStorage.setItem(targetKey, JSON.stringify(mirrored));
  } catch {}
  try {
    const suffix = targetGroup === "others" ? "-others-v2" : "", candidates = [];
    for (const name of ["localStorage", "sessionStorage"]) {
      try {
        const storage = window[name];
        for (const key of ["courtwatch-v3-last-good-v1" + suffix, "courtwatch-v3-calendar-v1" + suffix]) {
          try {candidates.push(JSON.parse(storage.getItem(key) || "null"));} catch {}
        }
      } catch {}
    }
    candidates.push(await readDurableProjection("courtwatch-v3-last-good-v1" + suffix));
    const saved = candidates.filter(data => validProjection(data) && data.personalProjectionComplete === true && (!data.group || data.group === targetGroup)).sort((a, b) => (b.cachedAt || 0) - (a.cachedAt || 0))[0];
    const ids = new Set((saved?.players || []).map(player => player.id));
    const cached = saved ? {...saved, group: targetGroup, matches: mergeKnownMatches(...candidates.filter(validProjection).map(data => data.matches)).filter(match => ids.has(match.playerId))} : null;
    const fullRequest=cached?null:fetchProjection(APP_API,0,targetGroup);
    // Observe rejection even when the lightweight list wins the race.
    fullRequest?.catch(()=>{});
    const projection=cached||await Promise.any([
      fullRequest,
      fetchPlayerMembership(targetGroup).then(list=>({
        ...list,membershipOnly:true,personalProjectionComplete:false,
        players:list.players.map(p=>({...p,membershipPending:true})),
        tournaments:[],matches:[],agenda:[],results:[],opponents:[],tournamentEntries:[],
      })),
    ]);
    if (location.hash !== requestedHash) return;
    state.playerSelectionEpoch = (state.playerSelectionEpoch || 0) + 1;
    activeProjectionController?.abort();
    const previousLoad=activeLoadCompletion;
    PLAYER_GROUP = targetGroup;
    GROUP_CACHE_SUFFIX = targetGroup === "others" ? "-others" : "";
    LAST_GOOD_CACHE = "courtwatch-v3-last-good-v1" + suffix;
    CALENDAR_CACHE = "courtwatch-v3-calendar-v1" + suffix;
    UI_STATE_CACHE = "courtwatch-v3-ui-state-v1" + GROUP_CACHE_SUFFIX;
    restoredUi = savedUiState();
    // The active filters are shared across groups, even without local storage.
    state.demographicEligibility = null;
    state.knownPlayerIds = Array.isArray(restoredUi.knownPlayerIds) ? new Set(restoredUi.knownPlayerIds) : new Set(projection.players.map(player => player.id));
    state.data = projection;
    state.initialMatchProjectionPending=projection.membershipOnly===true;
    durableProjectionFallback = cached;
    state.selected = new Set(Array.isArray(restoredUi.selected) ? restoredUi.selected : projection.players.map(player => player.id));
    state.reconcileSelection?.(projection.players);
    uiSelectionRestored = true;
    uiScrollRestoreCancelled = true;
    removedCourtWatchPlayers.clear(); confirmedCourtWatchPlayers.clear();
    renderedDataSignature = "";
    if (!fromHistory) history.pushState(null, "", target.href);
    const switchEpoch=state.playerSelectionEpoch;
    initialProjectionRequest=(async()=>{
      await previousLoad;
      if(PLAYER_GROUP!==targetGroup||switchEpoch!==state.playerSelectionEpoch)return;
      const complete=projection.membershipOnly?await fullRequest:projection;
      if(PLAYER_GROUP!==targetGroup||switchEpoch!==state.playerSelectionEpoch)return;
      await load(complete,lastLoadedDocuments);
      if(cached&&PLAYER_GROUP===targetGroup&&switchEpoch===state.playerSelectionEpoch)await load(null,null,true);
    })().catch(error=>{
      console.warn('Caricamento dati della sezione non disponibile',error);
      if(PLAYER_GROUP===targetGroup&&switchEpoch===state.playerSelectionEpoch&&state.data?.membershipOnly){
        $('dataAlert').hidden=false;
        $('dataAlert').textContent='Elenco disponibile; tornei temporaneamente non disponibili. ' + (error.name==='AbortError' ? 'La richiesta completa ha superato 45 secondi.' : String(error.message || 'Errore di caricamento.'));
      }
    });
    updatePlayerGroupControls();
    renderIfDataChanged();
    scrollTo(0, fromHistory ? Number(restoredUi.scrollY) || 0 : previousY);
    activeRouteScrollKey = location.hash || "#home";
    saveUiState();
  } catch (error) {console.warn("Cambio sezione non disponibile; conservo la pagina corrente", error);}
  finally {groupSwitchRunning = false;}
}
function updatePlayerGroupControls() {
  document.title = PLAYER_GROUP === "others" ? "Court Watch · Altri" : "Court Watch";
  $("activePlayerGroup").hidden = PLAYER_GROUP !== "others";
  document.querySelectorAll("[data-switch-player-group]").forEach(button => {
    button.textContent = PLAYER_GROUP === "others" ? "Vai a TCL" : "Vai a Altri";
    button.setAttribute("aria-label", button.textContent);
    button.onclick = switchPlayerGroup;
  });
}
async function openCalendarEventAnalysis(id, playerId) {
  const group=PLAYER_GROUP,editor=analysisEditor(),text=editor.querySelector('.analysisEditorText'),error=editor.querySelector('.analysisEditorError');
  editor.querySelector('#matchAnalysisTitle').textContent='Analisi del raduno';editor.hidden=false;text.disabled=true;text.value='Caricamento…';error.hidden=true;
  for(const button of editor.querySelectorAll('.analysisEditorActions button'))button.disabled=true;
  editor.querySelector('.analysisEditorClose').disabled=false;editor.querySelector('.analysisEditorClose').onclick=()=>{editor.hidden=true;};
  let event;
  try {
    const response=await fetch(PRIVATE_API+'/calendar-events',privateApiOptions({cache:'no-store',credentials:'same-origin',signal:AbortSignal.timeout(20000)},group));
    if(!response.ok)throw Error('Analisi temporaneamente non disponibile.');
    const {events}=await response.json();if(group!==PLAYER_GROUP||editor.hidden)return;
    event=events.find(row=>row.id===id&&row.playerIds.includes(playerId));if(!event)throw Error('Raduno non più disponibile per questo giocatore.');
  } catch(e){text.value='';error.textContent=e.message;error.hidden=false;return;}
  text.disabled=false;for(const button of editor.querySelectorAll('.analysisEditorActions button'))button.disabled=false;
  const initial=event.playerAnalyses?.[playerId]||'';
  let draft=initial;
  while(group===PLAYER_GROUP){
    const edit=await editMatchAnalysis(draft,Boolean(initial),'Analisi del raduno');if(!edit)return;
    draft=edit.action==='delete'?'':edit.analysis;
    try {
      const response=await fetch(PRIVATE_API+'/calendar-events',privateApiOptions({method:'PATCH',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,analysisPlayerId:playerId,analysis:draft,expectedAnalysis:initial,expectedPlayerIds:event.playerIds}),signal:AbortSignal.timeout(20000)},group));
      if(!response.ok)throw Error(response.status===409?'L’analisi è cambiata su un altro dispositivo. Riapri il raduno.':'Salvataggio non riuscito. Riprova.');
      const {event:updated}=await response.json();if(group!==PLAYER_GROUP)return;
      state.manualCalendarRevision=(state.manualCalendarRevision||0)+1;
      state.data={...state.data,tournaments:(state.data.tournaments||[]).map(row=>row.manualEvent&&(row.manualEventId||row.competitionId)===id?{...row,eventAnalysis:updated.playerAnalyses?.[row.playerId]||''}:row)};
      await saveCachedData(state.data);renderIfDataChanged(false);return;
    } catch(e){alert(e.message);}
  }
}
function calendarEventAnalysisButton(t, playerId) {
  const label=t.eventAnalysis?'Modifica analisi raduno':'Inserisci analisi raduno';
  return `<button type="button" class="matchAnalysisButton${t.eventAnalysis?' hasAnalysis':''}" data-calendar-analysis="${esc(t.manualEventId||t.competitionId)}" data-calendar-analysis-player="${esc(playerId)}" aria-label="${label}" title="${label}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19.5V22l2.5-1.5H19a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v13a1.5 1.5 0 0 0 1 1.5ZM7 8h10M7 12h10M7 16h6"/></svg></button>`;
}
function calendarEventType(t) {
  return ({purple:'Raduno federale',red:'Gara a squadre',gray:'FIT Junior Program',fitp:'FITP','tennis-europe':'Tennis Europe',itf:'ITF'})[t.eventColor] || '';
}
function eventDateLabel(t) {
  const start=displayDate(t.startDate)||'data da pubblicare';
  return !t.endDate || t.endDate===t.startDate ? start : start+' – '+displayDate(t.endDate);
}
function requestCalendarEventRemoval(t, removeEvent = () => removeCalendarEventFromPage(t)) {
  if(!t?.manualEvent||document.getElementById('calendarEventRemovalDialog'))return;
  const trigger=document.activeElement,dialog=document.createElement('dialog'),group=PLAYER_GROUP;
  dialog.id='calendarEventRemovalDialog';dialog.className='playerRemovalDialog';dialog.setAttribute('aria-labelledby','calendarEventRemovalQuestion');
  dialog.innerHTML=`<div class="playerRemovalIcon" aria-hidden="true">⚠️</div><h2 id="calendarEventRemovalQuestion">Sei davvero sicuro di voler rimuovere ${esc(t.name)} da Courtwatch?</h2><p class="playerRemovalError" role="alert" hidden></p><div class="playerRemovalActions"><button type="button" class="btn" data-removal-no autofocus>No</button><button type="button" class="btn" data-removal-yes>Sì</button></div>`;
  document.body.append(dialog);
  const yes=dialog.querySelector('[data-removal-yes]'),no=dialog.querySelector('[data-removal-no]'),error=dialog.querySelector('.playerRemovalError');let pending=false;
  const close=()=>{if(pending)return;dialog.close();dialog.remove();if(trigger?.isConnected)trigger.focus();};
  no.onclick=close;dialog.oncancel=e=>{e.preventDefault();close();};
  yes.onclick=async()=>{
    if(pending)return;pending=true;yes.disabled=no.disabled=true;error.hidden=true;yes.textContent='Rimozione…';
    try {
      if(group!==PLAYER_GROUP)throw Error('La sezione è cambiata. Riapri il comando.');
      const removed=await removeEvent();pending=false;
      if(removed){close();return;}
      error.textContent=$('removeCurrentCalendarEventError')?.textContent||'Rimozione non riuscita. Riprova.';
    } catch(failure){pending=false;error.textContent=failure.message||'Rimozione non riuscita. Riprova.';}
    error.hidden=false;yes.disabled=no.disabled=false;yes.textContent='Sì';
  };
  dialog.showModal();no.focus();
}
async function removeCalendarEventFromPage(t) {
  const button=$('removeProfilePlayer'), error=$('removeCurrentCalendarEventError'), group=PLAYER_GROUP;
  if(button.disabled)return;
  button.disabled=true;error.textContent='';
  try {
    const response=await fetch(PRIVATE_API+'/calendar-events?id='+encodeURIComponent(t.manualEventId||t.competitionId),privateApiOptions({method:'DELETE',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(20000)},group));
    if(!response.ok)throw Error('Rimozione non riuscita. Riprova.');
    if(group!==PLAYER_GROUP)return;
    state.manualCalendarRevision=(state.manualCalendarRevision||0)+1;
    state.data={...state.data,tournaments:(state.data.tournaments||[]).filter(row=>!row.manualEvent || (row.manualEventId||row.competitionId)!==(t.manualEventId||t.competitionId))};
    await saveCachedData(state.data);location.hash='calendar';renderIfDataChanged(true);return true;
  } catch(e){error.textContent=e.message;button.disabled=false;return false;}
}
function manualCalendarAgendaHtml(day, tournaments = groups()) {
  return tournaments.filter(t => t.manualEvent && overlap(t, day, day)).map(t => {
    const people=t.people.filter(p => state.selected.has(p.playerId));
    if(!people.length)return '';
    return `<section class="agendaTournamentBlock ${esc(circuit(t))}"><header class="agendaTournamentHead"><div><h3><button data-open-tournament="${esc(tournamentKey(t))}">${esc(t.name)}</button><small>${esc(calendarEventCity(t))}</small></h3></div><div class="agendaTournamentBadges"><span class="type ${t.eventColor==='purple'?'federalCampBadge':''}">${t.eventColor==='purple'?'RADUNO FEDERALE':esc(calendarEventType(t))}</span></div></header><div class="agendaTournamentMatches"><div class="agendaMatchRow matches-1"><article class="agendaItem calendarEventParticipants${t.eventColor==='purple'?' federalCampParticipants':''}">${t.eventColor==='purple'?'':`<div class="agendaWhen"><div class="agendaWhenDetails"><time>${esc(eventDateLabel(t))}</time></div></div>`}<div class="agendaMatchBody"><div class="agendaTitle calendarEventParticipantLine">${people.map(p=>`<button type="button" class="inlinePlayerLink" data-open-player="${esc(p.playerId)}">${esc(p.playerName)}</button>`).join('<span class="calendarParticipantSeparator">·</span>')}</div></div></article></div></div></section>`;
  }).join('');
}
async function openCalendarParticipants(t) {
  const dialog=$('calendarParticipantsDialog'),form=$('calendarParticipantsForm'),list=$('calendarParticipantsList'),error=$('calendarParticipantsError'),save=$('saveCalendarParticipants'),search=$('calendarParticipantsSearch'),group=PLAYER_GROUP;
  if(!dialog||!form||!list||!error||!save||!search)return;
  let busy=false;const token=Symbol();dialog.courtWatchEditToken=token;form.onsubmit=e=>e.preventDefault();
  error.textContent='';list.textContent='Caricamento…';save.disabled=true;search.value='';dialog.showModal();
  const close=()=>{if(!busy)dialog.close();};$('closeCalendarParticipants').onclick=close;
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  dialog.onclick=e=>{if(e.target!==dialog)return;const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)close();};
  try {
    const response=await fetch(PRIVATE_API+'/calendar-events',privateApiOptions({credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(20000)},group));
    if(!response.ok)throw Error('Caricamento non riuscito. Riapri la modifica.');
    const {events}=await response.json();if(group!==PLAYER_GROUP||!dialog.open||dialog.courtWatchEditToken!==token)return;
    const event=events.find(e=>e.id===(t.manualEventId||t.competitionId));
    if(!event)throw Error('Evento non più disponibile. Aggiorna la pagina.');
    $('calendarEditName').value=event.name;$('calendarEditStart').value=event.startDate;$('calendarEditEnd').value=event.endDate===event.startDate?'':event.endDate;
    const place=$('calendarEditLocation');place.value=event.location;place.dataset.lat=event.locationLat===undefined?'':String(event.locationLat);place.dataset.lon=event.locationLon===undefined?'':String(event.locationLon);place.dataset.city=event.locationCity||'';place.dataset.venue=event.locationVenue||'';place.dataset.province=event.locationProvince||'';
    $('calendarEditLocationResults').innerHTML='';$('calendarEditLocationStatus').textContent='';wireCalendarEventLocation(dialog,'calendarEdit');
    const selected=new Set(event.playerIds),players=(state.data.players||[]).filter(p=>!p.membershipPending).sort((a,b)=>a.name.localeCompare(b.name,'it'));
    list.innerHTML=players.map(p=>`<label data-player-search="${esc(p.name.toLocaleLowerCase('it'))}"><input type="checkbox" name="playerIds" value="${esc(p.id)}"${selected.has(p.id)?' checked':''}>${esc(p.name)}</label>`).join('');
    search.oninput=()=>{const q=search.value.trim().toLocaleLowerCase('it');for(const label of list.querySelectorAll('label'))label.hidden=!label.dataset.playerSearch.includes(q);};
    save.disabled=false;
    form.onsubmit=async e=>{
      e.preventDefault();if(busy)return;error.textContent='';
      const playerIds=new FormData(form).getAll('playerIds');
      if(!playerIds.length){error.textContent='Seleziona almeno un giocatore.';return;}
      if(group!==PLAYER_GROUP){error.textContent='La sezione è cambiata. Riapri la modifica.';return;}
      const fields={name:$('calendarEditName').value.trim(),startDate:$('calendarEditStart').value,endDate:$('calendarEditEnd').value||$('calendarEditStart').value,location:place.value,locationCity:place.dataset.city||'',locationVenue:place.dataset.venue||'',locationProvince:place.dataset.province||''};
      if(!fields.name||!fields.startDate||fields.endDate<fields.startDate){error.textContent='Controlla nome e date dell’evento.';return;}
      if(place.value!==event.location&&(!place.dataset.lat||!place.dataset.lon)){error.textContent='Scegli il nuovo indirizzo dai risultati della ricerca.';return;}
      if(place.dataset.lat&&place.dataset.lon){fields.locationLat=Number(place.dataset.lat);fields.locationLon=Number(place.dataset.lon);}
      const routeHash=typeof location==='undefined'?'':location.hash;
      busy=true;save.disabled=true;
      try {
        const response=await fetch(PRIVATE_API+'/calendar-events',privateApiOptions({method:'PATCH',credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:event.id,...fields,playerIds,expectedPlayerIds:event.playerIds,expectedEvent:event}),signal:AbortSignal.timeout(20000)},group));
        if(!response.ok)throw Error(response.status===409?'L’evento è cambiato o esiste già con gli stessi dati. Chiudi e riapri la modifica.':'Salvataggio non riuscito. Riprova.');
        const result=await response.json();if(group!==PLAYER_GROUP)return;
        const updated=result.event,ids=new Set((state.data.players||[]).map(p=>p.id));
        const rows=updated.playerIds.filter(id=>ids.has(id)).map(playerId=>({id:updated.id+'|'+playerId,competitionId:updated.id,manualEventId:updated.id,manualEvent:true,manual:true,name:updated.name,location:updated.location,locationCity:updated.locationCity,locationVenue:updated.locationVenue,locationProvince:updated.locationProvince,locationLat:updated.locationLat,locationLon:updated.locationLon,startDate:updated.startDate,endDate:updated.endDate,circuit:['fitp','tennis-europe','itf'].includes(updated.color)?updated.color:'manual',eventColor:updated.color,playerId,eventAnalysis:updated.playerAnalyses?.[playerId]||'',status:'manual',entryStatus:'manual'}));
        state.manualCalendarRevision=(state.manualCalendarRevision||0)+1;
        state.data={...state.data,tournaments:[...(state.data.tournaments||[]).filter(row=>!row.manualEvent||(row.manualEventId||row.competitionId)!==event.id),...rows]};
        await saveCachedData(state.data);dialog.close();if(typeof location!=='undefined'&&location.hash===routeHash&&routeHash.startsWith('#tournament/'))location.hash='tournament/'+encodeURIComponent(tournamentKey(rows[0]));renderIfDataChanged(false);
      } catch(e){error.textContent=e.message;}finally{busy=false;save.disabled=false;}
    };
  } catch(e){error.textContent=e.message;}
}
function wireCalendarEventLocation(dialog, prefix = 'calendarEvent') {
  const input=$(prefix+'Location'), results=$(prefix+'LocationResults'), status=$(prefix+'LocationStatus');
  if(!input||!results||!status)return;
  const normalize=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('it').replace(/[^a-z0-9]+/g,' ').trim();
  const catalog=()=>{
    if(!wireCalendarEventLocation.catalogue)wireCalendarEventLocation.catalogue=fetch('/places/overture-it.json?v=20261118',{credentials:'omit',cache:'force-cache',signal:AbortSignal.timeout(15000)}).then(async response=>{
      if(!response.ok)throw Error('catalogue_unavailable');
      const data=await response.json();
      if(data.version!==1||!Array.isArray(data.places))throw Error('invalid_catalogue');
      return data.places.filter(p=>p.name&&p.city&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180).map(p=>({...p,search:normalize([p.name,p.city,p.province,p.address].join(' ')),nameSearch:normalize(p.name)}));
    }).catch(error=>{delete wireCalendarEventLocation.catalogue;throw error;});
    return wireCalendarEventLocation.catalogue;
  };
  let timer,controller,sequence=0;
  const cancel=()=>{clearTimeout(timer);controller?.abort();sequence++;};
  dialog.addEventListener('close',cancel);
  input.oninput=()=>{
    cancel();input.dataset.lat='';input.dataset.lon='';input.dataset.city='';input.dataset.venue='';input.dataset.province='';results.innerHTML='';status.textContent='';
    const query=input.value.trim(),id=sequence;
    if(query.length<3)return;
    timer=setTimeout(async()=>{
      const current=new AbortController();controller=current;status.textContent='Ricerca luoghi…';
      const timeout=setTimeout(()=>current.abort(),10000);
      let localFailed=false,photonFailed=false,local=[],remote=[],loading=true;
      const render=()=>{
        if(id!==sequence)return;
        const seen=new Set(),places=[];
        for(const p of [...local,...remote]){
          if(places.some(old=>normalize(old.venue||old.label)===normalize(p.venue||p.label)&&Math.abs(old.lat-p.lat)<0.00025&&Math.abs(old.lon-p.lon)<0.00025))continue;
          const key=normalize(p.label)+'|'+p.lat+'|'+p.lon;if(seen.has(key))continue;seen.add(key);places.push(p);
        }
        const shown=places.slice(0,30);
        results.innerHTML=shown.map((p,i)=>`<button type="button" class="btn" data-place-index="${i}">${esc(p.label)}</button>`).join('');
        status.textContent=shown.length?'Scegli il luogo corretto.'+(loading?' Ricerca in corso…':'')+(localFailed?' Catalogo impianti non disponibile.':'')+(photonFailed?' Ricerca geografica non disponibile.':''):loading?'Ricerca luoghi…':localFailed||photonFailed?'Ricerca parzialmente non disponibile. Riprova.':'Nessun luogo trovato. Prova con nome e città.';
        results.querySelectorAll('[data-place-index]').forEach(button=>button.onclick=()=>{
          if(id!==sequence)return;const p=shown[Number(button.dataset.placeIndex)];cancel();input.value=p.label;input.dataset.lat=String(p.lat);input.dataset.lon=String(p.lon);input.dataset.city=p.city;input.dataset.venue=p.venue;input.dataset.province=p.province;results.innerHTML='';
          status.innerHTML=`Luogo selezionato · <a href="https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lon}#map=17/${p.lat}/${p.lon}" target="_blank" rel="noopener">Apri mappa</a>`;
        });
      };
      const localTask=catalog().then(rows=>{
        const words=normalize(query).split(' ').filter(Boolean);
        local=rows.filter(p=>words.every(w=>p.search.includes(w))).sort((a,b)=>{
          const score=p=>words.reduce((n,w)=>n+(p.nameSearch.split(' ').includes(w)?3:p.nameSearch.includes(w)?1:0),0);
          return score(b)-score(a)||a.name.localeCompare(b.name,'it')||a.city.localeCompare(b.city,'it');
        }).slice(0,20).map(p=>({label:[p.name,p.address,[p.postcode,p.city].filter(Boolean).join(' '),p.province,'Italia'].filter(Boolean).join(', ').slice(0,200),venue:p.name,city:p.city,province:p.province,lat:p.lat,lon:p.lon}));render();
      }).catch(()=>{localFailed=true;render();});
      const photonTask=(async()=>{
        const response=await fetch('https://photon.komoot.io/api/?q='+encodeURIComponent(query)+'&limit=10',{signal:current.signal,credentials:'omit',referrerPolicy:'no-referrer'});
        if(!response.ok)throw Error('places_unavailable');
        const data=await response.json();
        remote=(data.features||[]).map(feature=>{
          const p=feature.properties||{},[lon,lat]=feature.geometry?.coordinates||[];
          const address=[p.name,[p.street,p.housenumber].filter(Boolean).join(' '),[p.postcode,p.city||p.town||p.village].filter(Boolean).join(' '),p.state,p.country].filter(Boolean);
          return {label:[...new Set(address)].join(', ').slice(0,200),venue:String(p.name||'').trim().slice(0,160),province:String(p.county||'').trim().slice(0,120),city:String(p.city||p.town||p.village||p.municipality||((p.type==='city'||p.type==='town'||p.type==='village')?p.name:'')||'').trim().slice(0,120),lat,lon};
        }).filter(p=>p.label&&Number.isFinite(p.lat)&&Number.isFinite(p.lon)&&Math.abs(p.lat)<=90&&Math.abs(p.lon)<=180);render();
      })().catch(()=>{photonFailed=true;render();});
      try{await Promise.all([localTask,photonTask]);loading=false;render();}finally{clearTimeout(timeout);}
    },700);
  };
}
function wireCalendarEvents() {
  const dialog=$('calendarEventDialog'), form=$('calendarEventForm'), error=$('calendarEventError');
  // Optional calendar controls must never prevent navigation from being wired.
  if (!['calendarEventDialog','calendarEventForm','calendarEventError','closeCalendarEvent','addCalendarEvent','removeCalendarEvent','calendarEventPlayerSearch','calendarEventPlayers','calendarEventRemoval','calendarEventTitle','saveCalendarEvent'].every(id => $(id))) return;
  let busy=false, dialogGroup='', requestId='';
  const fail=message=>{error.textContent=message;};
  const close=()=>{if(!busy)dialog.close();};
  dialog.addEventListener('click',event=>{if(event.target!==dialog)return;const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)close();});
  wireCalendarEventLocation(dialog);
  $('closeCalendarEvent').onclick=close;
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  const open=removal=>{
    dialogGroup=PLAYER_GROUP;fail('');form.hidden=removal;$('calendarEventRemoval').hidden=!removal;
    $('calendarEventTitle').textContent=removal?'Rimuovi evento':'Aggiungi raduno federale';
    dialog.showModal();
  };
  $('addCalendarEvent').onclick=()=>{
    form.reset();requestId=crypto.randomUUID();$('calendarEventPlayerSearch').value='';
    const place=$('calendarEventLocation');if(place){place.value='';place.dataset.lat='';place.dataset.lon='';place.dataset.city='';place.dataset.venue='';place.dataset.province='';$('calendarEventLocationResults').innerHTML='';$('calendarEventLocationStatus').textContent='';}
    const players=[...(state.data?.players||[])].filter(p=>!p.membershipPending).sort((a,b)=>a.name.localeCompare(b.name,'it'));
    $('calendarEventPlayers').innerHTML=players.map(p=>`<label data-player-search="${esc(p.name.toLocaleLowerCase('it'))}"><input type="checkbox" name="playerIds" value="${esc(p.id)}">${esc(p.name)}</label>`).join('');
    form.elements.startDate.value=iso(state.month);form.elements.endDate.value='';
    open(false);form.elements.name.focus();
  };
  $('calendarEventPlayerSearch').oninput=event=>{
    const q=event.target.value.toLocaleLowerCase('it').trim();
    for(const label of $('calendarEventPlayers').querySelectorAll('label'))label.hidden=!label.dataset.playerSearch.includes(q);
  };
  async function api(method,body,id) {
    const response=await fetch(PRIVATE_API+'/calendar-events'+(id?'?id='+encodeURIComponent(id):''),privateApiOptions({method,credentials:'same-origin',cache:'no-store',headers:{'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(20000)},dialogGroup));
    const result=await response.json();if(!response.ok)throw Error(result.error==='player_not_in_group'?'Un giocatore non è più presente in questa sezione. Aggiorna la pagina.':'Salvataggio non riuscito. Riprova.');return result;
  }
  async function refreshManualEvents() {
    const {events}=await api('GET');
    if(dialogGroup!==PLAYER_GROUP)throw Error('La sezione è cambiata. Riapri il comando nel calendario.');
    const ids=new Set((state.data.players||[]).map(p=>p.id));
    const rows=events.flatMap(t=>t.playerIds.filter(id=>ids.has(id)).map(playerId=>({id:t.id+'|'+playerId,competitionId:t.id,manualEventId:t.id,manualEvent:true,manual:true,name:t.name,location:t.location,locationCity:t.locationCity,locationVenue:t.locationVenue,locationProvince:t.locationProvince,...(Number.isFinite(t.locationLat)?{locationLat:t.locationLat,locationLon:t.locationLon}:{}),startDate:t.startDate,endDate:t.endDate,circuit:['fitp','tennis-europe','itf'].includes(t.color)?t.color:'manual',eventColor:t.color,playerId,eventAnalysis:t.playerAnalyses?.[playerId]||'',status:'manual',entryStatus:'manual'})));
    state.manualCalendarRevision=(state.manualCalendarRevision||0)+1;
    state.data={...state.data,tournaments:[...(state.data.tournaments||[]).filter(t=>!t.manualEvent),...rows]};
    await saveCachedData(state.data);renderIfDataChanged(true);
  }
  form.onsubmit=async event=>{
    event.preventDefault();if(busy)return;fail('');
    const values=new FormData(form), playerIds=values.getAll('playerIds');
    if(!playerIds.length){fail('Seleziona almeno un giocatore.');return;}
    if(values.get('endDate') && values.get('endDate')<values.get('startDate')){fail('La data finale deve essere uguale o successiva a quella iniziale.');return;}
    if(dialogGroup!==PLAYER_GROUP){fail('La sezione è cambiata. Riapri il comando nel calendario.');return;}
    const place=$('calendarEventLocation');
    if(!place?.dataset.lat || !place?.dataset.lon){fail('Scegli un indirizzo dai risultati della ricerca del luogo.');return;}
    busy=true;$('saveCalendarEvent').disabled=true;
    try{await api('POST',{requestId,name:values.get('name'),location:place.value,locationCity:place.dataset.city||'',locationVenue:place.dataset.venue||'',locationProvince:place.dataset.province||'',locationLat:Number(place.dataset.lat),locationLon:Number(place.dataset.lon),startDate:values.get('startDate'),endDate:values.get('endDate')||values.get('startDate'),color:values.get('color'),playerIds});await refreshManualEvents();dialog.close();}
    catch(e){fail(e.message);}finally{busy=false;$('saveCalendarEvent').disabled=false;}
  };
  $('removeCalendarEvent').onclick=async()=>{
    open(true);const target=$('calendarEventRemoval');target.textContent='Caricamento…';
    try{
      const {events}=await api('GET');
      const removableEvents=events.filter(t=>String(t.endDate||t.startDate||'').slice(0,10)>=iso(new Date()));
      target.innerHTML=removableEvents.length?removableEvents.map(t=>`<div class="calendarEventRemoveRow"><div><strong>${esc(t.name)}</strong><small>${esc(eventDateLabel(t))} · ${esc(t.location)}</small></div><button type="button" class="btn" data-delete-event="${esc(t.id)}">Rimuovi</button></div>`).join(''):'Nessun evento di oggi o futuro da rimuovere.';
      target.querySelectorAll('[data-delete-event]').forEach(button=>button.onclick=()=>{
        if(busy)return;if(dialogGroup!==PLAYER_GROUP){fail('La sezione è cambiata. Riapri il comando.');return;}
        const event=removableEvents.find(row=>String(row.id)===button.dataset.deleteEvent);if(!event)return;
        requestCalendarEventRemoval({...event,manualEvent:true},async()=>{
          if(busy)return false;
          if(dialogGroup!==PLAYER_GROUP)throw Error('La sezione è cambiata. Riapri il comando.');
          if(String(event.endDate||event.startDate||'').slice(0,10)<iso(new Date()))throw Error('Evento concluso. Puoi rimuoverlo dalla pagina del torneo.');
          busy=true;button.disabled=true;fail('');
          try{await api('DELETE',null,event.id);button.closest('.calendarEventRemoveRow').remove();await refreshManualEvents();if(!target.querySelector('[data-delete-event]'))target.textContent='Nessun evento di oggi o futuro da rimuovere.';return true;}
          finally{busy=false;button.disabled=false;}
        });
      });
    }catch(e){fail(e.message);target.textContent='';}
  };
}
function wire() {
  wireTournamentSearch();
  wireCalendarEvents();
  updatePlayerGroupControls();
  addEventListener("popstate", () => {
    const group = /(?:^|[?&])group=others(?:&|$)/.test(location.search) ? "others" : "main";
    if (group !== PLAYER_GROUP) changePlayerGroup(group, true);
  });
  wirePlayersColumnHeight();
  $("addPlayer").onclick = openAddPlayerDialog;
  $("removePlayer").onclick = togglePlayerRemovalMode;
  $("removePlayer").setAttribute("aria-pressed", "false");
  const playerSearchForm = $("playerSearchForm"),
    playerSearchInput = $("playerSearchInput"),
    playerSearchSuggestions = $("playerSearchSuggestions");
  playerSearchInput.oninput = () => {
    clearTimeout(playerSearchTimer);
    playerSearchController?.abort();
    const query = playerSearchInput.value.trim(),
      sequence = ++playerSearchSequence;
    if (query.length < 2) {
      playerSearchSuggestions.hidden = true;
      playerSearchInput.setAttribute("aria-expanded", "false");
      return;
    }
    playerSearchSuggestions.innerHTML = '<div class="empty" role="status">Ricerca in corso…</div>';
    playerSearchSuggestions.hidden = false;
    playerSearchInput.setAttribute("aria-expanded", "true");
    playerSearchTimer = setTimeout(async () => {
      const controller = new AbortController();
      playerSearchController = controller;
      try {
        const results = await searchPlayers(query, controller.signal);
        if (sequence !== playerSearchSequence) return;
        playerSearchSuggestions.innerHTML = results.length
          ? results.slice(0, 10).map((result) => playerSearchResultHtml(result, "playerSearchSuggestion")).join("")
          : '<div class="empty">Nessun giocatore trovato.</div>';
        bindPlayerSearchResults(playerSearchSuggestions, results);
        playerSearchSuggestions.hidden = false;
        playerSearchInput.setAttribute("aria-expanded", "true");
      } catch {
        if (sequence === playerSearchSequence) {
          playerSearchSuggestions.innerHTML =
            '<button type="button" class="playerSearchSuggestion" data-retry-search>Ricerca non disponibile. Tocca per riprovare.</button>';
          playerSearchSuggestions.querySelector('[data-retry-search]').onclick = () => playerSearchInput.oninput();
          playerSearchSuggestions.hidden = false;
        }
      }
    }, 220);
  };
  playerSearchForm.onsubmit = (event) => {
    event.preventDefault();
    const query = playerSearchInput.value.trim();
    if (query.length < 2) return;
    clearTimeout(playerSearchTimer); ++playerSearchSequence; playerSearchController?.abort();
    playerSearchSuggestions.hidden = true;
    playerSearchInput.setAttribute("aria-expanded", "false");
    playerSearchInput.blur();
    location.hash = `player-search/${encodeURIComponent(query)}`;
  };
  $("agendaMode").onchange = () => {
    state.agendaMode =
      $("agendaMode").value === "chronological"
        ? "chronological"
        : "tournament";
    saveUiState();
    renderAgenda();
  };
  wireAgendaFilters();
  document.querySelectorAll("[data-category-filter]").forEach(
    (input) =>
      (input.onchange = () => {
        input.checked
          ? state.categoryFilters.add(input.value)
          : state.categoryFilters.delete(input.value);
        applyDemographicSelection();
        saveUiState();
        renderHome();
      }),
  );
  $("prevCalendarMonth").onclick = () => {
    state.month = new Date(state.month.getFullYear(), state.month.getMonth() - 1, 1, 12);
    saveUiState();
    renderCalendar();
  };
  $("nextCalendarMonth").onclick = () => {
    state.month = new Date(state.month.getFullYear(), state.month.getMonth() + 1, 1, 12);
    saveUiState();
    renderCalendar();
  };
  $("calendarGoToday").onclick = () => {
    state.agenda = new Date();
    syncMonthFromAgenda();
    renderSynchronizedDates();
  };
  $("calendarSex").onchange = () => {
    state.sexFilter = $("calendarSex").value;
    applyDemographicSelection();
    saveUiState();
    renderHome();
  };
  $("prevAgendaMonth").onclick = () => {
    moveBothToMonth(state.agenda.getFullYear(), state.agenda.getMonth() - 1);
    renderSynchronizedDates();
  };
  $("nextAgendaMonth").onclick = () => {
    moveBothToMonth(state.agenda.getFullYear(), state.agenda.getMonth() + 1);
    renderSynchronizedDates();
  };
  $("prevAgenda").onclick = () => {
    state.agenda = add(state.agenda, -1);
    syncMonthFromAgenda();
    renderSynchronizedDates();
  };
  $("nextAgenda").onclick = () => {
    state.agenda = add(state.agenda, 1);
    syncMonthFromAgenda();
    renderSynchronizedDates();
  };
  $("agendaToday").onclick = toggleDatePopover;
  $("agendaGoToday").onclick = () => {
    state.agenda = new Date();
    syncMonthFromAgenda();
    renderSynchronizedDates();
  };
  $("weeklyAgendaToggle").onclick = () => {
    const panel = $("weeklyAgendaPanel"),
      opening = panel.hidden;
    if (opening && state.data) {renderWeeklyAgenda();if ($("weeklyAgendaToggle").hidden) return;}
    panel.hidden = !opening;
    $("weeklyAgendaToggle").setAttribute("aria-expanded", String(opening));
  };
  $("datePopover").onclick = (e) => e.stopPropagation();
  $("toggleAll").onclick = () => {
    const all = calendarEligiblePlayers();
    state.selected.size > all.length - state.selected.size
      ? state.selected.clear()
      : all.forEach((p) => state.selected.add(p.id));
    saveUiState();
    renderHome();
  };
  document.querySelectorAll("[data-home-route]").forEach(
    (button) =>
      (button.onclick = () => {
        location.hash = button.dataset.homeRoute;
      }),
  );
  $("backHome").onclick = adaptiveGoBack;
  $("brandHome").onclick = () => {
    location.hash = "";
    scrollTo({ top: 0, behavior: "smooth" });
  };
  document.addEventListener("click", (e) => {
    const category = $("calendarCategory");
    if (category?.open && !category.contains(e.target)) category.open = false;
    if (!e.composedPath().includes(playerSearchForm)) dismissPlayerSearch();
    const pop = $("datePopover");
    if (
      !pop.hidden &&
      !pop.contains(e.target) &&
      !$("agendaToday").contains(e.target)
    )
      pop.hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      $("datePopover").hidden = true;
      dismissPlayerSearch();
    }
  });
  addEventListener("scroll", () => { lastPageScrollAt = Date.now(); }, { passive: true });
  for (const event of ["wheel", "touchmove", "pointerdown", "keydown"])
    addEventListener(event, () => { uiScrollRestoreCancelled = true; }, { passive: true });
  addEventListener("hashchange", () => {
    if (location.hash !== "#players") dismissPlayerSearch();
    uiScrollRestoreCancelled = true;
    const requestedGroup = /(?:^|[?&])group=others(?:&|$)/.test(location.search) ? "others" : "main";
    if (requestedGroup !== PLAYER_GROUP) {
      if (!groupSwitchRunning) changePlayerGroup(requestedGroup, true);
      return;
    }
    const now = Date.now(),
      nextRouteScrollKey = location.hash || "#home";
    routeScrollMemory.set(activeRouteScrollKey, {
      y: Math.max(0, Math.round(scrollY || 0)),
      leftAt: now,
    });
    const remembered = routeScrollMemory.get(nextRouteScrollKey),
      restoreY =
        remembered && now - remembered.leftAt <= 15000 ? remembered.y : 0;
    activeRouteScrollKey = nextRouteScrollKey;
    saveUiState();
    route();
    requestAnimationFrame(() =>
      requestAnimationFrame(() => scrollTo({ top: restoreY, behavior: "auto" })),
    );
  });
  let lastResumeRefresh = 0;
  const refreshOnResume = () => {
    if (!initialProjectionRequest || document.visibilityState === "hidden" || navigator.onLine === false || Date.now() - lastResumeRefresh < 30000) return;
    lastResumeRefresh = Date.now();
    load(null,null,true);
    const opponent = location.hash.match(/^#opponent-profile\/([^/]+)\/([^/]+)\/([^/]+)$/);
    if (opponent) {
      const [identity, name, event] = opponent.slice(1).map(decodeURIComponent), hash = location.hash;
      fetchOpponentHistory(name, event === "-" ? "" : event, identity, true).then(() => {
        if (location.hash === hash) route();
      }).catch(() => {});
    }
  };
  addEventListener("online", refreshOnResume);
  addEventListener("pageshow", event => {if (event.persisted) refreshOnResume();});
  document.addEventListener("visibilitychange", refreshOnResume);
  addEventListener("pagehide", saveRefreshView);
  addEventListener("beforeunload", saveRefreshView);
  document.addEventListener("visibilitychange", () => {if (document.visibilityState === "hidden") saveRefreshView();});
}
// Refresh only known recent Europe matches. Full profiles continue independently.
const knownResultUpdates = new Map();
const knownResultRequests = new Map();
function applyKnownResultUpdates(data, group = PLAYER_GROUP) {
  const updates = knownResultUpdates.get(group);
  if (!updates || !data) return data;
  const nameKey = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').sort().join(' ');
  const patch = match => {
    const update = !match.manual && circuit(match) === 'tennis-europe' && updates.get(match.matchId || match.id);
    if (!update) return match;
    const own = update.participants.filter(p => nameKey(p.name) === nameKey(match.playerName));
    const team = Number.isInteger(match.teamIndex) ? match.teamIndex : own.length === 1 ? own[0].teamIndex : null;
    if (team !== 0 && team !== 1) return match;
    const confirmed = update.winnerTeamIndex === 0 || update.winnerTeamIndex === 1;
    const score = update.winnerTeamIndex === 1 ? update.score.replace(/(\d+(?:\(\d+\))?)\s*([-–])\s*(\d+(?:\(\d+\))?)/g, '$3$2$1') : update.score;
    const result = {...match, status: update.status, score, result: score, scorePerspective: 'winner', outcomeConfirmed: confirmed};
    delete result.advances; delete result.won;
    if (confirmed) result.advances = result.won = team === update.winnerTeamIndex;
    return result;
  };
  return {...data, matches: (data.matches || []).map(patch), agenda: (data.agenda || []).map(patch)};
}
function refreshKnownMatchResults() {
  const group = PLAYER_GROUP, epoch = state.playerSelectionEpoch || 0;
  if (knownResultRequests.has(group)) return knownResultRequests.get(group);
  const today = new Date().toISOString().slice(0,10), now = Date.parse(today);
  const matchDate = m => Date.parse(String(m.date || '').replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'));
  const matchIds = [...new Set((state.data?.matches || []).filter(m => {
    const date = matchDate(m);
    return !m.manual && circuit(m) === 'tennis-europe' && Math.abs(date - now) <= 7 * 86400000;
  }).sort((a,b) => Math.abs(matchDate(a) - now) - Math.abs(matchDate(b) - now)).map(m => m.matchId || m.id).filter(id => typeof id === 'string' && id.startsWith('te|') && id.length <= 240))].slice(0,80);
  if (!matchIds.length) return Promise.resolve();
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 15000);
  const request = (async () => {
    try {
      const response = await fetch(PRIVATE_API + '/known-match-results', privateApiOptions({method:'POST', cache:'no-store', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:JSON.stringify({matchIds}), signal:controller.signal}, group));
      if (!response.ok) throw Error('Risultati Europe: ' + response.status);
      const data = await response.json();
      if (group !== PLAYER_GROUP || epoch !== (state.playerSelectionEpoch || 0) || data.group !== group || !Array.isArray(data.matches)) return;
      const updates = knownResultUpdates.get(group) || new Map();
      for (const match of data.matches) if (matchIds.includes(match.matchId) && Array.isArray(match.participants)) updates.set(match.matchId, match);
      knownResultUpdates.set(group, updates);
      const hash = location.hash, y = typeof scrollY === 'number' ? scrollY : null;
      state.data = applyKnownResultUpdates(state.data, group);
      if (renderIfDataChanged(true) && y !== null && scrollY !== y && location.hash === hash && typeof scrollTo === 'function')
        scrollTo({top:y, behavior:'instant'});
      Promise.resolve(saveCachedData(state.data)).catch(error => console.warn('Archivio locale non disponibile', error));
    } catch (error) { console.warn('Aggiornamento risultati Europe non disponibile', error); }
    finally { clearTimeout(timer); knownResultRequests.delete(group); }
  })();
  knownResultRequests.set(group, request);
  return request;
}

async function load(preparedProjection = null, preparedDocuments = null, refreshMembership = false) {
  const manualRevision = state.manualCalendarRevision || 0;
  if(!preparedProjection)refreshKnownMatchResults();
  if(refreshMembership&&!preparedProjection)requestPlayerMembershipRefresh();
  if (loadRunning) return activeLoadCompletion;
  let finishLoad;
  activeLoadCompletion = new Promise(resolve => {finishLoad = resolve;});
  const selectionEpoch = state.playerSelectionEpoch || 0;
  const immediate = !state.data && cachedData();
  if (immediate?.personalProjectionComplete === true) {
    state.data = immediate;
    if (!uiSelectionRestored) {
      state.data.players.forEach((p) => state.selected.add(p.id));
      uiSelectionRestored = true;
    }
    syncLabel(state.data, true);
    renderIfDataChanged();
    restoreUiScroll();
  }
  loadRunning = true;
  try {
    const names = [
      "players",
      "tournaments",
      "matches",
      "agenda",
      "results",
      "opponents",
      "entries",
      "status",
      "diagnostics",
      "manual",
    ];
    const files = [
      "players.json",
      "tournaments.json",
      "matches.json",
      "agenda.json",
      "results.json",
      "opponents.json",
      "tournament_entries.json",
      "sync_status.json",
      "diagnostics.json",
      "manual_matches.json",
    ];
    function publishProjection(projection, docs, settled) {
      if (selectionEpoch !== (state.playerSelectionEpoch || 0)) return;
      const viewHash = typeof location === "undefined" ? null : location.hash,
        viewY = state.data && typeof scrollY === "number" ? scrollY : null;
      const previous = state.data || cachedData() || {};
      const publicationStarted = Date.now();
      // Only membership is group-specific. Data loading, merging and rendering are shared.
      if (projection && PLAYER_GROUP === "others" && projection.group !== "others")
        throw Error("Snapshot del gruppo errato");
      const staticPlayers = Array.isArray(docs.players?.players) ? docs.players.players : [];
      const staticTournaments = Array.isArray(docs.tournaments?.tournaments) ? docs.tournaments.tournaments : null;
      if (!projection && PLAYER_GROUP === "others" && previous.personalProjectionComplete !== true)
        throw Error("Elenco personale non disponibile");
      if (!projection && PLAYER_GROUP === "main" && (!staticPlayers.length || !staticTournaments))
        throw Error("Dati essenziali non disponibili");
      const jsonGeneration = Math.max(
          ...[docs.players?.generatedAt, docs.tournaments?.generatedAt]
            .map(Date.parse)
            .filter(Number.isFinite),
          0,
        ),
        apiGeneration = Date.parse(projection?.generatedAt || "");
      const universalProjectionFresh =
        projection &&
        (PLAYER_GROUP === "others" || !jsonGeneration ||
          (Number.isFinite(apiGeneration) && apiGeneration >= jsonGeneration));
      if (projection && !universalProjectionFresh)
        console.warn(
          "Indice universale D1 in sincronizzazione: uso temporaneo dei JSON per giocatori e tornei; i match di circuito restano dalla API",
        );
      for (const player of projection?.players || []) confirmedCourtWatchPlayers.delete(player.id);
      const projectedPlayers = new Map(
          (projection?.players || []).map((p) => [p.id, p]),
        ),
        previousPlayers = new Map((previous.players || []).map((p) => [p.id, p]));
      const membershipPlayers = PLAYER_GROUP === "others" ? [] : staticPlayers;
      const verifiedMembership = Array.isArray(projection?.membershipIds)
        ? new Set(projection.membershipIds) : null;
      const playerCandidates = projection
        ? [...new Map([...membershipPlayers, ...(previous.players || []), ...(projection.players || []),...confirmedCourtWatchPlayers.values()].map(p => [p.id,p])).values()]
        : [...new Map([...membershipPlayers, ...(previous.players || [])].map(p => [p.id,p])).values()];
      const visiblePlayers = playerCandidates
        .filter((p) => (!FORMER_PLAYERS.has(p.id) || p.userAdded) && !removedCourtWatchPlayers.has(p.id) &&
          (projection ? (projectedPlayers.has(p.id) || (previousPlayers.has(p.id) && (!verifiedMembership || verifiedMembership.has(p.id))) || confirmedCourtWatchPlayers.has(p.id)) : Array.isArray(previous.players) ? previousPlayers.has(p.id) : true))
        .map((player) => {
          const projected = projectedPlayers.get(player.id);
          if(!player.sex&&!player.gender){
            const old=previousPlayers.get(player.id),seed=membershipPlayers.find(p=>p.id===player.id);
            const sex=old?.sex||old?.gender||seed?.sex||seed?.gender;
            if(sex)player={...player,sex};
          }
          const itf=projected&&Object.hasOwn(projected,"itfJuniorRanking")?projected.itfJuniorRanking:previousPlayers.get(player.id)?.itfJuniorRanking;
          if(itf!==undefined)player={...player,itfJuniorRanking:itf};
          const retained =
              projected?.tennisEuropeRankings || projected?.tennisEuropeRanking
                ? projected
                : previousPlayers.get(player.id);
          return retained?.tennisEuropeRankings || retained?.tennisEuropeRanking
            ? {
                ...player,
                tennisEuropeRanking:
                  retained.tennisEuropeRanking || retained.ranking,
                tennisEuropeRankings: retained.tennisEuropeRankings,
                tennisEuropeRankingDates: retained.tennisEuropeRankingDates,
                tennisEuropeLatestRankingDates: retained.tennisEuropeLatestRankingDates,
              }
            : player;
        });
      const visibleIds = new Set(visiblePlayers.map((p) => p.id));
      const projectedMatches = Array.isArray(projection?.matches)
          ? projection.matches
          : [],
        jsonMatches = Array.isArray(docs.matches?.matches)
          ? docs.matches.matches
          : [],
        previousMatches = (Array.isArray(previous.matches) ? previous.matches : []).filter(m=>!m.conditionalFitp||!projection||projection.membershipOnly||!Array.isArray(projection.matches)||!projectedPlayers.has(m.playerId)||m.date<iso(new Date())),
        manualMatches = Array.isArray(docs.manual?.matches)
          ? docs.manual.matches
          : [],
        matches = mergeKnownMatches(previousMatches, jsonMatches, (projection?.agenda||[]).filter(m=>m.source==='fitp_oop'&&!m.agendaOnly), projectedMatches, manualMatches);
      const agenda = Array.isArray(docs.agenda?.agenda)
        ? docs.agenda.agenda
        : (previous.agenda || []).filter(m=>!m.conditionalFitp||!projection||projection.membershipOnly||!Array.isArray(projection.matches)||!projectedPlayers.has(m.playerId)||m.date<iso(new Date()));
      const results = Array.isArray(docs.results?.results)
        ? docs.results.results
        : previous.results || [];
      const opponents = Array.isArray(docs.opponents?.opponents)
        ? docs.opponents.opponents
        : previous.opponents || [];
      const tournamentEntries = Array.isArray(docs.entries?.tournamentEntries)
        ? docs.entries.tournamentEntries
        : previous.tournamentEntries || [];
      const optionalFailures = settled
        .slice(2)
        .filter((x) => x.status === "rejected").length;
      const diagnostics = docs.diagnostics ||
        previous.diagnostics || { overall: "yellow", items: [] };

      // A successful full list replaces future and ongoing registrations, including removals.
      // Keep past tournaments and cache-only players when their source is unavailable.
      const previousGeneration = Date.parse(previous.generatedAt || "") || 0;
      const freshApiTournaments = Array.isArray(projection?.tournaments) &&
        projection.partial !== true && projection.complete !== false &&
        (Number.isFinite(Date.parse(projection.snapshotReadAt || ""))
          ? Date.parse(projection.snapshotReadAt) >= (Date.parse(previous.snapshotReadAt || "") || 0)
          : Number.isFinite(apiGeneration) && apiGeneration >= previousGeneration);
      const staticGeneration = Date.parse(docs.tournaments?.generatedAt || "");
      const freshStaticTournaments = PLAYER_GROUP === "main" && staticPlayers.length > 0 &&
        staticTournaments !== null && docs.tournaments.partial !== true &&
        docs.tournaments.complete !== false && Number.isFinite(staticGeneration) &&
        staticGeneration >= previousGeneration;
      const today = iso(new Date());
      const retainedTournaments = (previous.tournaments || []).filter(t => {
        if (t.manualEvent && freshApiTournaments) return false;
        if (verifiedItfTournament(t, today)) return true;
        const end = String(t.endDate || t.officialEndDate || t.startDate || "").slice(0,10);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(end) || end < today) return true;
        if (universalProjectionFresh && freshApiTournaments && projectedPlayers.has(t.playerId)) return false;
        if (!universalProjectionFresh && freshApiTournaments && projectedPlayers.get(t.playerId)?.userAdded) return false;
        return !(freshStaticTournaments && staticPlayers.some(p => p.id === t.playerId && !p.userAdded));
      });
      if (selectionEpoch !== (state.playerSelectionEpoch || 0)) return;
      if (Array.isArray(previous.players)) state.reconcileSelection?.(previous.players);
      state.data = {
        group: PLAYER_GROUP,
        personalProjectionComplete: Boolean(projection) || previous.personalProjectionComplete === true,
        matchHistoryComplete: projection ? projection.matchHistoryComplete !== false : previous.matchHistoryComplete,
        matchHistoryRange: projection ? projection.matchHistoryRange : previous.matchHistoryRange,
        snapshotReadAt: freshApiTournaments ? projection.snapshotReadAt : previous.snapshotReadAt,
        players: visiblePlayers,
        tournaments: mergeVerifiedItfTournamentRows([
          ...retainedTournaments,
          ...((universalProjectionFresh && projection?.tournaments) || staticTournaments || previous.tournaments || []),
          ...(!universalProjectionFresh && (projection || staticTournaments) ? (projection ? (projection.tournaments || []).filter(t => projectedPlayers.get(t.playerId)?.userAdded) : cachedPersonalTournaments(previous, visiblePlayers)) : []),
          // This request's personal data is newer than its imported seed date.
          // Apply it last even while public JSON owns the static fallback.
          ...(freshApiTournaments ? projection.tournaments : []),
        ].filter(t => !t.manualEvent).concat(((freshApiTournaments && manualRevision === (state.manualCalendarRevision || 0) ? projection?.tournaments : previous.tournaments) || []).filter(t => t.manualEvent))).filter((x) => visibleIds.has(x.playerId)),
        matches: matches.filter((x) => visibleIds.has(x.playerId)),
        agenda: mergeAgenda(agenda, matches).filter((x) =>
          visibleIds.has(x.playerId),
        ),
        results: results.filter((x) => visibleIds.has(x.playerId)),
        opponents,
        tournamentEntries: tournamentEntries.filter((x) =>
          visibleIds.has(x.playerId),
        ),
        diagnostics,
        generatedAt: new Date(
          Math.max(
            ...[
              universalProjectionFresh && projection?.generatedAt,
              docs.status?.generatedAt,
              docs.players?.generatedAt,
              docs.tournaments?.generatedAt,
            ]
              .map(Date.parse)
              .filter(Number.isFinite),
            Date.parse(previous.generatedAt || "") || 0,
          ),
        ).toISOString(),
      };
      state.data = normalizeMatchProjection(applyKnownResultUpdates(state.data));
      state.reconcileSelection?.(state.data.players);
      if (projection && state.initialMatchProjectionPending) {
        state.initialMatchProjectionPending = false;
        renderedDataSignature = "";
      }
      if (!uiSelectionRestored) {
        state.data.players.forEach((p) => state.selected.add(p.id));
        uiSelectionRestored = true;
      }
      syncLabel(state.data, optionalFailures > 0);
      const rendered = renderIfDataChanged(viewY !== null);
      if (typeof recordStartupTiming === "function") recordStartupTiming("projection_render", publicationStarted, {complete:Boolean(projection)});
      if (rendered && viewY !== null && scrollY !== viewY && location.hash === viewHash && typeof scrollTo === "function")
        scrollTo({top: viewY, behavior: "instant"});
      if (typeof applyPendingProgressiveRankings === "function") applyPendingProgressiveRankings();
      const persistenceStarted = Date.now();
      Promise.resolve(saveCachedData(state.data)).catch(error => console.warn("Archivio locale non disponibile", error));
      if (typeof recordStartupTiming === "function") recordStartupTiming("cache_sync", persistenceStarted);
    }
    let readyPublication = null, immediatePublication = null;
    let projectionSuperseded = false;
    const projectionPromise = (preparedProjection ? Promise.resolve(preparedProjection) : apiProjection()).catch((error) => {
      if(error.viewSuperseded){projectionSuperseded=true;return null;}
      console.warn("Fallback JSON Court Watch attivo", error);
      return null;
    }).then(projection => {
      if (projection) {
        state.completeProjectionVersion=(state.completeProjectionVersion||0)+1;
        // Fresh API data must not wait for secondary JSON or local persistence.
        const available = readyPublication || {
          docs: typeof lastLoadedDocuments === "object" && lastLoadedDocuments || {},
          settled: [],
        };
        try {
          publishProjection(projection, available.docs, available.settled);
          immediatePublication = {projection, docs: available.docs};
        }
        catch (error) { console.warn("Aggiornamento immediato non disponibile", error); }
      }
      return projection;
    });
    const settled = preparedDocuments ? names.map(name => ({status: "fulfilled", value: preparedDocuments[name]})) : await Promise.allSettled(files.map(v3json));
    const docs = Object.fromEntries(
      names.map((name, i) => [
        name,
        settled[i].status === "fulfilled" ? settled[i].value : null,
      ]),
    );
    lastLoadedDocuments = docs;
    readyPublication = {docs, settled};
    const projection = await projectionPromise;
    if(projectionSuperseded)return;
    // Skip only an already successful publication of these exact inputs.
    if (immediatePublication?.projection !== projection || immediatePublication?.docs !== docs)
      publishProjection(projection, docs, settled);
  } catch (e) {
    if (e.viewSuperseded || selectionEpoch !== (state.playerSelectionEpoch || 0)) return;
    const fallback = state.data || cachedData();
    if (fallback) {
      state.data = fallback;
      if (!uiSelectionRestored) {
        state.data.players.forEach((p) => state.selected.add(p.id));
        uiSelectionRestored = true;
      }
      syncLabel(state.data, true);
      renderIfDataChanged();
      restoreUiScroll();
    } else {
      unavailableLabel();
      $("dailyAgenda").innerHTML =
        '<div class="empty">Il collegamento ai dati non è disponibile e su questo dispositivo non esiste ancora una copia valida.</div>';
    }
    console.error(e);
  } finally {
    if (state.data) restoreUiScroll(true);
    loadRunning = false;
    finishLoad();
  }
}
document.addEventListener("click", (event) => {
  const camp=event.target.closest('[data-calendar-analysis]');
  if(camp){event.preventDefault();event.stopPropagation();openCalendarEventAnalysis(camp.dataset.calendarAnalysis,camp.dataset.calendarAnalysisPlayer);return;}
  const button = event.target.closest("[data-match-analysis]");
  if (!button) return;
  event.preventDefault();
  event.stopPropagation();
  openMatchAnalysis(button.dataset.matchAnalysis);
});
const renderProfileWithoutTournamentStatus = renderProfile;
let profileTournamentStatusFilter = ["all", "completed", "ongoing", "scheduled"].includes(restoredUi.profileTournamentStatusFilter) ? restoredUi.profileTournamentStatusFilter : "all",
  profileYearFilter = /^(?:all|\d{4})$/.test(String(restoredUi.profileYearFilter || "")) ? String(restoredUi.profileYearFilter) : String(new Date().getFullYear()),
  profileStatusPlayerId = String(restoredUi.profilePlayerId || "");
renderProfile = function (id) {
  if (profileStatusPlayerId !== id) {
    profileTournamentStatusFilter = "all";
    profileYearFilter = String(new Date().getFullYear());
    profileStatusPlayerId = id;
  }
  renderProfileWithoutTournamentStatus(id);
  const list = $("profileContent").querySelector(".profileTournamentList"),
    head = list?.querySelector(".cardHead"),
    filters = $("profileContent").querySelector(".profileMatchFilter"),
    hero = $("profileContent").querySelector(".profileHero"),
    matches = (state.data.matches || []).filter((m) => m.playerId === id && !m.manualEvent),
    today = iso(new Date()),
    currentYear = String(new Date().getFullYear()),
    statusFromDates = (start, end) =>
      !start
        ? "all"
        : end < today
          ? "completed"
          : start > today
            ? "scheduled"
            : "ongoing";
  if (!document.querySelector("#profileTournamentStatusStyle"))
    document.head.insertAdjacentHTML(
      "beforeend",
      '<style id="profileTournamentStatusStyle">.profileTournamentMatches[hidden]{display:none!important}.profileTournamentList>.cardHead>span{margin-left:9px;margin-right:auto}.tournamentStats b{font-size:15px}.profileTournamentStatusLabel,.profileTournamentYearLabel{margin-left:4px}@media(max-width:650px){.profileTournamentList>.cardHead>span{margin-right:0}.profileTournamentStatusLabel,.profileTournamentYearLabel{margin-left:0}}</style>',
    );
  if (filters)
    filters.insertAdjacentHTML(
      "beforeend",
      '<label class="profileTournamentYearLabel" for="profileTournamentYearFilter">Anno</label><select id="profileTournamentYearFilter"></select>',
    );
  const availableYears = new Set([Number(currentYear)]);
  for (const section of list?.querySelectorAll(".profileTournament") || []) {
    const dates = [
        ...(
          section.querySelector(".profileTournamentHead>p")?.textContent || ""
        ).matchAll(/(\d{2})-(\d{2})-(\d{4})/g),
      ].map((x) => `${x[3]}-${x[2]}-${x[1]}`),
      start = dates[0] || "",
      end = dates[1] || start;
    section.dataset.tournamentStatus = statusFromDates(start, end);
    const sectionKey=section.dataset.profileTournament||"", profileTournament=(state.data.tournaments||[]).find(t=>t.playerId===id&&[circuit(t),String(t.competitionId||t.tournamentName||t.name||"")].join("|")===sectionKey)||{playerId:id,circuit:sectionKey.split("|")[0],competitionId:sectionKey.split("|").slice(1).join("|"),startDate:start,endDate:end};
    section.classList.toggle("ongoingTournament",playerTournamentInProgress(profileTournament,matches,today));
    section.dataset.tournamentStart = start;
    section.dataset.tournamentEnd = end;
    const body = section.querySelector(".profileTournamentMatches"),
      sectionHead = section.querySelector(".profileTournamentHead");
    if (section.dataset.tournamentStatus === "scheduled") {
      const stats = section.querySelector(".tournamentStats");
      if (stats)
        stats.innerHTML =
          '<span class="scheduledTournamentLabel">PROGRAMMATO</span>';
      stats?.classList.add("scheduledTournamentStats");
      stats?.setAttribute("aria-label", "Torneo programmato");
      if (body) body.hidden = true;
      openProfileTournamentKeys.delete(section.dataset.profileTournament || "");
      if (sectionHead) {
        sectionHead.classList.remove("expandableTournamentRow");
        sectionHead.removeAttribute("tabindex");
        sectionHead.removeAttribute("role");
        sectionHead.setAttribute("aria-label", "Torneo programmato");
        sectionHead.onclick = null;
        sectionHead.onkeydown = null;
      }
    }
    const startYear = Number(start.slice(0, 4)),
      endYear = Number(end.slice(0, 4));
    if (
      startYear &&
      endYear &&
      endYear >= startYear &&
      endYear - startYear <= 20
    )
      for (let year = startYear; year <= endYear; year++)
        availableYears.add(year);
    const toggle = section.querySelector(".tournamentToggle"),
      isOpen = openProfileTournamentKeys.has(
        section.dataset.profileTournament || "",
      );
    if (body && section.dataset.tournamentStatus !== "scheduled")
      body.hidden = !isOpen;
    if (toggle) {
      toggle.setAttribute("aria-expanded", String(isOpen));
      toggle.setAttribute(
        "aria-label",
        isOpen ? "Nascondi partite" : "Mostra partite",
      );
    }
  }
  const circuitSelect = $("profileCircuitFilter"),
    typeSelect = $("profileMatchTypeFilter"),
    yearSelect = $("profileTournamentYearFilter"),
    statusSelect = $("profileTournamentStatusFilter"),
    baseCircuitChange = circuitSelect?.onchange,
    baseTypeChange = typeSelect?.onchange,
    baseOutcomeClicks = new Map(
      [...(hero?.querySelectorAll("[data-outcome]") || [])].map((x) => [
        x,
        x.onclick,
      ]),
    );
  if (yearSelect) {
    yearSelect.innerHTML =
      '<option value="all">Tutti gli anni</option>' +
      [...availableYears]
        .sort((a, b) => b - a)
        .map((year) => `<option value="${year}">${year}</option>`)
        .join("");
    if (
      !availableYears.has(Number(profileYearFilter)) &&
      profileYearFilter !== "all"
    )
      profileYearFilter = currentYear;
    yearSelect.value = profileYearFilter;
  }
  const matchTournamentDates = (m) => {
      const t = (state.data.tournaments || []).find(
          (x) =>
            x.playerId === id &&
            circuit(x) === circuit(m) &&
            String(
              x.competitionId ||
                x.itfTournamentKey ||
                x.teTournamentId ||
                x.name ||
                "",
            ) ===
              String(
                m.competitionId ||
                  m.itfTournamentKey ||
                  m.teTournamentId ||
                  m.tournamentName ||
                  "",
              ),
        ),
        start = String(t?.startDate || m.date || "").slice(0, 10),
        end = String(t?.endDate || start).slice(0, 10);
      return { start, end };
    },
    matchTournamentStatus = (m) => {
      const { start, end } = matchTournamentDates(m);
      return statusFromDates(start, end);
    },
    overlapsYear = (start, end, year) =>
      year === "all" ||
      (Boolean(start) &&
        start <= year + "-12-31" &&
        (end || start) >= year + "-01-01");
  const renderYearDividers = () => {
    list
      ?.querySelectorAll(".profileYearDivider")
      .forEach((divider) => divider.remove());
    if (profileYearFilter !== "all") return;
    let previousYear = "";
    for (const section of list?.querySelectorAll(".profileTournament") || []) {
      if (section.hidden) continue;
      const year = String(
        section.dataset.tournamentStart || section.dataset.tournamentEnd || "",
      ).slice(0, 4);
      if (!/^\d{4}$/.test(year) || year === previousYear) continue;
      const divider = document.createElement("div");
      divider.className = "profileYearDivider";
      divider.textContent = year;
      section.before(divider);
      previousYear = year;
    }
  };
  const applyTournamentStatus = () => {
    profileTournamentStatusFilter = statusSelect?.value || "all";
    profileYearFilter = yearSelect?.value || currentYear;
    let visible = 0;
    for (const section of list?.querySelectorAll(".profileTournament") || []) {
      const statusVisible =
          profileTournamentStatusFilter === "all" ||
          section.dataset.tournamentStatus === profileTournamentStatusFilter,
        yearVisible = overlapsYear(
          section.dataset.tournamentStart || "",
          section.dataset.tournamentEnd || "",
          profileYearFilter,
        );
      if (!statusVisible || !yearVisible) section.hidden = true;
      if (!section.hidden) visible++;
      if (section.dataset.tournamentStatus !== "scheduled") {
        const stats = section.querySelector(".tournamentStats"),
          statRows = [
            ...section.querySelectorAll(".profileTournamentMatches .unifiedMatchRow"),
          ].filter((item) => !item.hidden),
          statSpans = [...(stats?.querySelectorAll(":scope > span") || [])],
          statWins = statRows.filter((item) =>
            item.querySelector(".result.win"),
          ).length,
          statLosses = statRows.filter((item) =>
            item.querySelector(".result.loss"),
          ).length;
        if (statSpans.length >= 3) {
          statSpans[0]
            .querySelector("b")
            ?.replaceChildren(String(statRows.length));
          statSpans[1].querySelector("b")?.replaceChildren(String(statWins));
          statSpans[2].querySelector("b")?.replaceChildren(String(statLosses));
          statSpans[0].hidden = profileOutcomeFilter !== "all";
          statSpans[1].hidden = profileOutcomeFilter === "loss";
          statSpans[2].hidden = profileOutcomeFilter === "win";
        }
      }
    }
    renderYearDividers();
    const count = head?.querySelector(":scope > span");
    if (count) count.textContent = String(visible);
    const circuitValue = circuitSelect?.value || "all",
      typeValue = typeSelect?.value || "all",
      base = matches.filter((m) => {
        const dates = matchTournamentDates(m);
        return (
          (circuitValue === "all" || circuit(m) === circuitValue) &&
          (typeValue === "all" ||
            (typeValue === "doubles" && matchMeta(m).isDouble) ||
            (typeValue === "singles" && !matchMeta(m).isDouble)) &&
          (profileTournamentStatusFilter === "all" ||
            matchTournamentStatus(m) === profileTournamentStatusFilter) &&
          overlapsYear(dates.start, dates.end, profileYearFilter)
        );
      }),
      wins = base.filter((m) => m.advances === true).length,
      losses = base.filter((m) => m.advances === false).length;
    hero
      ?.querySelector('[data-stat="all"]')
      ?.replaceChildren(String(base.length));
    hero?.querySelector('[data-stat="won"]')?.replaceChildren(String(wins));
    hero?.querySelector('[data-stat="lost"]')?.replaceChildren(String(losses));
  };
  if (statusSelect) {
    statusSelect.value = profileTournamentStatusFilter;
    statusSelect.onchange = () => {
      baseCircuitChange?.call(circuitSelect);
      applyTournamentStatus();
    };
  }
  if (yearSelect)
    yearSelect.onchange = () => {
      baseCircuitChange?.call(circuitSelect);
      applyTournamentStatus();
    };
  if (circuitSelect)
    circuitSelect.onchange = () => {
      baseCircuitChange?.call(circuitSelect);
      applyTournamentStatus();
    };
  if (typeSelect)
    typeSelect.onchange = () => {
      baseTypeChange?.call(typeSelect);
      applyTournamentStatus();
    };
  for (const [button, baseClick] of baseOutcomeClicks)
    button.onclick = () => {
      baseClick?.call(button);
      applyTournamentStatus();
    };
  applyTournamentStatus();
};
async function startCourtWatch() {
  restoreCachedProjectionBeforeFirstRender();
  wire();
  wireAccount();
  // Start the network immediately; mobile IndexedDB may take seconds to open.
  opponentDurableRestore = restoreDurableOpponents();
  state.restoringPlayerHistory = true;
  const restoring = Promise.all([restoreDurableProjection(), opponentDurableRestore]);
  initialProjectionRequest = load(null,null,true);
  route();
  if (state.data) {
    renderedDataSignature = renderDataSignature(state.data);
    syncLabel(state.data, true);
    restoreUiScroll();
  }
  loadAccount();
  refreshMatchAnalysisStatus();
  restoring.then(([restored]) => {
    if (!restored && !(state.initialMatchProjectionPending && location.hash.startsWith("#player/"))) return;
    route();
    if (!state.data) return;
    renderedDataSignature = renderDataSignature(state.data);
    syncLabel(state.data, true);
    restoreUiScroll();
  }).catch(error => console.warn("Ripristino locale non disponibile", error));
  setInterval(() => {
    if (!/^#opponent(?:-profile)?\//.test(location.hash)) load();
  }, 30000);
}
// FITP_INLINE_DRAW_LINKS_START
const fitpDrawLinkCache = new Map();
const fitpDrawLinkRequests = new Map();
function fitpInlineCompetitionId(t) {
  let id = String(t.competitionId || '').trim();
  if (!id) {try {id = new URL(t.sourceUrl).searchParams.get('competitionId') || '';} catch {}}
  return /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id) ? id.toUpperCase() : '';
}
function fitpInlineDrawHref(url, platform = navigator) {
  const version = /OS (\d+)[_\d]* like Mac OS X/.exec(platform.userAgent || '');
  return /iPhone|iPad|iPod/.test(platform.userAgent || '') && version && Number(version[1]) >= 17
    ? url.replace(/^https:/,'x-safari-https:') : url;
}
function fitpInlineDrawHtml(rows) {
  const ages = new Map();
  for (const row of rows) {
    let url;try {url=new URL(row.url);}catch{continue;}
    if (url.protocol !== 'https:' || url.hostname !== 'www.fitp.it' || url.pathname !== '/Tornei/Areas/Federtennis/Scripts/Puc/Tabellone_v3' || url.username || url.password || url.port) continue;
    if (!/^\d+$/.test(url.searchParams.get('tournamentId')||'') || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(url.searchParams.get('phaseId')||'')) continue;
    const code = String(row.categoryCode || String(row.label || '').split(/\s+/)[0]);
    const parsed = code.match(/^(SM|SF|DM|DF|DX)(?:(O)?(\d{1,2}))?$/);
    const key = parsed ? parsed[3] ? (parsed[2]?'O':'U')+Number(parsed[3]) : 'OPEN' : String(row.category || code);
    const label = parsed ? parsed[3] ? (parsed[2]?'Over ':'Under ')+Number(parsed[3]) : 'Open' : key;
    const order = parsed ? parsed[3] ? Number(parsed[3])+(parsed[2]?1000:0) : 500 : 10000;
    const kindOrder = parsed ? ['SM','SF','DM','DF','DX'].indexOf(parsed[1]) : 5;
    const female = parsed ? ['SF','DF'].includes(parsed[1]) : /femminil/i.test(row.category || '');
    const color = female ? 'fitpDrawFemale' : parsed?.[1] === 'DX' ? 'fitpDrawMixed' : 'fitpDrawMale';
    if (!ages.has(key)) ages.set(key,{label,order,draws:[]});
    ages.get(key).draws.push({...row,url:url.href,kindOrder,color});
  }
  const phaseOrder = row => /INIZIALE/i.test(row.label) ? 0 : /INTERMEDIO/i.test(row.label) ? 1 : /FINALE/i.test(row.label) ? 2 : 3;
  return [...ages].sort(([a,x],[b,y])=>x.order-y.order || a.localeCompare(b,'it')).map(([key,group]) => {
    const links=group.draws.sort((a,b)=>a.kindOrder-b.kindOrder || phaseOrder(a)-phaseOrder(b) || String(a.label).localeCompare(String(b.label),'it',{numeric:true})).map(row=>`<a class="type tournamentDrawLink ${row.color}" href="${esc(fitpInlineDrawHref(row.url))}" target="_blank" rel="noopener noreferrer" title="${esc([row.category,row.phase].filter(Boolean).join(' · '))}">${esc(row.label)}</a>`).join('');
    return `<span class="fitpDrawAgeRow" data-fitp-draw-age="${esc(key)}"><b class="fitpDrawAgeLabel">${esc(group.label)}</b>${links}</span>`;
  }).join('') || 'Nessun tabellone diretto pubblicato';
}
function fitpObservedCategoryKey(value) {
  const text=String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[_-]/g,' ').replace(/\s+/g,' ').trim();
  const direct=text.match(/(?:^|\s)(SM|SF|DM|DF|DX)(?:U?(\d{1,2})|O(\d{2}))?(?=$|\s)/);
  if(direct)return direct[1]+(direct[2] || (direct[3]?'O'+direct[3]:''));
  const kind=/\b(?:DOPPIO|DOUBLES?)\b/.test(text)?'D':/\b(?:SINGOLARE|SINGLES?)\b/.test(text)?'S':'';
  const gender=/\b(?:MISTO|MIXED)\b/.test(text)?'X':/\b(?:FEMMINILE|FEMALE|GIRLS?)\b/.test(text)?'F':/\b(?:MASCHILE|MALE|BOYS?)\b/.test(text)?'M':'';
  const ages=[...text.matchAll(/\b(?:UNDER\s*|U)(\d{1,2})\b/g)].map(m=>m[1]);
  if(new Set(ages).size>1)return '';
  const over=text.match(/\bOVER\s*(\d{2})\b/);
  return kind&&gender ? kind+gender+(ages[0] || (over?'O'+over[1]:'')) : '';
}
function fitpObservedDrawRows(t, rows) {
  const ids=new Set((t.playerIds||[]).map(String)),evidence=[];
  const text=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[_-]/g,' ').replace(/\s+/g,' ').trim();
  const describe=value=>{
    const item=typeof value==='string'?{draw:value}:value||{};
    let phaseId=String(item.phaseId||item.sectionCode||item.sectionId||item.fitpPhaseId||'').toUpperCase(),tournamentId=String(item.tournamentId||'');
    for(const url of [item.drawUrl,item.drawSourceUrl,item.resultSourceUrl,item.orderOfPlaySource,item.sourceUrl,item.url,item.source?.url]){
      if(phaseId)break;
      try{const u=new URL(url);phaseId=String(u.searchParams.get('phaseId')||'').toUpperCase();tournamentId=u.searchParams.get('tournamentId')||tournamentId;}catch{}
    }
    const label=text([item.label,item.phase,item.shortPhase,item.sectionDescription,item.draw,item.event].filter(Boolean).join(' '));
    const phases=[...new Set(label.match(/\b(?:INIZIALE|INTERMEDIO|FINALE)\b/g)||[])];
    return {category:fitpObservedCategoryKey(item.categoryCode||item.category||[item.draw,item.event].filter(Boolean).join(' ')),phaseId,tournamentId,label,phases};
  };
  const add=value=>{const d=describe(value);if(d.category||d.phaseId)evidence.push(d);};
  for(const person of Array.isArray(t.people)?t.people:[t]){
    if(person.playerId)ids.add(String(person.playerId));
    for(const registration of person.subscriptionRegistrations||[])add(registration);
    for(const draw of Array.isArray(person.draws)?person.draws:[])add(draw);
    add(person);
  }
  const competitionId=fitpInlineCompetitionId(t),direct=new Map();
  for(const match of state.data?.matches||[]){
    if(!ids.has(String(match.playerId))||String(match.circuit||'fitp')!=='fitp')continue;
    if(!competitionId||String(match.competitionId||'').toUpperCase()!==competitionId)continue;
    const phase=String(match.fitpDrawMatch||'').split('|');
    if(phase.length===2&&phase[0]&&phase[1]&&match.drawUrl){
      const key=phase[0].toUpperCase(),d=describe({url:match.drawUrl});
      const code=fitpObservedCategoryKey(match.event)||fitpObservedCategoryKey(match.draw);
      if(key===d.phaseId&&code)direct.set(key,{url:match.drawUrl,categoryCode:code,label:code,phase:match.phase||''});
    }
    add(match);
  }
  const known=new Set(rows.map(row=>describe(row).phaseId));
  rows=[...rows,...[...direct].filter(([key])=>!known.has(key)).map(([,row])=>row)];
  const candidates=rows.map(row=>({row,descriptor:describe(row)})),selected=new Set();
  for(const item of evidence){
    const category=candidates.filter(({descriptor:d})=>!item.category||d.category===item.category);
    if(item.phaseId){
      for(const {row,descriptor:d} of category)if(d.phaseId===item.phaseId&&(!item.tournamentId||!d.tournamentId||item.tournamentId===d.tournamentId))selected.add(row);
      continue;
    }
    if(item.phases.length){
      const matching=category.filter(({descriptor:d})=>item.phases.some(phase=>d.phases.includes(phase)));
      // A family such as INTERMEDIO is insufficient if several native draws share it.
      if(matching.length===1)selected.add(matching[0].row);
      continue;
    }
    const specific=evidence.some(other=>other.category===item.category&&(other.phaseId||other.phases.length));
    if(!specific&&category.length===1)selected.add(category[0].row);
  }
  const nameKey=value=>text(value).replace(/[^A-Z0-9 ]/g,' ').split(/\s+/).filter(Boolean).sort().join(' ');
  const players=(state.data?.players||[]).filter(player=>ids.has(String(player.id)));
  const people=Array.isArray(t.people)?t.people:[];
  return rows.filter(row=>{
    if(!row.playerCards?.length&&!row.participants?.length&&direct.has(describe(row).phaseId))return true;
    if(Array.isArray(row.playerCards))return players.some(player=>[player.membershipCard,...(player.circuitProfiles||[]).filter(p=>p.circuit==='fitp').map(p=>p.profileId),...people.filter(p=>String(p.playerId)===String(player.id)).map(p=>p.membershipCard)].filter(Boolean).some(card=>row.playerCards.includes(String(card))));
    if(row.participantsLoaded!==true)return selected.has(row);
    return (row.participants||[]).some(participant=>players.some(player=>{
      const cards=[player.membershipCard,...people.filter(p=>String(p.playerId)===String(player.id)).map(p=>p.membershipCard)].filter(Boolean).map(String);
      if(participant.membershipCard&&cards.length&&participant.membershipCardComparable!==false)return cards.includes(String(participant.membershipCard));
      const key=nameKey(participant.name);if(participant.nameAmbiguous||key.split(' ').length<2)return false;
      const names=[player.name,...(player.aliases||[])].map(nameKey);
      return names.includes(key)&&(state.data.players||[]).filter(p=>[p.name,...(p.aliases||[])].map(nameKey).includes(key)).length===1;
    }));
  });
}
function fitpObservedDrawHtml(t, rows) {
  const scope=typeof tournamentObservedDrawScope === "function" ? tournamentObservedDrawScope(t) : {hasObserved:true,tournament:t};
  if(!scope.hasObserved)return fitpInlineDrawHtml(rows);
  const observed=fitpObservedDrawRows(scope.tournament,rows);
  return observed.length?fitpInlineDrawHtml(observed):'Nessun tabellone pubblicato per i giocatori osservati';
}
function publishedFitpDrawHtml(t, rows) {
  const html=fitpObservedDrawHtml(t,rows);
  return /<a\s/i.test(html)?html:"";
}
function setFitpDrawSlot(slot, html) {
  if(!slot)return;
  slot.innerHTML=html;
  const host=slot.closest?.('.tournamentDraws');
  if(host)host.hidden=!/<a\s/i.test(html);
}
function fitpInlineDrawSlot(t) {
  const id=fitpInlineCompetitionId(t);
  if (!id) return '—';
  const saved=fitpDrawLinkCache.get(id);
  return `<span data-fitp-draw-links="${esc(id)}">${saved && Date.now()-saved.savedAt<300000 ? publishedFitpDrawHtml(t,saved.draws) : publishedFitpDrawHtml(t,[])}</span>`;
}
async function loadInlineFitpDrawLinks(t) {
  const id=fitpInlineCompetitionId(t);
  if (!id) return;
  const slot=()=>document.querySelector(`[data-fitp-draw-links="${id}"]`);
  const withParticipants=typeof tournamentObservedDrawScope==='function'?tournamentObservedDrawScope(t).hasObserved:true;
  const requestKey=id+'|'+withParticipants;
  const saved=fitpDrawLinkCache.get(id);
  if(saved && Date.now()-saved.savedAt<300000&&(!withParticipants||saved.participantsRequested)) {setFitpDrawSlot(slot(),publishedFitpDrawHtml(t,saved.draws));return;}
  let pending=fitpDrawLinkRequests.get(requestKey);
  if (!pending) {
    pending=(async()=>{
      const response=await fetch('/app/api/fitp-draw-links?competitionId='+encodeURIComponent(id)+(withParticipants?'&withParticipants=1':''),{credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(withParticipants?40000:20000)});
      if (!response.ok) throw new Error('fitp_unavailable');
      const data=await response.json();
      if (String(data.competitionId||'').toUpperCase()!==id || !Array.isArray(data.draws)) throw new Error('fitp_invalid_response');
      if(withParticipants||!fitpDrawLinkCache.get(id)?.participantsRequested)fitpDrawLinkCache.set(id,{draws:data.draws,participantsRequested:withParticipants&&data.participantsComplete!==false,savedAt:Date.now()});
      return data.draws;
    })();
    fitpDrawLinkRequests.set(requestKey,pending);
  }
  try {const rows=await pending;setFitpDrawSlot(slot(),publishedFitpDrawHtml(t,rows));}
  catch {setFitpDrawSlot(slot(),publishedFitpDrawHtml(t,[]));}
  finally {if(fitpDrawLinkRequests.get(requestKey)===pending)fitpDrawLinkRequests.delete(requestKey);}
}
// FITP_INLINE_DRAW_LINKS_END
startCourtWatch();
