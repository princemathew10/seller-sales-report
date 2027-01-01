(function () {
  "use strict";

  const Parser = window.SellerParser;
  const Engine = window.SellerEngine;
  const Exporter = window.SellerExporter;
  const Charts = window.SellerCharts;

  const SAMPLE_DATA_URL = "./data/sample_orders_fictional.csv";
  const DQ_PAGE_SIZE = 25;

  const MULTI_DEMO_URLS = [
    { fileName: "amazon_fictional.tsv", url: "./data/multi/amazon_fictional.tsv", channelOverride: "Amazon" },
    { fileName: "flipkart_fictional.csv", url: "./data/multi/flipkart_fictional.csv", channelOverride: "Flipkart" },
    { fileName: "shopify_fictional.csv", url: "./data/multi/shopify_fictional.csv", channelOverride: "Shopify" },
    { fileName: "blinkit_fictional.csv", url: "./data/multi/blinkit_fictional.csv", channelOverride: "Blinkit" },
  ];

  const state = {
    sourceMode: "demo_multi", // "demo_multi" | "demo_single" | "upload"
    sources: [], // [{ id, fileName, presetLabel, defaultChannel, sniffedCurrency, cleanRows, quality }]
    cleanRows: [],
    quality: null,
    analysis: null,
    dateBounds: { min: "", max: "" },
    filters: { startDate: "", endDate: "", category: "ALL", channel: "ALL" },
    currencySymbol: "₹",
    activeTab: "overview", // "overview" | "products" | "quality" | "metrics"
    breakdownView: "channel", // "channel" | "category" | "region"
    returnView: "channel", // "channel" | "category"
    showMonthlyTable: false,
    showAllProducts: false,
    dqFilter: "ALL",
    dqSearch: "",
    dqPage: 1,
    dqShowAll: false,
    pendingUploads: [],
    activeMappingIdx: 0,
    mapperExpanded: false,
    lastParseWarning: "",
    pendingMode: "replace", // "replace" | "append" | "combine"
  };

  let nextSourceId = 1;
  const el = (id) => document.getElementById(id);

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function fmtMoney(v) {
    const num = Number(v || 0);
    const str = Math.abs(num).toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    return num < 0 ? `-${state.currencySymbol}${str}` : `${state.currencySymbol}${str}`;
  }

  function fmtMoneyExact(v) {
    const num = Number(v || 0);
    const str = Math.abs(num).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return num < 0 ? `-${state.currencySymbol}${str}` : `${state.currencySymbol}${str}`;
  }

  function fmtPct(v, digits = 1) { return `${(Number(v || 0) * 100).toFixed(digits)}%`; }
  function fmtInt(v) { return Number(v || 0).toLocaleString("en-US"); }

  function showDashboardAlert(msg) {
    const box = el("dashboardAlert");
    box.hidden = !msg;
    box.textContent = msg || "";
  }

  function switchTab(tabKey) {
    state.activeTab = tabKey;
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      const active = btn.dataset.tab === tabKey;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });
    el("tabPanelOverview").hidden = tabKey !== "overview";
    el("tabPanelProducts").hidden = tabKey !== "products";
    el("tabPanelQuality").hidden = tabKey !== "quality";
    el("tabPanelMetrics").hidden = tabKey !== "metrics";
    if (tabKey === "overview" && state.analysis) {
      renderOverviewCharts(state.analysis);
    }
  }

  function populateFilterDropdowns() {
    const categories = Array.from(new Set(state.cleanRows.map((r) => r.category))).sort((a, b) => a.localeCompare(b));
    const channels = Array.from(new Set(state.cleanRows.map((r) => r.channel))).sort((a, b) => a.localeCompare(b));

    const catSel = el("filterCategory");
    catSel.innerHTML = `<option value="ALL">All Categories</option>` + categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    catSel.value = categories.includes(state.filters.category) ? state.filters.category : "ALL";
    state.filters.category = catSel.value;

    const chanSel = el("filterChannel");
    chanSel.innerHTML = `<option value="ALL">All Channels</option>` + channels.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    chanSel.value = channels.includes(state.filters.channel) ? state.filters.channel : "ALL";
    state.filters.channel = chanSel.value;

    if (state.cleanRows.length > 0) {
      const dates = state.cleanRows.map((r) => r.order_date).sort();
      state.dateBounds = { min: dates[0], max: dates[dates.length - 1] };
    } else {
      state.dateBounds = { min: "", max: "" };
    }

    el("filterStart").min = state.dateBounds.min;
    el("filterStart").max = state.dateBounds.max;
    el("filterEnd").min = state.dateBounds.min;
    el("filterEnd").max = state.dateBounds.max;
    el("filterStart").value = state.filters.startDate || state.dateBounds.min;
    el("filterEnd").value = state.filters.endDate || state.dateBounds.max;
    state.filters.startDate = el("filterStart").value;
    state.filters.endDate = el("filterEnd").value;
  }

  function applyQuickRange(rangeKey) {
    document.querySelectorAll("[data-range]").forEach((btn) => btn.classList.toggle("active", btn.dataset.range === rangeKey));
    if (!state.dateBounds.max) return;
    const { min, max } = state.dateBounds;
    if (rangeKey === "full") {
      state.filters.startDate = min;
      state.filters.endDate = max;
    } else if (rangeKey === "q4") {
      const q4 = `${max.slice(0, 4)}-10-01`;
      state.filters.startDate = q4 > min ? q4 : min;
      state.filters.endDate = max;
    } else if (rangeKey === "90d") {
      const dt = new Date(max + "T00:00:00Z");
      dt.setUTCDate(dt.getUTCDate() - 89);
      const iso = dt.toISOString().slice(0, 10);
      state.filters.startDate = iso > min ? iso : min;
      state.filters.endDate = max;
    } else if (rangeKey === "30d") {
      const dt = new Date(max + "T00:00:00Z");
      dt.setUTCDate(dt.getUTCDate() - 29);
      const iso = dt.toISOString().slice(0, 10);
      state.filters.startDate = iso > min ? iso : min;
      state.filters.endDate = max;
    }
    el("filterStart").value = state.filters.startDate;
    el("filterEnd").value = state.filters.endDate;
    renderAll();
  }

  function rebuildActiveDataset() {
    const merged = Engine.mergeCleanedDatasets(state.sources);
    state.cleanRows = merged.cleanRows;
    state.quality = merged.quality;
    state.filters = { startDate: "", endDate: "", category: "ALL", channel: "ALL" };
    state.dqFilter = "ALL";
    state.dqSearch = "";
    state.dqPage = 1;
    state.dqShowAll = false;
    state.showAllProducts = false;
    el("dqSearch").value = "";

    populateFilterDropdowns();
    document.querySelectorAll("[data-range]").forEach((btn) => btn.classList.toggle("active", btn.dataset.range === "full"));

    if (state.cleanRows.length === 0) {
      showDashboardAlert("No valid order rows remained after cleanup. Open the Data Quality tab to see why rows were excluded.");
    } else {
      showDashboardAlert("");
    }

    renderBanner();
    renderAll();
  }

  function renderBanner() {
    const banner = el("datasetBanner");
    const badge = el("bannerBadge");
    const text = el("bannerText");
    const pills = el("sourcePills");
    const addBtn = el("btnAddPlatform");
    const switchBtn = el("btnSwitchDemo");
    const costNotice = el("costNotice");

    const isDemo = state.sourceMode === "demo_multi" || state.sourceMode === "demo_single";
    banner.classList.toggle("is-demo", isDemo);

    if (state.sourceMode === "demo_multi") {
      badge.textContent = "Fictional 4-Platform Demo";
      text.innerHTML = `Northpine Everyday — <strong>${state.sources.length}</strong> platform${state.sources.length === 1 ? "" : "s"} combined (${fmtInt(state.quality.raw_rows)} rows, 12 months). Processed locally; <strong>no data is uploaded to any server</strong>.`;
      switchBtn.textContent = state.sources.length < 4 ? "Reset 4-Platform Demo" : "Single-Store Demo";
    } else if (state.sourceMode === "demo_single") {
      badge.textContent = "Fictional Single-Store Demo";
      text.innerHTML = `Northpine Home &amp; Goods (${fmtInt(state.quality.raw_rows)} rows, 12 months, USD). Processed locally; <strong>no data is uploaded to any server</strong>.`;
      switchBtn.textContent = "4-Platform Demo";
    } else {
      const countLabel = state.sources.length > 1 ? `${state.sources.length} platform files combined` : state.sources[0].fileName;
      badge.textContent = "Your Private Report";
      text.innerHTML = `${escapeHtml(countLabel)} (${fmtInt(state.quality.raw_rows)} rows read, ${fmtInt(state.cleanRows.length)} valid). Processed locally — <strong>no data is uploaded to any server</strong>.`;
      switchBtn.textContent = "4-Platform Demo";
    }

    addBtn.hidden = false;

    if (state.sources.length > 1 || state.sourceMode === "upload") {
      pills.hidden = false;
      pills.innerHTML = state.sources
        .map(
          (src) => `<span class="source-pill">
            <span>${escapeHtml(src.defaultChannel)} · ${fmtInt(src.cleanRows.length)} valid</span>
            <button type="button" data-remove-src="${src.id}" title="Remove ${escapeHtml(src.fileName)}" aria-label="Remove ${escapeHtml(src.fileName)}">&times;</button>
          </span>`
        )
        .join("");
      pills.querySelectorAll("[data-remove-src]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = Number(btn.dataset.removeSrc);
          state.sources = state.sources.filter((s) => s.id !== id);
          if (state.sources.length === 0) {
            loadMultiPlatformDemo();
          } else {
            rebuildActiveDataset();
          }
        });
      });
    } else {
      pills.hidden = true;
      pills.innerHTML = "";
    }

    const notes = [];
    if (state.sourceMode === "upload") {
      if (state.quality.missing_cost_column) {
        notes.push(`Unit cost column was omitted in ${(state.quality.missing_cost_sources || []).join(", ")}, so cost defaulted to 0 for those rows (Profit reflects revenue after discounts & returns until unit costs are provided).`);
      }
      if (state.quality.assumed_delivered_status) {
        notes.push(`Order status column was omitted in ${(state.quality.assumed_status_sources || []).join(", ")}, so rows were treated as delivered.`);
      }
      if (state.sources.length > 1) {
        const currencies = Array.from(
          new Set(state.sources.map((s) => String(s.sniffedCurrency || "").trim()).filter(Boolean))
        );
        if (currencies.length > 1) {
          notes.push(`Mixed currency symbols detected across uploaded files (${currencies.join(", ")}). The currency selector changes the display symbol only without FX conversion — filter by Platform / Channel to view each market individually, or combine exports in the same settlement currency.`);
        }
      }
    }
    costNotice.hidden = notes.length === 0;
    costNotice.textContent = notes.join(" ");
  }

  function renderKPIs(kpis) {
    const hasData = kpis.orders > 0 || kpis.returned_orders > 0 || kpis.cancelled_orders > 0;
    el("kpiNetSales").textContent = fmtMoney(kpis.net_sales);
    el("kpiNetSalesMeta").textContent = hasData
      ? `After ${fmtMoney(kpis.discounts)} discounts & ${fmtMoney(kpis.returned_value_after_discount)} returns`
      : "No matching orders";
    el("kpiGrossSales").textContent = fmtMoney(kpis.gross_sales);
    el("kpiGrossSalesMeta").textContent = hasData ? `Excludes ${fmtInt(kpis.cancelled_orders)} cancelled orders` : "No matching orders";
    el("kpiProfit").textContent = fmtMoney(kpis.profit);
    el("kpiProfitMeta").innerHTML = hasData
      ? `<span class="kpi-pill ${kpis.profit >= 0 ? "pos" : "neg"}">${fmtPct(kpis.profit_margin, 1)} margin</span> on net sales`
      : "No matching orders";
    el("kpiOrders").textContent = fmtInt(kpis.orders);
    el("kpiOrdersMeta").textContent = `${fmtInt(kpis.delivered_units)} delivered items`;
    el("kpiAov").textContent = fmtMoneyExact(kpis.aov);
    el("kpiReturnRate").textContent = fmtPct(kpis.return_rate, 1);
    const rrClass = kpis.return_rate >= 0.12 ? "neg" : kpis.return_rate >= 0.08 ? "warn" : "pos";
    el("kpiReturnRateMeta").innerHTML = hasData
      ? `<span class="kpi-pill ${rrClass}">${fmtInt(kpis.returned_orders)} returned</span> of ${fmtInt(kpis.orders + kpis.returned_orders)}`
      : "No orders";
    if (kpis.latest_mom_growth === null || kpis.latest_mom_growth === undefined) {
      el("kpiMomGrowth").textContent = "N/A";
      el("kpiMomGrowthMeta").textContent = "Needs 2+ months with prior sales";
    } else {
      const sign = kpis.latest_mom_growth >= 0 ? "+" : "";
      el("kpiMomGrowth").textContent = `${sign}${fmtPct(kpis.latest_mom_growth, 1)}`;
      el("kpiMomGrowthMeta").innerHTML = `<span class="kpi-pill ${kpis.latest_mom_growth >= 0 ? "pos" : "neg"}">${escapeHtml(kpis.latest_month_label)}</span> vs ${escapeHtml(kpis.prev_month_label)}`;
    }
  }

  function renderTakeaways(insights) {
    const ul = el("takeawaysList");
    if (!insights || insights.length === 0) {
      ul.innerHTML = `<li style="grid-column:1/-1;color:var(--ink-muted);">No takeaways available for the current filters.</li>`;
      return;
    }
    ul.innerHTML = insights
      .map((ins) => `<li><span class="takeaway-dot ${escapeHtml(ins.type)}" aria-hidden="true"></span><span><strong>${escapeHtml(ins.title)}:</strong> ${escapeHtml(ins.text)}</span></li>`)
      .join("");
  }

  function renderMonthlyTable(monthly) {
    const wrap = el("monthlyTableWrap");
    wrap.hidden = !state.showMonthlyTable;
    el("btnToggleMonthlyTable").textContent = state.showMonthlyTable ? "Hide table" : "Show table";
    if (!state.showMonthlyTable) return;
    if (!monthly.length) {
      wrap.innerHTML = `<div class="empty-state">No monthly data for this selection.</div>`;
      return;
    }
    const rowsHtml = monthly
      .map((m) => `<tr>
        <td class="cell-strong">${escapeHtml(m.label)}</td>
        <td class="num">${fmtMoney(m.gross_sales)}</td>
        <td class="num cell-strong">${fmtMoney(m.net_sales)}</td>
        <td class="num">${fmtMoney(m.profit)}</td>
        <td class="num">${fmtInt(m.orders)}</td>
        <td class="num">${fmtPct(m.return_rate, 1)}</td>
        <td class="num">${m.mom_growth === null ? "—" : (m.mom_growth >= 0 ? "+" : "") + fmtPct(m.mom_growth, 1)}</td>
      </tr>`)
      .join("");
    wrap.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Month</th><th class="num">Gross Sales</th><th class="num">Net Sales</th><th class="num">Profit</th><th class="num">Orders</th><th class="num">Return %</th><th class="num">MoM</th></tr></thead><tbody>${rowsHtml}</tbody></table></div>`;
  }

  function renderOverviewCharts(analysis) {
    Charts.renderMonthlyChart("chartMonthly", analysis.monthly, state.currencySymbol);
    renderMonthlyTable(analysis.monthly);

    const view = state.breakdownView;
    const meta = {
      channel: { title: "Sales by Channel", desc: "Revenue, order count, and average order value by platform.", items: analysis.channels },
      category: { title: "Sales by Category", desc: "Net sales and profit by product category.", items: analysis.categories },
      region: { title: "Sales by Region", desc: "Net sales and profit by state, city, hub, or region.", items: analysis.regions },
    }[view];
    el("breakdownTitle").textContent = meta.title;
    el("breakdownDesc").textContent = meta.desc;
    document.querySelectorAll("[data-breakdown]").forEach((b) => b.classList.toggle("active", b.dataset.breakdown === view));

    if (view === "channel") {
      Charts.renderChannelChart("chartBreakdown", meta.items, state.currencySymbol);
    } else if (view === "category") {
      Charts.renderHorizontalBarChart("chartBreakdown", meta.items, state.currencySymbol, "rgba(13, 110, 110, 0.82)", "rgba(55, 65, 81, 0.50)");
    } else {
      Charts.renderHorizontalBarChart("chartBreakdown", meta.items, state.currencySymbol, "rgba(2, 132, 199, 0.78)", "rgba(13, 110, 110, 0.62)");
    }

    const wrap = el("breakdownTableWrap");
    if (view === "channel" && meta.items.length > 0) {
      const totalNet = meta.items.reduce((s, x) => s + Math.max(0, x.net_sales), 0);
      wrap.hidden = false;
      const hintText = state.filters.channel !== "ALL"
        ? `Filtered to ${escapeHtml(state.filters.channel)} — click the highlighted row to show all channels.`
        : "Click any platform row to filter the entire dashboard.";
      wrap.innerHTML = `<div class="channel-table-hint">${hintText}</div>
        <div class="table-wrap"><table><thead><tr><th>Platform</th><th class="num">Share</th><th class="num">Net Sales</th><th class="num">Profit</th><th class="num">Orders</th><th class="num">AOV</th><th class="num">Return %</th></tr></thead><tbody>${meta.items
        .map((c) => {
          const share = totalNet > 0 ? Math.max(0, c.net_sales) / totalNet : 0;
          const isSel = state.filters.channel === c.name;
          return `<tr class="is-clickable ${isSel ? "is-selected" : ""}" data-filter-channel="${escapeHtml(c.name)}" title="Click to filter by ${escapeHtml(c.name)}">
            <td class="cell-strong">${escapeHtml(c.name)}</td>
            <td class="num"><span class="share-bar-cell"><span class="share-mini"><span style="width:${Math.round(share * 100)}%"></span></span>${fmtPct(share, 1)}</span></td>
            <td class="num">${fmtMoney(c.net_sales)}</td>
            <td class="num">${fmtMoney(c.profit)}</td>
            <td class="num">${fmtInt(c.orders)}</td>
            <td class="num">${fmtMoneyExact(c.aov)}</td>
            <td class="num">${fmtPct(c.return_rate, 1)}</td>
          </tr>`;
        })
        .join("")}</tbody></table></div>`;
      wrap.querySelectorAll("[data-filter-channel]").forEach((row) => {
        row.addEventListener("click", () => {
          const ch = row.dataset.filterChannel;
          const next = state.filters.channel === ch ? "ALL" : ch;
          state.filters.channel = next;
          el("filterChannel").value = next;
          renderAll();
        });
      });
    } else {
      wrap.hidden = true;
      wrap.innerHTML = "";
    }

    const retItems = state.returnView === "category" ? analysis.categories : analysis.channels;
    Charts.renderReturnRateChart("chartReturnRate", retItems, analysis.kpis.return_rate);
    document.querySelectorAll("[data-return-view]").forEach((b) => b.classList.toggle("active", b.dataset.returnView === state.returnView));
  }

  function buildProductRowsHtml(list) {
    if (!list.length) return `<tr><td colspan="5" class="empty-state">No products match this selection.</td></tr>`;
    return list
      .map((p) => `<tr>
        <td><span class="cell-strong">${escapeHtml(p.product)}</span><span class="cell-sub">${escapeHtml(p.category)} · ${escapeHtml(p.sku)}</span></td>
        <td class="num">${fmtInt(p.delivered_units)}</td>
        <td class="num cell-strong">${fmtMoney(p.net_sales)}</td>
        <td class="num">${fmtMoney(p.profit)}<span class="cell-sub">${fmtPct(p.profit_margin, 0)} margin</span></td>
        <td class="num">${fmtPct(p.return_rate, 1)}</td>
      </tr>`)
      .join("");
  }

  function renderProducts(analysis) {
    el("topProductsBody").innerHTML = buildProductRowsHtml(analysis.topProducts);
    el("bottomProductsBody").innerHTML = buildProductRowsHtml(analysis.bottomProducts);
    el("allProductsWrap").hidden = !state.showAllProducts;
    el("btnToggleAllProducts").textContent = state.showAllProducts ? "Hide full list" : `Show all ${fmtInt(analysis.products.length)} products`;
    if (state.showAllProducts) el("allProductsBody").innerHTML = buildProductRowsHtml(analysis.products);
  }

  function renderDataQuality() {
    const q = state.quality || { raw_rows: 0, clean_rows: 0, fixed_rows: 0, excluded_rows: 0, total_issues: 0, category_counts: {}, issues: [], multi_source: false };
    el("dqTabBadge").textContent = fmtInt(q.total_issues);
    el("dqRaw").textContent = fmtInt(q.raw_rows);
    el("dqClean").textContent = fmtInt(q.clean_rows);
    el("dqFixed").textContent = fmtInt(q.fixed_rows);
    el("dqExcluded").textContent = fmtInt(q.excluded_rows);

    const chips = Object.entries(q.category_counts || {}).sort((a, b) => b[1] - a[1]);
    el("dqReasonChips").innerHTML = chips.length === 0
      ? `<span class="reason-chip"><strong>0</strong> issues detected</span>`
      : chips.map(([lbl, cnt]) => `<span class="reason-chip"><span>${escapeHtml(lbl)}</span><strong>${fmtInt(cnt)}</strong></span>`).join("");

    document.querySelectorAll("[data-dq-filter]").forEach((b) => b.classList.toggle("active", b.dataset.dqFilter === state.dqFilter));

    const isMulti = Boolean(q.multi_source);
    el("dqTableHead").innerHTML = isMulti
      ? `<tr><th>Source File</th><th class="num">Row #</th><th>Order ID</th><th>Action</th><th>Reason / Change Made</th></tr>`
      : `<tr><th class="num">Row #</th><th>Order ID</th><th>Action</th><th>Reason / Change Made</th></tr>`;

    const query = state.dqSearch.trim().toLowerCase();
    const filtered = (q.issues || []).filter((iss) => {
      if (state.dqFilter !== "ALL" && iss.action !== state.dqFilter) return false;
      if (!query) return true;
      return (
        String(iss.row_number).includes(query) ||
        (iss.source_name || "").toLowerCase().includes(query) ||
        iss.order_id.toLowerCase().includes(query) ||
        iss.reason_text.toLowerCase().includes(query) ||
        iss.action.toLowerCase().includes(query)
      );
    });

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / DQ_PAGE_SIZE));
    if (state.dqPage > totalPages) state.dqPage = totalPages;
    const startIdx = state.dqShowAll ? 0 : (state.dqPage - 1) * DQ_PAGE_SIZE;
    const pageItems = state.dqShowAll ? filtered : filtered.slice(startIdx, startIdx + DQ_PAGE_SIZE);

    if (total === 0) {
      el("dqTableBody").innerHTML = `<tr><td colspan="${isMulti ? 5 : 4}" class="empty-state">No matching data quality entries.</td></tr>`;
    } else {
      el("dqTableBody").innerHTML = pageItems
        .map((iss) => `<tr>
          ${isMulti ? `<td class="cell-strong">${escapeHtml(iss.source_name || "—")}</td>` : ""}
          <td class="num cell-strong">${fmtInt(iss.row_number)}</td>
          <td class="tabular">${escapeHtml(iss.order_id)}</td>
          <td><span class="action-badge ${iss.action === "Fixed" ? "fixed" : "excluded"}">${escapeHtml(iss.action)}</span></td>
          <td>${escapeHtml(iss.reason_text)}</td>
        </tr>`)
        .join("");
    }

    el("dqPaginationInfo").textContent = `Showing ${fmtInt(total === 0 ? 0 : startIdx + 1)}–${fmtInt(state.dqShowAll ? total : Math.min(total, startIdx + DQ_PAGE_SIZE))} of ${fmtInt(total)} flagged rows`;
    el("dqPrev").disabled = state.dqShowAll || state.dqPage <= 1;
    el("dqNext").disabled = state.dqShowAll || state.dqPage >= totalPages;
    el("dqToggleAll").textContent = state.dqShowAll ? `Paginate (${DQ_PAGE_SIZE}/page)` : `Show all (${fmtInt(total)})`;
    el("dqToggleAll").hidden = total <= DQ_PAGE_SIZE;
  }

  function renderMetricDefinitions() {
    el("metricDefsGrid").innerHTML = Engine.METRIC_DEFINITIONS.map(
      (d) => `<div class="def-card"><h4>${escapeHtml(d.name)}</h4><span class="def-formula">${escapeHtml(d.formula)}</span><p>${escapeHtml(d.explanation)}</p></div>`
    ).join("");
  }

  function renderAll() {
    const filteredRows = Engine.filterRows(state.cleanRows, state.filters);
    const analysis = Engine.analyzeDataset(filteredRows, {
      currencySymbol: state.currencySymbol,
      quality: state.quality,
    });
    state.analysis = analysis;

    el("activeRowCount").textContent = `${fmtInt(filteredRows.length)} valid order lines`;
    renderKPIs(analysis.kpis);
    renderTakeaways(analysis.insights);
    if (state.activeTab === "overview") renderOverviewCharts(analysis);
    renderProducts(analysis);
    renderDataQuality();
  }

  /* ========= Upload Modal & Multi-Platform Presets ========= */
  function openUploadModal(mode) {
    state.pendingMode = mode || "replace";
    state.pendingUploads = [];
    state.activeMappingIdx = 0;
    state.mapperExpanded = false;
    state.lastParseWarning = "";
    if (mode === "append") {
      el("uploadModalTitle").textContent = "Add another platform file";
    } else if (mode === "combine") {
      el("uploadModalTitle").textContent = "Upload & combine your store files";
    } else {
      el("uploadModalTitle").textContent = "Upload your store sales files";
    }
    el("uploadModal").hidden = false;
    el("uploadError").hidden = true;
    el("batchQueueWrap").hidden = true;
    el("batchQueueWrap").innerHTML = "";
    el("mapperSection").hidden = true;
    el("mapperStatusStrip").hidden = true;
    el("mapperTableWrap").hidden = true;
    el("btnApplyMapping").textContent = "Build my dashboard";
    el("btnApplyMapping").disabled = true;
    el("btnAddToReport").textContent = "Add to dashboard";
    el("btnAddToReport").disabled = true;
    el("btnAddToReport").hidden = state.sourceMode !== "upload";
    el("fileInput").value = "";
    document.body.style.overflow = "hidden";
  }

  function closeUploadModal() {
    el("uploadModal").hidden = true;
    document.body.style.overflow = "";
  }

  function showUploadError(msg) {
    const box = el("uploadError");
    box.hidden = !msg;
    box.textContent = msg || "";
  }

  function isUploadItemValid(item) {
    return item && Parser.validateMapping(item.mapping).valid && item.rows.length > 0;
  }

  function renderBatchAndMapper() {
    const uploads = state.pendingUploads;
    if (!uploads || uploads.length === 0) {
      el("batchQueueWrap").hidden = true;
      el("batchQueueWrap").innerHTML = "";
      el("mapperSection").hidden = true;
      el("btnApplyMapping").textContent = "Build my dashboard";
      el("btnApplyMapping").disabled = true;
      el("btnAddToReport").textContent = "Add to dashboard";
      el("btnAddToReport").disabled = true;
      return;
    }

    if (state.activeMappingIdx >= uploads.length) state.activeMappingIdx = 0;
    const queueWrap = el("batchQueueWrap");
    if (uploads.length > 1) {
      queueWrap.hidden = false;
      queueWrap.innerHTML =
        `<div class="batch-queue-label">Staged files (${uploads.length}) — click any file to check its platform name or columns:</div>` +
        uploads
          .map((item, idx) => {
            const valid = isUploadItemValid(item);
            const active = idx === state.activeMappingIdx;
            return `<div class="batch-file-chip ${active ? "is-active" : ""} ${valid ? "" : "is-invalid"}">
              <button type="button" class="batch-chip-main" data-batch-select="${idx}">
                <span class="batch-chip-name" title="${escapeHtml(item.fileName)}">${escapeHtml(item.fileName)}</span>
                <span class="batch-chip-meta">${fmtInt(item.rows.length)} rows</span>
                <span class="batch-chip-status">${valid ? "Ready" : "Map columns"}</span>
              </button>
              <button type="button" class="batch-chip-remove" data-batch-remove="${idx}" aria-label="Remove ${escapeHtml(item.fileName)}">&times;</button>
            </div>`;
          })
          .join("");
      queueWrap.querySelectorAll("[data-batch-select]").forEach((btn) => {
        btn.addEventListener("click", () => {
          state.activeMappingIdx = Number(btn.dataset.batchSelect);
          const selItem = state.pendingUploads[state.activeMappingIdx];
          state.mapperExpanded = !isUploadItemValid(selItem);
          renderBatchAndMapper();
        });
      });
      queueWrap.querySelectorAll("[data-batch-remove]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const rmIdx = Number(btn.dataset.batchRemove);
          state.pendingUploads.splice(rmIdx, 1);
          if (state.activeMappingIdx >= state.pendingUploads.length) {
            state.activeMappingIdx = Math.max(0, state.pendingUploads.length - 1);
          }
          renderBatchAndMapper();
        });
      });
    } else {
      queueWrap.hidden = true;
      queueWrap.innerHTML = "";
    }

    const p = uploads[state.activeMappingIdx];
    el("presetBadge").textContent = `Detected: ${p.preset.label}`;
    el("mapperMeta").textContent = `${p.headers.length} columns · ${fmtInt(p.rows.length)} rows in "${p.fileName}"${p.delimLabel ? ` (${p.delimLabel})` : ""}${p.sheetName ? ` (sheet: ${p.sheetName})` : ""}`;

    el("importChannel").value = p.channelName;
    el("importDateOrder").value = p.dateOrder;
    el("importPriceMode").value = p.priceMode;

    const optsBase = `<option value="-1">— Not mapped —</option>`;
    const headerOptions = p.headers.map((h, idx) => `<option value="${idx}">${escapeHtml(h || `(Column ${idx + 1})`)}</option>`).join("");
    const validation = Parser.validateMapping(p.mapping);
    const missingSet = new Set(validation.missing.map((f) => f.key));
    const matchedCount = Parser.CANONICAL_FIELDS.filter((f) => p.mapping[f.key] >= 0).length;

    const showTable = !validation.valid || state.mapperExpanded;
    el("mapperStatusStrip").hidden = !validation.valid;
    if (validation.valid) {
      el("mapperStatusText").textContent = `✓ Columns matched automatically (${matchedCount} of ${Parser.CANONICAL_FIELDS.length} fields mapped). Ready to build your report.`;
    }
    el("mapperTableWrap").hidden = !showTable;
    el("btnToggleMapper").textContent = showTable ? "Hide column mapping" : "Review or edit columns";

    el("mapperBody").innerHTML = Parser.CANONICAL_FIELDS.map((field) => {
      const selectedIdx = p.mapping[field.key];
      const previews = selectedIdx >= 0
        ? p.rows.slice(0, 3).map((r) => String(r[selectedIdx] == null ? "" : r[selectedIdx]).trim()).filter(Boolean).join(" · ")
        : "";
      return `<tr>
        <td><span class="cell-strong">${escapeHtml(field.label)} ${field.required ? '<span class="req-star">*</span>' : ""}</span><span class="cell-sub">${escapeHtml(field.hint)}</span></td>
        <td><select class="mapper-select ${missingSet.has(field.key) ? "is-missing" : ""}" data-map-field="${escapeHtml(field.key)}">${optsBase}${headerOptions}</select></td>
        <td><div class="sample-preview" title="${escapeHtml(previews)}">${escapeHtml(previews || (selectedIdx >= 0 ? "(blank)" : "—"))}</div></td>
      </tr>`;
    }).join("");

    document.querySelectorAll("[data-map-field]").forEach((sel) => {
      sel.value = String(p.mapping[sel.dataset.mapField]);
      sel.addEventListener("change", () => {
        p.mapping[sel.dataset.mapField] = Number(sel.value);
        renderBatchAndMapper();
      });
    });

    const invalidItems = uploads.filter((item) => !isUploadItemValid(item));
    const allValid = invalidItems.length === 0;
    if (!allValid) {
      const msgs = invalidItems.map((item) => {
        const v = Parser.validateMapping(item.mapping);
        if (!v.valid) {
          return `"${item.fileName}" is missing required column${v.missing.length > 1 ? "s" : ""}: ${v.missing.map((f) => f.label).join(", ")}.`;
        }
        return `"${item.fileName}" has column headers but zero order rows.`;
      });
      showUploadError(msgs.join(" "));
    } else if (state.lastParseWarning) {
      showUploadError(state.lastParseWarning);
    } else {
      showUploadError("");
    }

    const n = uploads.length;
    el("btnApplyMapping").textContent = n > 1 ? `Combine ${n} platforms` : "Build my dashboard";
    el("btnAddToReport").textContent = n > 1 ? `Add ${n} platforms` : "Add to dashboard";
    el("btnApplyMapping").disabled = !allValid;
    el("btnAddToReport").disabled = !allValid;
    el("btnAddToReport").hidden = state.sourceMode !== "upload";
    el("mapperSection").hidden = false;
  }

  async function handleFilesSelected(fileList) {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    showUploadError("");
    state.lastParseWarning = "";
    state.pendingUploads = [];
    state.activeMappingIdx = 0;
    el("batchQueueWrap").hidden = true;
    el("mapperSection").hidden = true;
    el("btnApplyMapping").disabled = true;
    el("btnAddToReport").disabled = true;

    const loaded = [];
    const errors = [];

    for (const file of files) {
      const lower = file.name.toLowerCase();
      const isDelimited = lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt") || file.type === "text/csv";
      const isExcel = lower.endsWith(".xlsx") || lower.endsWith(".xls");

      if (!isDelimited && !isExcel) {
        errors.push(`"${file.name}": unsupported file type (use .csv, .tsv, .txt, .xlsx, or .xls).`);
        continue;
      }
      if (file.size === 0) {
        errors.push(`"${file.name}": file is empty (0 bytes).`);
        continue;
      }

      try {
        let parsed, sheetName = "", delimLabel = "";
        if (isDelimited) {
          const text = await file.text();
          parsed = Parser.parseCSV(text);
          delimLabel = parsed.delimiter === "\t" ? "tab-separated" : parsed.delimiter === ";" ? "semicolon-separated" : "comma-separated";
        } else {
          const buf = await file.arrayBuffer();
          parsed = Parser.parseWorkbook(buf, window.XLSX);
          sheetName = parsed.selectedSheet || "";
        }
        if (parsed.error) {
          errors.push(`"${file.name}": ${parsed.error}`);
          continue;
        }

        const mapping = Parser.autoMatchColumns(parsed.headers);
        const preset = Parser.detectPlatformPreset(parsed.headers, file.name);
        const dateOrder = Parser.detectDateOrder(parsed.rows, mapping.order_date, preset.defaultDateOrder);
        const sniffedCurrency = Parser.detectCurrencySymbol(parsed.rows, mapping.unit_price);

        loaded.push({
          fileName: file.name,
          sheetName,
          delimLabel,
          headers: parsed.headers,
          rows: parsed.rows,
          mapping,
          preset,
          channelName: preset.defaultChannel || "Custom Store",
          dateOrder,
          priceMode: preset.defaultPriceMode || "unit",
          sniffedCurrency,
        });
      } catch (err) {
        errors.push(`"${file.name}": unable to read file in the browser (verify it is not corrupted or password-protected).`);
      }
    }

    state.pendingUploads = loaded;
    state.lastParseWarning = errors.length > 0 && loaded.length > 0 ? errors.join(" ") : "";

    if (loaded.length === 0) {
      showUploadError(errors.join(" ") || "No valid files were loaded.");
      return;
    }

    const firstInvalid = loaded.findIndex((item) => !isUploadItemValid(item));
    state.activeMappingIdx = firstInvalid >= 0 ? firstInvalid : 0;
    state.mapperExpanded = firstInvalid >= 0;
    renderBatchAndMapper();
  }

  function applyPendingUpload(appendMode) {
    const uploads = state.pendingUploads;
    if (!uploads || uploads.length === 0) return;
    if (uploads.some((item) => !isUploadItemValid(item))) return;

    const newSources = uploads.map((p) => {
      const channelName = String(p.channelName || "").trim() || p.preset.defaultChannel || "Unspecified";
      const dateOrder = p.dateOrder || "MDY";
      const priceMode = p.priceMode || "unit";
      const cleaned = Engine.cleanDataset(p.headers, p.rows, Object.assign({}, p.mapping), {
        sourceName: p.fileName,
        defaultChannel: channelName,
        dateOrder,
        priceMode,
      });
      return {
        id: nextSourceId++,
        fileName: p.fileName,
        presetLabel: p.preset.label,
        defaultChannel: channelName,
        sniffedCurrency: p.sniffedCurrency || "",
        cleanRows: cleaned.cleanRows,
        quality: cleaned.quality,
      };
    });

    if (!appendMode) {
      const distinctCurrencies = Array.from(
        new Set(newSources.map((s) => String(s.sniffedCurrency || "").trim()).filter(Boolean))
      );
      if (distinctCurrencies.length === 1) {
        const sym = distinctCurrencies[0];
        const optMatch = Array.from(el("filterCurrency").options).some((o) => o.value === sym);
        if (optMatch) {
          state.currencySymbol = sym;
          el("filterCurrency").value = sym;
        }
      }
      state.sourceMode = "upload";
      state.sources = newSources;
    } else if (state.sourceMode === "upload") {
      state.sources.push(...newSources);
    } else {
      state.sourceMode = "upload";
      state.sources = newSources;
    }

    closeUploadModal();
    rebuildActiveDataset();
    switchTab("overview");
    el("dashboard").scrollIntoView({ behavior: "smooth" });
  }

  async function loadSingleSampleData() {
    try {
      const resp = await fetch(SAMPLE_DATA_URL);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      const parsed = Parser.parseCSV(text);
      if (parsed.error) throw new Error(parsed.error);
      const mapping = Parser.autoMatchColumns(parsed.headers);
      const cleaned = Engine.cleanDataset(parsed.headers, parsed.rows, mapping, {
        sourceName: "sample_orders_fictional.csv",
        dateOrder: "MDY",
        priceMode: "unit",
      });
      state.sourceMode = "demo_single";
      state.currencySymbol = "$";
      el("filterCurrency").value = "$";
      state.sources = [{
        id: nextSourceId++,
        fileName: "sample_orders_fictional.csv",
        presetLabel: "Fictional Demo Store",
        defaultChannel: "Northpine Home & Goods",
        sniffedCurrency: "$",
        cleanRows: cleaned.cleanRows,
        quality: cleaned.quality,
      }];
      rebuildActiveDataset();
    } catch (err) {
      showDashboardAlert("Could not load the single-store fictional dataset. Upload your own CSV, TSV, or Excel export to get started.");
    }
  }

  async function loadMultiPlatformDemo(scrollAfter) {
    try {
      const fetched = await Promise.all(
        MULTI_DEMO_URLS.map(async (item) => {
          const resp = await fetch(item.url);
          if (!resp.ok) throw new Error(`HTTP ${resp.status} loading ${item.fileName}`);
          return { ...item, text: await resp.text() };
        })
      );
      const loaded = [];
      for (const src of fetched) {
        const parsed = Parser.parseCSV(src.text);
        if (parsed.error) continue;
        const mapping = Parser.autoMatchColumns(parsed.headers);
        const preset = Parser.detectPlatformPreset(parsed.headers, src.fileName);
        const dateOrder = Parser.detectDateOrder(parsed.rows, mapping.order_date, preset.defaultDateOrder);
        const sniffedCurrency = Parser.detectCurrencySymbol(parsed.rows, mapping.unit_price) || "₹";
        const channelName = src.channelOverride || preset.defaultChannel || "Custom Store";
        const cleaned = Engine.cleanDataset(parsed.headers, parsed.rows, mapping, {
          sourceName: src.fileName,
          defaultChannel: channelName,
          dateOrder,
          priceMode: preset.defaultPriceMode || "unit",
        });
        loaded.push({
          id: nextSourceId++,
          fileName: src.fileName,
          presetLabel: preset.label,
          defaultChannel: channelName,
          sniffedCurrency,
          cleanRows: cleaned.cleanRows,
          quality: cleaned.quality,
        });
      }
      if (loaded.length === 0) throw new Error("No demo files could be parsed.");
      state.sourceMode = "demo_multi";
      state.sources = loaded;
      state.currencySymbol = "₹";
      el("filterCurrency").value = "₹";
      closeUploadModal();
      rebuildActiveDataset();
      switchTab("overview");
      if (scrollAfter) el("dashboard").scrollIntoView({ behavior: "smooth" });
    } catch (err) {
      showDashboardAlert("Could not load the 4-platform demo files automatically. Upload your own CSV, TSV, or Excel exports to get started.");
    }
  }

  function bindEvents() {
    el("btnTryDemo").addEventListener("click", async () => {
      if (state.sourceMode !== "demo_multi" || state.sources.length < 4) {
        await loadMultiPlatformDemo(true);
      } else {
        switchTab("overview");
        el("dashboard").scrollIntoView({ behavior: "smooth" });
      }
    });
    el("btnOpenUploadNav").addEventListener("click", () => openUploadModal("combine"));
    el("btnOpenUploadHero").addEventListener("click", () => openUploadModal("combine"));
    el("btnAddPlatform").addEventListener("click", () => openUploadModal(state.sourceMode === "upload" ? "append" : "combine"));
    el("btnSwitchDemo").addEventListener("click", () => {
      if (state.sourceMode === "demo_multi" && state.sources.length >= 4) {
        loadSingleSampleData();
      } else {
        loadMultiPlatformDemo(false);
      }
    });
    el("btnTryMultiDemoModal").addEventListener("click", () => loadMultiPlatformDemo(true));

    el("btnTemplateHero").addEventListener("click", () => Exporter.downloadTemplateCSV());
    el("btnTemplateCsv").addEventListener("click", () => Exporter.downloadTemplateCSV());
    el("btnTemplateXlsx").addEventListener("click", () => Exporter.downloadTemplateXLSX(window.XLSX));

    el("btnToggleMapper").addEventListener("click", () => {
      state.mapperExpanded = !state.mapperExpanded;
      renderBatchAndMapper();
    });

    // Tabs
    document.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => switchTab(btn.dataset.tab));
    });

    // Filters
    el("filterStart").addEventListener("change", (e) => {
      state.filters.startDate = e.target.value;
      document.querySelectorAll("[data-range]").forEach((b) => b.classList.remove("active"));
      renderAll();
    });
    el("filterEnd").addEventListener("change", (e) => {
      state.filters.endDate = e.target.value;
      document.querySelectorAll("[data-range]").forEach((b) => b.classList.remove("active"));
      renderAll();
    });
    el("filterCategory").addEventListener("change", (e) => { state.filters.category = e.target.value; renderAll(); });
    el("filterChannel").addEventListener("change", (e) => { state.filters.channel = e.target.value; renderAll(); });
    el("filterCurrency").addEventListener("change", (e) => { state.currencySymbol = e.target.value; renderAll(); });
    document.querySelectorAll("[data-range]").forEach((btn) => btn.addEventListener("click", () => applyQuickRange(btn.dataset.range)));
    el("btnResetFilters").addEventListener("click", () => {
      state.filters.category = "ALL";
      state.filters.channel = "ALL";
      el("filterCategory").value = "ALL";
      el("filterChannel").value = "ALL";
      applyQuickRange("full");
    });

    // Excel export
    el("btnDownloadExcel").addEventListener("click", () => {
      if (!state.analysis) return;
      const datasetLabel = state.sourceMode === "demo_single"
        ? "Fictional Single-Store Demo — Northpine Home & Goods"
        : state.sourceMode === "demo_multi"
        ? `Fictional 4-Platform Demo — Northpine Everyday (${state.sources.map((s) => s.defaultChannel).join(", ")})`
        : state.sources.map((s) => s.fileName).join(", ");
      const filterLabel = `${state.filters.startDate || "all"} to ${state.filters.endDate || "all"} · ${state.filters.category} · ${state.filters.channel}`;
      Exporter.downloadExcelReport(state.analysis, state.quality, { currencySymbol: state.currencySymbol, datasetLabel, filterLabel }, window.XLSX);
    });

    // Chart switches
    el("btnToggleMonthlyTable").addEventListener("click", () => {
      state.showMonthlyTable = !state.showMonthlyTable;
      renderMonthlyTable(state.analysis ? state.analysis.monthly : []);
    });
    document.querySelectorAll("[data-breakdown]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.breakdownView = btn.dataset.breakdown;
        if (state.analysis) renderOverviewCharts(state.analysis);
      });
    });
    document.querySelectorAll("[data-return-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.returnView = btn.dataset.returnView;
        if (state.analysis) renderOverviewCharts(state.analysis);
      });
    });

    // Products toggle
    el("btnToggleAllProducts").addEventListener("click", () => {
      state.showAllProducts = !state.showAllProducts;
      if (state.analysis) renderProducts(state.analysis);
    });

    // Data quality controls
    document.querySelectorAll("[data-dq-filter]").forEach((btn) => {
      btn.addEventListener("click", () => { state.dqFilter = btn.dataset.dqFilter; state.dqPage = 1; renderDataQuality(); });
    });
    el("dqSearch").addEventListener("input", (e) => { state.dqSearch = e.target.value; state.dqPage = 1; renderDataQuality(); });
    el("dqPrev").addEventListener("click", () => { if (state.dqPage > 1) { state.dqPage -= 1; renderDataQuality(); } });
    el("dqNext").addEventListener("click", () => { state.dqPage += 1; renderDataQuality(); });
    el("dqToggleAll").addEventListener("click", () => { state.dqShowAll = !state.dqShowAll; state.dqPage = 1; renderDataQuality(); });

    // Modal controls
    el("btnCloseModal").addEventListener("click", closeUploadModal);
    el("btnCancelModal").addEventListener("click", closeUploadModal);
    el("uploadModal").addEventListener("click", (e) => { if (e.target === el("uploadModal")) closeUploadModal(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !el("uploadModal").hidden) closeUploadModal(); });

    const dz = el("dropzone"), fi = el("fileInput");
    dz.addEventListener("click", () => fi.click());
    dz.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fi.click(); } });
    fi.addEventListener("change", (e) => handleFilesSelected(e.target.files));
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("is-dragover"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("is-dragover"));
    dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("is-dragover"); handleFilesSelected(e.dataTransfer && e.dataTransfer.files); });

    el("importChannel").addEventListener("input", (e) => {
      const active = state.pendingUploads[state.activeMappingIdx];
      if (active) active.channelName = e.target.value;
    });
    el("importDateOrder").addEventListener("change", (e) => {
      const active = state.pendingUploads[state.activeMappingIdx];
      if (active) active.dateOrder = e.target.value;
    });
    el("importPriceMode").addEventListener("change", (e) => {
      const active = state.pendingUploads[state.activeMappingIdx];
      if (active) active.priceMode = e.target.value;
    });

    el("btnApplyMapping").addEventListener("click", () => applyPendingUpload(false));
    el("btnAddToReport").addEventListener("click", () => applyPendingUpload(true));
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderMetricDefinitions();
    bindEvents();
    loadMultiPlatformDemo(false);
  });
})();
