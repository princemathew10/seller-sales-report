/**
 * Seller Sales Report — Google Sheets Automated Version
 *
 * Uses only free Google Sheets / Google Apps Script features (no paid APIs).
 * Sample dataset notice: "Northpine Home & Goods" sample orders are 100% fictional.
 *
 * Tabs managed by this script:
 *   - Raw_Orders   : Raw imported order rows (your CSV or the fictional sample CSV)
 *   - Clean_Orders : Validated, standardized order rows used for calculations
 *   - Data_Quality : Every row auto-fixed or excluded, and why
 *   - Summary      : KPIs, metric definitions, breakdowns, Top/Bottom products, & 4 charts
 */

const REPORT_CONFIG = {
  RAW_SHEET: 'Raw_Orders',
  CLEAN_SHEET: 'Clean_Orders',
  QUALITY_SHEET: 'Data_Quality',
  SUMMARY_SHEET: 'Summary',
  CURRENCY_SYMBOL: '$', // Symbol only — no currency conversion is applied
  SAMPLE_CSV_URL:
    'https://raw.githubusercontent.com/princemathew10/seller-sales-report/main/docs/data/sample_orders_fictional.csv',
  PROP_DRIVE_FILE_ID: 'SELLER_REPORT_DRIVE_CSV_ID',
  PROP_SOURCE_LABEL: 'SELLER_REPORT_SOURCE_LABEL',
  TRIGGER_HANDLER: 'weeklyRefreshJob',
};

const CANONICAL_HEADERS = [
  'order_id',
  'order_date',
  'sku',
  'product',
  'category',
  'quantity',
  'unit_price',
  'unit_cost',
  'discount',
  'channel',
  'region',
  'status',
];

const HEADER_SYNONYMS = {
  order_id: ['order_id', 'order id', 'order number', 'order no', 'order #', 'amazon-order-id', 'order item id', 'sub order no', 'order sn', 'order_release_id', 'invoice id', 'name', '# de venta'],
  order_date: ['order_date', 'order date', 'date', 'purchase-date', 'ordered on', 'created at', 'created time', 'order timestamp', 'sale date', 'fecha de venta', 'datum'],
  sku: ['sku', 'item code', 'product code', 'variant sku', 'lineitem sku', 'seller sku', 'seller_sku_code', 'asin', 'fsn', 'ean', 'custom label', 'style_id'],
  product: ['product', 'product name', 'product-name', 'product title', 'item', 'item name', 'title', 'lineitem name', 'sku name', 'producto', 'artikel'],
  category: ['category', 'product category', 'product type', 'vertical', 'l1_category', 'l1 category', 'type', 'department', 'kategorie'],
  quantity: ['quantity', 'qty', 'quantity-purchased', 'qty_sold', 'units', 'units_sold', 'ordered_qty', 'item quantity', 'lineitem quantity', 'cantidad', 'menge'],
  unit_price: ['unit_price', 'unit price', 'price', 'item-price', 'selling price per item', 'selling_price', 'sale price', 'line subtotal', 'sold for', 'sku unit original price', 'deal price', 'supplier listed price (incl. gst)', 'ingresos por productos', 'precio', 'preis'],
  unit_cost: ['unit_cost', 'unit cost', 'cost', 'cogs', 'cost per item', 'landing cost', 'buying price', 'cost price'],
  discount: ['discount', 'discount amount', 'line discount', 'promo discount', 'item-promotion-discount', 'seller discount', 'offer_discount', 'coupon_discount', 'sku seller discount', 'cart discount amount', 'coupon', 'rabatt'],
  channel: ['channel', 'sales channel', 'sales-channel', 'platform', 'marketplace', 'marketplace_name', 'source', 'app', 'portal'],
  region: ['region', 'area', 'territory', 'zone', 'shipping region', 'ship-state', 'buyer state', 'delivery state', 'billing province', 'shipping province', 'dark_store', 'dark store', 'city', 'hub', 'state', 'country'],
  status: ['status', 'order status', 'order-status', 'item-status', 'fulfillment status', 'financial status', 'order state', 'order item status', 'reason for credit entry', 'delivery_status', 'estado'],
};

const MONTH_LOOKUP = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3,
  apr: 4, april: 4, may: 5, jun: 6, june: 6, jul: 7, july: 7,
  aug: 8, august: 8, sep: 9, sept: 9, september: 9,
  oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

const MONTH_NAMES = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DELIVERED_ALIASES = { delivered: 1, shipped: 1, completed: 1, fulfilled: 1, dispatched: 1, paid: 1, closed: 1, success: 1, sold: 1 };
const RETURNED_ALIASES = { returned: 1, return: 1, refunded: 1, 'partially refunded': 1, partially_refunded: 1, rto: 1, rto_complete: 1, 'rto complete': 1, rto_delivered: 1, 'rto delivered': 1, 'customer return': 1, 'courier return': 1, undelivered: 1 };
const CANCELLED_ALIASES = { cancelled: 1, canceled: 1, voided: 1, rejected: 1, failed: 1, 'buyer cancelled': 1, 'seller cancelled': 1, 'order cancelled': 1, 'auto cancelled': 1 };

/**
 * Adds a custom "Sales Report" menu when the spreadsheet opens.
 */
