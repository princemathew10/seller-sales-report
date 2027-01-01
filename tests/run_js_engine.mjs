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
  const args = { files: [], merge: false, start: "", end: "", category: "ALL", channel: "ALL", currency: "$", exportXlsx: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--merge") args.merge = true;
    else if (a === "--start") args.start = argv[++i] || "";
    else if (a === "--end") args.end = argv[++i] || "";
    else if (a === "--category") args.category = argv[++i] || "ALL";
    else if (a === "--channel") args.channel = argv[++i] || "ALL";
    else if (a === "--currency") args.currency = argv[++i] || "$";
    else if (a === "--export-xlsx") args.exportXlsx = argv[++i] || null;
    else args.files.push(a);
  }
  return args;
}

function loadOne(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const baseName = path.basename(filePath);
  let parsed;
  if (ext === ".xlsx" || ext === ".xls") {
    const buf = fs.readFileSync(filePath);
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    parsed = Parser.parseWorkbook(ab, XLSX);
  } else {
    const text = fs.readFileSync(filePath, "utf8");
    parsed = Parser.parseCSV(text);
  }
  if (parsed.error) {
    return { error: parsed.error, mapping_valid: false, missing_columns: [], preset: null };
  }
  const mapping = Parser.autoMatchColumns(parsed.headers);
  const validation = Parser.validateMapping(mapping);
  const preset = Parser.detectPlatformPreset(parsed.headers, baseName);
  if (!validation.valid) {
    return {
      error: null,
      mapping_valid: false,
      missing_columns: validation.missing.map((f) => f.key),
      headers: parsed.headers,
      preset,
    };
  }
  const dateOrder = Parser.detectDateOrder(parsed.rows, mapping.order_date, preset.defaultDateOrder);
  const cleaned = Engine.cleanDataset(parsed.headers, parsed.rows, mapping, {
    sourceName: baseName,
    defaultChannel: preset.defaultChannel || "Unspecified",
    dateOrder,
    priceMode: preset.defaultPriceMode || "unit",
  });
  return { error: null, mapping_valid: true, missing_columns: [], headers: parsed.headers, preset, dateOrder, delimiter: parsed.delimiter || null, ...cleaned };
}

const args = parseArgs(process.argv.slice(2));
if (args.files.length === 0) {
  console.error("Usage: node tests/run_js_engine.mjs [--merge] <file1> [file2...]");
  process.exit(2);
}

if (args.merge) {
  const loaded = args.files.map(loadOne);
  const bad = loaded.find((x) => x.error || !x.mapping_valid);
  if (bad) {
    console.log(JSON.stringify({ parse_error: bad.error, mapping_valid: false, missing_columns: bad.missing_columns, quality: null, analysis: null }, null, 2));
    process.exit(0);
  }
  const merged = Engine.mergeCleanedDatasets(loaded);
  const filtered = Engine.filterRows(merged.cleanRows, { startDate: args.start, endDate: args.end, category: args.category, channel: args.channel });
  const analysis = Engine.analyzeDataset(filtered, { currencySymbol: args.currency, quality: merged.quality });
  if (args.exportXlsx) {
    const wb = Exporter.buildReportWorkbook(analysis, merged.quality, { currencySymbol: args.currency, datasetLabel: args.files.map((f) => path.basename(f)).join(", ") }, XLSX);
    fs.writeFileSync(args.exportXlsx, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
  }
  console.log(JSON.stringify({
    parse_error: null,
    mapping_valid: true,
    missing_columns: [],
    presets: loaded.map((x) => ({ id: x.preset.id, label: x.preset.label, channel: x.preset.defaultChannel, dateOrder: x.dateOrder })),
    quality: merged.quality,
    filtered_row_count: filtered.length,
    analysis,
  }, null, 2));
} else {
  const one = loadOne(args.files[0]);
  if (one.error || !one.mapping_valid) {
    console.log(JSON.stringify({ parse_error: one.error, mapping_valid: false, missing_columns: one.missing_columns, headers: one.headers || [], preset: one.preset || null, quality: null, analysis: null }, null, 2));
    process.exit(0);
  }
  const filtered = Engine.filterRows(one.cleanRows, { startDate: args.start, endDate: args.end, category: args.category, channel: args.channel });
  const analysis = Engine.analyzeDataset(filtered, { currencySymbol: args.currency, quality: one.quality });
  if (args.exportXlsx) {
    const wb = Exporter.buildReportWorkbook(analysis, one.quality, { currencySymbol: args.currency, datasetLabel: path.basename(args.files[0]), filterLabel: `${args.start || "all"} to ${args.end || "all"} | ${args.category} | ${args.channel}` }, XLSX);
    fs.writeFileSync(args.exportXlsx, XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
  }
  console.log(JSON.stringify({
    parse_error: null,
    mapping_valid: true,
    missing_columns: [],
    headers: one.headers,
    preset: one.preset,
    dateOrder: one.dateOrder,
    delimiter: one.delimiter,
    quality: one.quality,
    filtered_row_count: filtered.length,
    analysis,
  }, null, 2));
}
