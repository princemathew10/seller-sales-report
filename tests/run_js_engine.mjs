#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");

const Parser = require(path.join(repoRoot, "docs/js/parser.js"));
const Engine = require(path.join(repoRoot, "docs/js/engine.js"));
const Exporter = require(path.join(repoRoot, "docs/js/exporter.js"));
const XLSX = require(path.join(repoRoot, "docs/vendor/xlsx.full.min.js"));

function parseArgs(argv) {
  const args = { file: null, start: "", end: "", category: "ALL", channel: "ALL", currency: "$", exportXlsx: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--start") args.start = argv[++i] || "";
    else if (a === "--end") args.end = argv[++i] || "";
    else if (a === "--category") args.category = argv[++i] || "ALL";
    else if (a === "--channel") args.channel = argv[++i] || "ALL";
    else if (a === "--currency") args.currency = argv[++i] || "$";
    else if (a === "--export-xlsx") args.exportXlsx = argv[++i] || null;
    else if (!args.file) args.file = a;
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
if (!args.file) {
  console.error("Usage: node tests/run_js_engine.mjs <file.csv|file.xlsx> [--start YYYY-MM-DD] [--end YYYY-MM-DD] [--category CAT] [--channel CHAN] [--export-xlsx OUT]");
  process.exit(2);
}

const ext = path.extname(args.file).toLowerCase();
let parsed;
if (ext === ".xlsx" || ext === ".xls") {
  const buf = fs.readFileSync(args.file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  parsed = Parser.parseWorkbook(ab, XLSX);
} else {
  const text = fs.readFileSync(args.file, "utf8");
  parsed = Parser.parseCSV(text);
}

if (parsed.error) {
  console.log(JSON.stringify({ parse_error: parsed.error, mapping_valid: false, missing_columns: [], quality: null, analysis: null }, null, 2));
  process.exit(0);
}

const mapping = Parser.autoMatchColumns(parsed.headers);
const validation = Parser.validateMapping(mapping);
if (!validation.valid) {
  console.log(
    JSON.stringify(
      {
        parse_error: null,
        mapping_valid: false,
        missing_columns: validation.missing.map((f) => f.key),
        headers: parsed.headers,
        quality: null,
        analysis: null,
      },
      null,
      2
    )
  );
  process.exit(0);
}

const { cleanRows, quality } = Engine.cleanDataset(parsed.headers, parsed.rows, mapping);
const filtered = Engine.filterRows(cleanRows, {
  startDate: args.start,
  endDate: args.end,
  category: args.category,
  channel: args.channel,
});
const analysis = Engine.analyzeDataset(filtered, {
  currencySymbol: args.currency,
  quality,
});

if (args.exportXlsx) {
  const wb = Exporter.buildReportWorkbook(
    analysis,
    quality,
    {
      currencySymbol: args.currency,
      datasetLabel: path.basename(args.file),
      filterLabel: `${args.start || "all"} to ${args.end || "all"} | ${args.category} | ${args.channel}`,
    },
    XLSX
  );
  const outBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
  fs.writeFileSync(args.exportXlsx, outBuf);
}

console.log(
  JSON.stringify(
    {
      parse_error: null,
      mapping_valid: true,
      missing_columns: [],
      headers: parsed.headers,
      quality,
      filtered_row_count: filtered.length,
      analysis,
    },
    null,
    2
  )
);