function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Sales Report')
    .addItem('Refresh Report Now', 'refreshSalesReport')
    .addSeparator()
    .addItem('Import Fictional Sample CSV', 'importSampleCsv')
    .addItem('Import CSV from Google Drive File ID', 'importCsvFromDrivePrompt')
    .addSeparator()
    .addItem('Enable Weekly Auto-Refresh (Mondays 8 AM)', 'setupWeeklyTrigger')
    .addItem('Disable Weekly Auto-Refresh', 'removeWeeklyTrigger')
    .addToUi();
}

/**
 * Downloads the fictional portfolio sample CSV into Raw_Orders and builds the report.
 */
function importSampleCsv() {
  const response = UrlFetchApp.fetch(REPORT_CONFIG.SAMPLE_CSV_URL, { muteHttpExceptions: true });
  if (response.getResponseCode() !== 200) {
    throw new Error(
      'Could not download sample CSV (HTTP ' +
        response.getResponseCode() +
        '). Check that the repository is public or paste sample_orders_fictional.csv into Raw_Orders.'
    );
  }
  const csvText = response.getContentText('UTF-8').replace(/^\uFEFF/, '');
  const rows = Utilities.parseCsv(csvText);
  writeRawRows_(rows);

  const props = PropertiesService.getDocumentProperties();
  props.deleteProperty(REPORT_CONFIG.PROP_DRIVE_FILE_ID);
  props.setProperty(
    REPORT_CONFIG.PROP_SOURCE_LABEL,
    'Fictional Sample Data — Northpine Home & Goods (Demo Store)'
  );

  refreshSalesReport();
  safeAlert_('Fictional sample orders imported and report refreshed.');
}

/**
 * Prompts the user for a Google Drive CSV File ID, saves it for weekly refreshes,
 * imports it into Raw_Orders, and rebuilds the report.
 */
function importCsvFromDrivePrompt() {
  const ui = SpreadsheetApp.getUi();
  const prompt = ui.prompt(
    'Import CSV from Google Drive',
    'Paste the Google Drive File ID for your orders CSV (from the file URL between /d/ and /view). This ID will also be reused if you enable weekly auto-refresh.',
    ui.ButtonSet.OK_CANCEL
  );
  if (prompt.getSelectedButton() !== ui.Button.OK) return;

  const fileId = prompt.getResponseText().trim();
  if (!fileId) {
    safeAlert_('No File ID entered.');
    return;
  }

  importCsvFromDrive_(fileId);
  refreshSalesReport();
  safeAlert_('CSV imported from Google Drive and report refreshed.');
}

function importCsvFromDrive_(fileId) {
  const file = DriveApp.getFileById(fileId);
  const csvText = file.getBlob().getDataAsString('UTF-8').replace(/^\uFEFF/, '');
  const rows = Utilities.parseCsv(csvText);
  writeRawRows_(rows);

  const props = PropertiesService.getDocumentProperties();
  props.setProperty(REPORT_CONFIG.PROP_DRIVE_FILE_ID, fileId);
  props.setProperty(REPORT_CONFIG.PROP_SOURCE_LABEL, 'Google Drive CSV: ' + file.getName());
}

/**
 * Trigger handler: re-imports the saved Drive CSV (if set) and rebuilds the report.
 */
function weeklyRefreshJob() {
  const props = PropertiesService.getDocumentProperties();
  const savedFileId = props.getProperty(REPORT_CONFIG.PROP_DRIVE_FILE_ID);
  if (savedFileId) {
    importCsvFromDrive_(savedFileId);
  }
  refreshSalesReport();
}

/**
 * Creates a single weekly Monday 8 AM time-driven trigger (removes any duplicates first).
 */
function setupWeeklyTrigger() {
  removeWeeklyTrigger(true);
  ScriptApp.newTrigger(REPORT_CONFIG.TRIGGER_HANDLER)
    .timeBased()
    .everyWeeks(1)
    .onWeekDay(ScriptApp.WeekDay.MONDAY)
    .atHour(8)
    .create();
  safeAlert_('Weekly auto-refresh enabled (runs every Monday around 8:00 AM spreadsheet time).');
}

/**
 * Removes all weekly auto-refresh triggers created by this script.
 */
function removeWeeklyTrigger(silent) {
  const triggers = ScriptApp.getProjectTriggers();
  let removed = 0;
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === REPORT_CONFIG.TRIGGER_HANDLER) {
      ScriptApp.deleteTrigger(triggers[i]);
      removed++;
    }
  }
  if (!silent) {
    safeAlert_(
      removed > 0
        ? 'Weekly auto-refresh disabled (' + removed + ' trigger removed).'
        : 'No active weekly auto-refresh trigger was found.'
    );
  }
}

/**
 * Main entry point: reads Raw_Orders, cleans & validates rows, logs every fix/exclusion,
 * writes Clean_Orders, Data_Quality, and Summary tabs, and builds 4 native charts.
 */
