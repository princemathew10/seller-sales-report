(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SellerParser = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CANONICAL_FIELDS = [
    { key: "order_id", label: "Order ID", required: true, hint: "Unique ID per order (lines in same order share it)" },
    { key: "order_date", label: "Order Date", required: true, hint: "ISO or common formats (MM/DD/YYYY, DD-Mon-YYYY, etc.)" },
    { key: "sku", label: "SKU", required: false, hint: "Product code; optional if Product name is provided" },
    { key: "product", label: "Product Name", required: true, hint: "Item title shown in Top/Bottom product rankings" },
    { key: "category", label: "Category", required: false, hint: "Blank values default to 'Unspecified'" },
    { key: "quantity", label: "Quantity", required: true, hint: "Positive whole number of units" },
    { key: "unit_price", label: "Unit Price", required: true, hint: "Price per single unit before discount" },
    { key: "unit_cost", label: "Unit Cost", required: true, hint: "Your cost per single unit (for Profit)" },
    { key: "discount", label: "Discount", required: false, hint: "Discount amount per order line (blank = 0)" },
    { key: "channel", label: "Sales Channel", required: false, hint: "Storefront (Shopify, Amazon, Etsy, etc.)" },
    { key: "region", label: "Region", required: false, hint: "Customer region or state group" },
    { key: "status", label: "Order Status", required: true, hint: "delivered, returned, or cancelled" },
  ];

  const REQUIRED_KEYS = CANONICAL_FIELDS.filter((f) => f.required).map((f) => f.key);

  const HEADER_SYNONYMS = {
    order_id: ["order_id", "order id", "order number", "order no", "order #", "order", "invoice id", "invoice", "transaction id", "receipt id"],
    order_date: ["order_date", "order date", "date", "created at", "created_at", "sale date", "purchase date", "transaction date", "order day"],
    sku: ["sku", "item code", "product code", "variant sku", "asin", "item sku", "part number", "style code"],
    product: ["product", "product name", "product_name", "item", "item name", "title", "lineitem name", "description", "product title"],
    category: ["category", "product category", "product_category", "product type", "type", "department", "collection", "group"],
    quantity: ["quantity", "qty", "units", "count", "item quantity", "lineitem quantity", "quantity sold", "amount qty"],
    unit_price: ["unit_price", "unit price", "price", "item price", "sale price", "lineitem price", "selling price", "retail price"],
    unit_cost: ["unit_cost", "unit cost", "cost", "cogs", "cost per item", "unit cogs", "item cost", "purchase cost", "wholesale cost"],
    discount: ["discount", "discount amount", "line discount", "promo discount", "coupon", "savings", "discount_amount"],
    channel: ["channel", "sales channel", "sales_channel", "platform", "marketplace", "source", "store", "storefront"],
    region: ["region", "area", "territory", "zone", "market", "shipping region", "customer region", "state group"],
    status: ["status", "order status", "order_status", "fulfillment status", "state", "delivery status", "order state"],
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
   * RFC 4180 CSV parser handling UTF-8 BOM, CRLF/LF/CR, quoted commas,
   * embedded newlines, and escaped double quotes (""). Trailing blank EOF
   * line is discarded cleanly.
   */
  function parseCSV(inputText) {
    const text = String(inputText == null ? "" : inputText).replace(/^\uFEFF/, "");
    if (text.trim().length === 0) {
      return { headers: [], rows: [], error: "The file is empty. Please upload a CSV or Excel file with a header row and order data." };
    }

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
      } else if (ch === ",") {
        currentRow.push(currentField);
        currentField = "";
      } else if (ch === "\r") {
        if (i + 1 < text.length && text[i + 1] === "\n") {
          i += 1;
        }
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
        error: "Could not read this CSV file because a quoted text field was never closed. Try re-saving as CSV (UTF-8) or Excel (.xlsx).",
      };
    }

    // Flush final row if there is trailing content
    if (currentField.length > 0 || currentRow.length > 0) {
      currentRow.push(currentField);
      parsedRows.push(currentRow);
    }

    // Drop trailing completely empty line(s) caused by EOF newlines
    while (
      parsedRows.length > 0 &&
      parsedRows[parsedRows.length - 1].length === 1 &&
      parsedRows[parsedRows.length - 1][0] === ""
    ) {
      parsedRows.pop();
    }

    if (parsedRows.length === 0) {
      return { headers: [], rows: [], error: "The file is empty. Please upload a CSV or Excel file with a header row and order data." };
    }

    const rawHeaders = parsedRows[0].map((h) => String(h == null ? "" : h).trim());
    if (rawHeaders.every((h) => h === "")) {
      return { headers: [], rows: [], error: "The first row (header row) is blank. Add column names in row 1 and try again." };
    }

    const dataRows = parsedRows.slice(1).map((row) => {
      const padded = row.slice(0, rawHeaders.length);
      while (padded.length < rawHeaders.length) {
        padded.push("");
      }
      return padded.map((cell) => (cell == null ? "" : String(cell)));
    });

    return { headers: rawHeaders, rows: dataRows, error: null };
  }

  /**
   * Parse an Excel workbook (.xlsx / .xls) using SheetJS with cellDates:false
   * and dateNF:'yyyy-mm-dd' so spreadsheet dates become ISO strings without
   * browser timezone shifting.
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

    // Drop trailing completely empty rows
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
      while (padded.length < rawHeaders.length) {
        padded.push("");
      }
      return padded.map((cell) => (cell == null ? "" : String(cell)));
    });

    return { headers: rawHeaders, rows: dataRows, sheetNames: wb.SheetNames, selectedSheet, error: null };
  }

  /**
   * Automatically map detected file headers to canonical order fields.
   * Exact canonical matches win before synonym matches; no column is assigned twice.
   */
  function autoMatchColumns(headers) {
    const mapping = {};
    const usedIndices = new Set();
    const normalizedHeaders = headers.map((h) => normalizeHeader(h));

    // Pass 1: exact canonical key or normalized key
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

    // Pass 2: synonym exact matches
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
   * Validate a column index mapping. Returns missing required field objects.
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
    return {
      valid: missing.length === 0,
      missing,
    };
  }

  return {
    CANONICAL_FIELDS,
    REQUIRED_KEYS,
    HEADER_SYNONYMS,
    normalizeHeader,
    parseCSV,
    parseWorkbook,
    autoMatchColumns,
    validateMapping,
  };
});
