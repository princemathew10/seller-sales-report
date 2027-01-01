#!/usr/bin/env python3
"""
Independent pandas verification suite comparing pandas metric calculations
directly against the dashboard's JavaScript modules (docs/js/parser.js,
docs/js/engine.js, docs/js/exporter.js) across full data, filtered subsets,
Excel (.xlsx) round-trip, Excel report export, and malformed edge cases.
"""

from __future__ import annotations

import calendar
import csv
import json
import math
import re
import subprocess
import sys
import tempfile
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from typing import Any

import openpyxl
import pandas as pd

REPO_ROOT = Path(__file__).resolve().parent.parent
SAMPLE_CSV = REPO_ROOT / "data" / "sample_orders_fictional.csv"
FIXTURES_DIR = REPO_ROOT / "tests" / "fixtures"
JS_RUNNER = REPO_ROOT / "tests" / "run_js_engine.mjs"

CANONICAL_KEYS = [
    "order_id", "order_date", "sku", "product", "category",
    "quantity", "unit_price", "unit_cost", "discount",
    "channel", "region", "status",
]

MONTH_LOOKUP = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6, "jul": 7, "july": 7,
    "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}

NUMBER_RE = re.compile(r"^-?\d+(\.\d+)?$")
VALID_STATUSES = {"delivered", "returned", "cancelled"}