function refreshSalesReport() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rawSheet = ss.getSheetByName(REPORT_CONFIG.RAW_SHEET);
  if (!rawSheet) {
    throw new Error(
      'Tab "' +
        REPORT_CONFIG.RAW_SHEET +
        '" not found. Run "Import Fictional Sample CSV" first or paste your orders into a tab named Raw_Orders.'
    );
  }

  const rawValues = rawSheet.getDataRange().getDisplayValues();
  if (rawValues.length < 2) {
    throw new Error('Raw_Orders must contain a header row and at least one order row.');
  }

  const headers = rawValues[0].map(function (h) {
    return String(h || '').trim();
  });
  const mapping = autoMatchColumns_(headers);
  const required = ['order_id', 'order_date', 'product', 'quantity', 'unit_price'];
  const missing = required.filter(function (k) {
    return mapping[k] < 0;
  });
  if (missing.length > 0) {
    throw new Error('Raw_Orders is missing required columns: ' + missing.join(', '));
  }

  const cleaned = cleanRows_(rawValues.slice(1), mapping);
  const analysis = analyzeRows_(cleaned.cleanRows);
  const sourceLabel =
    PropertiesService.getDocumentProperties().getProperty(REPORT_CONFIG.PROP_SOURCE_LABEL) ||
    'Manual data in Raw_Orders tab';

  writeCleanSheet_(ss, cleaned.cleanRows);
  writeQualitySheet_(ss, cleaned.issues, cleaned.summary);
  writeSummarySheet_(ss, analysis, cleaned.summary, sourceLabel);
}

/* ==================== Parsing, Cleaning & Metrics ==================== */

function normalizeHeader_(value) {
  return String(value || '')
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function autoMatchColumns_(headers) {
  const norm = headers.map(normalizeHeader_);
  const used = {};
  const mapping = {};

  CANONICAL_HEADERS.forEach(function (key) {
    const idx = norm.findIndex(function (h, i) {
      return !used[i] && h === normalizeHeader_(key);
    });
    if (idx !== -1) {
      mapping[key] = idx;
      used[idx] = true;
    } else {
      mapping[key] = -1;
    }
  });

  CANONICAL_HEADERS.forEach(function (key) {
    if (mapping[key] !== -1) return;
    const syns = (HEADER_SYNONYMS[key] || []).map(normalizeHeader_);
    const idx = norm.findIndex(function (h, i) {
      return !used[i] && h !== '' && syns.indexOf(h) !== -1;
    });
    if (idx !== -1) {
      mapping[key] = idx;
      used[idx] = true;
    }
  });

  return mapping;
}

function isValidDate_(year, month, day) {
  if (year < 1900 || year > 2100 || month < 1 || month > 12) return false;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return day >= 1 && day <= maxDay;
}

function toIso_(y, m, d) {
  return (
    String(y).padStart(4, '0') +
    '-' +
    String(m).padStart(2, '0') +
    '-' +
    String(d).padStart(2, '0')
  );
}

function parseOrderDate_(raw) {
  const full = String(raw || '').trim();
  if (!full) return { iso: null, standardized: false, error: 'Missing order_date' };

  const tMatch = /^(.+?)[T\s](\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*[APap][Mm])?(?:\s*(?:Z|[+-]\d{2}:?\d{2}))?)$/.exec(full);
  const val = tMatch ? tMatch[1].trim() : full;
  const hadTime = Boolean(tMatch);

  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    return isValidDate_(y, mo, d)
      ? { iso: toIso_(y, mo, d), standardized: hadTime, error: null }
      : { iso: null, standardized: false, error: "Unrecognized date format: '" + full + "'" };
  }

  m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(val);
  if (m) {
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    return isValidDate_(y, mo, d)
      ? { iso: toIso_(y, mo, d), standardized: true, error: null }
      : { iso: null, standardized: false, error: "Unrecognized date format: '" + full + "'" };
  }

  m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(val);
  if (m) {
    const d = Number(m[1]), mo = Number(m[2]), y = Number(m[3]);
    return isValidDate_(y, mo, d)
      ? { iso: toIso_(y, mo, d), standardized: true, error: null }
      : { iso: null, standardized: false, error: "Unrecognized date format: '" + full + "'" };
  }

  m = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4})$/.exec(val);
  if (m) {
    const a = Number(m[1]), b = Number(m[3]), y = Number(m[4]);
    const mo = a > 12 && b <= 12 ? b : a;
    const d = a > 12 && b <= 12 ? a : b;
    return isValidDate_(y, mo, d)
      ? { iso: toIso_(y, mo, d), standardized: true, error: null }
      : { iso: null, standardized: false, error: "Unrecognized date format: '" + full + "'" };
  }

  m = /^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s](\d{4})$/.exec(val);
  if (m) {
    const mo = MONTH_LOOKUP[m[2].toLowerCase()];
    const d = Number(m[1]), y = Number(m[3]);
    return mo && isValidDate_(y, mo, d)
      ? { iso: toIso_(y, mo, d), standardized: true, error: null }
      : { iso: null, standardized: false, error: "Unrecognized date format: '" + full + "'" };
  }

  m = /^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/.exec(val);
  if (m) {
    const mo = MONTH_LOOKUP[m[1].toLowerCase()];
    const d = Number(m[2]), y = Number(m[3]);
    return mo && isValidDate_(y, mo, d)
      ? { iso: toIso_(y, mo, d), standardized: true, error: null }
      : { iso: null, standardized: false, error: "Unrecognized date format: '" + full + "'" };
  }

  return { iso: null, standardized: false, error: "Unrecognized date format: '" + full + "'" };
}

