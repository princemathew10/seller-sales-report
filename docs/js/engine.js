(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SellerEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MONTH_NAMES = [
    "",
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];

  const MONTH_LOOKUP = {
    jan: 1, january: 1,
    feb: 2, february: 2,
    mar: 3, march: 3,
    apr: 4, april: 4,
    may: 5,
    jun: 6, june: 6,
    jul: 7, july: 7,
    aug: 8, august: 8,
    sep: 9, sept: 9, september: 9,
    oct: 10, october: 10,
    nov: 11, november: 11,
    dec: 12, december: 12,
  };

  const METRIC_DEFINITIONS = [
    {
      key: "gross_sales",
      name: "Gross sales",
      formula: "quantity × unit_price (excluding cancelled orders)",
      explanation: "Total value of delivered and returned items before discounts or returns are subtracted.",
    },
    {
      key: "net_sales",
      name: "Net sales",
      formula: "gross sales − discounts − returned line values after discount",
      explanation: "Actual revenue kept from delivered orders after discounts and customer returns.",
    },
    {
      key: "profit",
      name: "Profit",
      formula: "net sales − (unit_cost × quantity of delivered items)",
      explanation: "What remains from net sales after subtracting the product cost of items that stayed delivered (excludes shipping, ads, and fees).",
    },
    {
      key: "orders",
      name: "Orders",
      formula: "distinct delivered order_id",
      explanation: "Count of unique completed orders. Multi-item orders are counted once.",
    },
    {
      key: "aov",
      name: "Average order value",
      formula: "net sales of delivered orders ÷ orders",
      explanation: "Average net revenue earned per delivered order.",
    },
    {
      key: "return_rate",
      name: "Return rate",
      formula: "returned orders ÷ (delivered + returned orders)",
      explanation: "Share of non-cancelled orders that were returned by customers.",
    },
    {
      key: "mom_growth",
      name: "Month-on-month growth in net sales",
      formula: "(this month net sales − previous month net sales) ÷ previous month net sales",
      explanation: "Percentage change in net sales compared with the immediately preceding month.",
    },
  ];

  const VALID_STATUSES = new Set(["delivered", "returned", "cancelled"]);
  const NUMBER_REGEX = /^-?\d+(\.\d+)?$/;

  function round2(n) {
    return Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  }

  function isValidCalendarDate(year, month, day) {
    if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
    if (year < 1900 || year > 2100) return false;
    if (month < 1 || month > 12) return false;
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return day >= 1 && day <= daysInMonth;
  }

  function toIsoDate(year, month, day) {
    return (
      String(year).padStart(4, "0") +
      "-" +
      String(month).padStart(2, "0") +
      "-" +
      String(day).padStart(2, "0")
    );
  }

  function formatMonthLabel(ym) {
    if (!ym || typeof ym !== "string" || !/^\d{4}-\d{2}$/.test(ym)) return String(ym || "");
    const parts = ym.split("-");
    const year = parts[0];
    const month = parseInt(parts[1], 10);
    return (MONTH_NAMES[month] || parts[1]) + " " + year;
  }

  /**
   * Strictly parse a date string with calendar validation.
   * Returns { iso, standardized, error }.
   */
  function parseOrderDate(raw) {
    const val = String(raw == null ? "" : raw).trim();
    if (!val) {
      return { iso: null, standardized: false, error: "Missing order_date" };
    }

    // 1. YYYY-MM-DD (canonical)
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      if (isValidCalendarDate(y, mo, d)) {
        return { iso: toIsoDate(y, mo, d), standardized: false, error: null };
      }
      return { iso: null, standardized: false, error: `Unrecognized date format: '${val}'` };
    }

    // 2. YYYY-M-D (non-padded ISO) or YYYY/M/D
    m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(val);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      if (isValidCalendarDate(y, mo, d)) {
        return { iso: toIsoDate(y, mo, d), standardized: true, error: null };
      }
      return { iso: null, standardized: false, error: `Unrecognized date format: '${val}'` };
    }

    // 3. M/D/YYYY or D/M/YYYY (or with '-')
    m = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4})$/.exec(val);
    if (m) {
      const a = Number(m[1]), b = Number(m[3]), y = Number(m[4]);
      let mo = a;
      let d = b;
      if (a > 12 && b <= 12) {
        d = a;
        mo = b;
      }
      if (isValidCalendarDate(y, mo, d)) {
        return { iso: toIsoDate(y, mo, d), standardized: true, error: null };
      }
      return { iso: null, standardized: false, error: `Unrecognized date format: '${val}'` };
    }

    // 4. D-Mon-YYYY or DD-Mon-YYYY (also spaces)
    m = /^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s](\d{4})$/.exec(val);
    if (m) {
      const d = Number(m[1]);
      const mo = MONTH_LOOKUP[m[2].toLowerCase()];
      const y = Number(m[3]);
      if (mo && isValidCalendarDate(y, mo, d)) {
        return { iso: toIsoDate(y, mo, d), standardized: true, error: null };
      }
      return { iso: null, standardized: false, error: `Unrecognized date format: '${val}'` };
    }

    // 5. Mon D, YYYY or Mon DD YYYY
    m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(val);
    if (m) {
      const mo = MONTH_LOOKUP[m[1].toLowerCase()];
      const d = Number(m[2]);
      const y = Number(m[3]);
      if (mo && isValidCalendarDate(y, mo, d)) {
        return { iso: toIsoDate(y, mo, d), standardized: true, error: null };
      }
      return { iso: null, standardized: false, error: `Unrecognized date format: '${val}'` };
    }

    return { iso: null, standardized: false, error: `Unrecognized date format: '${val}'` };
  }

  /**
   * Parse a numeric field after trimming currency symbols ($, €, £, ₹, ¥) and commas.
   * Rejects arbitrary text like "abc", "12px", or empty strings.
   */
  function cleanNumber(raw) {
    const original = String(raw == null ? "" : raw).trim();
    if (!original) {
      return { blank: true, valid: false, value: null, cleaned: false };
    }
    const stripped = original.replace(/[$€£₹¥,]/g, "").trim();
    const cleaned = stripped !== original;
    if (!NUMBER_REGEX.test(stripped)) {
      return { blank: false, valid: false, value: null, cleaned };
    }
    const num = Number(stripped);
    if (!Number.isFinite(num)) {
      return { blank: false, valid: false, value: null, cleaned };
    }
    return { blank: false, valid: true, value: num, cleaned };
  }

  function getCell(row, mapping, key) {
    const idx = mapping[key];
    if (typeof idx !== "number" || idx < 0 || idx >= row.length) return "";
    return row[idx] == null ? "" : String(row[idx]);
  }

  /**
   * Clean and validate raw rows according to the shared rule specification.
   * Row numbers use spreadsheet convention: header = row 1, first data row = row 2.
   */
  function cleanDataset(headers, rawRows, mapping) {
    const cleanRows = [];
    const issues = [];
    const seenFingerprints = new Map();
    const issueCategoryCounts = {};

    const canonicalKeys = [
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

    function bumpIssueCategory(label) {
      issueCategoryCounts[label] = (issueCategoryCounts[label] || 0) + 1;
    }

    function categorizeReason(reason) {
      if (reason === "Blank row") return "Blank rows";
      if (reason.startsWith("Duplicate of row")) return "Duplicate rows";
      if (reason.startsWith("Standardized date")) return "Mixed date formats";
      if (reason.startsWith("Unrecognized date")) return "Invalid dates";
      if (reason.startsWith("Missing order_date")) return "Missing order_date";
      if (reason.startsWith("Missing order_id")) return "Missing order_id";
      if (reason.startsWith("Missing product")) return "Missing product/SKU";
      if (reason.startsWith("Negative or zero quantity")) return "Negative/zero quantity";
      if (reason.startsWith("Non-integer quantity")) return "Non-integer quantity";
      if (reason.startsWith("Missing quantity") || reason.startsWith("Invalid quantity")) return "Invalid/missing quantity";
      if (reason.startsWith("Missing unit_price") || reason.startsWith("Invalid unit_price") || reason.startsWith("Negative unit_price")) return "Invalid/missing unit_price";
      if (reason.startsWith("Missing unit_cost") || reason.startsWith("Invalid unit_cost") || reason.startsWith("Negative unit_cost")) return "Invalid/missing unit_cost";
      if (reason.startsWith("Blank discount")) return "Blank discount";
      if (reason.startsWith("Invalid discount") || reason.startsWith("Negative discount")) return "Invalid discount";
      if (reason.startsWith("Discount exceeded")) return "Discount capped";
      if (reason.startsWith("Normalized status")) return "Status formatting";
      if (reason.startsWith("Invalid status") || reason.startsWith("Missing status")) return "Invalid/missing status";
      if (reason.startsWith("Blank category")) return "Blank category";
      if (reason.startsWith("Blank channel")) return "Blank channel";
      if (reason.startsWith("Blank region")) return "Blank region";
      if (reason.startsWith("Cleaned currency")) return "Number formatting";
      if (reason.startsWith("Blank product")) return "Blank product";
      if (reason.startsWith("Blank sku")) return "Blank SKU";
      return "Other";
    }

    for (let i = 0; i < rawRows.length; i += 1) {
      const row = rawRows[i];
      const rowNum = i + 2;

      // Build trimmed canonical raw snapshot for blank check and duplicate detection
      const rawSnapshot = {};
      const fingerprintParts = [];
      let allBlank = true;
      for (const key of canonicalKeys) {
        const val = getCell(row, mapping, key);
        rawSnapshot[key] = val;
        const trimmed = val.trim();
        if (trimmed !== "") allBlank = false;
        fingerprintParts.push(trimmed);
      }

      if (allBlank) {
        const reason = "Blank row";
        issues.push({
          row_number: rowNum,
          order_id: "(blank)",
          action: "Excluded",
          reasons: [reason],
          reason_text: reason,
        });
        bumpIssueCategory(categorizeReason(reason));
        continue;
      }

      // Exact duplicate check before field fixes
      const fingerprint = fingerprintParts.join("\u001F");
      if (seenFingerprints.has(fingerprint)) {
        const prevRow = seenFingerprints.get(fingerprint);
        const reason = `Duplicate of row ${prevRow}`;
        issues.push({
          row_number: rowNum,
          order_id: rawSnapshot.order_id.trim() || "(blank)",
          action: "Excluded",
          reasons: [reason],
          reason_text: reason,
        });
        bumpIssueCategory(categorizeReason(reason));
        continue;
      }
      seenFingerprints.set(fingerprint, rowNum);

      const fixes = [];
      const exclusions = [];

      // order_id
      const orderId = rawSnapshot.order_id.trim();
      if (!orderId) {
        exclusions.push("Missing order_id");
      }

      // order_date
      const dateRes = parseOrderDate(rawSnapshot.order_date);
      if (dateRes.error) {
        exclusions.push(dateRes.error);
      } else if (dateRes.standardized) {
        fixes.push(`Standardized date from '${rawSnapshot.order_date.trim()}' to '${dateRes.iso}'`);
      }

      // sku & product
      let sku = rawSnapshot.sku.trim();
      let product = rawSnapshot.product.trim();
      if (!sku && !product) {
        exclusions.push("Missing product and sku");
      } else if (!product && sku) {
        product = `Unknown Product (${sku})`;
        fixes.push(`Blank product set to '${product}'`);
      } else if (!sku && product) {
        sku = "UNKNOWN-SKU";
        fixes.push("Blank sku set to 'UNKNOWN-SKU'");
      }

      // status
      const rawStatus = rawSnapshot.status;
      const trimmedStatusLower = rawStatus.trim().toLowerCase();
      let status = "";
      if (!trimmedStatusLower) {
        exclusions.push("Missing status");
      } else {
        const mappedStatus = trimmedStatusLower === "canceled" ? "cancelled" : trimmedStatusLower;
        if (!VALID_STATUSES.has(mappedStatus)) {
          exclusions.push(`Invalid status: '${rawStatus.trim()}'`);
        } else {
          status = mappedStatus;
          if (rawStatus !== mappedStatus) {
            fixes.push(`Normalized status from '${rawStatus}' to '${mappedStatus}'`);
          }
        }
      }

      // quantity
      const qtyRes = cleanNumber(rawSnapshot.quantity);
      let quantity = 0;
      if (qtyRes.blank) {
        exclusions.push("Missing quantity");
      } else if (!qtyRes.valid) {
        exclusions.push(`Invalid quantity: '${rawSnapshot.quantity.trim()}'`);
      } else if (qtyRes.value <= 0) {
        exclusions.push(`Negative or zero quantity (${qtyRes.value})`);
      } else if (!Number.isInteger(qtyRes.value)) {
        exclusions.push(`Non-integer quantity (${qtyRes.value})`);
      } else {
        quantity = qtyRes.value;
        if (qtyRes.cleaned) {
          fixes.push(`Cleaned currency/comma formatting in quantity ('${rawSnapshot.quantity.trim()}')`);
        }
      }

      // unit_price
      const priceRes = cleanNumber(rawSnapshot.unit_price);
      let unitPrice = 0;
      if (priceRes.blank) {
        exclusions.push("Missing unit_price");
      } else if (!priceRes.valid) {
        exclusions.push(`Invalid unit_price: '${rawSnapshot.unit_price.trim()}'`);
      } else if (priceRes.value < 0) {
        exclusions.push(`Negative unit_price (${priceRes.value})`);
      } else {
        unitPrice = round2(priceRes.value);
        if (priceRes.cleaned) {
          fixes.push(`Cleaned currency/comma formatting in unit_price ('${rawSnapshot.unit_price.trim()}')`);
        }
      }

      // unit_cost
      const costRes = cleanNumber(rawSnapshot.unit_cost);
      let unitCost = 0;
      if (costRes.blank) {
        exclusions.push("Missing unit_cost");
      } else if (!costRes.valid) {
        exclusions.push(`Invalid unit_cost: '${rawSnapshot.unit_cost.trim()}'`);
      } else if (costRes.value < 0) {
        exclusions.push(`Negative unit_cost (${costRes.value})`);
      } else {
        unitCost = round2(costRes.value);
        if (costRes.cleaned) {
          fixes.push(`Cleaned currency/comma formatting in unit_cost ('${rawSnapshot.unit_cost.trim()}')`);
        }
      }

      // discount
      const discRes = cleanNumber(rawSnapshot.discount);
      let discount = 0;
      if (discRes.blank) {
        discount = 0;
        fixes.push("Blank discount set to 0");
      } else if (!discRes.valid) {
        exclusions.push(`Invalid discount: '${rawSnapshot.discount.trim()}'`);
      } else if (discRes.value < 0) {
        exclusions.push(`Negative discount (${discRes.value})`);
      } else {
        discount = round2(discRes.value);
        if (discRes.cleaned) {
          fixes.push(`Cleaned currency/comma formatting in discount ('${rawSnapshot.discount.trim()}')`);
        }
      }

      // Cap discount at line gross if quantity & unit_price are valid
      if (qtyRes.valid && qtyRes.value > 0 && Number.isInteger(qtyRes.value) && priceRes.valid && priceRes.value >= 0 && discRes.valid && discRes.value >= 0) {
        const lineGross = round2(quantity * unitPrice);
        if (discount > lineGross) {
          discount = lineGross;
          fixes.push("Discount exceeded line gross; capped at line gross");
        }
      }

      // category, channel, region
      let category = rawSnapshot.category.trim();
      if (!category) {
        category = "Unspecified";
        fixes.push("Blank category set to 'Unspecified'");
      }

      let channel = rawSnapshot.channel.trim();
      if (!channel) {
        channel = "Unspecified";
        fixes.push("Blank channel set to 'Unspecified'");
      }

      let region = rawSnapshot.region.trim();
      if (!region) {
        region = "Unspecified";
        fixes.push("Blank region set to 'Unspecified'");
      }

      if (exclusions.length > 0) {
        issues.push({
          row_number: rowNum,
          order_id: orderId || "(blank)",
          action: "Excluded",
          reasons: exclusions,
          reason_text: exclusions.join("; "),
        });
        for (const r of exclusions) bumpIssueCategory(categorizeReason(r));
        continue;
      }

      if (fixes.length > 0) {
        issues.push({
          row_number: rowNum,
          order_id: orderId,
          action: "Fixed",
          reasons: fixes,
          reason_text: fixes.join("; "),
        });
        for (const r of fixes) bumpIssueCategory(categorizeReason(r));
      }

      cleanRows.push({
        row_number: rowNum,
        order_id: orderId,
        order_date: dateRes.iso,
        month: dateRes.iso.slice(0, 7),
        sku,
        product,
        category,
        quantity,
        unit_price: unitPrice,
        unit_cost: unitCost,
        discount,
        channel,
        region,
        status,
        was_fixed: fixes.length > 0,
      });
    }

    const fixedCount = issues.filter((item) => item.action === "Fixed").length;
    const excludedCount = issues.filter((item) => item.action === "Excluded").length;

    const quality = {
      raw_rows: rawRows.length,
      clean_rows: cleanRows.length,
      fixed_rows: fixedCount,
      excluded_rows: excludedCount,
      total_issues: issues.length,
      category_counts: issueCategoryCounts,
      issues,
    };

    return { cleanRows, quality };
  }

  function filterRows(cleanRows, filters) {
    if (!filters) return cleanRows.slice();
    const startDate = filters.startDate || "";
    const endDate = filters.endDate || "";
    const category = filters.category && filters.category !== "ALL" ? filters.category : "";
    const channel = filters.channel && filters.channel !== "ALL" ? filters.channel : "";

    return cleanRows.filter((row) => {
      if (startDate && row.order_date < startDate) return false;
      if (endDate && row.order_date > endDate) return false;
      if (category && row.category !== category) return false;
      if (channel && row.channel !== channel) return false;
      return true;
    });
  }

  /**
   * Compute the exact 7 metrics (plus helpful counts) for any subset of clean rows.
   */
  function computeMetrics(rows) {
    let grossSales = 0;
    let discounts = 0;
    let returnedAfterDiscount = 0;
    let deliveredNetSales = 0;
    let deliveredCogs = 0;
    let deliveredUnits = 0;

    const deliveredOrderIds = new Set();
    const returnedOrderIds = new Set();
    const cancelledOrderIds = new Set();

    for (const r of rows) {
      const lineGross = r.quantity * r.unit_price;
      const lineNet = lineGross - r.discount;

      if (r.status === "delivered") {
        grossSales += lineGross;
        discounts += r.discount;
        deliveredNetSales += lineNet;
        deliveredCogs += r.unit_cost * r.quantity;
        deliveredUnits += r.quantity;
        deliveredOrderIds.add(r.order_id);
      } else if (r.status === "returned") {
        grossSales += lineGross;
        discounts += r.discount;
        returnedAfterDiscount += lineNet;
        returnedOrderIds.add(r.order_id);
      } else if (r.status === "cancelled") {
        cancelledOrderIds.add(r.order_id);
      }
    }

    const netSales = grossSales - discounts - returnedAfterDiscount;
    const profit = netSales - deliveredCogs;
    const orders = deliveredOrderIds.size;
    const returnedOrders = returnedOrderIds.size;
    const cancelledOrders = cancelledOrderIds.size;
    const aov = orders > 0 ? deliveredNetSales / orders : 0;
    const returnDenom = orders + returnedOrders;
    const returnRate = returnDenom > 0 ? returnedOrders / returnDenom : 0;
    const profitMargin = netSales > 0 ? profit / netSales : 0;

    return {
      gross_sales: round2(grossSales),
      discounts: round2(discounts),
      returned_value_after_discount: round2(returnedAfterDiscount),
      net_sales: round2(netSales),
      delivered_cogs: round2(deliveredCogs),
      profit: round2(profit),
      profit_margin: profitMargin,
      delivered_units: deliveredUnits,
      orders,
      returned_orders: returnedOrders,
      cancelled_orders: cancelledOrders,
      aov: round2(aov),
      return_rate: returnRate,
    };
  }

  function buildContinuousMonths(rows) {
    if (rows.length === 0) return [];
    let minYm = rows[0].month;
    let maxYm = rows[0].month;
    for (const r of rows) {
      if (r.month < minYm) minYm = r.month;
      if (r.month > maxYm) maxYm = r.month;
    }
    const result = [];
    let [y, m] = minYm.split("-").map(Number);
    const [endY, endM] = maxYm.split("-").map(Number);
    while (y < endY || (y === endY && m <= endM)) {
      result.push(`${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    return result;
  }

  function aggregateByField(rows, field) {
    const groups = new Map();
    for (const r of rows) {
      const key = r[field];
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    const items = [];
    for (const [name, gRows] of groups.entries()) {
      items.push({
        name,
        ...computeMetrics(gRows),
      });
    }
    items.sort((a, b) => {
      if (b.net_sales !== a.net_sales) return b.net_sales - a.net_sales;
      if (b.profit !== a.profit) return b.profit - a.profit;
      return a.name.localeCompare(b.name);
    });
    return items;
  }

  function aggregateProducts(rows) {
    const groups = new Map();
    for (const r of rows) {
      if (!groups.has(r.sku)) {
        groups.set(r.sku, { rows: [], productCounts: new Map(), categoryCounts: new Map() });
      }
      const entry = groups.get(r.sku);
      entry.rows.push(r);
      entry.productCounts.set(r.product, (entry.productCounts.get(r.product) || 0) + 1);
      entry.categoryCounts.set(r.category, (entry.categoryCounts.get(r.category) || 0) + 1);
    }

    function topKey(map) {
      let best = "";
      let bestCount = -1;
      for (const [k, c] of map.entries()) {
        if (c > bestCount || (c === bestCount && k < best)) {
          best = k;
          bestCount = c;
        }
      }
      return best;
    }

    const products = [];
    for (const [sku, entry] of groups.entries()) {
      products.push({
        sku,
        product: topKey(entry.productCounts),
        category: topKey(entry.categoryCounts),
        ...computeMetrics(entry.rows),
      });
    }

    products.sort((a, b) => {
      if (b.net_sales !== a.net_sales) return b.net_sales - a.net_sales;
      if (b.profit !== a.profit) return b.profit - a.profit;
      return a.sku.localeCompare(b.sku);
    });

    const topProducts = products.slice(0, 5);
    const bottomProducts = products
      .slice()
      .sort((a, b) => {
        if (a.net_sales !== b.net_sales) return a.net_sales - b.net_sales;
        if (a.profit !== b.profit) return a.profit - b.profit;
        return a.sku.localeCompare(b.sku);
      })
      .slice(0, 5);

    return { products, topProducts, bottomProducts };
  }

  function formatMoney(value, symbol) {
    const sym = symbol || "$";
    const num = Number(value || 0);
    const abs = Math.abs(num);
    const formatted = abs.toLocaleString("en-US", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    });
    return num < 0 ? `-${sym}${formatted}` : `${sym}${formatted}`;
  }

  function formatMoneyPrecise(value, symbol) {
    const sym = symbol || "$";
    const num = Number(value || 0);
    const abs = Math.abs(num);
    const formatted = abs.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return num < 0 ? `-${sym}${formatted}` : `${sym}${formatted}`;
  }

  function formatPct(value, digits) {
    const d = typeof digits === "number" ? digits : 1;
    return `${(Number(value || 0) * 100).toFixed(d)}%`;
  }

  /**
   * Generate 3 to 5 plain-English insights calculated purely from the filtered
   * analysis data — never hardcoded.
   */
  function generateInsights(analysis, currencySymbol, quality) {
    const sym = currencySymbol || "$";
    const kpis = analysis.kpis;
    const insights = [];

    if (kpis.orders === 0 && kpis.returned_orders === 0 && kpis.cancelled_orders === 0) {
      return [];
    }

    // 1. Seasonality / Monthly Trend
    if (analysis.monthly.length >= 2) {
      let best = analysis.monthly[0];
      let slowest = analysis.monthly[0];
      let total = 0;
      for (const m of analysis.monthly) {
        total += m.net_sales;
        if (m.net_sales > best.net_sales) best = m;
        if (m.net_sales < slowest.net_sales) slowest = m;
      }
      const avg = total / analysis.monthly.length;
      const vsAvg = avg > 0 ? (best.net_sales - avg) / avg : 0;
      const latest = analysis.monthly[analysis.monthly.length - 1];
      let text = `${best.label} was the strongest month at ${formatMoney(best.net_sales, sym)} in net sales (${formatPct(vsAvg, 0)} above the ${analysis.monthly.length}-month average), while ${slowest.label} was slowest at ${formatMoney(slowest.net_sales, sym)}.`;
      if (latest.mom_growth !== null) {
        const dir = latest.mom_growth >= 0 ? "up" : "down";
        text += ` The latest month (${latest.label}) finished ${dir} ${formatPct(Math.abs(latest.mom_growth), 1)} vs ${analysis.monthly[analysis.monthly.length - 2].label}.`;
      }
      insights.push({
        type: "trend",
        title: "Peak sales & trend",
        text,
      });
    } else if (analysis.monthly.length === 1) {
      const only = analysis.monthly[0];
      insights.push({
        type: "trend",
        title: "Single-month snapshot",
        text: `Showing ${only.label}: ${formatMoney(only.net_sales, sym)} in net sales across ${only.orders.toLocaleString("en-US")} delivered orders. Expand the date range to see month-on-month growth.`,
      });
    }

    // 2. Top Category & Product Driver
    if (analysis.categories.length > 0 && analysis.topProducts.length > 0 && kpis.net_sales > 0) {
      const topCat = analysis.categories[0];
      const topProd = analysis.topProducts[0];
      const catShare = topCat.net_sales / kpis.net_sales;
      insights.push({
        type: "winner",
        title: "Top revenue driver",
        text: `${topCat.name} led all categories with ${formatMoney(topCat.net_sales, sym)} (${formatPct(catShare, 1)} of net sales). Your #1 product was ${topProd.product} at ${formatMoney(topProd.net_sales, sym)} with a ${formatPct(topProd.profit_margin, 1)} profit margin.`,
      });
    }

    // 3. Return Rate Alert
    if (kpis.orders + kpis.returned_orders > 0) {
      const eligible = analysis.products.filter((p) => p.orders + p.returned_orders >= 5);
      const pool = eligible.length > 0 ? eligible : analysis.products;
      const highestReturn = pool
        .slice()
        .sort((a, b) => {
          if (b.return_rate !== a.return_rate) return b.return_rate - a.return_rate;
          return b.returned_orders - a.returned_orders;
        })[0];

      if (highestReturn && highestReturn.returned_orders > 0) {
        const multiple =
          kpis.return_rate > 0 ? highestReturn.return_rate / kpis.return_rate : 0;
        const compareText =
          multiple >= 1.25
            ? ` (${multiple.toFixed(1)}× the ${formatPct(kpis.return_rate, 1)} store average)`
            : ` vs the ${formatPct(kpis.return_rate, 1)} store average`;
        insights.push({
          type: "alert",
          title: "Returns to watch",
          text: `${highestReturn.product} had the highest return rate at ${formatPct(highestReturn.return_rate, 1)}${compareText}, with ${highestReturn.returned_orders} returned orders. Across this view, returns reduced sales by ${formatMoney(kpis.returned_value_after_discount, sym)}.`,
        });
      }
    }

    // 4. Channel Performance (if >= 2 channels)
    if (analysis.channels.length >= 2) {
      const topChannel = analysis.channels[0];
      const topAovChannel = analysis.channels
        .filter((c) => c.orders > 0)
        .slice()
        .sort((a, b) => b.aov - a.aov)[0];
      const share = kpis.net_sales > 0 ? topChannel.net_sales / kpis.net_sales : 0;
      let text = `${topChannel.name} generated the most revenue at ${formatMoney(topChannel.net_sales, sym)} (${formatPct(share, 1)} share, ${topChannel.orders.toLocaleString("en-US")} orders).`;
      if (topAovChannel) {
        text += ` ${topAovChannel.name} achieved the highest average order value at ${formatMoneyPrecise(topAovChannel.aov, sym)}.`;
      }
      insights.push({
        type: "channel",
        title: "Channel standout",
        text,
      });
    }

    // 5. Profit Margin, Discounts & Data Hygiene
    const discPct = kpis.gross_sales > 0 ? kpis.discounts / kpis.gross_sales : 0;
    let marginText = `After product costs, profit was ${formatMoney(kpis.profit, sym)} — a ${formatPct(kpis.profit_margin, 1)} margin on net sales — with discounts averaging ${formatPct(discPct, 1)} of gross sales.`;
    if (quality && (quality.fixed_rows > 0 || quality.excluded_rows > 0)) {
      marginText += ` Before calculating these figures, ${quality.fixed_rows} rows were auto-fixed and ${quality.excluded_rows} invalid or duplicate rows were excluded.`;
    }
    insights.push({
      type: "margin",
      title: "Profitability & data hygiene",
      text: marginText,
    });

    return insights.slice(0, 5);
  }

  /**
   * Run full sales analysis on a filtered array of clean rows.
   */
  function analyzeDataset(cleanRows, options) {
    const opts = options || {};
    const currencySymbol = opts.currencySymbol || "$";
    const quality = opts.quality || null;

    const kpisBase = computeMetrics(cleanRows);

    // Continuous monthly series with MoM growth
    const monthKeys = buildContinuousMonths(cleanRows);
    const rowsByMonth = new Map();
    for (const key of monthKeys) rowsByMonth.set(key, []);
    for (const r of cleanRows) rowsByMonth.get(r.month).push(r);

    const monthly = monthKeys.map((ym, idx) => {
      const mMetrics = computeMetrics(rowsByMonth.get(ym));
      let momGrowth = null;
      if (idx > 0) {
        const prevNet = rowsByMonth.get(monthKeys[idx - 1]);
        const prevVal = computeMetrics(prevNet).net_sales;
        if (prevVal > 0) {
          momGrowth = (mMetrics.net_sales - prevVal) / prevVal;
        }
      }
      return {
        month: ym,
        label: formatMonthLabel(ym),
        ...mMetrics,
        mom_growth: momGrowth,
      };
    });

    // Ensure mom_growth uses exact rounded previous month net_sales consistency check
    for (let i = 1; i < monthly.length; i += 1) {
      const prev = monthly[i - 1].net_sales;
      monthly[i].mom_growth = prev > 0 ? (monthly[i].net_sales - prev) / prev : null;
    }

    const latestMonthObj = monthly.length > 0 ? monthly[monthly.length - 1] : null;
    const prevMonthObj = monthly.length >= 2 ? monthly[monthly.length - 2] : null;

    const kpis = {
      ...kpisBase,
      latest_mom_growth: monthly.length >= 2 ? latestMonthObj.mom_growth : null,
      latest_month: latestMonthObj ? latestMonthObj.month : null,
      latest_month_label: latestMonthObj ? latestMonthObj.label : null,
      prev_month: prevMonthObj ? prevMonthObj.month : null,
      prev_month_label: prevMonthObj ? prevMonthObj.label : null,
    };

    const categories = aggregateByField(cleanRows, "category");
    const channels = aggregateByField(cleanRows, "channel");
    const regions = aggregateByField(cleanRows, "region");
    const { products, topProducts, bottomProducts } = aggregateProducts(cleanRows);

    const analysis = {
      kpis,
      monthly,
      categories,
      channels,
      regions,
      products,
      topProducts,
      bottomProducts,
      insights: [],
    };

    analysis.insights = generateInsights(analysis, currencySymbol, quality);
    return analysis;
  }

  return {
    METRIC_DEFINITIONS,
    round2,
    formatMonthLabel,
    parseOrderDate,
    cleanNumber,
    cleanDataset,
    filterRows,
    computeMetrics,
    analyzeDataset,
    generateInsights,
  };
});
