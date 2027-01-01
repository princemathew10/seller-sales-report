(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SellerParser = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CANONICAL_FIELDS = [
    { key: "order_id", label: "Order ID", required: true, hint: "Unique ID per order (order lines share it)" },
    { key: "order_date", label: "Order Date", required: true, hint: "Any common date or timestamp format" },
    { key: "sku", label: "SKU / ASIN / FSN", required: false, hint: "Blank values default to 'UNKNOWN-SKU'" },
    { key: "product", label: "Product Name", required: true, hint: "Item title shown in Top/Bottom rankings" },
    { key: "category", label: "Category / Vertical", required: false, hint: "Blank values default to 'Unspecified'" },
    { key: "quantity", label: "Quantity", required: true, hint: "Positive whole number of units" },
    { key: "unit_price", label: "Price", required: true, hint: "Unit price (or line total if toggled above)" },
    { key: "unit_cost", label: "Unit Cost (COGS)", required: false, hint: "Optional — defaults to 0 if not in export" },
    { key: "discount", label: "Discount", required: false, hint: "Line discount amount (blank = 0)" },
    { key: "channel", label: "Platform / Channel", required: false, hint: "Defaults to file's platform name" },
    { key: "region", label: "Region / State / Store", required: false, hint: "State, city, hub, or dark store" },
    { key: "status", label: "Order Status", required: false, hint: "Optional — defaults to 'delivered' if omitted" },
  ];

  const REQUIRED_KEYS = CANONICAL_FIELDS.filter((f) => f.required).map((f) => f.key);

  const HEADER_SYNONYMS = {
    order_id: [
      "order_id", "order id", "order number", "order no", "order #", "order#", "order",
      "amazon-order-id", "amazon order id", "merchant-order-id", "order item id", "order_item_id",
      "sub order no", "sub_order_no", "order sn", "order_sn", "order_release_id", "order release id",
      "po#", "po number", "name", "shipment id", "shipment_id", "dispatch id", "invoice id", "invoice",
      "transaction id", "receipt id", "# de venta", "numero de pedido", "bestellnummer", "numero de commande",
    ],
    order_date: [
      "order_date", "order date", "date", "purchase-date", "purchase date", "ordered on", "ordered_on",
      "order placed date", "created at", "created_at", "created time", "created_time", "created_on",
      "order timestamp", "order_timestamp", "sale date", "sale_date", "transaction date", "order day",
      "invoice date", "fecha de venta", "fecha", "datum", "date de commande",
    ],
    sku: [
      "sku", "item code", "product code", "variant sku", "lineitem sku", "seller sku", "seller_sku",
      "seller_sku_code", "merchant sku", "asin", "fsn", "custom label", "item id", "item_id", "ean",
      "upc", "gtin", "product id", "product_id", "sku code", "sku_code", "style_id", "style id",
      "part number", "style code", "article id",
    ],
    product: [
      "product", "product name", "product_name", "product-name", "product title", "item", "item name",
      "item_name", "item title", "item description", "title", "lineitem name", "sku name", "sku_name",
      "article_type", "description", "nombre del producto", "producto", "artikel", "produit",
    ],
    category: [
      "category", "product category", "product_category", "product type", "vertical", "l1_category",
      "l1 category", "category_name", "category name", "segment", "type", "department", "collection",
      "group", "categoria", "kategorie", "categorie",
    ],
    quantity: [
      "quantity", "qty", "quantity-purchased", "quantity purchased", "qty_sold", "qty sold",
      "units", "units_sold", "units sold", "ordered_qty", "gross units", "count", "item quantity",
      "lineitem quantity", "quantity sold", "amount qty", "unidades", "cantidad", "menge", "quantite",
    ],
    unit_price: [
      "unit_price", "unit price", "price", "item-price", "item price", "selling price per item",
      "selling price", "selling_price", "sale price", "lineitem price", "retail price",
      "supplier listed price (incl. gst)", "supplier discounted price (incl gst)", "supplier listed price",
      "mrp", "sold for", "sku unit original price", "deal price", "line subtotal", "subtotal",
      "ingresos por productos", "precio", "preis", "prix",
    ],
    unit_cost: [
      "unit_cost", "unit cost", "cost", "cogs", "cost per item", "unit cogs", "item cost",
      "purchase cost", "wholesale cost", "landing cost", "procurement cost", "buying price", "cost price",
    ],
    discount: [
      "discount", "discount amount", "discount_amount", "line discount", "promo discount",
      "item-promotion-discount", "item promotion discount", "seller discount", "offer_discount",
      "offer discount", "coupon_discount", "coupon discount", "promo_amount", "promo amount",
      "sku seller discount", "cart discount amount", "coupon", "savings", "descuento", "rabatt", "remise",
    ],
    channel: [
      "channel", "sales channel", "sales_channel", "sales-channel", "platform", "marketplace",
      "marketplace_name", "source", "store", "storefront", "app", "portal", "aggregator",
    ],
    region: [
      "region", "area", "territory", "zone", "market", "shipping region", "customer region",
      "ship-state", "ship state", "ship-country", "buyer state", "delivery state", "customer state",
      "billing province", "shipping province", "shipping state", "state", "state group",
      "dark_store", "dark store", "city", "hub", "warehouse", "province", "country", "estado", "bundesland",
    ],
    status: [
      "status", "order status", "order_status", "order-status", "item-status", "item status",
      "fulfillment status", "fulfillment_status", "financial status", "financial_status",
      "order state", "order item status", "reason for credit entry", "delivery_status",
      "delivery status", "shipment status", "estado", "bestellstatus", "statut",
    ],
  };

  function normalizeHeader(value) {
    return String(value == null ? "" : value)
      .replace(/^\uFEFF/, "")
      .trim()
      .toLowerCase()
      .replace(/[_-]+/g, " ")
      .replace(/\s+/g, " ");
  }

  /**
   * Detect delimiter (comma, semicolon, or tab) across the first non-empty lines,
   * ignoring delimiters inside double-quoted strings.
   */
  function detectDelimiter(text) {
    const lines = String(text == null ? "" : text)
      .replace(/^\uFEFF/, "")
      .split(/\r\n|\n|\r/)
      .filter((l) => l.trim().length > 0)
      .slice(0, 6);

    if (lines.length === 0) return ",";

    const candidates = ["\t", ";", ","];
    let bestDelim = ",";
    let bestScore = -1;

    for (const d of candidates) {
      const counts = lines.map((line) => {
        let count = 0;
        let inQ = false;
        for (let i = 0; i < line.length; i += 1) {
          const ch = line[i];
          if (ch === '"') {
            if (inQ && line[i + 1] === '"') { i += 1; }
            else { inQ = !inQ; }
          } else if (!inQ && ch === d) {
            count += 1;
          }
        }
        return count;
      });
      const headerCount = counts[0];
      if (headerCount === 0) continue;
      // Reward consistent delimiter counts across rows
      const matches = counts.filter((c) => c === headerCount).length;
      const score = matches * 100 + headerCount;
      if (score > bestScore) {
        bestScore = score;
        bestDelim = d;
      }
    }
    return bestDelim;
  }

  /**
   * RFC 4180 CSV/TSV/semicolon parser handling UTF-8 BOM, CRLF/LF/CR, quoted fields,
   * embedded newlines, and escaped double quotes (""). Trailing blank EOF line dropped.
   */
  function parseCSV(inputText, forcedDelimiter) {
    const text = String(inputText == null ? "" : inputText).replace(/^\uFEFF/, "");
    if (text.trim().length === 0) {
      return {
        headers: [],
        rows: [],
        delimiter: ",",
        error: "The file is empty. Please upload a CSV, TSV, or Excel file with a header row and order data.",
      };
    }

    const delimiter = forcedDelimiter || detectDelimiter(text);
    const parsedRows = [];
    let currentRow = [];
    let currentField = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];

      if (inQuotes) {
        if (ch === '"') {
          if (i + 1 < text.length && text[i + 1] === '"') {
            currentField += '"';
            i += 1;
          } else {
            inQuotes = false;
          }
        } else {
          currentField += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        currentRow.push(currentField);
        currentField = "";
      } else if (ch === "\r") {
        if (i + 1 < text.length && text[i + 1] === "\n") i += 1;
        currentRow.push(currentField);
        parsedRows.push(currentRow);
        currentRow = [];
        currentField = "";
      } else if (ch === "\n") {
        currentRow.push(currentField);
        parsedRows.push(currentRow);
        currentRow = [];
        currentField = "";
      } else {
        currentField += ch;
      }
    }

    if (inQuotes) {
      return {
        headers: [],
        rows: [],
        delimiter,
        error: "Could not read this file because a quoted text field was never closed. Try re-saving as UTF-8 CSV or Excel (.xlsx).",
      };
    }

    if (currentField.length > 0 || currentRow.length > 0) {
      currentRow.push(currentField);
      parsedRows.push(currentRow);
    }

    while (
      parsedRows.length > 0 &&
      parsedRows[parsedRows.length - 1].length === 1 &&
      parsedRows[parsedRows.length - 1][0] === ""
    ) {
      parsedRows.pop();
    }

    if (parsedRows.length === 0) {
      return {
        headers: [],
        rows: [],
        delimiter,
        error: "The file is empty. Please upload a CSV, TSV, or Excel file with a header row and order data.",
      };
    }

    const rawHeaders = parsedRows[0].map((h) => String(h == null ? "" : h).trim());
    if (rawHeaders.every((h) => h === "")) {
      return {
        headers: [],
        rows: [],
        delimiter,
        error: "The first row (header row) is blank. Add column names in row 1 and try again.",
      };
    }

    const dataRows = parsedRows.slice(1).map((row) => {
      const padded = row.slice(0, rawHeaders.length);
      while (padded.length < rawHeaders.length) padded.push("");
      return padded.map((cell) => (cell == null ? "" : String(cell)));
    });

    return { headers: rawHeaders, rows: dataRows, delimiter, error: null };
  }

  /**
   * Parse an Excel workbook (.xlsx / .xls) using SheetJS with cellDates:false
   * so spreadsheet dates convert cleanly to YYYY-MM-DD without timezone shifts.
   */
  function parseWorkbook(arrayBuffer, XLSXLib) {
    const lib = XLSXLib || (typeof XLSX !== "undefined" ? XLSX : null);
    if (!lib) {
      return { headers: [], rows: [], sheetNames: [], selectedSheet: "", error: "Excel reader library failed to load." };
    }
    if (!arrayBuffer || arrayBuffer.byteLength === 0) {
      return { headers: [], rows: [], sheetNames: [], selectedSheet: "", error: "The uploaded file is empty (0 bytes)." };
    }

    let wb;
    try {
      wb = lib.read(new Uint8Array(arrayBuffer), {
        type: "array",
        cellDates: false,
        cellText: false,
      });
    } catch (err) {
      return {
        headers: [],
        rows: [],
        sheetNames: [],
        selectedSheet: "",
        error: "Could not read this Excel file. Please verify it is a valid .xlsx or .xls workbook.",
      };
    }

    if (!wb.SheetNames || wb.SheetNames.length === 0) {
      return { headers: [], rows: [], sheetNames: [], selectedSheet: "", error: "This workbook contains no sheets." };
    }

    const selectedSheet = wb.SheetNames[0];
    const ws = wb.Sheets[selectedSheet];
    const aoa = lib.utils.sheet_to_json(ws, {
      header: 1,
      raw: false,
      defval: "",
      dateNF: "yyyy-mm-dd",
    });

    while (aoa.length > 0 && aoa[aoa.length - 1].every((c) => String(c == null ? "" : c).trim() === "")) {
      aoa.pop();
    }

    if (aoa.length === 0) {
      return { headers: [], rows: [], sheetNames: wb.SheetNames, selectedSheet, error: "The first sheet is empty. Please add a header row and order data." };
    }

    const rawHeaders = aoa[0].map((h) => String(h == null ? "" : h).trim());
    if (rawHeaders.every((h) => h === "")) {
      return { headers: [], rows: [], sheetNames: wb.SheetNames, selectedSheet, error: "The first row (header row) is blank. Add column names in row 1 and try again." };
    }

    const dataRows = aoa.slice(1).map((row) => {
      const padded = row.slice(0, rawHeaders.length);
      while (padded.length < rawHeaders.length) padded.push("");
      return padded.map((cell) => (cell == null ? "" : String(cell)));
    });

    return { headers: rawHeaders, rows: dataRows, sheetNames: wb.SheetNames, selectedSheet, error: null };
  }

  /**
   * Automatically map detected file headers to canonical order fields.
   */
  function autoMatchColumns(headers) {
    const mapping = {};
    const usedIndices = new Set();
    const normalizedHeaders = headers.map((h) => normalizeHeader(h));

    for (const field of CANONICAL_FIELDS) {
      const target = normalizeHeader(field.key);
      const exactIdx = normalizedHeaders.findIndex((h, idx) => !usedIndices.has(idx) && h === target);
      if (exactIdx !== -1) {
        mapping[field.key] = exactIdx;
        usedIndices.add(exactIdx);
      } else {
        mapping[field.key] = -1;
      }
    }

    for (const field of CANONICAL_FIELDS) {
      if (mapping[field.key] !== -1) continue;
      const synonyms = (HEADER_SYNONYMS[field.key] || []).map(normalizeHeader);
      const matchIdx = normalizedHeaders.findIndex(
        (h, idx) => !usedIndices.has(idx) && h !== "" && synonyms.includes(h)
      );
      if (matchIdx !== -1) {
        mapping[field.key] = matchIdx;
        usedIndices.add(matchIdx);
      }
    }

    return mapping;
  }

  /**
   * Detect major global e-commerce / quick-commerce platform format from headers & filename.
   */
  function detectPlatformPreset(headers, fileName) {
    const nh = (headers || []).map(normalizeHeader);
    const has = (name) => nh.includes(normalizeHeader(name));
    const hasAny = (list) => list.some(has);
    const fname = String(fileName || "").toLowerCase();

    if (hasAny(["amazon order id", "purchase date", "item price", "quantity purchased"])) {
      const usesItemPrice = has("item price") && !has("unit price");
      return {
        id: "amazon",
        label: "Amazon Seller Central",
        defaultChannel: "Amazon",
        defaultDateOrder: "MDY",
        defaultPriceMode: usesItemPrice ? "line_total" : "unit",
      };
    }

    if (hasAny(["order item id", "fsn", "ordered on", "buyer state", "vertical"])) {
      return {
        id: "flipkart",
        label: "Flipkart Seller Hub",
        defaultChannel: "Flipkart",
        defaultDateOrder: "DMY",
        defaultPriceMode: "unit",
      };
    }

    if (hasAny(["lineitem name", "lineitem sku", "financial status", "fulfillment status"]) && hasAny(["name", "created at"])) {
      return {
        id: "shopify",
        label: "Shopify",
        defaultChannel: "Shopify",
        defaultDateOrder: "MDY",
        defaultPriceMode: "unit",
      };
    }

    if (hasAny(["sub order no", "supplier listed price", "supplier listed price (incl. gst)", "reason for credit entry"])) {
      return {
        id: "meesho",
        label: "Meesho",
        defaultChannel: "Meesho",
        defaultDateOrder: "DMY",
        defaultPriceMode: "unit",
      };
    }

    if (hasAny(["order release id", "seller sku code", "style id"])) {
      return {
        id: "myntra",
        label: "Myntra",
        defaultChannel: "Myntra",
        defaultDateOrder: "DMY",
        defaultPriceMode: "unit",
      };
    }

    if (
      hasAny(["dark store", "l1 category", "qty sold", "hub", "dispatch id"]) ||
      /blinkit|zepto|instamart|bbnow|bigbasket|swiggy|instacart|doordash|grabmart|quick.?commerce/.test(fname)
    ) {
      let qcChannel = "Quick Commerce";
      if (fname.includes("blinkit")) qcChannel = "Blinkit";
      else if (fname.includes("zepto")) qcChannel = "Zepto";
      else if (fname.includes("instamart") || fname.includes("swiggy")) qcChannel = "Swiggy Instamart";
      else if (fname.includes("bigbasket") || fname.includes("bbnow")) qcChannel = "BigBasket";
      else if (fname.includes("instacart")) qcChannel = "Instacart";
      else if (fname.includes("doordash")) qcChannel = "DoorDash";
      else if (fname.includes("grab")) qcChannel = "GrabMart";
      return {
        id: "quick_commerce",
        label: "Quick Commerce Export",
        defaultChannel: qcChannel,
        defaultDateOrder: "DMY",
        defaultPriceMode: "unit",
      };
    }

    if (has("order number") && hasAny(["line subtotal", "cart discount amount"])) {
      return {
        id: "woocommerce",
        label: "WooCommerce",
        defaultChannel: "WooCommerce",
        defaultDateOrder: "DMY",
        defaultPriceMode: "unit",
      };
    }

    if (has("sale date") && has("item name")) {
      return {
        id: "etsy",
        label: "Etsy",
        defaultChannel: "Etsy",
        defaultDateOrder: "MDY",
        defaultPriceMode: "unit",
      };
    }

    if (hasAny(["custom label", "sold for"])) {
      return {
        id: "ebay",
        label: "eBay",
        defaultChannel: "eBay",
        defaultDateOrder: "MDY",
        defaultPriceMode: "unit",
      };
    }

    if (hasAny(["sku unit original price", "sku seller discount"])) {
      return {
        id: "tiktok",
        label: "TikTok Shop",
        defaultChannel: "TikTok Shop",
        defaultDateOrder: "MDY",
        defaultPriceMode: "unit",
      };
    }

    if (hasAny(["order sn", "deal price", "buyer username"])) {
      return {
        id: "shopee_lazada",
        label: "Shopee / Lazada",
        defaultChannel: fname.includes("lazada") ? "Lazada" : "Shopee",
        defaultDateOrder: "DMY",
        defaultPriceMode: "unit",
      };
    }

    if (hasAny(["# de venta", "fecha de venta", "ingresos por productos"])) {
      return {
        id: "mercado_libre",
        label: "Mercado Libre",
        defaultChannel: "Mercado Libre",
        defaultDateOrder: "DMY",
        defaultPriceMode: "unit",
      };
    }

    // Fallback: friendly channel name from file stem if provided
    let fallbackChannel = "";
    if (fileName) {
      const stem = String(fileName).replace(/\.(csv|tsv|txt|xlsx|xls)$/i, "").replace(/[_-]+/g, " ").trim();
      if (stem && stem.length <= 28) {
        fallbackChannel = stem.replace(/\b\w/g, (c) => c.toUpperCase());
      }
    }

    return {
      id: "generic",
      label: "Standard / Custom Export",
      defaultChannel: fallbackChannel,
      defaultDateOrder: "MDY",
      defaultPriceMode: "unit",
    };
  }

  /**
   * Scan slash/dash date cells to infer DMY vs MDY unambiguously when possible.
   */
  function detectDateOrder(rawRows, dateColIdx, fallbackOrder) {
    if (typeof dateColIdx !== "number" || dateColIdx < 0) return fallbackOrder || "MDY";
    let dmyVotes = 0;
    let mdyVotes = 0;
    const limit = Math.min(rawRows.length, 200);
    for (let i = 0; i < limit; i += 1) {
      const raw = String(rawRows[i][dateColIdx] == null ? "" : rawRows[i][dateColIdx]).trim();
      if (!raw) continue;
      const dateOnly = raw.split(/[T\s]/)[0];
      if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(dateOnly)) return "DMY";
      const m = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4})$/.exec(dateOnly);
      if (m) {
        const a = Number(m[1]);
        const b = Number(m[3]);
        if (a > 12 && b <= 12) dmyVotes += 1;
        else if (b > 12 && a <= 12) mdyVotes += 1;
      }
    }
    if (dmyVotes > mdyVotes) return "DMY";
    if (mdyVotes > dmyVotes) return "MDY";
    return fallbackOrder || "MDY";
  }

  /**
   * Sniff currency symbol from first 30 non-blank price cells (symbol only, no FX conversion).
   */
  function detectCurrencySymbol(rawRows, priceColIdx) {
    if (typeof priceColIdx !== "number" || priceColIdx < 0) return null;
    const limit = Math.min(rawRows.length, 40);
    for (let i = 0; i < limit; i += 1) {
      const v = String(rawRows[i][priceColIdx] == null ? "" : rawRows[i][priceColIdx]).trim();
      if (!v) continue;
      if (/₹|\bINR\b|\bRs\.?/i.test(v)) return "₹";
      if (/£|\bGBP\b/i.test(v)) return "£";
      if (/€|\bEUR\b/i.test(v)) return "€";
      if (/\bAED\b/i.test(v)) return "AED ";
      if (/A\$|\bAUD\b/i.test(v)) return "A$";
      if (/C\$|\bCAD\b/i.test(v)) return "C$";
      if (/S\$|\bSGD\b/i.test(v)) return "S$";
      if (/R\$|\bBRL\b/i.test(v)) return "R$";
      if (/¥|\bJPY\b/i.test(v)) return "¥";
      if (/\bRM\b|\bMYR\b/i.test(v)) return "RM ";
      if (/₱|\bPHP\b/i.test(v)) return "₱";
      if (/\$|\bUSD\b/i.test(v)) return "$";
    }
    return null;
  }

  /**
   * Validate required column indices (5 core fields).
   */
  function validateMapping(mapping) {
    const missing = [];
    for (const field of CANONICAL_FIELDS) {
      if (field.required) {
        const idx = mapping ? mapping[field.key] : -1;
        if (typeof idx !== "number" || idx < 0) {
          missing.push(field);
        }
      }
    }
    return { valid: missing.length === 0, missing };
  }

  return {
    CANONICAL_FIELDS,
    REQUIRED_KEYS,
    HEADER_SYNONYMS,
    normalizeHeader,
    detectDelimiter,
    parseCSV,
    parseWorkbook,
    autoMatchColumns,
    detectPlatformPreset,
    detectDateOrder,
    detectCurrencySymbol,
    validateMapping,
  };
});