function cleanNumber_(raw) {
  const original = String(raw || '').replace(/\u00A0/g, ' ').trim();
  if (!original) return { blank: true, valid: false, value: null, cleaned: false };
  let stripped = original
    .replace(/^(?:INR|USD|EUR|GBP|AED|SAR|AUD|CAD|SGD|MYR|BRL|MXN|PLN|CHF|ZAR|JPY|IDR|PHP|THB)\b|\b(?:INR|USD|EUR|GBP|AED|SAR|AUD|CAD|SGD|MYR|BRL|MXN|PLN|CHF|ZAR|JPY|IDR|PHP|THB)$/gi, '')
    .replace(/(?:Mex\$|A\$|C\$|S\$|R\$|Rs\.?|\bRM\b|[$₹£€¥₩₱₫฿₺₦]|zł)/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (stripped.indexOf(',') !== -1 && stripped.indexOf('.') !== -1) {
    if (stripped.lastIndexOf(',') > stripped.lastIndexOf('.')) {
      stripped = stripped.replace(/\./g, '').replace(',', '.');
    } else {
      stripped = stripped.replace(/,/g, '');
    }
  } else if (stripped.indexOf(',') !== -1) {
    stripped = /^-?\d+,\d{1,2}$/.test(stripped) ? stripped.replace(',', '.') : stripped.replace(/,/g, '');
  }
  const cleaned = stripped !== original;
  if (!/^-?\d+(\.\d+)?$/.test(stripped)) {
    return { blank: false, valid: false, value: null, cleaned: cleaned };
  }
  const num = Number(stripped);
  return isFinite(num)
    ? { blank: false, valid: true, value: num, cleaned: cleaned }
    : { blank: false, valid: false, value: null, cleaned: cleaned };
}

function round2_(n) {
  return Math.round((Number(n) + 1e-12) * 100) / 100;
}

function cleanRows_(dataRows, mapping) {
  const cleanRows = [];
  const issues = [];
  const seen = {};
  const hasCostCol = mapping.unit_cost >= 0;
  const hasStatusCol = mapping.status >= 0;

  for (let i = 0; i < dataRows.length; i++) {
    const row = dataRows[i];
    const rowNum = i + 2;
    const raw = {};
    const fpParts = [];
    let allBlank = true;

    for (let c = 0; c < CANONICAL_HEADERS.length; c++) {
      const key = CANONICAL_HEADERS[c];
      const idx = mapping[key];
      const val = idx >= 0 && idx < row.length ? String(row[idx] || '') : '';
      raw[key] = val;
      const trimmed = val.trim();
      if (trimmed !== '') allBlank = false;
      fpParts.push(trimmed);
    }

    if (allBlank) {
      issues.push([rowNum, '(blank)', 'Excluded', 'Blank row']);
      continue;
    }

    const fp = fpParts.join('\u001F');
    if (seen[fp]) {
      issues.push([rowNum, raw.order_id.trim() || '(blank)', 'Excluded', 'Duplicate of row ' + seen[fp]]);
      continue;
    }
    seen[fp] = rowNum;

    const fixes = [];
    const exclusions = [];

    const orderId = raw.order_id.trim();
    if (!orderId) exclusions.push('Missing order_id');

    const dateRes = parseOrderDate_(raw.order_date);
    if (dateRes.error) {
      exclusions.push(dateRes.error);
    } else if (dateRes.standardized) {
      fixes.push("Standardized date from '" + raw.order_date.trim() + "' to '" + dateRes.iso + "'");
    }

    let sku = raw.sku.trim();
    let product = raw.product.trim();
    if (!sku && !product) {
      exclusions.push('Missing product and sku');
    } else if (!product) {
      product = 'Unknown Product (' + sku + ')';
      fixes.push("Blank product set to '" + product + "'");
    } else if (!sku) {
      sku = 'UNKNOWN-SKU';
      fixes.push("Blank sku set to 'UNKNOWN-SKU'");
    }

    let status = 'delivered';
    if (hasStatusCol) {
      const rawStatus = raw.status;
      const lowerStatus = rawStatus.trim().toLowerCase().replace(/\s+/g, ' ');
      if (!lowerStatus) {
        exclusions.push('Missing status');
      } else {
        const canon = DELIVERED_ALIASES[lowerStatus] ? 'delivered' : RETURNED_ALIASES[lowerStatus] ? 'returned' : CANCELLED_ALIASES[lowerStatus] ? 'cancelled' : '';
        if (!canon) {
          exclusions.push("Invalid status: '" + rawStatus.trim() + "'");
        } else {
          status = canon;
          if (rawStatus !== canon) fixes.push("Normalized status from '" + rawStatus + "' to '" + canon + "'");
        }
      }
    }

    const qtyRes = cleanNumber_(raw.quantity);
    let quantity = 0;
    if (qtyRes.blank) exclusions.push('Missing quantity');
    else if (!qtyRes.valid) exclusions.push("Invalid quantity: '" + raw.quantity.trim() + "'");
    else if (qtyRes.value <= 0) exclusions.push('Negative or zero quantity (' + qtyRes.value + ')');
    else if (Math.floor(qtyRes.value) !== qtyRes.value) exclusions.push('Non-integer quantity (' + qtyRes.value + ')');
    else {
      quantity = qtyRes.value;
      if (qtyRes.cleaned) fixes.push("Cleaned formatting in quantity ('" + raw.quantity.trim() + "')");
    }

    const priceRes = cleanNumber_(raw.unit_price);
    let unitPrice = 0;
    if (priceRes.blank) exclusions.push('Missing unit_price');
    else if (!priceRes.valid) exclusions.push("Invalid unit_price: '" + raw.unit_price.trim() + "'");
    else if (priceRes.value < 0) exclusions.push('Negative unit_price (' + priceRes.value + ')');
    else {
      unitPrice = round2_(priceRes.value);
      if (priceRes.cleaned) fixes.push("Cleaned formatting in unit_price ('" + raw.unit_price.trim() + "')");
    }

    let unitCost = 0;
    if (hasCostCol) {
      const costRes = cleanNumber_(raw.unit_cost);
      if (costRes.blank) exclusions.push('Missing unit_cost');
      else if (!costRes.valid) exclusions.push("Invalid unit_cost: '" + raw.unit_cost.trim() + "'");
      else if (costRes.value < 0) exclusions.push('Negative unit_cost (' + costRes.value + ')');
      else {
        unitCost = round2_(costRes.value);
        if (costRes.cleaned) fixes.push("Cleaned formatting in unit_cost ('" + raw.unit_cost.trim() + "')");
      }
    }

    const discRes = cleanNumber_(raw.discount);
    let discount = 0;
    if (discRes.blank) {
      discount = 0;
      fixes.push('Blank discount set to 0');
    } else if (!discRes.valid) {
      exclusions.push("Invalid discount: '" + raw.discount.trim() + "'");
    } else if (discRes.value < 0) {
      exclusions.push('Negative discount (' + discRes.value + ')');
    } else {
      discount = round2_(discRes.value);
      if (discRes.cleaned) fixes.push("Cleaned formatting in discount ('" + raw.discount.trim() + "')");
    }

    if (quantity > 0 && priceRes.valid && priceRes.value >= 0 && discRes.valid && discRes.value >= 0) {
      const lineGross = round2_(quantity * unitPrice);
      if (discount > lineGross) {
        discount = lineGross;
        fixes.push('Discount exceeded line gross; capped at line gross');
      }
    }

    let category = raw.category.trim();
    if (!category) { category = 'Unspecified'; fixes.push("Blank category set to 'Unspecified'"); }
    let channel = raw.channel.trim();
    if (!channel) { channel = 'Unspecified'; fixes.push("Blank channel set to 'Unspecified'"); }
    let region = raw.region.trim();
    if (!region) { region = 'Unspecified'; fixes.push("Blank region set to 'Unspecified'"); }

    if (exclusions.length > 0) {
      issues.push([rowNum, orderId || '(blank)', 'Excluded', exclusions.join('; ')]);
      continue;
    }

    if (fixes.length > 0) {
      issues.push([rowNum, orderId, 'Fixed', fixes.join('; ')]);
    }

    cleanRows.push({
      order_id: orderId,
      order_date: dateRes.iso,
      month: dateRes.iso.slice(0, 7),
      sku: sku,
      product: product,
      category: category,
      quantity: quantity,
      unit_price: unitPrice,
      unit_cost: unitCost,
      discount: discount,
      channel: channel,
      region: region,
      status: status,
    });
  }

  let fixedRows = 0;
  let excludedRows = 0;
  issues.forEach(function (iss) {
    if (iss[2] === 'Fixed') fixedRows++;
    else excludedRows++;
  });

  return {
    cleanRows: cleanRows,
    issues: issues,
    summary: {
      raw_rows: dataRows.length,
      clean_rows: cleanRows.length,
      fixed_rows: fixedRows,
      excluded_rows: excludedRows,
    },
  };
}

function computeMetrics_(rows) {
  let grossSales = 0;
  let discounts = 0;
  let returnedAfterDisc = 0;
  let deliveredNet = 0;
  let deliveredCogs = 0;
  let deliveredUnits = 0;
  const delIds = {};
  const retIds = {};
  const canIds = {};

  rows.forEach(function (r) {
    const lineGross = r.quantity * r.unit_price;
    const lineNet = lineGross - r.discount;
    if (r.status === 'delivered') {
      grossSales += lineGross;
      discounts += r.discount;
      deliveredNet += lineNet;
      deliveredCogs += r.unit_cost * r.quantity;
      deliveredUnits += r.quantity;
      delIds[r.order_id] = true;
    } else if (r.status === 'returned') {
      grossSales += lineGross;
      discounts += r.discount;
      returnedAfterDisc += lineNet;
      retIds[r.order_id] = true;
    } else if (r.status === 'cancelled') {
      canIds[r.order_id] = true;
    }
  });

  const netSales = grossSales - discounts - returnedAfterDisc;
  const profit = netSales - deliveredCogs;
  const orders = Object.keys(delIds).length;
  const returnedOrders = Object.keys(retIds).length;
  const cancelledOrders = Object.keys(canIds).length;

  return {
    gross_sales: round2_(grossSales),
    discounts: round2_(discounts),
    returned_value_after_discount: round2_(returnedAfterDisc),
    net_sales: round2_(netSales),
    delivered_cogs: round2_(deliveredCogs),
    profit: round2_(profit),
    profit_margin: netSales > 0 ? profit / netSales : 0,
    delivered_units: deliveredUnits,
    orders: orders,
    returned_orders: returnedOrders,
    cancelled_orders: cancelledOrders,
    aov: orders > 0 ? round2_(deliveredNet / orders) : 0,
    return_rate: orders + returnedOrders > 0 ? returnedOrders / (orders + returnedOrders) : 0,
  };
}

function groupBy_(rows, keyName) {
  const map = {};
  rows.forEach(function (r) {
    const k = r[keyName];
    if (!map[k]) map[k] = [];
    map[k].push(r);
  });
  const out = Object.keys(map).map(function (k) {
    const m = computeMetrics_(map[k]);
    m.name = k;
    return m;
  });
  out.sort(function (a, b) {
    return b.net_sales !== a.net_sales ? b.net_sales - a.net_sales : a.name.localeCompare(b.name);
  });
  return out;
}

function analyzeRows_(rows) {
  const kpis = computeMetrics_(rows);

  const monthMap = {};
  rows.forEach(function (r) {
    if (!monthMap[r.month]) monthMap[r.month] = [];
    monthMap[r.month].push(r);
  });

  const monthly = [];
  if (rows.length > 0) {
    const monthsSorted = Object.keys(monthMap).sort();
    const startParts = monthsSorted[0].split('-').map(Number);
    const endParts = monthsSorted[monthsSorted.length - 1].split('-').map(Number);
    let y = startParts[0], mo = startParts[1];
    while (y < endParts[0] || (y === endParts[0] && mo <= endParts[1])) {
      const ym = String(y).padStart(4, '0') + '-' + String(mo).padStart(2, '0');
      const m = computeMetrics_(monthMap[ym] || []);
      m.month = ym;
      m.label = MONTH_NAMES[mo] + ' ' + y;
      if (monthly.length > 0 && monthly[monthly.length - 1].net_sales > 0) {
        m.mom_growth = (m.net_sales - monthly[monthly.length - 1].net_sales) / monthly[monthly.length - 1].net_sales;
      } else {
        m.mom_growth = null;
      }
      monthly.push(m);
      mo++;
      if (mo > 12) { mo = 1; y++; }
    }
  }

  kpis.latest_mom_growth = monthly.length >= 2 ? monthly[monthly.length - 1].mom_growth : null;
  kpis.latest_month_label = monthly.length >= 2 ? monthly[monthly.length - 1].label : '';
  kpis.prev_month_label = monthly.length >= 2 ? monthly[monthly.length - 2].label : '';

  const categories = groupBy_(rows, 'category');
  const channels = groupBy_(rows, 'channel');
  const regions = groupBy_(rows, 'region');

  const skuMap = {};
  rows.forEach(function (r) {
    if (!skuMap[r.sku]) skuMap[r.sku] = { product: r.product, category: r.category, rows: [] };
    skuMap[r.sku].rows.push(r);
  });
  const products = Object.keys(skuMap).map(function (sku) {
    const m = computeMetrics_(skuMap[sku].rows);
    m.sku = sku;
    m.product = skuMap[sku].product;
    m.category = skuMap[sku].category;
    return m;
  });
  products.sort(function (a, b) {
    return b.net_sales !== a.net_sales ? b.net_sales - a.net_sales : a.sku.localeCompare(b.sku);
  });

  const bottomProducts = products.slice().sort(function (a, b) {
    return a.net_sales !== b.net_sales ? a.net_sales - b.net_sales : a.sku.localeCompare(b.sku);
  }).slice(0, 5);

  return {
    kpis: kpis,
    monthly: monthly,
    categories: categories,
    channels: channels,
    regions: regions,
    topProducts: products.slice(0, 5),
    bottomProducts: bottomProducts,
  };
}

/* ==================== Sheet Writers & Charts ==================== */

function getOrCreateSheet_(ss, name) {
  let sh = ss.getSheetByName(name);
  if (!sh) sh = ss.insertSheet(name);
  return sh;
}

function writeRawRows_(rows) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = getOrCreateSheet_(ss, REPORT_CONFIG.RAW_SHEET);
  sh.clearContents();
  if (rows.length > 0) {
    sh.getRange(1, 1, rows.length, rows[0].length).setValues(rows);
  }
}

