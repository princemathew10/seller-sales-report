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
    datasetLabel: "Fictional Sample Data — Northpine Home & Goods (Demo Store)",
    rawHeaders: [],
    rawRows: [],
    mapping: {},
    cleanRows: [],
    quality: null,
    analysis: null,
    dateBounds: { min: "", max: "" },
    filters: {
      startDate: "",
      endDate: "",
      category: "ALL",
      channel: "ALL",
    },
    currencySymbol: "$",
    returnView: "category", // "category" | "channel"
    showMonthlyTable: false,
    showAllProducts: false,
    dqFilter: "ALL", // "ALL" | "Fixed" | "Excluded"
    dqSearch: "",
    dqPage: 1,
    dqShowAll: false,
    // Pending upload inside modal before user confirms column mapping
    pendingUpload: null,
  };

  function el(id) {
    return document.getElementById(id);
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function fmtMoney(v) {
    const num = Number(v || 0);
    const abs = Math.abs(num);
    const str = abs.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    return num < 0 ? `-${state.currencySymbol}${str}` : `${state.currencySymbol}${str}`;
  }

  function fmtMoneyExact(v) {
    const num = Number(v || 0);
    const abs = Math.abs(num);
    const str = abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return num < 0 ? `-${state.currencySymbol}${str}` : `${state.currencySymbol}${str}`;
  }

  function fmtPct(v, digits = 1) {
    return `${(Number(v || 0) * 100).toFixed(digits)}%`;
  }

  function fmtInt(v) {
    return Number(v || 0).toLocaleString("en-US");
  }

  function showDashboardAlert(message) {
    const box = el("dashboardAlert");
    if (!box) return;
    if (!message) {
      box.hidden = true;
      box.textContent = "";
    } else {
      box.hidden = false;
      box.textContent = message;
    }
  }

  function populateFilterDropdowns() {
    const categories = Array.from(new Set(state.cleanRows.map((r) => r.category))).sort((a, b) => a.localeCompare(b));
    const channels = Array.from(new Set(state.cleanRows.map((r) => r.channel))).sort((a, b) => a.localeCompare(b));

    const catSelect = el("filterCategory");
    catSelect.innerHTML = `<option value="ALL">All Categories</option>` +
      categories.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    catSelect.value = categories.includes(state.filters.category) ? state.filters.category : "ALL";
    state.filters.category = catSelect.value;

    const chanSelect = el("filterChannel");
    chanSelect.innerHTML = `<option value="ALL">All Channels</option>` +
      channels.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
    chanSelect.value = channels.includes(state.filters.channel) ? state.filters.channel : "ALL";
    state.filters.channel = chanSelect.value;

    if (state.cleanRows.length > 0) {
      const dates = state.cleanRows.map((r) => r.order_date).sort();
      state.dateBounds = { min: dates[0], max: dates[dates.length - 1] };
    } else {
      state.dateBounds = { min: "", max: "" };
    }

    el("filterStart").value = state.filters.startDate || state.dateBounds.min;
    el("filterEnd").value = state.filters.endDate || state.dateBounds.max;
    el("filterStart").min = state.dateBounds.min;
    el("filterStart").max = state.dateBounds.max;
    el("filterEnd").min = state.dateBounds.min;
    el("filterEnd").max = state.dateBounds.max;
    state.filters.startDate = el("filterStart").value;
    state.filters.endDate = el("filterEnd").value;
  }

  function applyQuickRange(rangeKey) {
    document.querySelectorAll("[data-range]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.range === rangeKey);
    });
    if (!state.dateBounds.max) return;
    const maxDate = state.dateBounds.max;
    const minDate = state.dateBounds.min;

    if (rangeKey === "full") {
      state.filters.startDate = minDate;
      state.filters.endDate = maxDate;
    } else if (rangeKey === "q4") {
      const yr = maxDate.slice(0, 4);
      const q4Start = `${yr}-10-01`;
      state.filters.startDate = q4Start > minDate ? q4Start : minDate;
      state.filters.endDate = maxDate;
    } else if (rangeKey === "90d") {
      const dt = new Date(maxDate + "T00:00:00Z");
      dt.setUTCDate(dt.getUTCDate() - 89);
      const iso = dt.toISOString().slice(0, 10);
      state.filters.startDate = iso > minDate ? iso : minDate;
      state.filters.endDate = maxDate;
    }

    el("filterStart").value = state.filters.startDate;
    el("filterEnd").value = state.filters.endDate;
    renderAll();
  }

  function clearQuickRangeActive() {
    document.querySelectorAll("[data-range]").forEach((btn) => btn.classList.remove("active"));
  }

  function buildFilterSummaryText() {
    const parts = [];
    if (state.filters.startDate && state.filters.endDate) {
      parts.push(`${state.filters.startDate} to ${state.filters.endDate}`);
    }
    parts.push(state.filters.category === "ALL" ? "All categories" : state.filters.category);
    parts.push(state.filters.channel === "ALL" ? "All channels" : state.filters.channel);
    return parts.join(" · ");
  }

  function loadCleanedDataset(headers, rawRows, mapping, meta) {
    state.rawHeaders = headers;
    state.rawRows = rawRows;
    state.mapping = mapping;
    state.sourceMode = meta.sourceMode;
    state.datasetLabel = meta.datasetLabel;

    const cleaned = Parser ? Engine.cleanDataset(headers, rawRows, mapping) : { cleanRows: [], quality: null };
    state.cleanRows = cleaned.cleanRows;
    state.quality = cleaned.quality;

    state.filters = { startDate: "", endDate: "", category: "ALL", channel: "ALL" };
    state.dqFilter = "ALL";
    state.dqSearch = "";
    state.dqPage = 1;
    state.dqShowAll = false;
    state.showAllProducts = false;
    if (el("dqSearch")) el("dqSearch").value = "";

    populateFilterDropdowns();
    document.querySelectorAll("[data-range]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.range === "full");
    });

    if (state.cleanRows.length === 0) {
      showDashboardAlert(
        "No valid order rows remained after data cleaning. Review the Data Quality panel below to see why each row was excluded."
      );
    } else {
      showDashboardAlert("");
    }

    renderBanner();
    renderAll();
  }

  function renderBanner() {
    const banner = el("datasetBanner");
    const text = el("bannerText");
    const resetBtn = el("btnBackToSample");
    if (state.sourceMode === "sample") {
      banner.classList.remove("is-custom");
      text.innerHTML =
        `<strong>Viewing fictional sample data</strong> — Northpine Home &amp; Goods (12 months, ${fmtInt(state.quality ? state.quality.raw_rows : 0)} rows with deliberate data issues to showcase automatic cleaning). Everything runs locally in your browser; <strong>no data is uploaded to any server</strong>.`;
      resetBtn.hidden = true;
    } else {
      banner.classList.add("is-custom");
      text.innerHTML =
        `<strong>Viewing your file:</strong> ${escapeHtml(state.datasetLabel)} (${fmtInt(state.quality ? state.quality.raw_rows : 0)} rows read, ${fmtInt(state.cleanRows.length)} valid). Processed 100% locally in your browser — <strong>no data is uploaded to any server</strong>.`;
      resetBtn.hidden = false;
    }
  }

  function renderKPIs(kpis) {
    const hasData = kpis.orders > 0 || kpis.returned_orders > 0 || kpis.cancelled_orders > 0;

    el("kpiNetSales").textContent = fmtMoney(kpis.net_sales);
    el("kpiNetSalesMeta").textContent = hasData
      ? `After ${fmtMoney(kpis.discounts)} discounts & ${fmtMoney(kpis.returned_value_after_discount)} returns`
      : "No matching orders";

    el("kpiGrossSales").textContent = fmtMoney(kpis.gross_sales);
    el("kpiGrossSalesMeta").textContent = hasData
      ? `Excludes ${fmtInt(kpis.cancelled_orders)} cancelled orders`
      : "No matching orders";

    el("kpiProfit").textContent = fmtMoney(kpis.profit);
    el("kpiProfitMeta").innerHTML = hasData
      ? `<span class="kpi-pill ${kpis.profit >= 0 ? "pos" : "neg"}">${fmtPct(kpis.profit_margin, 1)} margin</span> on net sales`
      : "No matching orders";

    el("kpiOrders").textContent = fmtInt(kpis.orders);
    el("kpiOrdersMeta").textContent = `${fmtInt(kpis.delivered_units)} delivered items`;

    el("kpiAov").textContent = fmtMoneyExact(kpis.aov);
    el("kpiAovMeta").textContent = "Net sales per delivered order";

    el("kpiReturnRate").textContent = fmtPct(kpis.return_rate, 1);
    const rrClass = kpis.return_rate >= 0.12 ? "neg" : kpis.return_rate >= 0.08 ? "warn" : "pos";
    el("kpiReturnRateMeta").innerHTML = hasData
      ? `<span class="kpi-pill ${rrClass}">${fmtInt(kpis.returned_orders)} returned</span> of ${fmtInt(kpis.orders + kpis.returned_orders)}`
      : "No delivered/returned orders";

    if (kpis.latest_mom_growth === null || kpis.latest_mom_growth === undefined) {
      el("kpiMomGrowth").textContent = "N/A";
      el("kpiMomGrowthMeta").textContent = "Needs 2+ months with prior sales";
    } else {
      const sign = kpis.latest_mom_growth >= 0 ? "+" : "";
      el("kpiMomGrowth").textContent = `${sign}${fmtPct(kpis.latest_mom_growth, 1)}`;
      el("kpiMomGrowthMeta").innerHTML = `<span class="kpi-pill ${kpis.latest_mom_growth >= 0 ? "pos" : "neg"}">${escapeHtml(kpis.latest_month_label)}</span> vs ${escapeHtml(kpis.prev_month_label)}`;
    }
  }

  function renderInsights(insights) {
    const grid = el("insightsGrid");
    if (!insights || insights.length === 0) {
      grid.innerHTML = `<div class="empty-state">No insights available for the current filter selection. Try widening your date range or resetting filters.</div>`;
      return;
    }
    const labels = {
      trend: "↗",
      winner: "★",
      alert: "!",
      channel: "◆",
      margin: "%",
    };
    grid.innerHTML = insights
      .map(
        (ins) => `
      <article class="insight-item">
        <div class="insight-header">
          <span class="insight-tag ${escapeHtml(ins.type)}" aria-hidden="true">${labels[ins.type] || "•"}</span>
          <h3 class="insight-title">${escapeHtml(ins.title)}</h3>
        </div>
        <p class="insight-text">${escapeHtml(ins.text)}</p>
      </article>`
      )
      .join("");
  }

  function renderMonthlyTable(monthly) {
    const wrap = el("monthlyTableWrap");
    wrap.hidden = !state.showMonthlyTable;
    el("btnToggleMonthlyTable").textContent = state.showMonthlyTable ? "Hide table" : "Show table";
    if (!state.showMonthlyTable) return;

    if (!monthly || monthly.length === 0) {
      wrap.innerHTML = `<div class="empty-state">No monthly data for this selection.</div>`;
      return;
    }

    const rowsHtml = monthly
      .map((m) => {
        const momStr =
          m.mom_growth === null ? "—" : `${m.mom_growth >= 0 ? "+" : ""}${fmtPct(m.mom_growth, 1)}`;
        return `<tr>
          <td class="cell-strong">${escapeHtml(m.label)}</td>
          <td class="num">${fmtMoney(m.gross_sales)}</td>
          <td class="num">${fmtMoney(m.discounts)}</td>
          <td class="num">${fmtMoney(m.returned_value_after_discount)}</td>
          <td class="num cell-strong">${fmtMoney(m.net_sales)}</td>
          <td class="num">${fmtMoney(m.profit)}</td>
          <td class="num">${fmtInt(m.orders)}</td>
          <td class="num">${fmtPct(m.return_rate, 1)}</td>
          <td class="num">${momStr}</td>
        </tr>`;
      })
      .join("");

    wrap.innerHTML = `<div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Month</th>
            <th class="num">Gross Sales</th>
            <th class="num">Discounts</th>
            <th class="num">Returned</th>
            <th class="num">Net Sales</th>
            <th class="num">Profit</th>
            <th class="num">Orders</th>
            <th class="num">Return Rate</th>
            <th class="num">MoM Growth</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`;
  }

  function renderChannelTable(channels) {
    const box = el("channelTableWrap");
    if (!channels || channels.length === 0) {
      box.innerHTML = "";
      return;
    }
    const rowsHtml = channels
      .map(
        (c) => `<tr>
        <td class="cell-strong">${escapeHtml(c.name)}</td>
        <td class="num">${fmtMoney(c.net_sales)}</td>
        <td class="num">${fmtInt(c.orders)}</td>
        <td class="num">${fmtMoneyExact(c.aov)}</td>
        <td class="num">${fmtPct(c.return_rate, 1)}</td>
      </tr>`
      )
      .join("");

    box.innerHTML = `<div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Channel</th>
            <th class="num">Net Sales</th>
            <th class="num">Orders</th>
            <th class="num">AOV</th>
            <th class="num">Return Rate</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>`;
  }

  function buildProductRowsHtml(list) {
    if (!list || list.length === 0) {
      return `<tr><td colspan="5" class="empty-state">No products match this selection.</td></tr>`;
    }
    return list
      .map(
        (p) => `<tr>
        <td>
          <span class="cell-strong">${escapeHtml(p.product)}</span>
          <span class="cell-sub">${escapeHtml(p.category)} · ${escapeHtml(p.sku)}</span>
        </td>
        <td class="num">${fmtInt(p.delivered_units)}</td>
        <td class="num cell-strong">${fmtMoney(p.net_sales)}</td>
        <td class="num">${fmtMoney(p.profit)}<span class="cell-sub">${fmtPct(p.profit_margin, 0)} margin</span></td>
        <td class="num">${fmtPct(p.return_rate, 1)}</td>
      </tr>`
      )
      .join("");
  }

  function renderProducts(analysis) {
    el("topProductsBody").innerHTML = buildProductRowsHtml(analysis.topProducts);
    el("bottomProductsBody").innerHTML = buildProductRowsHtml(analysis.bottomProducts);

    const allWrap = el("allProductsWrap");
    const toggleBtn = el("btnToggleAllProducts");
    toggleBtn.textContent = state.showAllProducts
      ? "Hide full product list"
      : `Show all ${fmtInt(analysis.products.length)} products`;
    allWrap.hidden = !state.showAllProducts;
    if (state.showAllProducts) {
      el("allProductsBody").innerHTML = buildProductRowsHtml(analysis.products);
    }
  }

  function renderDataQuality() {
    const q = state.quality || {
      raw_rows: 0,
      clean_rows: 0,
      fixed_rows: 0,
      excluded_rows: 0,
      category_counts: {},
      issues: [],
    };

    el("dqRaw").textContent = fmtInt(q.raw_rows);
    el("dqClean").textContent = fmtInt(q.clean_rows);
    el("dqFixed").textContent = fmtInt(q.fixed_rows);
    el("dqExcluded").textContent = fmtInt(q.excluded_rows);

    const chips = Object.entries(q.category_counts || {}).sort((a, b) => b[1] - a[1]);
    el("dqReasonChips").innerHTML =
      chips.length === 0
        ? `<span class="reason-chip"><strong>0</strong> issues detected — every row passed validation.</span>`
        : chips
            .map(
              ([label, count]) =>
                `<span class="reason-chip"><span>${escapeHtml(label)}</span><strong>${fmtInt(count)}</strong></span>`
            )
            .join("");

    document.querySelectorAll("[data-dq-filter]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.dqFilter === state.dqFilter);
    });

    const query = state.dqSearch.trim().toLowerCase();
    const filtered = (q.issues || []).filter((iss) => {
      if (state.dqFilter !== "ALL" && iss.action !== state.dqFilter) return false;
      if (!query) return true;
      return (
        String(iss.row_number).includes(query) ||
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

    const tbody = el("dqTableBody");
    if (total === 0) {
      tbody.innerHTML = `<tr><td colspan="4" class="empty-state">No matching data quality entries.</td></tr>`;
    } else {
      tbody.innerHTML = pageItems
        .map(
          (iss) => `<tr>
          <td class="num cell-strong">${fmtInt(iss.row_number)}</td>
          <td class="tabular">${escapeHtml(iss.order_id)}</td>
          <td><span class="action-badge ${iss.action === "Fixed" ? "fixed" : "excluded"}">${escapeHtml(iss.action)}</span></td>
          <td>${escapeHtml(iss.reason_text)}</td>
        </tr>`
        )
        .join("");
    }

    const showingFrom = total === 0 ? 0 : startIdx + 1;
    const showingTo = state.dqShowAll ? total : Math.min(total, startIdx + DQ_PAGE_SIZE);
    el("dqPaginationInfo").textContent = `Showing ${fmtInt(showingFrom)}–${fmtInt(showingTo)} of ${fmtInt(total)} flagged rows`;
    el("dqPrev").disabled = state.dqShowAll || state.dqPage <= 1;
    el("dqNext").disabled = state.dqShowAll || state.dqPage >= totalPages;
    el("dqToggleAll").textContent = state.dqShowAll ? `Paginate (${DQ_PAGE_SIZE}/page)` : `Show all (${fmtInt(total)})`;
    el("dqToggleAll").hidden = total <= DQ_PAGE_SIZE;
  }

  function renderMetricDefinitions() {
    el("metricDefsGrid").innerHTML = Engine.METRIC_DEFINITIONS.map(
      (def) => `
      <div class="def-card">
        <h4>${escapeHtml(def.name)}</h4>
        <span class="def-formula">${escapeHtml(def.formula)}</span>
        <p>${escapeHtml(def.explanation)}</p>
      </div>`
    ).join("");
  }

  function renderAll() {
    const filteredRows = Engine.filterRows(state.cleanRows, state.filters);
    const analysis = Engine.analyzeDataset(filteredRows, {
      currencySymbol: state.currencySymbol,
      quality: state.quality,
    });
    state.analysis = analysis;

    el("activeRowCount").textContent = `${fmtInt(filteredRows.length)} valid order lines shown`;

    renderKPIs(analysis.kpis);
    renderInsights(analysis.insights);

    Charts.renderMonthlyChart("chartMonthly", analysis.monthly, state.currencySymbol);
    renderMonthlyTable(analysis.monthly);

    Charts.renderHorizontalBarChart("chartCategory", analysis.categories, state.currencySymbol, "rgba(15, 118, 110, 0.80)", "rgba(51, 65, 85, 0.55)");
    Charts.renderChannelChart("chartChannel", analysis.channels, state.currencySymbol);
    renderChannelTable(analysis.channels);
    Charts.renderHorizontalBarChart("chartRegion", analysis.regions, state.currencySymbol, "rgba(2, 132, 199, 0.78)", "rgba(15, 118, 110, 0.65)");

    const returnData = state.returnView === "channel" ? analysis.channels : analysis.categories;
    Charts.renderReturnRateChart("chartReturnRate", returnData, analysis.kpis.return_rate);
    document.querySelectorAll("[data-return-view]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.returnView === state.returnView);
    });

    renderProducts(analysis);
    renderDataQuality();
  }

  /* ================= Upload & Column Mapping Modal ================= */

  function openUploadModal() {
    el("uploadModal").hidden = false;
    el("uploadError").hidden = true;
    el("uploadError").textContent = "";
    el("fileInput").value = "";
    if (!state.pendingUpload) {
      el("mapperSection").hidden = true;
      el("btnApplyMapping").disabled = true;
    }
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

    const optionsBase = `<option value="-1">— Not mapped —</option>`;
    const headerOptions = p.headers
      .map((h, idx) => `<option value="${idx}">${escapeHtml(h || `(Column ${idx + 1})`)}</option>`)
      .join("");

    const validation = Parser.validateMapping(p.mapping);
    const missingSet = new Set(validation.missing.map((f) => f.key));

    el("mapperMeta").textContent = `Detected ${p.headers.length} columns and ${fmtInt(p.rows.length)} data rows in "${p.fileName}"${p.sheetName ? ` (sheet: ${p.sheetName})` : ""}.`;

    el("mapperBody").innerHTML = Parser.CANONICAL_FIELDS.map((field) => {
      const selectedIdx = p.mapping[field.key];
      const isMissing = missingSet.has(field.key);
      const previews =
        selectedIdx >= 0
          ? p.rows
              .slice(0, 3)
              .map((r) => String(r[selectedIdx] == null ? "" : r[selectedIdx]).trim())
              .filter((v) => v !== "")
              .join(" · ")
          : "";
      return `<tr>
        <td>
          <span class="cell-strong">${escapeHtml(field.label)} ${field.required ? '<span class="req-star">*</span>' : ""}</span>
          <span class="cell-sub">${escapeHtml(field.hint)}</span>
        </td>
        <td>
          <select class="mapper-select ${isMissing ? "is-missing" : ""}" data-map-field="${escapeHtml(field.key)}" aria-label="Map column for ${escapeHtml(field.label)}">
            ${optionsBase}${headerOptions}
          </select>
        </td>
        <td>
          <div class="sample-preview" title="${escapeHtml(previews)}">${escapeHtml(previews || (selectedIdx >= 0 ? "(blank in first rows)" : "—"))}</div>
        </td>
      </tr>`;
    }).join("");

    document.querySelectorAll("[data-map-field]").forEach((sel) => {
      const key = sel.dataset.mapField;
      sel.value = String(p.mapping[key]);
      sel.addEventListener("change", () => {
        p.mapping[key] = Number(sel.value);
        buildMappingTable();
      });
    });

    if (!validation.valid) {
      showUploadError(
        `Please match the missing required column${validation.missing.length > 1 ? "s" : ""}: ${validation.missing.map((f) => f.label).join(", ")}.`
      );
      el("btnApplyMapping").disabled = true;
    } else if (p.rows.length === 0) {
      showUploadError("This file has column headers but zero order rows. Add at least one order row and try again.");
      el("btnApplyMapping").disabled = true;
    } else {
      showUploadError("");
      el("btnApplyMapping").disabled = false;
    }

    el("mapperSection").hidden = false;
  }

  async function handleFileSelected(file) {
    if (!file) return;
    showUploadError("");
    state.pendingUpload = null;
    el("mapperSection").hidden = true;
    el("btnApplyMapping").disabled = true;

    const lower = file.name.toLowerCase();
    const isCsv = lower.endsWith(".csv") || file.type === "text/csv";
    const isExcel = lower.endsWith(".xlsx") || lower.endsWith(".xls");

    if (!isCsv && !isExcel) {
      showUploadError("Unsupported file type. Please upload a .csv, .xlsx, or .xls file.");
      return;
    }

    if (file.size === 0) {
      showUploadError("The selected file is empty (0 bytes). Please upload a file with order data.");
      return;
    }

    try {
      let parsed;
      let sheetName = "";
      if (isCsv) {
        const text = await file.text();
        parsed = Parser.parseCSV(text);
      } else {
        const buf = await file.arrayBuffer();
        parsed = Parser.parseWorkbook(buf, window.XLSX);
        sheetName = parsed.selectedSheet || "";
      }

      if (parsed.error) {
        showUploadError(parsed.error);
        return;
      }

      state.pendingUpload = {
        fileName: file.name,
        sheetName,
        headers: parsed.headers,
        rows: parsed.rows,
        mapping: Parser.autoMatchColumns(parsed.headers),
      };
      buildMappingTable();
    } catch (err) {
      showUploadError("Unable to read this file in the browser. Please verify it is not corrupted or password-protected.");
    }
  }

  async function loadSampleData() {
    try {
      const resp = await fetch(SAMPLE_DATA_URL);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const text = await resp.text();
      const parsed = Parser.parseCSV(text);
      if (parsed.error) throw new Error(parsed.error);
      const mapping = Parser.autoMatchColumns(parsed.headers);
      loadCleanedDataset(parsed.headers, parsed.rows, mapping, {
        sourceMode: "sample",
        datasetLabel: "Fictional Sample Data — Northpine Home & Goods (Demo Store)",
      });
    } catch (err) {
      showDashboardAlert(
        "Could not load the sample dataset automatically. If you opened this HTML file directly via file://, serve /docs via a local server or upload your own CSV/Excel file."
      );
    }
  }

  function bindEvents() {
    // Hero & Nav actions
    el("btnTryDemo").addEventListener("click", async () => {
      if (state.sourceMode !== "sample") {
        await loadSampleData();
      }
      el("dashboard").scrollIntoView({ behavior: "smooth" });
    });

    el("btnOpenUploadNav").addEventListener("click", openUploadModal);
    el("btnOpenUploadHero").addEventListener("click", openUploadModal);
    el("btnBackToSample").addEventListener("click", loadSampleData);

    // Template downloads
    el("btnTemplateHero").addEventListener("click", () => Exporter.downloadTemplateCSV());
    el("btnTemplateCsv").addEventListener("click", () => Exporter.downloadTemplateCSV());
    el("btnTemplateXlsx").addEventListener("click", () => Exporter.downloadTemplateXLSX(window.XLSX));

    // Filter controls
    el("filterStart").addEventListener("change", (e) => {
      state.filters.startDate = e.target.value;
      clearQuickRangeActive();
      renderAll();
    });
    el("filterEnd").addEventListener("change", (e) => {
      state.filters.endDate = e.target.value;
      clearQuickRangeActive();
      renderAll();
    });
    el("filterCategory").addEventListener("change", (e) => {
      state.filters.category = e.target.value;
      renderAll();
    });
    el("filterChannel").addEventListener("change", (e) => {
      state.filters.channel = e.target.value;
      renderAll();
    });
    el("filterCurrency").addEventListener("change", (e) => {
      state.currencySymbol = e.target.value;
      renderAll();
    });

    document.querySelectorAll("[data-range]").forEach((btn) => {
      btn.addEventListener("click", () => applyQuickRange(btn.dataset.range));
    });

    el("btnResetFilters").addEventListener("click", () => {
      state.filters.category = "ALL";
      state.filters.channel = "ALL";
      el("filterCategory").value = "ALL";
      el("filterChannel").value = "ALL";
      applyQuickRange("full");
    });

    // Export Excel report
    el("btnDownloadExcel").addEventListener("click", () => {
      if (!state.analysis) return;
      Exporter.downloadExcelReport(
        state.analysis,
        state.quality,
        {
          currencySymbol: state.currencySymbol,
          datasetLabel: state.datasetLabel,
          filterLabel: buildFilterSummaryText(),
        },
        window.XLSX
      );
    });

    // Chart view toggles
    el("btnToggleMonthlyTable").addEventListener("click", () => {
      state.showMonthlyTable = !state.showMonthlyTable;
      renderMonthlyTable(state.analysis ? state.analysis.monthly : []);
    });

    document.querySelectorAll("[data-return-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.returnView = btn.dataset.returnView;
        renderAll();
      });
    });

    // Expand all products
    el("btnToggleAllProducts").addEventListener("click", () => {
      state.showAllProducts = !state.showAllProducts;
      if (state.analysis) renderProducts(state.analysis);
    });

    // Data quality controls
    document.querySelectorAll("[data-dq-filter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.dqFilter = btn.dataset.dqFilter;
        state.dqPage = 1;
        renderDataQuality();
      });
    });

    el("dqSearch").addEventListener("input", (e) => {
      state.dqSearch = e.target.value;
      state.dqPage = 1;
      renderDataQuality();
    });

    el("dqPrev").addEventListener("click", () => {
      if (state.dqPage > 1) {
        state.dqPage -= 1;
        renderDataQuality();
      }
    });

    el("dqNext").addEventListener("click", () => {
      state.dqPage += 1;
      renderDataQuality();
    });

    el("dqToggleAll").addEventListener("click", () => {
      state.dqShowAll = !state.dqShowAll;
      state.dqPage = 1;
      renderDataQuality();
    });

    // Modal controls
    el("btnCloseModal").addEventListener("click", closeUploadModal);
    el("btnCancelModal").addEventListener("click", closeUploadModal);
    el("uploadModal").addEventListener("click", (e) => {
      if (e.target === el("uploadModal")) closeUploadModal();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && !el("uploadModal").hidden) {
        closeUploadModal();
      }
    });

    const dropzone = el("dropzone");
    const fileInput = el("fileInput");
    dropzone.addEventListener("click", () => fileInput.click());
    dropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fileInput.click();
      }
    });
    fileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      handleFileSelected(file);
    });
    dropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      dropzone.classList.add("is-dragover");
    });
    dropzone.addEventListener("dragleave", () => dropzone.classList.remove("is-dragover"));
    dropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      dropzone.classList.remove("is-dragover");
      const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      handleFileSelected(file);
    });

    el("btnApplyMapping").addEventListener("click", () => {
      const p = state.pendingUpload;
      if (!p) return;
      const check = Parser.validateMapping(p.mapping);
      if (!check.valid) return;
      loadCleanedDataset(p.headers, p.rows, Object.assign({}, p.mapping), {
        sourceMode: "upload",
        datasetLabel: p.fileName,
      });
      closeUploadModal();
      el("dashboard").scrollIntoView({ behavior: "smooth" });
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderMetricDefinitions();
    bindEvents();
    loadSampleData();
  });
})();