def round2(val: float) -> float:
    return float(Decimal(str(val)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def is_valid_date(y: int, mo: int, d: int) -> bool:
    if not (1900 <= y <= 2100 and 1 <= mo <= 12):
        return False
    return 1 <= d <= calendar.monthrange(y, mo)[1]


def parse_order_date(raw: str) -> tuple[str | None, bool, str | None]:
    val = (raw or "").strip()
    if not val:
        return None, False, "Missing order_date"

    m = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", val)
    if m:
        y, mo, d = map(int, m.groups())
        if is_valid_date(y, mo, d):
            return f"{y:04d}-{mo:02d}-{d:02d}", False, None
        return None, False, f"Unrecognized date format: '{val}'"

    m = re.fullmatch(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", val)
    if m:
        y, mo, d = map(int, m.groups())
        if is_valid_date(y, mo, d):
            return f"{y:04d}-{mo:02d}-{d:02d}", True, None
        return None, False, f"Unrecognized date format: '{val}'"

    m = re.fullmatch(r"(\d{1,2})([/-])(\d{1,2})\2(\d{4})", val)
    if m:
        a, _, b, y = int(m.group(1)), m.group(2), int(m.group(3)), int(m.group(4))
        mo, d = (b, a) if (a > 12 and b <= 12) else (a, b)
        if is_valid_date(y, mo, d):
            return f"{y:04d}-{mo:02d}-{d:02d}", True, None
        return None, False, f"Unrecognized date format: '{val}'"

    m = re.fullmatch(r"(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s](\d{4})", val)
    if m:
        d = int(m.group(1))
        mo = MONTH_LOOKUP.get(m.group(2).lower(), 0)
        y = int(m.group(3))
        if mo and is_valid_date(y, mo, d):
            return f"{y:04d}-{mo:02d}-{d:02d}", True, None
        return None, False, f"Unrecognized date format: '{val}'"

    m = re.fullmatch(r"([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})", val)
    if m:
        mo = MONTH_LOOKUP.get(m.group(1).lower(), 0)
        d = int(m.group(2))
        y = int(m.group(3))
        if mo and is_valid_date(y, mo, d):
            return f"{y:04d}-{mo:02d}-{d:02d}", True, None
        return None, False, f"Unrecognized date format: '{val}'"

    return None, False, f"Unrecognized date format: '{val}'"


def clean_number(raw: str) -> tuple[bool, bool, float | None, bool]:
    orig = (raw or "").strip()
    if orig == "":
        return True, False, None, False
    stripped = re.sub(r"[$€£₹¥,]", "", orig).strip()
    cleaned = stripped != orig
    if not NUMBER_RE.match(stripped):
        return False, False, None, cleaned
    num = float(stripped)
    if not math.isfinite(num):
        return False, False, None, cleaned
    return False, True, num, cleaned


def load_and_clean_pandas(csv_path: Path) -> tuple[pd.DataFrame, dict[str, Any]]:
    raw_df = pd.read_csv(csv_path, dtype=str, keep_default_na=False, encoding="utf-8-sig")
    raw_df.columns = [str(c).strip() for c in raw_df.columns]

    seen: dict[str, int] = {}
    clean_records: list[dict[str, Any]] = []
    issues: list[dict[str, Any]] = []

    for i, row in enumerate(raw_df.to_dict(orient="records")):
        row_num = i + 2
        snap = {k: str(row.get(k, "")) for k in CANONICAL_KEYS}
        trimmed = [snap[k].strip() for k in CANONICAL_KEYS]

        if all(t == "" for t in trimmed):
            issues.append({"row_number": row_num, "order_id": "(blank)", "action": "Excluded", "reason_text": "Blank row"})
            continue

        fp = "\u001F".join(trimmed)
        if fp in seen:
            issues.append({
                "row_number": row_num,
                "order_id": snap["order_id"].strip() or "(blank)",
                "action": "Excluded",
                "reason_text": f"Duplicate of row {seen[fp]}",
            })
            continue
        seen[fp] = row_num

        fixes: list[str] = []
        exclusions: list[str] = []

        order_id = snap["order_id"].strip()
        if not order_id:
            exclusions.append("Missing order_id")

        iso_date, std_date, date_err = parse_order_date(snap["order_date"])
        if date_err:
            exclusions.append(date_err)
        elif std_date:
            fixes.append(f"Standardized date from '{snap['order_date'].strip()}' to '{iso_date}'")

        sku = snap["sku"].strip()
        product = snap["product"].strip()
        if not sku and not product:
            exclusions.append("Missing product and sku")
        elif not product:
            product = f"Unknown Product ({sku})"
            fixes.append(f"Blank product set to '{product}'")
        elif not sku:
            sku = "UNKNOWN-SKU"
            fixes.append("Blank sku set to 'UNKNOWN-SKU'")

        raw_status = snap["status"]
        lower_status = raw_status.strip().lower()
        status = ""
        if not lower_status:
            exclusions.append("Missing status")
        else:
            if lower_status in ("delivered", "shipped", "completed", "fulfilled", "dispatched", "paid", "closed", "success", "successful", "sold"):
                canon = "delivered"
            elif lower_status in ("returned", "return", "refunded", "rto", "rto_complete", "rto_delivered", "customer return", "courier return"):
                canon = "returned"
            elif lower_status in ("cancelled", "canceled", "voided", "rejected", "failed", "buyer cancelled", "seller cancelled"):
                canon = "cancelled"
            else:
                canon = ""
            if not canon:
                exclusions.append(f"Invalid status: '{raw_status.strip()}'")
            else:
                status = canon
                if raw_status != canon:
                    fixes.append(f"Normalized status from '{raw_status}' to '{canon}'")

        q_blank, q_valid, q_val, q_clean = clean_number(snap["quantity"])
        qty = 0
        if q_blank:
            exclusions.append("Missing quantity")
        elif not q_valid or q_val is None:
            exclusions.append(f"Invalid quantity: '{snap['quantity'].strip()}'")
        elif q_val <= 0:
            exclusions.append(f"Negative or zero quantity ({int(q_val) if q_val.is_integer() else q_val})")
        elif not float(q_val).is_integer():
            exclusions.append(f"Non-integer quantity ({q_val})")
        else:
            qty = int(q_val)
            if q_clean:
                fixes.append(f"Cleaned currency/comma formatting in quantity ('{snap['quantity'].strip()}')")

        p_blank, p_valid, p_val, p_clean = clean_number(snap["unit_price"])
        unit_price = 0.0
        if p_blank:
            exclusions.append("Missing unit_price")
        elif not p_valid or p_val is None:
            exclusions.append(f"Invalid unit_price: '{snap['unit_price'].strip()}'")
        elif p_val < 0:
            exclusions.append(f"Negative unit_price ({p_val})")
        else:
            unit_price = round2(p_val)
            if p_clean:
                fixes.append(f"Cleaned currency/comma formatting in unit_price ('{snap['unit_price'].strip()}')")

        c_blank, c_valid, c_val, c_clean = clean_number(snap["unit_cost"])
        unit_cost = 0.0
        if c_blank:
            exclusions.append("Missing unit_cost")
        elif not c_valid or c_val is None:
            exclusions.append(f"Invalid unit_cost: '{snap['unit_cost'].strip()}'")
        elif c_val < 0:
            exclusions.append(f"Negative unit_cost ({c_val})")
        else:
            unit_cost = round2(c_val)
            if c_clean:
                fixes.append(f"Cleaned currency/comma formatting in unit_cost ('{snap['unit_cost'].strip()}')")

        d_blank, d_valid, d_val, d_clean = clean_number(snap["discount"])
        discount = 0.0
        if d_blank:
            discount = 0.0
            fixes.append("Blank discount set to 0")
        elif not d_valid or d_val is None:
            exclusions.append(f"Invalid discount: '{snap['discount'].strip()}'")
        elif d_val < 0:
            exclusions.append(f"Negative discount ({d_val})")
        else:
            discount = round2(d_val)
            if d_clean:
                fixes.append(f"Cleaned currency/comma formatting in discount ('{snap['discount'].strip()}')")

        if q_valid and q_val is not None and q_val > 0 and float(q_val).is_integer() and p_valid and p_val is not None and p_val >= 0 and d_valid and d_val is not None and d_val >= 0:
            line_gross = round2(qty * unit_price)
            if discount > line_gross:
                discount = line_gross
                fixes.append("Discount exceeded line gross; capped at line gross")

        category = snap["category"].strip() or "Unspecified"
        if not snap["category"].strip():
            fixes.append("Blank category set to 'Unspecified'")
        channel = snap["channel"].strip() or "Unspecified"
        if not snap["channel"].strip():
            fixes.append("Blank channel set to 'Unspecified'")
        region = snap["region"].strip() or "Unspecified"
        if not snap["region"].strip():
            fixes.append("Blank region set to 'Unspecified'")

        if exclusions:
            issues.append({
                "row_number": row_num,
                "order_id": order_id or "(blank)",
                "action": "Excluded",
                "reason_text": "; ".join(exclusions),
            })
            continue

        if fixes:
            issues.append({
                "row_number": row_num,
                "order_id": order_id,
                "action": "Fixed",
                "reason_text": "; ".join(fixes),
            })

        clean_records.append({
            "row_number": row_num,
            "order_id": order_id,
            "order_date": iso_date,
            "month": iso_date[:7],
            "sku": sku,
            "product": product,
            "category": category,
            "quantity": qty,
            "unit_price": unit_price,
            "unit_cost": unit_cost,
            "discount": discount,
            "channel": channel,
            "region": region,
            "status": status,
        })

    clean_df = pd.DataFrame(clean_records, columns=[
        "row_number", "order_id", "order_date", "month", "sku", "product",
        "category", "quantity", "unit_price", "unit_cost", "discount",
        "channel", "region", "status",
    ])
    quality = {
        "raw_rows": len(raw_df),
        "clean_rows": len(clean_df),
        "fixed_rows": sum(1 for x in issues if x["action"] == "Fixed"),
        "excluded_rows": sum(1 for x in issues if x["action"] == "Excluded"),
        "issues": issues,
    }
    return clean_df, quality


def compute_metrics_pandas(df: pd.DataFrame) -> dict[str, Any]:
    if df.empty:
        return {
            "gross_sales": 0.0, "discounts": 0.0, "returned_value_after_discount": 0.0,
            "net_sales": 0.0, "delivered_cogs": 0.0, "profit": 0.0,
            "orders": 0, "returned_orders": 0, "cancelled_orders": 0,
            "aov": 0.0, "return_rate": 0.0,
        }

    deliv = df[df["status"] == "delivered"]
    ret = df[df["status"] == "returned"]
    canc = df[df["status"] == "cancelled"]
    non_canc = df[df["status"] != "cancelled"]

    gross_sales = float((non_canc["quantity"] * non_canc["unit_price"]).sum())
    discounts = float(non_canc["discount"].sum())
    ret_after_disc = float(((ret["quantity"] * ret["unit_price"]) - ret["discount"]).sum())
    deliv_net = float(((deliv["quantity"] * deliv["unit_price"]) - deliv["discount"]).sum())
    net_sales = gross_sales - discounts - ret_after_disc
    delivered_cogs = float((deliv["unit_cost"] * deliv["quantity"]).sum())
    profit = net_sales - delivered_cogs

    orders = int(deliv["order_id"].nunique())
    returned_orders = int(ret["order_id"].nunique())
    cancelled_orders = int(canc["order_id"].nunique())
    aov = deliv_net / orders if orders > 0 else 0.0
    denom = orders + returned_orders
    return_rate = returned_orders / denom if denom > 0 else 0.0

    return {
        "gross_sales": round(gross_sales, 2),
        "discounts": round(discounts, 2),
        "returned_value_after_discount": round(ret_after_disc, 2),
        "net_sales": round(net_sales, 2),
        "delivered_cogs": round(delivered_cogs, 2),
        "profit": round(profit, 2),
        "orders": orders,
        "returned_orders": returned_orders,
        "cancelled_orders": cancelled_orders,
        "aov": round(aov, 2),
        "return_rate": return_rate,
    }


def analyze_pandas(df: pd.DataFrame) -> dict[str, Any]:
    kpis = compute_metrics_pandas(df)

    monthly = []
    if not df.empty:
        periods = pd.period_range(df["month"].min(), df["month"].max(), freq="M")
        prev_net: float | None = None
        for p in periods:
            ym = str(p)
            sub = df[df["month"] == ym]
            m = compute_metrics_pandas(sub)
            mom = ((m["net_sales"] - prev_net) / prev_net) if (prev_net is not None and prev_net > 0) else None
            m["month"] = ym
            m["mom_growth"] = mom
            monthly.append(m)
            prev_net = m["net_sales"]

    kpis["latest_mom_growth"] = monthly[-1]["mom_growth"] if len(monthly) >= 2 else None

    def group_metrics(col: str) -> dict[str, dict[str, Any]]:
        if df.empty:
            return {}
        return {k: compute_metrics_pandas(g) for k, g in df.groupby(col, sort=True)}

    return {
        "kpis": kpis,
        "monthly": monthly,
        "categories": group_metrics("category"),
        "channels": group_metrics("channel"),
        "regions": group_metrics("region"),
        "products": group_metrics("sku"),
    }


def filter_pandas(df: pd.DataFrame, start: str = "", end: str = "", category: str = "ALL", channel: str = "ALL") -> pd.DataFrame:
    out = df
    if start:
        out = out[out["order_date"] >= start]
    if end:
        out = out[out["order_date"] <= end]
    if category != "ALL":
        out = out[out["category"] == category]
    if channel != "ALL":
        out = out[out["channel"] == channel]
    return out


def run_js(file_path: Path, start: str = "", end: str = "", category: str = "ALL", channel: str = "ALL", export_xlsx: Path | None = None) -> dict[str, Any]:
    cmd = ["node", str(JS_RUNNER), str(file_path)]
    if start:
        cmd += ["--start", start]
    if end:
        cmd += ["--end", end]
    if category != "ALL":
        cmd += ["--category", category]
    if channel != "ALL":
        cmd += ["--channel", channel]
    if export_xlsx is not None:
        cmd += ["--export-xlsx", str(export_xlsx)]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    return json.loads(res.stdout)


def approx_eq(a: Any, b: Any, tol: float = 0.01) -> bool:
    if a is None and b is None:
        return True
    if a is None or b is None:
        return False
    return abs(float(a) - float(b)) <= tol


def assert_metrics_match(label: str, pd_res: dict[str, Any], js_res: dict[str, Any], print_table: bool = False) -> list[str]:
    errors: list[str] = []
    pk = pd_res["kpis"]
    jk = js_res["analysis"]["kpis"]

    fields = [
        ("gross_sales", 0.02, "currency"),
        ("discounts", 0.02, "currency"),
        ("returned_value_after_discount", 0.02, "currency"),
        ("net_sales", 0.02, "currency"),
        ("delivered_cogs", 0.02, "currency"),
        ("profit", 0.02, "currency"),
        ("orders", 0.0, "int"),
        ("returned_orders", 0.0, "int"),
        ("cancelled_orders", 0.0, "int"),
        ("aov", 0.02, "currency"),
        ("return_rate", 1e-6, "pct"),
        ("latest_mom_growth", 1e-6, "pct"),
    ]

    if print_table:
        print(f"\n--- Metric Comparison: {label} ---")
        print(f"{'Metric':<32} {'Pandas':>15} {'JavaScript':>15} {'Diff':>12} {'Status':>8}")
        print("-" * 86)

    for key, tol, kind in fields:
        pv, jv = pk[key], jk[key]
        ok = approx_eq(pv, jv, tol)
        if not ok:
            errors.append(f"[{label}] KPI {key}: pandas={pv} js={jv}")
        if print_table:
            if pv is None and jv is None:
                p_s, j_s, d_s = "None", "None", "0"
            elif kind == "pct":
                p_s = f"{pv * 100:.4f}%" if pv is not None else "None"
                j_s = f"{jv * 100:.4f}%" if jv is not None else "None"
                d_s = f"{(jv - pv) * 100:.6f}%" if (pv is not None and jv is not None) else "N/A"
            elif kind == "int":
                p_s, j_s, d_s = f"{int(pv):,}", f"{int(jv):,}", f"{int(jv - pv)}"
            else:
                p_s, j_s, d_s = f"{pv:,.2f}", f"{jv:,.2f}", f"{jv - pv:.2f}"
            print(f"{key:<32} {p_s:>15} {j_s:>15} {d_s:>12} {'PASS' if ok else 'FAIL':>8}")

    # Monthly series check
    pm, jm = pd_res["monthly"], js_res["analysis"]["monthly"]
    if len(pm) != len(jm):
        errors.append(f"[{label}] Monthly length mismatch: pandas={len(pm)} js={len(jm)}")
    else:
        for pr, jr in zip(pm, jm):
            if pr["month"] != jr["month"]:
                errors.append(f"[{label}] Month key mismatch: {pr['month']} vs {jr['month']}")
            for mkey, tol in [("gross_sales", 0.02), ("net_sales", 0.02), ("profit", 0.02), ("orders", 0.0), ("return_rate", 1e-6), ("mom_growth", 1e-6)]:
                if not approx_eq(pr[mkey], jr[mkey], tol):
                    errors.append(f"[{label}] Month {pr['month']} {mkey}: pandas={pr[mkey]} js={jr[mkey]}")

    # Categories, channels, regions, products check
    for group_key in ("categories", "channels", "regions"):
        pg = pd_res[group_key]
        jg = {item["name"]: item for item in js_res["analysis"][group_key]}
        if set(pg.keys()) != set(jg.keys()):
            errors.append(f"[{label}] {group_key} keys mismatch: {sorted(pg.keys())} vs {sorted(jg.keys())}")
        else:
            for name in pg:
                for mk, tol in [("net_sales", 0.02), ("profit", 0.02), ("orders", 0.0), ("aov", 0.02), ("return_rate", 1e-6)]:
                    if not approx_eq(pg[name][mk], jg[name][mk], tol):
                        errors.append(f"[{label}] {group_key}.{name}.{mk}: pandas={pg[name][mk]} js={jg[name][mk]}")

    pp = pd_res["products"]
    jp = {item["sku"]: item for item in js_res["analysis"]["products"]}
    if set(pp.keys()) != set(jp.keys()):
        errors.append(f"[{label}] product SKUs mismatch: {sorted(pp.keys())} vs {sorted(jp.keys())}")
    else:
        for sku in pp:
            for mk, tol in [("net_sales", 0.02), ("profit", 0.02), ("orders", 0.0), ("return_rate", 1e-6)]:
                if not approx_eq(pp[sku][mk], jp[sku][mk], tol):
                    errors.append(f"[{label}] product.{sku}.{mk}: pandas={pp[sku][mk]} js={jp[sku][mk]}")

    # Check insights count when data exists
    if pk["orders"] > 0 or pk["returned_orders"] > 0:
        n_ins = len(js_res["analysis"]["insights"])
        if not (3 <= n_ins <= 5) and len(pm) >= 2 and len(js_res["analysis"]["channels"]) >= 2:
            errors.append(f"[{label}] Expected 3-5 insights, got {n_ins}")

    return errors


def main() -> None:
    all_errors: list[str] = []
    edge_results: list[tuple[str, bool, str]] = []

    print("=" * 86)
    print("SELLER SALES REPORT — INDEPENDENT PANDAS vs JAVASCRIPT VERIFICATION")
    print("=" * 86)

    # 1. Full sample dataset
    clean_df, pd_q = load_and_clean_pandas(SAMPLE_CSV)
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_dir = Path(tmpdir)
        export_xlsx = tmp_dir / "report_export.xlsx"
        js_full = run_js(SAMPLE_CSV, export_xlsx=export_xlsx)

        # Data quality counts match
        jq = js_full["quality"]
        for qk in ("raw_rows", "clean_rows", "fixed_rows", "excluded_rows"):
            if pd_q[qk] != jq[qk]:
                all_errors.append(f"[full] quality.{qk}: pandas={pd_q[qk]} js={jq[qk]}")

        print(f"\nData Quality Summary (Full Fictional Sample): raw={pd_q['raw_rows']}, clean={pd_q['clean_rows']}, fixed={pd_q['fixed_rows']}, excluded={pd_q['excluded_rows']}")
        print(f"JS Dynamic Insights Generated: {len(js_full['analysis']['insights'])}")
        for i, ins in enumerate(js_full["analysis"]["insights"], 1):
            print(f"  {i}. [{ins['title']}] {ins['text']}")

        all_errors += assert_metrics_match("Full 12-Month Sample (CSV)", analyze_pandas(clean_df), js_full, print_table=True)

        # 2. Excel Export check (openpyxl readback)
        wb_exp = openpyxl.load_workbook(export_xlsx, data_only=True)
        expected_sheets = ["Summary", "Monthly", "Products", "Issues"]
        exp_ok = wb_exp.sheetnames == expected_sheets
        if exp_ok:
            m_rows = wb_exp["Monthly"].max_row - 1
            p_rows = wb_exp["Products"].max_row - 1
            i_rows = wb_exp["Issues"].max_row - 1
            exp_ok = (m_rows == 12) and (p_rows == 18) and (i_rows == jq["total_issues"])
            detail = f"sheets={wb_exp.sheetnames}, Monthly={m_rows}, Products={p_rows}, Issues={i_rows}"
        else:
            detail = f"unexpected sheets={wb_exp.sheetnames}"
        edge_results.append(("Excel Report Export (.xlsx 4 tabs)", exp_ok, detail))
        if not exp_ok:
            all_errors.append(f"[export_xlsx] {detail}")

        # 3. Filtered subset 1: Q4 Kitchen Shopify Store
        sub1_df = filter_pandas(clean_df, "2025-10-01", "2025-12-31", "Kitchen", "Shopify Store")
        js_sub1 = run_js(SAMPLE_CSV, "2025-10-01", "2025-12-31", "Kitchen", "Shopify Store")
        sub1_errs = assert_metrics_match("Filter: Q4 Kitchen / Shopify Store", analyze_pandas(sub1_df), js_sub1)
        all_errors += sub1_errs
        edge_results.append(("Filter Subset (Q4 + Kitchen + Shopify)", len(sub1_errs) == 0, f"{len(sub1_df)} rows, net={analyze_pandas(sub1_df)['kpis']['net_sales']:.2f}"))

        # 4. Filtered subset 2: Single month (MoM must be None)
        sub2_df = filter_pandas(clean_df, "2025-06-01", "2025-06-30")
        js_sub2 = run_js(SAMPLE_CSV, "2025-06-01", "2025-06-30")
        sub2_errs = assert_metrics_match("Filter: Single Month (Jun 2025)", analyze_pandas(sub2_df), js_sub2)
        if js_sub2["analysis"]["kpis"]["latest_mom_growth"] is not None:
            sub2_errs.append("Single month latest_mom_growth expected None")
        all_errors += sub2_errs
        edge_results.append(("Filter Subset (Single Month, MoM=None)", len(sub2_errs) == 0, f"{len(sub2_df)} rows, MoM={js_sub2['analysis']['kpis']['latest_mom_growth']}"))

        # 5. Filtered subset 3: Zero rows matching
        sub3_df = filter_pandas(clean_df, "2020-01-01", "2020-01-31")
        js_sub3 = run_js(SAMPLE_CSV, "2020-01-01", "2020-01-31")
        sub3_errs = assert_metrics_match("Filter: Zero Matching Rows", analyze_pandas(sub3_df), js_sub3)
        all_errors += sub3_errs
        edge_results.append(("Filter Subset (0 matching rows, no NaN)", len(sub3_errs) == 0, f"orders={js_sub3['analysis']['kpis']['orders']}, net={js_sub3['analysis']['kpis']['net_sales']}"))

        # 6. .xlsx Round-Trip (write sample CSV into .xlsx via openpyxl, parse in JS SheetJS)
        sample_xlsx = tmp_dir / "sample_orders.xlsx"
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Orders"
        with SAMPLE_CSV.open("r", encoding="utf-8", newline="") as fh:
            for row in csv.reader(fh):
                ws.append(row)
        wb.save(sample_xlsx)

        js_xlsx = run_js(sample_xlsx)
        xlsx_errs = assert_metrics_match("XLSX Round-Trip (openpyxl -> SheetJS)", analyze_pandas(clean_df), js_xlsx)
        for qk in ("raw_rows", "clean_rows", "fixed_rows", "excluded_rows"):
            if pd_q[qk] != js_xlsx["quality"][qk]:
                xlsx_errs.append(f"[xlsx] quality.{qk}: pandas={pd_q[qk]} js={js_xlsx['quality'][qk]}")
        all_errors += xlsx_errs
        edge_results.append(("XLSX Input Round-Trip (SheetJS parity)", len(xlsx_errs) == 0, f"clean={js_xlsx['quality']['clean_rows']}, net={js_xlsx['analysis']['kpis']['net_sales']:.2f}"))

    # 7. Edge case: empty.csv
    res_empty = run_js(FIXTURES_DIR / "empty.csv")
    ok_empty = res_empty["parse_error"] is not None and not res_empty["mapping_valid"]
    edge_results.append(("Edge Case: empty.csv (0 bytes)", ok_empty, res_empty["parse_error"] or "missing error"))
    if not ok_empty:
        all_errors.append(f"[empty.csv] Unexpected result: {res_empty}")

    # 8. Edge case: header_only.csv
    res_hdr = run_js(FIXTURES_DIR / "header_only.csv")
    ok_hdr = (
        res_hdr["parse_error"] is None
        and res_hdr["mapping_valid"] is True
        and res_hdr["quality"]["raw_rows"] == 0
        and res_hdr["quality"]["clean_rows"] == 0
        and res_hdr["analysis"]["kpis"]["orders"] == 0
    )
    edge_results.append(("Edge Case: header_only.csv (0 rows)", ok_hdr, f"raw={res_hdr['quality']['raw_rows']}, orders={res_hdr['analysis']['kpis']['orders']}"))
    if not ok_hdr:
        all_errors.append(f"[header_only.csv] Unexpected result: {res_hdr}")

    # 9. Edge case: missing_columns.csv
    res_miss = run_js(FIXTURES_DIR / "missing_columns.csv")
    expected_missing = {"order_date", "unit_price"}
    actual_missing = set(res_miss["missing_columns"])
    ok_miss = (not res_miss["mapping_valid"]) and expected_missing.issubset(actual_missing)
    edge_results.append(("Edge Case: missing_columns.csv", ok_miss, f"missing={sorted(actual_missing)}"))
    if not ok_miss:
        all_errors.append(f"[missing_columns.csv] Expected missing {expected_missing}, got {actual_missing}")

    # 10. Edge case: wrong_formats.csv (exact row-by-row parity!)
    wf_path = FIXTURES_DIR / "wrong_formats.csv"
    wf_df, wf_pd_q = load_and_clean_pandas(wf_path)
    wf_js = run_js(wf_path)
    wf_errs = assert_metrics_match("Edge Case: wrong_formats.csv", analyze_pandas(wf_df), wf_js)
    for qk in ("raw_rows", "clean_rows", "fixed_rows", "excluded_rows"):
        if wf_pd_q[qk] != wf_js["quality"][qk]:
            wf_errs.append(f"[wrong_formats] quality.{qk}: pandas={wf_pd_q[qk]} js={wf_js['quality'][qk]}")
    pd_issues_sig = [(x["row_number"], x["action"]) for x in wf_pd_q["issues"]]
    js_issues_sig = [(x["row_number"], x["action"]) for x in wf_js["quality"]["issues"]]
    if pd_issues_sig != js_issues_sig:
        wf_errs.append(f"[wrong_formats] issues signature mismatch:\n  pandas={pd_issues_sig}\n  js={js_issues_sig}")
    all_errors += wf_errs
    edge_results.append((
        "Edge Case: wrong_formats.csv",
        len(wf_errs) == 0,
        f"raw={wf_pd_q['raw_rows']}, clean={wf_pd_q['clean_rows']}, fixed={wf_pd_q['fixed_rows']}, excluded={wf_pd_q['excluded_rows']}",
    ))

    # 11. Edge case: all_invalid.csv
    res_inv = run_js(FIXTURES_DIR / "all_invalid.csv")
    ok_inv = (
        res_inv["parse_error"] is None
        and res_inv["quality"]["clean_rows"] == 0
        and res_inv["quality"]["excluded_rows"] == 4
        and res_inv["analysis"]["kpis"]["net_sales"] == 0
    )
    edge_results.append(("Edge Case: all_invalid.csv", ok_inv, f"clean={res_inv['quality']['clean_rows']}, excluded={res_inv['quality']['excluded_rows']}"))
    if not ok_inv:
        all_errors.append(f"[all_invalid.csv] Unexpected result: {res_inv}")

    # 12–16. Global platform exports & 4-platform merge verification
    amz_path = FIXTURES_DIR / "amazon_export.tsv"
    fk_path = FIXTURES_DIR / "flipkart_export.csv"
    qc_path = FIXTURES_DIR / "quick_commerce_export.csv"
    eu_path = FIXTURES_DIR / "eu_semicolon_export.csv"

    # Expected clean pandas rows for each platform fixture (independently hand-modeled in pandas)
    amz_pd = pd.DataFrame([
        {"order_id": "111-0001001-0001", "order_date": "2025-11-02", "month": "2025-11", "sku": "AMZ-101", "product": "Steel Bottle 750ml", "category": "Unspecified", "quantity": 2, "unit_price": 20.00, "unit_cost": 0.0, "discount": 4.00, "channel": "Amazon", "region": "CA", "status": "delivered"},
        {"order_id": "111-0001002-0002", "order_date": "2025-11-05", "month": "2025-11", "sku": "AMZ-102", "product": "Glass Tea Infuser", "category": "Unspecified", "quantity": 1, "unit_price": 25.00, "unit_cost": 0.0, "discount": 0.00, "channel": "Amazon", "region": "NY", "status": "returned"},
        {"order_id": "111-0001003-0003", "order_date": "2025-11-08", "month": "2025-11", "sku": "AMZ-103", "product": "Bamboo Coasters", "category": "Unspecified", "quantity": 1, "unit_price": 18.00, "unit_cost": 0.0, "discount": 0.00, "channel": "Amazon", "region": "TX", "status": "cancelled"},
        {"order_id": "111-0001004-0004", "order_date": "2025-12-01", "month": "2025-12", "sku": "AMZ-101", "product": "Steel Bottle 750ml", "category": "Unspecified", "quantity": 1, "unit_price": 20.00, "unit_cost": 0.0, "discount": 0.00, "channel": "Amazon", "region": "WA", "status": "delivered"},
    ])
    fk_pd = pd.DataFrame([
        {"order_id": "FK-9001", "order_date": "2025-11-03", "month": "2025-11", "sku": "FSN001", "product": "Cotton Bedsheet Queen", "category": "Home Furnishing", "quantity": 1, "unit_price": 1299.00, "unit_cost": 0.0, "discount": 100.00, "channel": "Flipkart", "region": "Maharashtra", "status": "delivered"},
        {"order_id": "FK-9002", "order_date": "2025-11-12", "month": "2025-11", "sku": "FSN002", "product": "Ceramic Mug Pair", "category": "Kitchen", "quantity": 2, "unit_price": 450.00, "unit_cost": 0.0, "discount": 50.00, "channel": "Flipkart", "region": "Karnataka", "status": "returned"},
        {"order_id": "FK-9003", "order_date": "2025-11-18", "month": "2025-11", "sku": "FSN003", "product": "Spice Rack Steel", "category": "Kitchen", "quantity": 1, "unit_price": 799.00, "unit_cost": 0.0, "discount": 0.00, "channel": "Flipkart", "region": "Delhi", "status": "cancelled"},
        {"order_id": "FK-9004", "order_date": "2025-12-04", "month": "2025-12", "sku": "FSN001", "product": "Cotton Bedsheet Queen", "category": "Home Furnishing", "quantity": 1, "unit_price": 1299.00, "unit_cost": 0.0, "discount": 0.00, "channel": "Flipkart", "region": "Tamil Nadu", "status": "returned"},
        {"order_id": "FK-9005", "order_date": "2025-12-09", "month": "2025-12", "sku": "FSN002", "product": "Ceramic Mug Pair", "category": "Kitchen", "quantity": 1, "unit_price": 450.00, "unit_cost": 0.0, "discount": 0.00, "channel": "Flipkart", "region": "Gujarat", "status": "delivered"},
    ])
    qc_pd = pd.DataFrame([
        {"order_id": "BLK-501", "order_date": "2025-11-14", "month": "2025-11", "sku": "890123456001", "product": "Cold Coffee Can 250ml", "category": "Beverages", "quantity": 3, "unit_price": 65.00, "unit_cost": 0.0, "discount": 15.00, "channel": "Quick Commerce", "region": "BLR-Koramangala", "status": "delivered"},
        {"order_id": "BLK-502", "order_date": "2025-11-20", "month": "2025-11", "sku": "890123456002", "product": "Greek Yogurt Cup", "category": "Dairy", "quantity": 2, "unit_price": 80.00, "unit_cost": 0.0, "discount": 0.00, "channel": "Quick Commerce", "region": "MUM-Andheri", "status": "delivered"},
        {"order_id": "BLK-503", "order_date": "2025-12-02", "month": "2025-12", "sku": "890123456001", "product": "Cold Coffee Can 250ml", "category": "Beverages", "quantity": 2, "unit_price": 65.00, "unit_cost": 0.0, "discount": 10.00, "channel": "Quick Commerce", "region": "DEL-Saket", "status": "delivered"},
    ])
    eu_pd = pd.DataFrame([
        {"order_id": "EU-701", "order_date": "2025-11-07", "month": "2025-11", "sku": "EU-A", "product": "Wool Throw", "category": "Home Decor", "quantity": 1, "unit_price": 49.95, "unit_cost": 0.0, "discount": 0.00, "channel": "Eu Semicolon Export", "region": "Germany", "status": "delivered"},
        {"order_id": "EU-702", "order_date": "2025-11-19", "month": "2025-11", "sku": "EU-B", "product": "Oak Tray", "category": "Kitchen", "quantity": 2, "unit_price": 35.00, "unit_cost": 0.0, "discount": 5.00, "channel": "Eu Semicolon Export", "region": "France", "status": "returned"},
        {"order_id": "EU-703", "order_date": "2025-12-06", "month": "2025-12", "sku": "EU-A", "product": "Wool Throw", "category": "Home Decor", "quantity": 1, "unit_price": 49.95, "unit_cost": 0.0, "discount": 4.95, "channel": "Eu Semicolon Export", "region": "Netherlands", "status": "cancelled"},
    ])

    for label, p_path, p_df, expected_preset in [
        ("Platform: Amazon Seller Central (TSV)", amz_path, amz_pd, "amazon"),
        ("Platform: Flipkart Seller Hub (INR)", fk_path, fk_pd, "flipkart"),
        ("Platform: Quick Commerce (DMY/no status)", qc_path, qc_pd, "quick_commerce"),
        ("Platform: EU Semicolon (DD.MM.YYYY / €)", eu_path, eu_pd, "generic"),
    ]:
        js_plat = run_js(p_path)
        errs = assert_metrics_match(label, analyze_pandas(p_df), js_plat)
        if js_plat.get("preset", {}).get("id") != expected_preset:
            errs.append(f"[{label}] expected preset '{expected_preset}', got '{js_plat.get('preset', {}).get('id')}'")
        all_errors += errs
        edge_results.append((label, len(errs) == 0, f"preset={js_plat.get('preset', {}).get('id')}, net={js_plat['analysis']['kpis']['net_sales']:.2f}, orders={js_plat['analysis']['kpis']['orders']}"))

    # Merged 4-platform dataset test
    merge_cmd = ["node", str(JS_RUNNER), "--merge", str(amz_path), str(fk_path), str(qc_path), str(eu_path)]
    js_merged = json.loads(subprocess.run(merge_cmd, capture_output=True, text=True, check=True).stdout)
    merged_pd = pd.concat([amz_pd, fk_pd, qc_pd, eu_pd], ignore_index=True)
    m_errs = assert_metrics_match("Multi-Platform Merge (4 exports)", analyze_pandas(merged_pd), js_merged)
    if not js_merged["quality"].get("multi_source"):
        m_errs.append("Expected quality.multi_source=True")
    all_errors += m_errs
    edge_results.append(("Multi-Platform Merge (4 platforms)", len(m_errs) == 0, f"raw={js_merged['quality']['raw_rows']}, clean={js_merged['quality']['clean_rows']}, channels={len(js_merged['analysis']['channels'])}, net={js_merged['analysis']['kpis']['net_sales']:.2f}"))

    # 17. Rich 12-month 4-platform demo pack (docs/data/multi/)
    multi_dir = REPO_ROOT / "docs" / "data" / "multi"
    mp_specs = [
        (
            multi_dir / "amazon_fictional.tsv", "\t", "MDY", "line_total", "Amazon", "amazon",
            {
                "order_id": "amazon-order-id", "order_date": "purchase-date", "sku": "sku",
                "product": "product-name", "category": "category", "quantity": "quantity",
                "unit_price": "item-price", "unit_cost": "unit_cost", "discount": "item-promotion-discount",
                "channel": "sales-channel", "region": "ship-state", "status": "order-status",
            },
        ),
        (
            multi_dir / "flipkart_fictional.csv", ",", "DMY", "unit", "Flipkart", "flipkart",
            {
                "order_id": "Order Item ID", "order_date": "Ordered On", "sku": "FSN",
                "product": "Product Title", "category": "Vertical", "quantity": "Qty",
                "unit_price": "Selling Price Per Item", "unit_cost": "Unit Cost", "discount": "Seller Discount",
                "channel": None, "region": "Buyer State", "status": "Order State",
            },
        ),
        (
            multi_dir / "shopify_fictional.csv", ",", "MDY", "unit", "Shopify", "shopify",
            {
                "order_id": "Name", "order_date": "Created at", "sku": "Lineitem sku",
                "product": "Lineitem name", "category": "Product Type", "quantity": "Lineitem quantity",
                "unit_price": "Lineitem price", "unit_cost": "Unit Cost", "discount": "Discount Amount",
                "channel": None, "region": "Shipping Province", "status": "Fulfillment Status",
            },
        ),
        (
            multi_dir / "blinkit_fictional.csv", ",", "DMY", "unit", "Blinkit", "quick_commerce",
            {
                "order_id": "order_id", "order_date": "created_at", "sku": "ean",
                "product": "item_name", "category": "l1_category", "quantity": "qty_sold",
                "unit_price": "selling_price", "unit_cost": "unit_cost", "discount": "offer_discount",
                "channel": None, "region": "dark_store", "status": "delivery_status",
            },
        ),
    ]

    def clean_multi_file_pandas(fpath: Path, sep: str, date_order: str, price_mode: str, def_ch: str, cmap: dict[str, str | None]) -> pd.DataFrame:
        raw = pd.read_csv(fpath, sep=sep, dtype=str, keep_default_na=False, encoding="utf-8-sig")
        seen_fp: set[str] = set()
        out_rows: list[dict[str, Any]] = []
        for row in raw.to_dict(orient="records"):
            snap = {k: str(row.get(cmap[k], "")) if cmap[k] else "" for k in CANONICAL_KEYS}
            trimmed = [snap[k].strip() for k in CANONICAL_KEYS]
            if all(t == "" for t in trimmed):
                continue
            fp = "\u001F".join(trimmed)
            if fp in seen_fp:
                continue
            seen_fp.add(fp)
            oid = snap["order_id"].strip()
            if not oid:
                continue
            raw_dt = snap["order_date"].strip()
            dt_only = re.sub(r"[T\s]\d{1,2}:\d{2}(?::\d{2})?(?:[+-]\d{2}:\d{2}|Z)?$", "", raw_dt).strip()
            iso_dt = None
            m_iso = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", dt_only)
            m_num = re.fullmatch(r"(\d{1,2})-(\d{1,2})-(\d{4})", dt_only)
            if m_iso:
                y, mo, d = map(int, m_iso.groups())
                if is_valid_date(y, mo, d):
                    iso_dt = f"{y:04d}-{mo:02d}-{d:02d}"
            elif m_num:
                a, b, y = map(int, m_num.groups())
                d, mo = (a, b) if date_order == "DMY" else (b, a)
                if is_valid_date(y, mo, d):
                    iso_dt = f"{y:04d}-{mo:02d}-{d:02d}"
            if not iso_dt:
                continue
            _, q_ok, q_val, _ = clean_number(snap["quantity"])
            _, p_ok, p_val, _ = clean_number(snap["unit_price"])
            _, c_ok, c_val, _ = clean_number(snap["unit_cost"])
            d_blank, d_ok, d_val, _ = clean_number(snap["discount"])
            if not q_ok or q_val is None or q_val <= 0 or not float(q_val).is_integer():
                continue
            if not p_ok or p_val is None or p_val < 0:
                continue
            if not c_ok or c_val is None or c_val < 0:
                continue
            if not d_blank and (not d_ok or d_val is None or d_val < 0):
                continue
            qty = int(q_val)
            unit_price = round2(p_val / qty) if price_mode == "line_total" else round2(p_val)
            unit_cost = round2(c_val)
            discount = 0.0 if d_blank else round2(d_val or 0.0)
            line_gross = round2(qty * unit_price)
            if discount > line_gross:
                discount = line_gross
            ls = snap["status"].strip().lower()
            if ls in ("delivered", "shipped", "fulfilled", "completed"):
                status = "delivered"
            elif ls in ("returned", "refunded", "rto", "customer return"):
                status = "returned"
            elif ls in ("cancelled", "canceled", "buyer cancelled"):
                status = "cancelled"
            else:
                continue
            out_rows.append({
                "order_id": oid,
                "order_date": iso_dt,
                "month": iso_dt[:7],
                "sku": snap["sku"].strip() or "UNKNOWN-SKU",
                "product": snap["product"].strip(),
                "category": snap["category"].strip() or "Unspecified",
                "quantity": qty,
                "unit_price": unit_price,
                "unit_cost": unit_cost,
                "discount": discount,
                "channel": (snap["channel"].strip() or "Unspecified") if cmap["channel"] else def_ch,
                "region": snap["region"].strip() or "Unspecified",
                "status": status,
            })
        return pd.DataFrame(out_rows)

    mp_dfs = [clean_multi_file_pandas(fp, sep, dord, pmode, dch, cmap) for fp, sep, dord, pmode, dch, _, cmap in mp_specs]
    mp_merged_pd = pd.concat(mp_dfs, ignore_index=True)
    mp_paths = [str(s[0]) for s in mp_specs]
    mp_cmd = ["node", str(JS_RUNNER), "--merge", *mp_paths, "--currency", "₹"]
    js_mp = json.loads(subprocess.run(mp_cmd, capture_output=True, text=True, check=True).stdout)
    mp_errs = assert_metrics_match("12-Mo 4-Platform Demo Pack", analyze_pandas(mp_merged_pd), js_mp)
    expected_presets = [s[5] for s in mp_specs]
    actual_presets = [p["id"] for p in js_mp.get("presets", [])]
    if actual_presets != expected_presets:
        mp_errs.append(f"[12-Mo Multi] presets mismatch: expected={expected_presets} got={actual_presets}")
    if not js_mp["quality"].get("multi_source"):
        mp_errs.append("[12-Mo Multi] expected quality.multi_source=True")
    if js_mp["quality"]["raw_rows"] < 4000:
        mp_errs.append(f"[12-Mo Multi] expected raw_rows >= 4000, got {js_mp['quality']['raw_rows']}")
    if len(js_mp["analysis"]["channels"]) != 4:
        mp_errs.append(f"[12-Mo Multi] expected 4 channels, got {len(js_mp['analysis']['channels'])}")
    all_errors += mp_errs
    edge_results.append((
        "12-Mo 4-Platform Demo Pack (docs/data)",
        len(mp_errs) == 0,
        f"raw={js_mp['quality']['raw_rows']}, clean={js_mp['quality']['clean_rows']}, fixed={js_mp['quality']['fixed_rows']}, excl={js_mp['quality']['excluded_rows']}, net={js_mp['analysis']['kpis']['net_sales']:.2f}, ch={len(js_mp['analysis']['channels'])}",
    ))

    print("\n--- Edge-Case & Integration Test Results ---")
    print(f"{'Test Case':<42} {'Status':<8} Detail")
    print("-" * 98)
    for name, ok, detail in edge_results:
        print(f"{name:<42} {'PASS' if ok else 'FAIL':<8} {detail}")

    print("\n" + "=" * 86)
    if all_errors:
        print(f"VERIFICATION FAILED with {len(all_errors)} mismatch(es):")
        for err in all_errors:
            print(f"  - {err}")
        sys.exit(1)
    else:
        print("ALL VERIFICATION CHECKS PASSED (0 mismatches across pandas and JavaScript).")
        sys.exit(0)


if __name__ == "__main__":
    main()
