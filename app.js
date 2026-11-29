/* Chaotic Era — Substack Leaderboard front-end.
   Loads data/<category>.json, renders a sortable, filterable table. */
(() => {
  "use strict";

  const CATEGORIES = {
    "us-politics": "data/us-politics.json",
    news: "data/news.json",
  };

  const DISPLAY_LIMIT = 100; // show only the top N per category by total subs



  // Subjective partisan-lean buckets (data/lean.json maps URL -> key).
  const LEAN_META = {
    left: { label: "Left", cls: "lean-left", full: "Left-leaning, Progressive, or Democrat" },
    right: { label: "Right", cls: "lean-right", full: "Right-leaning, Conservative, or Republican" },
    neutral: { label: "Neutral", cls: "lean-neutral", full: "Neutral or Nonpartisan" },
    unrated: { label: "Unrated", cls: "lean-unrated", full: "Not yet classified — suggestions welcome" },
  };

  const state = {
    category: "us-politics",
    data: {}, // slug -> parsed json
    leans: null, // normalized url -> lean key
    overrides: null, // normalized url -> manual data override
    baselines: null, // normalized url -> total subs on the 1-year baseline date (Jun 2025)
    baselines6: null, // normalized url -> total subs on the 6-month baseline date (Jun 2026)
    sortKey: "freeSubscribers", // default: Total Subs
    sortDir: -1, // largest first
    filter: "",
    visible: [], // rows currently shown (after filter + sort), for CSV export
  };

  const els = {
    rows: document.getElementById("rows"),
    empty: document.getElementById("empty"),
    meta: document.getElementById("meta"),
    banner: document.getElementById("banner"),
    search: document.getElementById("search"),
    export: document.getElementById("export"),
    tabs: Array.from(document.querySelectorAll(".tab")),
    headers: Array.from(document.querySelectorAll("th.sortable")),
  };

  const NF = new Intl.NumberFormat("en-US");

  function growthHTML(value, since) {
    if (value == null) return '<span class="na">N/A</span>';
    const sign = value > 0 ? "+" : value < 0 ? "−" : "";
    const cls = value > 0 ? "growth-up" : value < 0 ? "growth-down" : "growth-flat";
    return `<span class="growth ${cls}" title="${sign}${NF.format(Math.abs(value))} since ${since}">${sign}${abbrev(Math.abs(value))}</span>`;
  }

  function abbrev(n) {
    if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
    return `${n}`;
  }

  function totalSubsHTML(p) {
    if (!(p.freeSubscribers > 0)) return '<span class="na">N/A</span>';
    const mark = p.totalEstimated
      ? '<span class="est-mark" title="Rough estimate — see notes at the bottom of the page">*</span>'
      : "";
    return NF.format(p.freeSubscribers) + mark;
  }

  function paidBadgeHTML(pub) {
    const label = pub.paidBadge;
    if (!label || label === "—") return '<span class="na">N/A</span>';
    const tier = pub.bestsellerTier || 0;
    const detail = pub.paidDetail || "Estimated from Substack's Bestseller badge";
    return `<span class="badge badge-t${tier}" title="${escapeHTML(detail)}">${label}</span>`;
  }

  function leanHTML(pub) {
    const meta = LEAN_META[pub.lean] || LEAN_META.unrated;
    return `<span class="lean ${meta.cls}" title="${escapeHTML(meta.full)}">${meta.label}</span>`;
  }

  // Normalize a URL for matching against data/lean.json keys.
  function leanKey(url) {
    return String(url || "")
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/\/+$/, "");
  }

  function escapeHTML(s) {
    return String(s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  }

  function hostFromUrl(url) {
    try {
      return new URL(url).host.replace(/^www\./, "");
    } catch {
      return url || "";
    }
  }

  function currentList() {
    const doc = state.data[state.category];
    return doc && Array.isArray(doc.publications) ? doc.publications : [];
  }

  function compare(a, b) {
    const k = state.sortKey;
    // Growth & Substack Rank: rows without a value (N/A) always sort to the bottom.
    if (k === "growth" || k === "growth6" || k === "rank") {
      const an = a[k] == null;
      const bn = b[k] == null;
      if (an && bn) return 0;
      if (an) return 1;
      if (bn) return -1;
      return (a[k] - b[k]) * state.sortDir;
    }
    let va = a[k];
    let vb = b[k];
    if (typeof va === "string" || typeof vb === "string") {
      va = String(va ?? "").toLowerCase();
      vb = String(vb ?? "").toLowerCase();
      return va < vb ? -state.sortDir : va > vb ? state.sortDir : 0;
    }
    va = Number(va) || 0;
    vb = Number(vb) || 0;
    return (va - vb) * state.sortDir;
  }

  function render() {
    // Display only the top N publications by total subscribers in each category.
    const top = currentList()
      .slice()
      .sort((a, b) => (b.freeSubscribers || 0) - (a.freeSubscribers || 0))
      .slice(0, DISPLAY_LIMIT);
    const list = top
      .filter((p) => {
        if (!state.filter) return true;
        const leanLabel = (LEAN_META[p.lean] || {}).label || "";
        const hay = `${p.author} ${p.publicationName} ${leanLabel}`.toLowerCase();
        return hay.includes(state.filter);
      })
      .sort(compare);

    state.visible = list;

    els.rows.innerHTML = list
      .map((p) => {
        const linkUrl = p.linkUrl || p.url;
        const host = hostFromUrl(linkUrl);
        const link = linkUrl
          ? `<a class="pub-link" href="${escapeHTML(linkUrl)}" target="_blank" rel="noopener">${escapeHTML(host)}</a>`
          : '<span class="na">N/A</span>';
        return `<tr>
          <td data-label="Author">${escapeHTML(p.author)}</td>
          <td data-label="Publication" class="pub-name">${escapeHTML(p.publicationName)}</td>
          <td data-label="Lean">${leanHTML(p)}</td>
          <td data-label="URL">${link}</td>
          <td class="num" data-label="Paid Subs">${paidBadgeHTML(p)}</td>
          <td class="num" data-label="Total Subs">${totalSubsHTML(p)}</td>
          <td class="num" data-label="6-Mo Growth">${growthHTML(p.growth6, "Jun 15, 2026")}</td>
          <td class="num" data-label="1-Yr Growth">${growthHTML(p.growth, "Jun 10, 2025")}</td>
        </tr>`;
        // (Substack Rank column removed; table shows top 100 by total subs)
      })
      .join("");

    els.empty.hidden = list.length > 0;

    const doc = state.data[state.category];
    if (doc) {
      const when = doc.source === "sample"
        ? "sample data"
        : doc.generatedAt
        ? `updated ${new Date(doc.generatedAt).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })}`
        : "";
      els.meta.textContent = `${list.length} shown · ${when}`;

      if (doc.source === "sample") {
        els.banner.hidden = false;
        els.banner.innerHTML =
          "⚠️ Showing <strong>sample data</strong>. Run <code>npm run fetch</code> " +
          "(where outbound network access to substack.com is allowed) to load the live leaderboard.";
      } else {
        els.banner.hidden = true;
      }
    }
    postHeight();
  }

  // ---------- CSV export ----------
  // Wrap a value for CSV: stringify, double internal quotes, and quote when needed.
  function csvCell(value) {
    const s = value == null ? "" : String(value);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  function exportCSV() {
    const rows = state.visible;
    if (!rows.length) return;
    const headers = [
      "Author",
      "Publication",
      "Lean",
      "URL",
      "Paid Subs (est.)",
      "Total Subs",
      "6-Mo Growth",
      "1-Yr Growth",
    ];
    const lines = [headers.map(csvCell).join(",")];
    rows.forEach((p) => {
      const leanLabel = (LEAN_META[p.lean] || LEAN_META.unrated).label;
      const paid = p.paidBadge && p.paidBadge !== "—" ? p.paidBadge : "N/A";
      const total = p.freeSubscribers > 0 ? p.freeSubscribers : "N/A";
      const growth = p.growth == null ? "N/A" : p.growth;
      const growth6 = p.growth6 == null ? "N/A" : p.growth6;
      lines.push(
        [
          p.author,
          p.publicationName,
          leanLabel,
          p.linkUrl || p.url || "",
          paid,
          total,
          growth6,
          growth,
        ]
          .map(csvCell)
          .join(",")
      );
    });

    // Prepend a BOM so Excel reads UTF-8 correctly.
    const blob = new Blob(["﻿" + lines.join("\r\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const stamp = new Date().toISOString().slice(0, 10);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chaotic-era-substack-${state.category}-${stamp}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  // Report our document height to a parent frame (for auto-resizing embeds).
  function postHeight() {
    try {
      if (window.parent && window.parent !== window) {
        const h = Math.ceil(document.documentElement.getBoundingClientRect().height);
        window.parent.postMessage({ type: "chaoticera-embed-height", height: h }, "*");
      }
    } catch (e) {
      /* cross-origin parent without access is fine */
    }
  }

  function updateHeaderIndicators() {
    els.headers.forEach((th) => {
      if (th.dataset.key === state.sortKey) {
        th.setAttribute("aria-sort", state.sortDir === 1 ? "ascending" : "descending");
      } else {
        th.removeAttribute("aria-sort");
      }
    });
  }

  function setSort(key) {
    if (state.sortKey === key) {
      state.sortDir *= -1;
    } else {
      state.sortKey = key;
      // Text columns default A→Z; numeric default high→low (except rank).
      state.sortDir = key === "author" || key === "publicationName" || key === "rank" ? 1 : -1;
    }
    updateHeaderIndicators();
    render();
  }

  async function loadLeans() {
    if (state.leans) return;
    state.leans = {};
    try {
      const res = await fetch("data/lean.json", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        for (const [url, val] of Object.entries(json.leans || {})) {
          state.leans[leanKey(url)] = val;
        }
      }
    } catch {
      /* no lean file -> everything shows as Unrated */
    }
  }

  async function loadOverrides() {
    if (state.overrides) return;
    state.overrides = {};
    try {
      const res = await fetch("data/overrides.json", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        for (const [url, val] of Object.entries(json.overrides || {})) {
          state.overrides[leanKey(url)] = val;
        }
      }
    } catch {
      /* no overrides file -> use fetched data as-is */
    }
  }

  async function loadBaselines() {
    if (state.baselines) return;
    state.baselines = {};
    try {
      const res = await fetch("data/baseline.json", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        for (const [url, val] of Object.entries(json.baselines || {})) {
          state.baselines[leanKey(url)] = val;
        }
      }
    } catch {
      /* no baseline file -> 1-yr growth shows N/A everywhere */
    }
  }

  async function loadBaselines6() {
    if (state.baselines6) return;
    state.baselines6 = {};
    try {
      const res = await fetch("data/baseline-6mo.json", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        for (const [url, val] of Object.entries(json.baselines || {})) {
          state.baselines6[leanKey(url)] = val;
        }
      }
    } catch {
      /* no 6-month baseline file -> 6-mo growth shows N/A everywhere */
    }
  }

  function enrich(doc) {
    if (!doc || !Array.isArray(doc.publications)) return;
    doc.publications.forEach((p) => {
      p.lean = (state.leans && state.leans[leanKey(p.url)]) || "unrated";
      const ov = state.overrides && state.overrides[leanKey(p.url)];
      if (ov) {
        if (typeof ov.totalSubscribers === "number") p.freeSubscribers = ov.totalSubscribers;
        p.totalEstimated = !!ov.estimated;
        if (ov.displayUrl) p.linkUrl = ov.displayUrl;
        if (ov.paidBadge) p.paidBadge = ov.paidBadge;
        if (typeof ov.paidEstimate === "number") p.paidEstimate = ov.paidEstimate;
        if (typeof ov.paidTier === "number") p.bestsellerTier = ov.paidTier;
      }
      // Growth = current total minus baseline (only when both are known).
      const base = state.baselines && state.baselines[leanKey(p.url)];
      p.growth = p.freeSubscribers > 0 && typeof base === "number" ? p.freeSubscribers - base : null;
      const base6 = state.baselines6 && state.baselines6[leanKey(p.url)];
      p.growth6 = p.freeSubscribers > 0 && typeof base6 === "number" ? p.freeSubscribers - base6 : null;
    });
  }

  async function loadCategory(slug) {
    if (state.data[slug]) return;
    try {
      const res = await fetch(CATEGORIES[slug], { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.data[slug] = await res.json();
    } catch (err) {
      state.data[slug] = {
        category: slug,
        source: "error",
        publications: [],
        generatedAt: null,
      };
      els.banner.hidden = false;
      els.banner.innerHTML = `Could not load <code>${CATEGORIES[slug]}</code> (${escapeHTML(
        err.message
      )}).`;
    }
  }

  async function selectCategory(slug) {
    state.category = slug;
    els.tabs.forEach((t) => t.classList.toggle("is-active", t.dataset.category === slug));
    await Promise.all([loadCategory(slug), loadLeans(), loadOverrides(), loadBaselines(), loadBaselines6()]);
    enrich(state.data[slug]);
    render();
  }

  function init() {
    els.tabs.forEach((tab) =>
      tab.addEventListener("click", () => selectCategory(tab.dataset.category))
    );
    els.headers.forEach((th) =>
      th.addEventListener("click", () => setSort(th.dataset.key))
    );
    els.search.addEventListener("input", (e) => {
      state.filter = e.target.value.trim().toLowerCase();
      render();
    });
    if (els.export) els.export.addEventListener("click", exportCSV);
    updateHeaderIndicators();
    selectCategory(state.category);

    // When embedded, keep the parent frame sized to our content.
    if (window.parent && window.parent !== window) {
      window.addEventListener("load", postHeight);
      window.addEventListener("resize", postHeight);
      if (window.ResizeObserver) new ResizeObserver(postHeight).observe(document.body);
      setTimeout(postHeight, 600); // after fonts/chart settle
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
