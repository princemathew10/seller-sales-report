(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SellerExporter = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const TEMPLATE_HEADERS = [
    "order_id",
    "order_date",
    "sku",
    "product",
    "category",
    "quantity",
    "unit_price",
    "unit_cost",
    "discount",
    "channel",
    "region",
    "status",
  ];

  // Clearly labeled fictional example rows for the downloadable template
  const TEMPLATE_ROWS = [
    [
      "DEMO-1001",
      "2025-05-12",
      "SKU-001",
      "[Fictional Example] Ceramic Mug",
      "Kitchen",
      2,
      24.0,
      9.0,
      4.0,
      "Shopify Store",
      "Northeast",
      "delivered",
    ],
    [
      "DEMO-1002",
      "2025-05-14",
      "SKU-002",
      "[Fictional Example] Linen Napkin Set",
      "Home Decor",
      1,
      36.0,
      14.0,
      0.0,
      "Etsy",
      "West",
      "returned",
    ],
    [
      "DEMO-1003",
      "2025-05-15",
      "SKU-003",
      "[Fictional Example] Brass Coasters",
      "Home Decor",
      1,
      28.0,
      11.0,
      0.0,
      "Amazon",
      "Midwest",
      "cancelled",
    ],
  ];

  function csvEscape(value) {
    const str = String(value == null ? "" : value);
    if (str.includes(",") || str.includes('"') || str.includes("\n") || str.includes("\r")) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  }

  function buildTemplateCSVString() {
    const lines = [TEMPLATE_HEADERS.map(csvEscape).join(",")];
    for (const row of TEMPLATE_ROWS) {
      lines.push(row.map(csvEscape).join(","));
    }
    return lines.join("\r\n") + "\r\n";
  }

  function pctValue(v) {
    return v == null ? "" : Number((v * 100).toFixed(2));
  }

  /**
   * Build a 4-sheet SheetJS workbook: Summary, Monthly, Products, Issues.
   */
  function buildReportWorkbook(analysis, quality, meta, XLSXLib) {
    const lib = XLSXLib || (typeof XLSX !== "undefined" ? XLSX : null);
    if (!lib) {
      throw new Error("Excel export library (SheetJS) is not available.");
    }

    const m = meta || {};
    const sym = m.currencySymbol || "$";
    const datasetLabel = m.datasetLabel || "Fictional Sample Data — Northpine Home & Goods";
    const filterLabel = m.filterLabel || "All filtered dates, categories, and channels";
    const k = analysis.kpis;
    const wb = lib.utils.book_new();
    const isMulti = Boolean(quality && quality.multi_source);

    // 1. Summary sheet
    const summaryRows = [
      ["Seller Sales Report — Executive Summary"],
      ["Dataset Source", datasetLabel],
      ["Active Filters", filterLabel],
      ["Currency Symbol (No Conversion)", sym],
      ["Generated At", m.generatedAt || new Date().toISOString().slice(0, 19).replace("T", " ")],
      ["Privacy Note", "Generated locally in the browser — no order data was uploaded to any server."],
    ];
    if (quality && quality.missing_cost_column) {
      summaryRows.push(["Unit Cost Note", "One or more uploaded files omitted unit_cost, so product cost was defaulted to 0 for those rows."]);
    }
    if (quality && quality.assumed_delivered_status) {
      summaryRows.push(["Status Note", "One or more uploaded files omitted status, so rows were treated as delivered."]);
    }
    summaryRows.push(
      [],
      ["Key Metrics", "Value", "Formula / Definition"],
      ["Gross sales (" + sym + ")", k.gross_sales, "quantity x unit_price, excluding cancelled orders"],
      ["Discounts (" + sym + ")", k.discounts, "discounts on delivered and returned orders"],
      ["Returned line value after discount (" + sym + ")", k.returned_value_after_discount, "(quantity x unit_price - discount) for returned orders"],
      ["Net sales (" + sym + ")", k.net_sales, "gross sales - discounts - returned line values after discount"],
      ["Delivered item cost (" + sym + ")", k.delivered_cogs, "unit_cost x quantity of delivered items"],
      ["Profit (" + sym + ")", k.profit, "net sales - unit_cost x quantity of delivered items"],
      ["Profit margin (%)", pctValue(k.profit_margin), "profit / net sales"],
      ["Orders (distinct delivered order_id)", k.orders, "distinct delivered order_id"],
      ["Returned orders (distinct order_id)", k.returned_orders, "distinct returned order_id"],
      ["Cancelled orders (distinct order_id)", k.cancelled_orders, "distinct cancelled order_id"],
      ["Average order value (" + sym + ")", k.aov, "net sales of delivered orders / orders"],
      ["Return rate (%)", pctValue(k.return_rate), "returned orders / (delivered + returned orders)"],
      [
        "Latest month-on-month net sales growth (%)",
        k.latest_mom_growth == null ? "N/A" : pctValue(k.latest_mom_growth),
        k.latest_month_label && k.prev_month_label
          ? k.latest_month_label + " vs " + k.prev_month_label
          : "Requires at least 2 months",
      ],
      [],
      ["Data Quality Summary", "Rows"],
      ["Raw rows read", quality ? quality.raw_rows : 0],
      ["Clean rows validated", quality ? quality.clean_rows : 0],
      ["Rows auto-fixed", quality ? quality.fixed_rows : 0],
      ["Rows excluded", quality ? quality.excluded_rows : 0],
      [],
      ["Key Takeaways", "Details"]
    );

    for (const ins of analysis.insights || []) {
      summaryRows.push([ins.title, ins.text]);
    }

    summaryRows.push([]);
    summaryRows.push(["By Category", "Gross Sales (" + sym + ")", "Net Sales (" + sym + ")", "Profit (" + sym + ")", "Orders", "Return Rate (%)"]);
    for (const c of analysis.categories || []) {
      summaryRows.push([c.name, c.gross_sales, c.net_sales, c.profit, c.orders, pctValue(c.return_rate)]);
    }

    summaryRows.push([]);
    summaryRows.push(["By Channel", "Gross Sales (" + sym + ")", "Net Sales (" + sym + ")", "Profit (" + sym + ")", "Orders", "AOV (" + sym + ")", "Return Rate (%)"]);
    for (const ch of analysis.channels || []) {
      summaryRows.push([ch.name, ch.gross_sales, ch.net_sales, ch.profit, ch.orders, ch.aov, pctValue(ch.return_rate)]);
    }

    summaryRows.push([]);
    summaryRows.push(["By Region", "Gross Sales (" + sym + ")", "Net Sales (" + sym + ")", "Profit (" + sym + ")", "Orders", "Return Rate (%)"]);
    for (const reg of analysis.regions || []) {
      summaryRows.push([reg.name, reg.gross_sales, reg.net_sales, reg.profit, reg.orders, pctValue(reg.return_rate)]);
    }

    const wsSummary = lib.utils.aoa_to_sheet(summaryRows);
    wsSummary["!cols"] = [
      { wch: 44 },
      { wch: 24 },
      { wch: 52 },
      { wch: 16 },
      { wch: 14 },
      { wch: 16 },
      { wch: 16 },
    ];
    lib.utils.book_append_sheet(wb, wsSummary, "Summary");

    // 2. Monthly sheet
    const monthlyRows = [
      [
        "Month",
        "Label",
        "Gross Sales (" + sym + ")",
        "Discounts (" + sym + ")",
        "Returned Value (" + sym + ")",
        "Net Sales (" + sym + ")",
        "Delivered COGS (" + sym + ")",
        "Profit (" + sym + ")",
        "Profit Margin (%)",
        "Orders",
        "Returned Orders",
        "Cancelled Orders",
        "AOV (" + sym + ")",
        "Return Rate (%)",
        "MoM Net Sales Growth (%)",
      ],
    ];
    for (const row of analysis.monthly || []) {
      monthlyRows.push([
        row.month,
        row.label,
        row.gross_sales,
        row.discounts,
        row.returned_value_after_discount,
        row.net_sales,
        row.delivered_cogs,
        row.profit,
        pctValue(row.profit_margin),
        row.orders,
        row.returned_orders,
        row.cancelled_orders,
        row.aov,
        pctValue(row.return_rate),
        row.mom_growth == null ? "" : pctValue(row.mom_growth),
      ]);
    }
    const wsMonthly = lib.utils.aoa_to_sheet(monthlyRows);
    wsMonthly["!cols"] = [
      { wch: 11 }, { wch: 11 }, { wch: 16 }, { wch: 14 }, { wch: 16 },
      { wch: 16 }, { wch: 16 }, { wch: 15 }, { wch: 15 }, { wch: 10 },
      { wch: 15 }, { wch: 15 }, { wch: 12 }, { wch: 14 }, { wch: 22 },
    ];
    lib.utils.book_append_sheet(wb, wsMonthly, "Monthly");

    // 3. Products sheet
    const productRows = [
      [
        "SKU",
        "Product",
        "Category",
        "Delivered Units",
        "Gross Sales (" + sym + ")",
        "Net Sales (" + sym + ")",
        "Profit (" + sym + ")",
        "Profit Margin (%)",
        "Delivered Orders",
        "Returned Orders",
        "Return Rate (%)",
      ],
    ];
    for (const p of analysis.products || []) {
      productRows.push([
        p.sku,
        p.product,
        p.category,
        p.delivered_units,
        p.gross_sales,
        p.net_sales,
        p.profit,
        pctValue(p.profit_margin),
        p.orders,
        p.returned_orders,
        pctValue(p.return_rate),
      ]);
    }
    const wsProducts = lib.utils.aoa_to_sheet(productRows);
    wsProducts["!cols"] = [
      { wch: 12 }, { wch: 30 }, { wch: 18 }, { wch: 15 }, { wch: 16 },
      { wch: 16 }, { wch: 15 }, { wch: 15 }, { wch: 16 }, { wch: 15 }, { wch: 14 },
    ];
    lib.utils.book_append_sheet(wb, wsProducts, "Products");

    // 4. Issues sheet
    const issueRows = [
      isMulti
        ? ["Source File", "Source Row #", "Order ID", "Action", "Reason / Change Made"]
        : ["Source Row #", "Order ID", "Action", "Reason / Change Made"],
    ];
    const issueList = quality && quality.issues ? quality.issues : [];
    if (issueList.length === 0) {
      issueRows.push(
        isMulti
          ? ["—", "—", "—", "None", "No data quality issues detected."]
          : ["—", "—", "None", "No data quality issues detected in this file."]
      );
    } else {
      for (const iss of issueList) {
        issueRows.push(
          isMulti
            ? [iss.source_name || "—", iss.row_number, iss.order_id, iss.action, iss.reason_text]
            : [iss.row_number, iss.order_id, iss.action, iss.reason_text]
        );
      }
    }
    const wsIssues = lib.utils.aoa_to_sheet(issueRows);
    wsIssues["!cols"] = isMulti
      ? [{ wch: 24 }, { wch: 13 }, { wch: 18 }, { wch: 12 }, { wch: 68 }]
      : [{ wch: 13 }, { wch: 18 }, { wch: 12 }, { wch: 68 }];
    lib.utils.book_append_sheet(wb, wsIssues, "Issues");

    return wb;
  }

  function downloadExcelReport(analysis, quality, meta, XLSXLib) {
    const lib = XLSXLib || (typeof XLSX !== "undefined" ? XLSX : null);
    const wb = buildReportWorkbook(analysis, quality, meta, lib);
    const stamp = new Date().toISOString().slice(0, 10);
    const filename = `seller-sales-report-${stamp}.xlsx`;
    lib.writeFile(wb, filename);
    return filename;
  }

  function downloadTemplateCSV() {
    const csvText = buildTemplateCSVString();
    const blob = new Blob([csvText], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "seller-sales-template-fictional-example.csv";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function downloadTemplateXLSX(XLSXLib) {
    const lib = XLSXLib || (typeof XLSX !== "undefined" ? XLSX : null);
    const wb = lib.utils.book_new();
    const ws = lib.utils.aoa_to_sheet([TEMPLATE_HEADERS, ...TEMPLATE_ROWS]);
    ws["!cols"] = [
      { wch: 12 }, { wch: 13 }, { wch: 10 }, { wch: 36 }, { wch: 14 },
      { wch: 10 }, { wch: 11 }, { wch: 11 }, { wch: 10 }, { wch: 15 }, { wch: 12 }, { wch: 12 },
    ];
    lib.utils.book_append_sheet(wb, ws, "Orders_Template");
    lib.writeFile(wb, "seller-sales-template-fictional-example.xlsx");
  }

  return {
    TEMPLATE_HEADERS,
    TEMPLATE_ROWS,
    buildTemplateCSVString,
    buildReportWorkbook,
    downloadExcelReport,
    downloadTemplateCSV,
    downloadTemplateXLSX,
  };
});
