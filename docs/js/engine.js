(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SellerEngine = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MONTH_NAMES = [
    "", "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];

  const MONTH_LOOKUP = {
    jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
    apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
    aug: 8, august: 8, sep: 9, sept: 9, september: 9,
    oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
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
      explanation: "What remains after subtracting product cost of delivered items (excludes shipping, ads, and fees). If a marketplace export omits unit cost, cost defaults to 0.",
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

  // Global marketplace status alias maps
  const DELIVERED_ALIASES = new Set([
    "delivered", "shipped", "completed", "fulfilled", "dispatched",
    "paid", "closed", "success", "successful", "sold", "shipped - delivered to buyer",
  ]);
  const RETURNED_ALIASES = new Set([
    "returned", "return", "refunded", "partially_refunded", "partially refunded",
    "rto", "rto_complete", "rto complete", "rto_delivered", "rto delivered",
    "rto_initiated", "rto initiated", "customer return", "courier return",
    "return requested", "restocked", "undelivered", "reverse delivered",
  ]);
  const CANCELLED_ALIASES = new Set([
    "cancelled", "canceled", "voided", "rejected", "failed",
    "buyer cancelled", "seller cancelled", "order cancelled", "auto cancelled",
    "cancelled_by_buyer", "cancelled_by_seller", "cancelled by buyer", "cancelled by seller",
  ]);

  const NUMBER_REGEX = /^-?\d+(\.\d+)?$/;
  const CURRENCY_CODE_EDGE = /^(?:INR|USD|EUR|GBP|AED|SAR|AUD|CAD|SGD|MYR|BRL|MXN|PLN|CHF|ZAR|JPY|IDR|PHP|THB|KRW|TRY)\b|\b(?:INR|USD|EUR|GBP|AED|SAR|AUD|CAD|SGD|MYR|BRL|MXN|PLN|CHF|ZAR|JPY|IDR|PHP|THB|KRW|TRY)$/gi;
  const CURRENCY_SYMBOL_REGEX = /(?:Mex\$|A\$|C\$|S\$|R\$|Rs\.?|\bRM\b|[$₹£€¥₩₱₫฿₺₦]|zł)/gi;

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
   * Strip trailing timestamp/timezone portion from ISO or datetime strings
   * (e.g. "2025-11-14T18:22:09+05:30" -> "2025-11-14", "14-11-2025 06:15 PM" -> "14-11-2025").
   */
  function stripTimePart(str) {
    const tMatch = /^(.+?)[T\s](\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*[APap][Mm])?(?:\s*(?:Z|[+-]\d{2}:?\d{2}))?)$/.exec(str);
    if (tMatch) {
      return { dateOnly: tMatch[1].trim(), hadTime: true };
    }
    return { dateOnly: str, hadTime: false };
  }

  /**
   * Strictly parse a date or timestamp string with calendar validation.
   * dateOrder: "MDY" (default, matches original sample data) or "DMY" (India/EU/APAC/LATAM).
   */
  function parseOrderDate(raw, dateOrder) {
    const order = dateOrder === "DMY" ? "DMY" : "MDY";
    const full = String(raw == null ? "" : raw).trim();
    if (!full) {
      return { iso: null, standardized: false, error: "Missing order_date" };
    }

    const { dateOnly: val, hadTime } = stripTimePart(full);

    // 1. YYYY-MM-DD (canonical if no time component)
    let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      if (isValidCalendarDate(y, mo, d)) {
        return { iso: toIsoDate(y, mo, d), standardized: hadTime, error: null };
      }
      return { iso: null, standardized: false, error: `Unrecognized date format: '${full}'` };
    }

    // 2. YYYY-M-D or YYYY/M/D or YYYY.M.D
    m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(val);
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      if (isValidCalendarDate(y, mo, d)) {
        return { iso: toIsoDate(y, mo, d), standardized: true, error: null };
      }
      return { iso: null, standardized: false, error: `Unrecognized date format: '${full}'` };
    }

    // 3. European dot date DD.MM.YYYY (always DMY)
    m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(val);
    if (m) {
      const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
      if (isValidCalendarDate(y, mo, d)) {
        return { iso: toIsoDate(y, mo, d), standardized: true, error: null };
      }
      return { iso: null, standardized: false, error: `Unrecognized date format: '${full}'` };
    }

    // 4. Slash or dash numeric date M/D/YYYY or D/M/YYYY
    m = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4})$/.exec(val);
    if (m) {
      const a = Number(m[1]), b = Number(m[3]), y = Number(m[4]);
      let mo, d;
      if (a > 12 && b <= 12) {
        d = a; mo = b;
      } else if (b > 12 && a <= 12) {
        mo = a; d = b;
      } else if (order === "DMY") {
        d = a; mo = b;
      } else {
        mo = a; d = b;
      }
      if (isValidCalendarDate(y, mo, d)) {
        return { iso: toIsoDate(y, mo, d), standardized: true, error: null };
      }
      return { iso: null, standardized: false, error: `Unrecognized date format: '${full}'` };
    }

    // 5. D-Mon-YYYY or DD Mon YYYY
    m = /^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s](\d{4})$/.exec(val);
    if (m) {
      const d = Number(m[1]);
      const mo = MONTH_LOOKUP[m[2].toLowerCase()];
      const y = Number(m[3]);
      if (mo && isValidCalendarDate(y, mo, d)) {
        return { iso: toIsoDate(y, mo, d), standardized: true, error: null };
      }
      return { iso: null, standardized: false, error: `Unrecognized date format: '${full}'` };
    }

    // 6. Mon D, YYYY or Mon DD YYYY
    m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(val);
    if (m) {
      const mo = MONTH_LOOKUP[m[1].toLowerCase()];
      const d = Number(m[2]);
      const y = Number(m[3]);
      if (mo && isValidCalendarDate(y, mo, d)) {
        return { iso: toIsoDate(y, mo, d), standardized: true, error: null };
      }
      return { iso: null, standardized: false, error: `Unrecognized date format: '${full}'` };
    }

    return { iso: null, standardized: false, error: `Unrecognized date format: '${full}'` };
  }

  /**
   * Parse international currency & numeric formats ($, ₹, €, £, AED, INR,
   * Indian lakhs commas 1,25,000.00, and European decimal commas 1.299,50 / 49,95).
   */
  function cleanNumber(raw) {
    const original = String(raw == null ? "" : raw).replace(/\u00A0/g, " ").trim();
    if (!original) {
      return { blank: true, valid: false, value: null, cleaned: false };
    }

    let stripped = original
      .replace(CURRENCY_CODE_EDGE, "")
      .replace(CURRENCY_SYMBOL_REGEX, "")
      .replace(/\s+/g, "")
      .trim();

    if (stripped.includes(",") && stripped.includes(".")) {
      // Whichever separator appears last is the decimal point
      if (stripped.lastIndexOf(",") > stripped.lastIndexOf(".")) {
        // European: 1.299,50 -> 1299.50
        stripped = stripped.replace(/\./g, "").replace(",", ".");
      } else {
        // US/UK/IN: 1,299.50 -> 1299.50
        stripped = stripped.replace(/,/g, "");
      }
    } else if (stripped.includes(",")) {
      // If single comma followed by 1–2 digits at end (e.g. 49,95), treat as decimal comma
      if (/^-?\d+,\d{1,2}$/.test(stripped)) {
        stripped = stripped.replace(",", ".");
      } else {
        stripped = stripped.replace(/,/g, "");
      }
    }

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

  function normalizeStatus(raw) {
    const orig = String(raw == null ? "" : raw);
    const lower = orig.trim().toLowerCase().replace(/\s+/g, " ");
    if (!lower) return { status: "", fixed: false, error: "Missing status" };

    let canon = "";
    if (DELIVERED_ALIASES.has(lower)) canon = "delivered";
    else if (RETURNED_ALIASES.has(lower)) canon = "returned";
    else if (CANCELLED_ALIASES.has(lower)) canon = "cancelled";
    else return { status: "", fixed: false, error: `Invalid status: '${orig.trim()}'` };

    return { status: canon, fixed: orig !== canon, error: null };
  }

  function getCell(row, mapping, key) {
    const idx = mapping[key];
    if (typeof idx !== "number" || idx < 0 || idx >= row.length) return "";
    return row[idx] == null ? "" : String(row[idx]);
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

  /**
   * Clean and validate raw rows for a single platform export.
   * options: { sourceName, defaultChannel, dateOrder, priceMode ('unit'|'line_total'), defaultStatus }
   */
  function cleanDataset(headers, rawRows, mapping, options) {
    const opts = options || {};
    const sourceName = opts.sourceName || "";
    const defaultChannel = opts.defaultChannel || "Unspecified";
    const dateOrder = opts.dateOrder === "DMY" ? "DMY" : "MDY";
    const priceMode = opts.priceMode === "line_total" ? "line_total" : "unit";
    const defaultStatus = opts.defaultStatus || "delivered";

    const hasCostColumn = typeof mapping.unit_cost === "number" && mapping.unit_cost >= 0;
    const hasStatusColumn = typeof mapping.status === "number" && mapping.status >= 0;
    const hasChannelColumn = typeof mapping.channel === "number" && mapping.channel >= 0;

    const cleanRows = [];
    const issues = [];
    const seenFingerprints = new Map();
    const issueCategoryCounts = {};

    const canonicalKeys = [
      "order_id", "order_date", "sku", "product", "category",
      "quantity", "unit_price", "unit_cost", "discount",
      "channel", "region", "status",
    ];

    const bump = (label) => {
      issueCategoryCounts[label] = (issueCategoryCounts[label] || 0) + 1;
    };

    for (let i = 0; i < rawRows.length; i += 1) {
      const row = rawRows[i];
      const rowNum = i + 2;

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
        issues.push({ row_number: rowNum, source_name: sourceName, order_id: "(blank)", action: "Excluded", reasons: [reason], reason_text: reason });
        bump(categorizeReason(reason));
        continue;
      }

      const fingerprint = fingerprintParts.join("\u001F");
      if (seenFingerprints.has(fingerprint)) {
        const reason = `Duplicate of row ${seenFingerprints.get(fingerprint)}`;
        issues.push({ row_number: rowNum, source_name: sourceName, order_id: rawSnapshot.order_id.trim() || "(blank)", action: "Excluded", reasons: [reason], reason_text: reason });
        bump(categorizeReason(reason));
        continue;
      }
      seenFingerprints.set(fingerprint, rowNum);

      const fixes = [];
      const exclusions = [];

      const orderId = rawSnapshot.order_id.trim();
      if (!orderId) exclusions.push("Missing order_id");

      const dateRes = parseOrderDate(rawSnapshot.order_date, dateOrder);
      if (dateRes.error) exclusions.push(dateRes.error);
      else if (dateRes.standardized) fixes.push(`Standardized date from '${rawSnapshot.order_date.trim()}' to '${dateRes.iso}'`);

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

      let status = defaultStatus;
      if (hasStatusColumn) {
        const sRes = normalizeStatus(rawSnapshot.status);
        if (sRes.error) exclusions.push(sRes.error);
        else {
          status = sRes.status;
          if (sRes.fixed) fixes.push(`Normalized status from '${rawSnapshot.status}' to '${sRes.status}'`);
        }
      }

      const qtyRes = cleanNumber(rawSnapshot.quantity);
      let quantity = 0;
      if (qtyRes.blank) exclusions.push("Missing quantity");
      else if (!qtyRes.valid) exclusions.push(`Invalid quantity: '${rawSnapshot.quantity.trim()}'`);
      else if (qtyRes.value <= 0) exclusions.push(`Negative or zero quantity (${qtyRes.value})`);
      else if (!Number.isInteger(qtyRes.value)) exclusions.push(`Non-integer quantity (${qtyRes.value})`);
      else {
        quantity = qtyRes.value;
        if (qtyRes.cleaned) fixes.push(`Cleaned currency/comma formatting in quantity ('${rawSnapshot.quantity.trim()}')`);
      }

      const priceRes = cleanNumber(rawSnapshot.unit_price);
      let unitPrice = 0;
      if (priceRes.blank) exclusions.push("Missing unit_price");
      else if (!priceRes.valid) exclusions.push(`Invalid unit_price: '${rawSnapshot.unit_price.trim()}'`);
      else if (priceRes.value < 0) exclusions.push(`Negative unit_price (${priceRes.value})`);
      else {
        if (priceMode === "line_total" && quantity > 0) {
          unitPrice = round2(priceRes.value / quantity);
          if (quantity > 1) fixes.push(`Converted line total '${rawSnapshot.unit_price.trim()}' to unit price ${unitPrice}`);
        } else {
          unitPrice = round2(priceRes.value);
        }
        if (priceRes.cleaned) fixes.push(`Cleaned currency/comma formatting in unit_price ('${rawSnapshot.unit_price.trim()}')`);
      }

      let unitCost = 0;
      if (hasCostColumn) {
        const costRes = cleanNumber(rawSnapshot.unit_cost);
        if (costRes.blank) {
          exclusions.push("Missing unit_cost");
        } else if (!costRes.valid) {
          exclusions.push(`Invalid unit_cost: '${rawSnapshot.unit_cost.trim()}'`);
        } else if (costRes.value < 0) {
          exclusions.push(`Negative unit_cost (${costRes.value})`);
        } else {
          unitCost = round2(costRes.value);
          if (costRes.cleaned) fixes.push(`Cleaned currency/comma formatting in unit_cost ('${rawSnapshot.unit_cost.trim()}')`);
        }
      }

      const discRes = cleanNumber(rawSnapshot.discount);
      let discount = 0;
      if (discRes.blank) {
        discount = 0;
        if (typeof mapping.discount === "number" && mapping.discount >= 0) {
          fixes.push("Blank discount set to 0");
        }
      } else if (!discRes.valid) {
        exclusions.push(`Invalid discount: '${rawSnapshot.discount.trim()}'`);
      } else if (discRes.value < 0) {
        exclusions.push(`Negative discount (${discRes.value})`);
      } else {
        discount = round2(discRes.value);
        if (discRes.cleaned) fixes.push(`Cleaned currency/comma formatting in discount ('${rawSnapshot.discount.trim()}')`);
      }

      if (qtyRes.valid && qtyRes.value > 0 && Number.isInteger(qtyRes.value) && priceRes.valid && priceRes.value >= 0 && discRes.valid && discRes.value >= 0) {
        const lineGross = round2(quantity * unitPrice);
        if (discount > lineGross) {
          discount = lineGross;
          fixes.push("Discount exceeded line gross; capped at line gross");
        }
      }

      let category = rawSnapshot.category.trim();
      if (!category) {
        category = "Unspecified";
        if (typeof mapping.category === "number" && mapping.category >= 0) {
          fixes.push("Blank category set to 'Unspecified'");
        }
      }

      let channel = rawSnapshot.channel.trim();
      if (!channel) {
        if (hasChannelColumn) {
          channel = "Unspecified";
          fixes.push("Blank channel set to 'Unspecified'");
        } else {
          channel = defaultChannel;
        }
      }

      let region = rawSnapshot.region.trim();
      if (!region) {
        region = "Unspecified";
        if (typeof mapping.region === "number" && mapping.region >= 0) {
          fixes.push("Blank region set to 'Unspecified'");
        }
      }

      if (exclusions.length > 0) {
        issues.push({ row_number: rowNum, source_name: sourceName, order_id: orderId || "(blank)", action: "Excluded", reasons: exclusions, reason_text: exclusions.join("; ") });
        for (const r of exclusions) bump(categorizeReason(r));
        continue;
      }

      if (fixes.length > 0) {
        issues.push({ row_number: rowNum, source_name: sourceName, order_id: orderId, action: "Fixed", reasons: fixes, reason_text: fixes.join("; ") });
        for (const r of fixes) bump(categorizeReason(r));
      }

      cleanRows.push({
        row_number: rowNum,
        source_name: sourceName,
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
      missing_cost_column: !hasCostColumn,
      assumed_delivered_status: !hasStatusColumn,
      source_name: sourceName,
      default_channel: defaultChannel,
    };

    return { cleanRows, quality };
  }

  /**
   * Merge multiple cleaned platform exports into one unified multi-platform dataset.
   */
  function mergeCleanedDatasets(datasets) {
    const cleanRows = [];
    const issues = [];
    const categoryCounts = {};
    const missingCostSources = [];
    const assumedStatusSources = [];
    let rawTotal = 0;
    let fixedTotal = 0;
    let excludedTotal = 0;

    for (const ds of datasets || []) {
      rawTotal += ds.quality.raw_rows;
      fixedTotal += ds.quality.fixed_rows;
      excludedTotal += ds.quality.excluded_rows;
      if (ds.quality.missing_cost_column) missingCostSources.push(ds.quality.source_name || ds.label || "Uploaded file");
      if (ds.quality.assumed_delivered_status) assumedStatusSources.push(ds.quality.source_name || ds.label || "Uploaded file");
      for (const r of ds.cleanRows) cleanRows.push(r);
      for (const iss of ds.quality.issues) issues.push(iss);
      for (const [k, v] of Object.entries(ds.quality.category_counts || {})) {
        categoryCounts[k] = (categoryCounts[k] || 0) + v;
      }
    }

    return {
      cleanRows,
      quality: {
        raw_rows: rawTotal,
        clean_rows: cleanRows.length,
        fixed_rows: fixedTotal,
        excluded_rows: excludedTotal,
        total_issues: issues.length,
        category_counts: categoryCounts,
        issues,
        missing_cost_column: missingCostSources.length > 0,
        missing_cost_sources: missingCostSources,
        assumed_delivered_status: assumedStatusSources.length > 0,
        assumed_status_sources: assumedStatusSources,
        multi_source: (datasets || []).length > 1,
      },
    };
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
      if (m > 12) { m = 1; y += 1; }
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
      items.push({ name, ...computeMetrics(gRows) });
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

    const topKey = (map) => {
      let best = ""; let bestCount = -1;
      for (const [k, c] of map.entries()) {
        if (c > bestCount || (c === bestCount && k < best)) { best = k; bestCount = c; }
      }
      return best;
    };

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
    const formatted = abs.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 0 });
    return num < 0 ? `-${sym}${formatted}` : `${sym}${formatted}`;
  }

  function formatMoneyPrecise(value, symbol) {
    const sym = symbol || "$";
    const num = Number(value || 0);
    const abs = Math.abs(num);
    const formatted = abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return num < 0 ? `-${sym}${formatted}` : `${sym}${formatted}`;
  }

  function formatPct(value, digits) {
    const d = typeof digits === "number" ? digits : 1;
    return `${(Number(value || 0) * 100).toFixed(d)}%`;
  }

  function generateInsights(analysis, currencySymbol, quality) {
    const sym = currencySymbol || "$";
    const kpis = analysis.kpis;
    const insights = [];

    if (kpis.orders === 0 && kpis.returned_orders === 0 && kpis.cancelled_orders === 0) {
      return [];
    }

    if (analysis.monthly.length >= 2) {
      let best = analysis.monthly[0], slowest = analysis.monthly[0], total = 0;
      for (const m of analysis.monthly) {
        total += m.net_sales;
        if (m.net_sales > best.net_sales) best = m;
        if (m.net_sales < slowest.net_sales) slowest = m;
      }
      const avg = total / analysis.monthly.length;
      const vsAvg = avg > 0 ? (best.net_sales - avg) / avg : 0;
      const latest = analysis.monthly[analysis.monthly.length - 1];
      let text = `${best.label} peaked at ${formatMoney(best.net_sales, sym)} (${formatPct(vsAvg, 0)} above average); ${slowest.label} was slowest at ${formatMoney(slowest.net_sales, sym)}.`;
      if (latest.mom_growth !== null) {
        text += ` Latest month ended ${latest.mom_growth >= 0 ? "up" : "down"} ${formatPct(Math.abs(latest.mom_growth), 1)} MoM.`;
      }
      insights.push({ type: "trend", title: "Monthly trend", text });
    }

    if (analysis.categories.length > 0 && analysis.topProducts.length > 0 && kpis.net_sales > 0) {
      const topCat = analysis.categories[0];
      const topProd = analysis.topProducts[0];
      insights.push({
        type: "winner",
        title: "Top driver",
        text: `${topCat.name} led categories at ${formatMoney(topCat.net_sales, sym)} (${formatPct(topCat.net_sales / kpis.net_sales, 1)} share). Best product: ${topProd.product} (${formatMoney(topProd.net_sales, sym)}).`,
      });
    }

    if (kpis.orders + kpis.returned_orders > 0) {
      const eligible = analysis.products.filter((p) => p.orders + p.returned_orders >= 5);
      const pool = eligible.length > 0 ? eligible : analysis.products;
      const highestReturn = pool.slice().sort((a, b) => b.return_rate - a.return_rate || b.returned_orders - a.returned_orders)[0];
      if (highestReturn && highestReturn.returned_orders > 0) {
        const multiple = kpis.return_rate > 0 ? highestReturn.return_rate / kpis.return_rate : 0;
        const cmp = multiple >= 1.25 ? ` (${multiple.toFixed(1)}× avg)` : "";
        insights.push({
          type: "alert",
          title: "Returns to watch",
          text: `${highestReturn.product} had the highest return rate at ${formatPct(highestReturn.return_rate, 1)}${cmp}. Returns reduced sales by ${formatMoney(kpis.returned_value_after_discount, sym)}.`,
        });
      }
    }

    if (analysis.channels.length >= 2) {
      const topChannel = analysis.channels[0];
      const topAov = analysis.channels.filter((c) => c.orders > 0).slice().sort((a, b) => b.aov - a.aov)[0];
      const share = kpis.net_sales > 0 ? topChannel.net_sales / kpis.net_sales : 0;
      insights.push({
        type: "channel",
        title: "Channel leader",
        text: `${topChannel.name} drove ${formatPct(share, 1)} of net sales (${formatInt(topChannel.orders)} orders).${topAov ? ` Highest AOV: ${topAov.name} at ${formatMoneyPrecise(topAov.aov, sym)}.` : ""}`,
      });
    }

    function formatInt(n) { return Number(n || 0).toLocaleString("en-US"); }

    const discPct = kpis.gross_sales > 0 ? kpis.discounts / kpis.gross_sales : 0;
    const costNote = quality && quality.missing_cost_column ? " (Note: unit cost omitted in some rows.)" : "";
    insights.push({
      type: "margin",
      title: "Margin & cleanup",
      text: `Profit margin was ${formatPct(kpis.profit_margin, 1)} with discounts at ${formatPct(discPct, 1)} of gross sales.${quality ? ` ${quality.fixed_rows} rows fixed, ${quality.excluded_rows} excluded.` : ""}${costNote}`,
    });

    return insights.slice(0, 4);
  }

  function analyzeDataset(cleanRows, options) {
    const opts = options || {};
    const currencySymbol = opts.currencySymbol || "$";
    const quality = opts.quality || null;

    const kpisBase = computeMetrics(cleanRows);
    const monthKeys = buildContinuousMonths(cleanRows);
    const rowsByMonth = new Map();
    for (const key of monthKeys) rowsByMonth.set(key, []);
    for (const r of cleanRows) rowsByMonth.get(r.month).push(r);

    const monthly = monthKeys.map((ym) => ({
      month: ym,
      label: formatMonthLabel(ym),
      ...computeMetrics(rowsByMonth.get(ym)),
      mom_growth: null,
    }));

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
    normalizeStatus,
    cleanDataset,
    mergeCleanedDatasets,
    filterRows,
    computeMetrics,
    analyzeDataset,
    generateInsights,
  };
});
