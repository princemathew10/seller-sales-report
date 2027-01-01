(function () {
  "use strict";

  const Parser = window.SellerParser;
  const Engine = window.SellerEngine;
  const Exporter = window.SellerExporter;
  const Charts = window.SellerCharts;

  const SAMPLE_DATA_URL = "./data/sample_orders_fictional.csv";
  const DQ_PAGE_SIZE = 25;

  const state = {
    sourceMode: "sample", // "sample" | "upload"
    sources: [], // [{ id, fileName, presetLabel, defaultChannel, cleanRows, quality }]
    cleanRows: [],
    quality: null,
    analysis: null,
    dateBounds: { min: "", max: "" },
    filters: { startDate: "", endDate: "", category: "ALL", channel: "ALL" },
    currencySymbol: "$",
    activeTab: "overview", // "overview" | "products" | "quality" | "metrics"
    breakdownView: "channel", // "channel" | "category" | "region"
    returnView: "channel", // "channel" | "category"
    showMonthlyTable: false,
    showAllProducts: false,
    dqFilter: "ALL",
    dqSearch: "",
    dqPage: 1,
    dqShowAll: false,
    pendingUpload: null,
    pendingMode: "replace", // "replace" | "append"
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
    const text = el("bannerText");
    const pills = el("sourcePills");
    const addBtn = el("btnAddPlatform");
    const backBtn = el("btnBackToSample");
    const costNotice = el("costNotice");

    if (state.sourceMode === "sample") {
      banner.classList.remove("is-custom");
      text.innerHTML = `<strong>Viewing fictional sample data</strong> — Northpine Home &amp; Goods (${fmtInt(state.quality.raw_rows)} rows, 12 months, with deliberate data issues to showcase cleanup). Processed locally; <strong>no data is uploaded to any server</strong>.`;
      pills.hidden = true;
      pills.innerHTML = "";
      addBtn.hidden = true;
      backBtn.hidden = true;
      costNotice.hidden = true;
    } else {
      banner.classList.add("is-custom");
      const countLabel = state.sources.length > 1 ? `${state.sources.length} platform files combined` : state.sources[0].fileName;
      text.innerHTML = `<strong>Your multi-platform report:</strong> ${escapeHtml(countLabel)} (${fmtInt(state.quality.raw_rows)} rows read, ${fmtInt(state.cleanRows.length)} valid). Processed locally — <strong>no data is uploaded to any server</strong>.`;
      pills.hidden = false;
      pills.innerHTML = state.sources
        .map(
          (src) => `<span class="source-pill">
            <span>${escapeHtml(src.fileName)} · ${fmtInt(src.cleanRows.length)} valid</span>
            <button type="button" data-remove-src="${src.id}" aria-label="Remove ${escapeHtml(src.fileName)}">&times;</button>
          </span>`
        )
        .join("");
      pills.querySelectorAll("[data-remove-src]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const id = Number(btn.dataset.removeSrc);
          state.sources = state.sources.filter((s) => s.id !== id);
          if (state.sources.length === 0) {
            loadSampleData();
          } else {
            rebuildActiveDataset();
          }
        });
      });
      addBtn.hidden = false;
      backBtn.hidden = false;

      const notes = [];
      if (state.quality.missing_cost_column) {
        notes.push(`Unit cost column was omitted in ${(state.quality.missing_cost_sources || []).join(", ")}, so cost defaulted to 0 for those rows (Profit reflects revenue after discounts & returns until unit costs are provided).`);
      }
      if (state.quality.assumed_delivered_status) {
        notes.push(`Order status column was omitted in ${(state.quality.assumed_status_sources || []).join(", ")}, so rows were treated as delivered.`);
      }
      costNotice.hidden = notes.length === 0;
      costNotice.textContent = notes.join(" ");
    }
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
      wrap.hidden = false;
      wrap.innerHTML = `<div class="table-wrap"><table><thead><tr><th>Platform</th><th class="num">Net Sales</th><th class="num">Orders</th><th class="num">AOV</th><th class="num">Return %</th></tr></thead><tbody>${meta.items
        .map((c) => `<tr><td class="cell-strong">${escapeHtml(c.name)}</td><td class="num">${fmtMoney(c.net_sales)}</td><td class="num">${fmtInt(c.orders)}</td><td class="num">${fmtMoneyExact(c.aov)}</td><td class="num">${fmtPct(c.return_rate, 1)}</td></tr>`)
        .join("")}</tbody></table></div>`;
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
    state.pendingUpload = null;
    el("uploadModalTitle").textContent = mode === "append" ? "Add another platform export" : "Upload marketplace CSV, TSV, or Excel export";
    el("uploadModal").hidden = false;
    el("uploadError").hidden = true;
    el("mapperSection").hidden = true;
    el("btnApplyMapping").disabled = true;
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

  function buildMappingTable() {
    const p = state.pendingUpload;
    if (!p) return;

    el("presetBadge").textContent = `Detected: ${p.preset.label}`;
    el("mapperMeta").textContent = `${p.headers.length} columns · ${fmtInt(p.rows.length)} rows in "${p.fileName}"${p.delimLabel ? ` (${p.delimLabel})` : ""}${p.sheetName ? ` (sheet: ${p.sheetName})` : ""}`;

    el("importChannel").value = p.channelName;
    el("importDateOrder").value = p.dateOrder;
    el("importPriceMode").value = p.priceMode;

    const optsBase = `<option value="-1">— Not mapped —</option>`;
    const headerOptions = p.headers.map((h, idx) => `<option value="${idx}">${escapeHtml(h || `(Column ${idx + 1})`)}</option>`).join("");
    const validation = Parser.validateMapping(p.mapping);
    const missingSet = new Set(validation.missing.map((f) => f.key));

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
        buildMappingTable();
      });
    });

    const canSubmit = validation.valid && p.rows.length > 0;
    if (!validation.valid) {
      showUploadError(`Please map the missing required column${validation.missing.length > 1 ? "s" : ""}: ${validation.missing.map((f) => f.label).join(", ")}.`);
    } else if (p.rows.length === 0) {
      showUploadError("This file has column headers but zero order rows.");
    } else {
      showUploadError("");
    }
    el("btnApplyMapping").disabled = !canSubmit;
    el("btnAddToReport").disabled = !canSubmit;
    el("btnAddToReport").hidden = state.sourceMode !== "upload";
    el("mapperSection").hidden = false;
  }

  async function handleFileSelected(file) {
    if (!file) return;
    showUploadError("");
    state.pendingUpload = null;
    el("mapperSection").hidden = true;
    el("btnApplyMapping").disabled = true;
    el("btnAddToReport").disabled = true;

    const lower = file.name.toLowerCase();
    const isDelimited = lower.endsWith(".csv") || lower.endsWith(".tsv") || lower.endsWith(".txt") || file.type === "text/csv";
    const isExcel = lower.endsWith(".xlsx") || lower.endsWith(".xls");

    if (!isDelimited && !isExcel) {
      showUploadError("Unsupported file type. Upload a .csv, .tsv, .txt, .xlsx, or .xls file.");
      return;
    }
    if (file.size === 0) {
      showUploadError("The selected file is empty (0 bytes).");
      return;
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
      if (parsed.error) { showUploadError(parsed.error); return; }

      const mapping = Parser.autoMatchColumns(parsed.headers);
      const preset = Parser.detectPlatformPreset(parsed.headers, file.name);
      const dateOrder = Parser.detectDateOrder(parsed.rows, mapping.order_date, preset.defaultDateOrder);
      const sniffedCurrency = Parser.detectCurrencySymbol(parsed.rows, mapping.unit_price);

      state.pendingUpload = {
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
      };
      buildMappingTable();
    } catch (err) {
      showUploadError("Unable to read this file in the browser. Verify it is not corrupted or password-protected.");
    }
  }

  function applyPendingUpload(appendMode) {
    const p = state.pendingUpload;
    if (!p || !Parser.validateMapping(p.mapping).valid) return;

    const channelName = el("importChannel").value.trim() || p.preset.defaultChannel || "Unspecified";
    const dateOrder = el("importDateOrder").value;
    const priceMode = el("importPriceMode").value;

    const cleaned = Engine.cleanDataset(p.headers, p.rows, Object.assign({}, p.mapping), {
      sourceName: p.fileName,
      defaultChannel: channelName,
      dateOrder,
      priceMode,
    });

    const newSource = {
      id: nextSourceId++,
      fileName: p.fileName,
      presetLabel: p.preset.label,
      defaultChannel: channelName,
      cleanRows: cleaned.cleanRows,
      quality: cleaned.quality,
    };

    if (!appendMode && p.sniffedCurrency) {
      const optMatch = Array.from(el("filterCurrency").options).some((o) => o.value === p.sniffedCurrency);
      if (optMatch) {
        state.currencySymbol = p.sniffedCurrency;
        el("filterCurrency").value = p.sniffedCurrency;
      }
    }

    if (appendMode && state.sourceMode === "upload") {
      state.sources.push(newSource);
    } else {
      state.sourceMode = "upload";
      state.sources = [newSource];
    }

    closeUploadModal();
    rebuildActiveDataset();
    switchTab("overview");
    el("dashboard").scrollIntoView({ behavior: "smooth" });
  }

  async function loadSampleData() {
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
      state.sourceMode = "sample";
      state.currencySymbol = "$";
      el("filterCurrency").value = "$";
      state.sources = [{
        id: nextSourceId++,
        fileName: "sample_orders_fictional.csv",
        presetLabel: "Fictional Demo Store",
        defaultChannel: "Unspecified",
        cleanRows: cleaned.cleanRows,
        quality: cleaned.quality,
      }];
      rebuildActiveDataset();
    } catch (err) {
      showDashboardAlert("Could not load the sample dataset automatically. Upload your own CSV, TSV, or Excel export to get started.");
    }
  }

  function bindEvents() {
    el("btnTryDemo").addEventListener("click", async () => {
      if (state.sourceMode !== "sample") await loadSampleData();
      switchTab("overview");
      el("dashboard").scrollIntoView({ behavior: "smooth" });
    });
    el("btnOpenUploadNav").addEventListener("click", () => openUploadModal("replace"));
    el("btnOpenUploadHero").addEventListener("click", () => openUploadModal("replace"));
    el("btnAddPlatform").addEventListener("click", () => openUploadModal("append"));
    el("btnBackToSample").addEventListener("click", loadSampleData);

    el("btnTemplateHero").addEventListener("click", () => Exporter.downloadTemplateCSV());
    el("btnTemplateCsv").addEventListener("click", () => Exporter.downloadTemplateCSV());
    el("btnTemplateXlsx").addEventListener("click", () => Exporter.downloadTemplateXLSX(window.XLSX));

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
      const datasetLabel = state.sourceMode === "sample"
        ? "Fictional Sample Data — Northpine Home & Goods"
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
    fi.addEventListener("change", (e) => handleFileSelected(e.target.files && e.target.files[0]));
    dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("is-dragover"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("is-dragover"));
    dz.addEventListener("drop", (e) => { e.preventDefault(); dz.classList.remove("is-dragover"); handleFileSelected(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]); });

    el("btnApplyMapping").addEventListener("click", () => applyPendingUpload(false));
    el("btnAddToReport").addEventListener("click", () => applyPendingUpload(true));
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderMetricDefinitions();
    bindEvents();
    loadSampleData();
  });
})();