function writeCleanSheet_(ss, cleanRows) {
  const sh = getOrCreateSheet_(ss, REPORT_CONFIG.CLEAN_SHEET);
  sh.clear();
  const headers = [
    'order_id', 'order_date', 'month', 'sku', 'product', 'category',
    'quantity', 'unit_price', 'unit_cost', 'discount', 'line_gross', 'line_net',
    'channel', 'region', 'status',
  ];
  const values = [headers].concat(
    cleanRows.map(function (r) {
      const lineGross = round2_(r.quantity * r.unit_price);
      const lineNet = round2_(lineGross - r.discount);
      return [
        r.order_id, r.order_date, r.month, r.sku, r.product, r.category,
        r.quantity, r.unit_price, r.unit_cost, r.discount, lineGross, lineNet,
        r.channel, r.region, r.status,
      ];
    })
  );
  sh.getRange(1, 1, values.length, headers.length).setValues(values);
  sh.getRange(1, 1, 1, headers.length).setFontWeight('bold').setBackground('#0F766E').setFontColor('#FFFFFF');
  sh.setFrozenRows(1);
}

function writeQualitySheet_(ss, issues, summary) {
  const sh = getOrCreateSheet_(ss, REPORT_CONFIG.QUALITY_SHEET);
  sh.clear();
  const rows = [
    ['Data Quality Log — Summary', 'Count'],
    ['Raw rows read', summary.raw_rows],
    ['Clean rows used', summary.clean_rows],
    ['Rows auto-fixed', summary.fixed_rows],
    ['Rows excluded', summary.excluded_rows],
    [],
    ['Source Row #', 'Order ID', 'Action', 'Reason / Change Made'],
  ].concat(
    issues.length > 0 ? issues : [['—', '—', 'None', 'No issues detected.']]
  );
  sh.getRange(1, 1, rows.length, 4).setValues(rows.map(function (r) {
    while (r.length < 4) r.push('');
    return r;
  }));
  sh.getRange('A1:B1').setFontWeight('bold').setBackground('#0F766E').setFontColor('#FFFFFF');
  sh.getRange('A7:D7').setFontWeight('bold').setBackground('#334155').setFontColor('#FFFFFF');
  sh.setColumnWidth(4, 520);
}

function writeSummarySheet_(ss, analysis, dqSummary, sourceLabel) {
  const sh = getOrCreateSheet_(ss, REPORT_CONFIG.SUMMARY_SHEET);
  sh.getCharts().forEach(function (ch) { sh.removeChart(ch); });
  sh.clear();

  const sym = REPORT_CONFIG.CURRENCY_SYMBOL;
  const k = analysis.kpis;
  const nowStr = Utilities.formatDate(new Date(), ss.getSpreadsheetTimeZone(), 'yyyy-MM-dd HH:mm');
  const grid = [];

  function pushRow(arr) {
    const row = arr.slice(0, 7);
    while (row.length < 7) row.push('');
    grid.push(row);
    return grid.length; // 1-based row number
  }

  pushRow(['Seller Sales Report — Automated Summary']);
  pushRow(['Source', sourceLabel]);
  pushRow(['Last Refreshed', nowStr, '', 'Currency Symbol (No Conversion)', sym]);
  pushRow(['Data Quality', dqSummary.clean_rows + ' clean / ' + dqSummary.fixed_rows + ' fixed / ' + dqSummary.excluded_rows + ' excluded (of ' + dqSummary.raw_rows + ' raw rows)']);
  pushRow([]);

  const kpiHeaderRow = pushRow(['Key Metric', 'Value', 'Definition']);
  pushRow(['Gross sales', k.gross_sales, 'quantity x unit_price, excluding cancelled orders']);
  pushRow(['Net sales', k.net_sales, 'gross sales - discounts - returned line values after discount']);
  pushRow(['Profit', k.profit, 'net sales - unit_cost x quantity of delivered items']);
  pushRow(['Orders', k.orders, 'distinct delivered order_id']);
  pushRow(['Average order value', k.aov, 'net sales of delivered orders / orders']);
  pushRow(['Return rate', k.return_rate, 'returned orders / (delivered + returned orders)']);
  pushRow([
    'Month-on-month net sales growth',
    k.latest_mom_growth === null ? 'N/A' : k.latest_mom_growth,
    k.latest_month_label ? k.latest_month_label + ' vs ' + k.prev_month_label : 'Requires 2+ months',
  ]);
  pushRow([]);

  // Monthly table
  const monthlyHeaderRow = pushRow(['Month', 'Net Sales', 'Profit', 'Gross Sales', 'Orders', 'Return Rate', 'MoM Growth']);
  analysis.monthly.forEach(function (m) {
    pushRow([m.label, m.net_sales, m.profit, m.gross_sales, m.orders, m.return_rate, m.mom_growth === null ? '' : m.mom_growth]);
  });
  const monthlyEndRow = grid.length;
  pushRow([]);

  // Category table
  const catHeaderRow = pushRow(['Category', 'Net Sales', 'Profit', 'Orders', 'Return Rate']);
  analysis.categories.forEach(function (c) {
    pushRow([c.name, c.net_sales, c.profit, c.orders, c.return_rate]);
  });
  const catEndRow = grid.length;
  pushRow([]);

  // Channel table
  const chanHeaderRow = pushRow(['Channel', 'Net Sales', 'Profit', 'Orders', 'AOV', 'Return Rate']);
  analysis.channels.forEach(function (c) {
    pushRow([c.name, c.net_sales, c.profit, c.orders, c.aov, c.return_rate]);
  });
  const chanEndRow = grid.length;
  pushRow([]);

  // Region table
  const regHeaderRow = pushRow(['Region', 'Net Sales', 'Profit', 'Orders', 'Return Rate']);
  analysis.regions.forEach(function (r) {
    pushRow([r.name, r.net_sales, r.profit, r.orders, r.return_rate]);
  });
  const regEndRow = grid.length;
  pushRow([]);

  // Top 5 Products
  const topHeaderRow = pushRow(['Top 5 Products', 'Category', 'Units', 'Net Sales', 'Profit', 'Return Rate']);
  analysis.topProducts.forEach(function (p) {
    pushRow([p.product, p.category, p.delivered_units, p.net_sales, p.profit, p.return_rate]);
  });
  pushRow([]);

  // Bottom 5 Products
  const botHeaderRow = pushRow(['Bottom 5 Products', 'Category', 'Units', 'Net Sales', 'Profit', 'Return Rate']);
  analysis.bottomProducts.forEach(function (p) {
    pushRow([p.product, p.category, p.delivered_units, p.net_sales, p.profit, p.return_rate]);
  });

  sh.getRange(1, 1, grid.length, 7).setValues(grid);

  // Styling
  const moneyFmt = '"' + sym + '"#,##0.00';
  const moneyIntFmt = '"' + sym + '"#,##0';
  sh.getRange('A1:G1').merge().setFontSize(15).setFontWeight('bold').setBackground('#0F172A').setFontColor('#FFFFFF');
  sh.getRange(kpiHeaderRow, 1, 1, 3).setFontWeight('bold').setBackground('#0F766E').setFontColor('#FFFFFF');
  sh.getRange(kpiHeaderRow + 1, 2, 3, 1).setNumberFormat(moneyIntFmt);
  sh.getRange(kpiHeaderRow + 4, 2, 1, 1).setNumberFormat('#,##0');
  sh.getRange(kpiHeaderRow + 5, 2, 1, 1).setNumberFormat(moneyFmt);
  sh.getRange(kpiHeaderRow + 6, 2, 1, 1).setNumberFormat('0.0%');
  if (k.latest_mom_growth !== null) sh.getRange(kpiHeaderRow + 7, 2, 1, 1).setNumberFormat('0.0%');

  [monthlyHeaderRow, catHeaderRow, chanHeaderRow, regHeaderRow, topHeaderRow, botHeaderRow].forEach(function (r) {
    sh.getRange(r, 1, 1, 7).setFontWeight('bold').setBackground('#334155').setFontColor('#FFFFFF');
  });

  if (analysis.monthly.length > 0) {
    sh.getRange(monthlyHeaderRow + 1, 2, analysis.monthly.length, 3).setNumberFormat(moneyIntFmt);
    sh.getRange(monthlyHeaderRow + 1, 6, analysis.monthly.length, 2).setNumberFormat('0.0%');
  }
  if (analysis.categories.length > 0) {
    sh.getRange(catHeaderRow + 1, 2, analysis.categories.length, 2).setNumberFormat(moneyIntFmt);
    sh.getRange(catHeaderRow + 1, 5, analysis.categories.length, 1).setNumberFormat('0.0%');
  }
  if (analysis.channels.length > 0) {
    sh.getRange(chanHeaderRow + 1, 2, analysis.channels.length, 2).setNumberFormat(moneyIntFmt);
    sh.getRange(chanHeaderRow + 1, 5, analysis.channels.length, 1).setNumberFormat(moneyFmt);
    sh.getRange(chanHeaderRow + 1, 6, analysis.channels.length, 1).setNumberFormat('0.0%');
  }
  if (analysis.regions.length > 0) {
    sh.getRange(regHeaderRow + 1, 2, analysis.regions.length, 2).setNumberFormat(moneyIntFmt);
    sh.getRange(regHeaderRow + 1, 5, analysis.regions.length, 1).setNumberFormat('0.0%');
  }

  sh.setColumnWidth(1, 260);
  sh.setColumnWidth(2, 130);
  sh.setColumnWidth(3, 300);
  sh.setColumnWidth(4, 130);
  sh.setColumnWidth(5, 110);
  sh.setColumnWidth(6, 110);
  sh.setColumnWidth(7, 110);

  // Build 4 native Google Sheets charts on the right side (column I+)
  if (analysis.monthly.length > 0) {
    const monthlyChart = sh
      .newChart()
      .setChartType(Charts.ChartType.COMBO)
      .addRange(sh.getRange(monthlyHeaderRow, 1, monthlyEndRow - monthlyHeaderRow + 1, 3))
      .setNumHeaders(1)
      .setOption('title', 'Monthly Net Sales & Profit')
      .setOption('series', { 0: { type: 'bars', color: '#0F766E' }, 1: { type: 'line', color: '#B45309', lineWidth: 3 } })
      .setPosition(2, 9, 0, 0)
      .setOption('width', 620)
      .setOption('height', 300)
      .build();
    sh.insertChart(monthlyChart);
  }

  if (analysis.categories.length > 0) {
    const catChart = sh
      .newChart()
      .setChartType(Charts.ChartType.BAR)
      .addRange(sh.getRange(catHeaderRow, 1, catEndRow - catHeaderRow + 1, 3))
      .setNumHeaders(1)
      .setOption('title', 'Net Sales & Profit by Category')
      .setOption('colors', ['#0F766E', '#334155'])
      .setPosition(18, 9, 0, 0)
      .setOption('width', 620)
      .setOption('height', 280)
      .build();
    sh.insertChart(catChart);
  }

  if (analysis.channels.length > 0) {
    const chanChart = sh
      .newChart()
      .setChartType(Charts.ChartType.COLUMN)
      .addRange(sh.getRange(chanHeaderRow, 1, chanEndRow - chanHeaderRow + 1, 2))
      .setNumHeaders(1)
      .setOption('title', 'Net Sales by Channel')
      .setOption('colors', ['#0284C7'])
      .setPosition(33, 9, 0, 0)
      .setOption('width', 620)
      .setOption('height', 270)
      .build();
    sh.insertChart(chanChart);
  }

  if (analysis.categories.length > 0) {
    const retChart = sh
      .newChart()
      .setChartType(Charts.ChartType.COLUMN)
      .addRange(sh.getRange(catHeaderRow, 1, catEndRow - catHeaderRow + 1, 1))
      .addRange(sh.getRange(catHeaderRow, 5, catEndRow - catHeaderRow + 1, 1))
      .setNumHeaders(1)
      .setOption('title', 'Return Rate by Category')
      .setOption('colors', ['#BE123C'])
      .setPosition(48, 9, 0, 0)
      .setOption('width', 620)
      .setOption('height', 270)
      .build();
    sh.insertChart(retChart);
  }
}

function safeAlert_(msg) {
  try {
    SpreadsheetApp.getUi().alert(msg);
  } catch (e) {
    Logger.log(msg);
  }
}
