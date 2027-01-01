#!/usr/bin/env python3
"""
Generate a realistic 12-month (Jan-Dec 2025) 4-platform fictional sales export pack
under docs/data/multi/ for the fictional brand "Northpine Everyday (Fictional)".

All 4 files share one settlement currency (INR ₹) so multi-platform totals are
directly additive without FX conversion, while showcasing real marketplace format
differences across Amazon Seller Central (TSV, line-total item-price), Flipkart
Seller Hub (DMY, ₹-formatted prices, RTO/Customer Return statuses), Shopify DTC
(ISO datetimes, fulfilled/refunded/cancelled), and Blinkit Quick Commerce
(DMY timestamps, dark stores, smaller baskets).
"""

from __future__ import annotations

import calendar
import csv
import random
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = REPO_ROOT / "docs" / "data" / "multi"

SEED = 42
YEAR = 2025

# Monthly seasonality weights (festive Q4 lift across Oct-Dec)
MONTH_WEIGHTS = {
    1: 0.80, 2: 0.72, 3: 0.84, 4: 0.90, 5: 0.96, 6: 0.88,
    7: 0.92, 8: 1.02, 9: 1.12, 10: 1.38, 11: 1.54, 12: 1.46,
}

# Fictional SKU catalog (INR ₹, realistic 38%-56% gross margins)
MARKETPLACE_SKUS = [
    ("NP-K01", "FSN-K01", "Steel Vacuum Bottle 750ml", "Kitchen", 699.00, 320.00),
    ("NP-K02", "FSN-K02", "Borosilicate Tea Infuser 450ml", "Kitchen", 899.00, 410.00),
    ("NP-K03", "FSN-K03", "Ceramic Mug Set (Pack of 2)", "Kitchen", 549.00, 250.00),
    ("NP-K04", "FSN-K04", "Spice Rack Revolving 12-Jar", "Kitchen", 1299.00, 620.00),
    ("NP-H01", "FSN-H01", "Cotton Bedsheet Queen 300TC", "Home Furnishing", 1799.00, 860.00),
    ("NP-H02", "FSN-H02", "Woven Throw Blanket", "Home Furnishing", 1499.00, 710.00),
    ("NP-H03", "FSN-H03", "Matte Stoneware Vase", "Home Decor", 1199.00, 540.00),
    ("NP-H04", "FSN-H04", "Bamboo Desk Organizer", "Desk & Office", 999.00, 430.00),
    ("NP-H05", "FSN-H05", "Walnut Monitor Stand", "Desk & Office", 2499.00, 1190.00),
    ("NP-T01", "FSN-T01", "Canvas Weekender Pouch", "Travel & Storage", 649.00, 290.00),
    ("NP-T02", "FSN-T02", "Microfiber Bath Towel XL", "Travel & Storage", 749.00, 340.00),
    ("NP-T03", "FSN-T03", "Cork Coaster Set (6 pcs)", "Home Decor", 399.00, 165.00),
]

QUICK_SKUS = [
    ("890110000101", "Cold Brew Coffee Can 250ml", "Beverages", 180.00, 92.00),
    ("890110000102", "Masala Chai Concentrate 500ml", "Beverages", 295.00, 148.00),
    ("890110000103", "Roasted Almond Crunch 200g", "Snacks", 349.00, 178.00),
    ("890110000104", "Dark Chocolate Oats 400g", "Breakfast", 289.00, 145.00),
    ("890110000105", "Bamboo Kitchen Towels (2 rolls)", "Home Essentials", 220.00, 118.00),
    ("890110000106", "Glass Sipper Tumbler 350ml", "Home Essentials", 449.00, 225.00),
    ("890110000107", "Natural Hand Wash Refill 750ml", "Personal Care", 260.00, 128.00),
    ("890110000108", "Stainless Steel Straw Pack", "Home Essentials", 199.00, 88.00),
]

STATES = [
    "Maharashtra", "Karnataka", "Delhi", "Tamil Nadu",
    "Telangana", "Gujarat", "West Bengal", "Uttar Pradesh",
]
STATE_WEIGHTS = [0.22, 0.18, 0.15, 0.12, 0.11, 0.09, 0.07, 0.06]

DARK_STORES = [
    "BLR-Koramangala", "BLR-Indiranagar", "MUM-Andheri",
    "DEL-Saket", "HYD-Gachibowli", "PUN-Baner",
]


def pick_month(rng: random.Random) -> int:
    months = list(MONTH_WEIGHTS.keys())
    weights = [MONTH_WEIGHTS[m] for m in months]
    return rng.choices(months, weights=weights, k=1)[0]


def pick_day(rng: random.Random, month: int) -> int:
    return rng.randint(1, calendar.monthrange(YEAR, month)[1])


def pick_discount(rng: random.Random, line_gross: float, prob: float) -> float:
    if rng.random() > prob:
        return 0.0
    pct = rng.choice([0.05, 0.08, 0.10, 0.12, 0.15])
    return round(line_gross * pct, 2)


def generate_amazon(rng: random.Random) -> tuple[list[str], list[list[str]]]:
    headers = [
        "amazon-order-id", "purchase-date", "sku", "product-name", "category",
        "quantity", "item-price", "unit_cost", "item-promotion-discount",
        "sales-channel", "ship-state", "order-status",
    ]
    rows: list[list[str]] = []
    # ~1,040 distinct orders -> ~1,150 line rows + 24 injected issues
    order_count = 1030
    for i in range(1, order_count + 1):
        m = pick_month(rng)
        d = pick_day(rng, m)
        hr, mn, sc = rng.randint(8, 22), rng.randint(0, 59), rng.randint(0, 59)
        dt = f"{YEAR:04d}-{m:02d}-{d:02d}T{hr:02d}:{mn:02d}:{sc:02d}+05:30"
        oid = f"402-{1000000 + i:07d}-{1000 + (i * 7) % 8999:04d}"
        state = rng.choices(STATES, weights=STATE_WEIGHTS, k=1)[0]
        r_st = rng.random()
        if r_st < 0.042:
            status = "Cancelled"
        elif r_st < 0.124:
            status = "Returned"
        else:
            status = "Shipped" if rng.random() < 0.55 else "Delivered"

        n_lines = 2 if rng.random() < 0.11 else 1
        chosen = rng.sample(MARKETPLACE_SKUS, k=n_lines)
        for sku, _, name, cat, price, cost in chosen:
            qty = rng.choices([1, 2, 3], weights=[0.74, 0.20, 0.06], k=1)[0]
            line_gross = round(price * qty, 2)
            disc = pick_discount(rng, line_gross, 0.34 if m >= 10 else 0.24)
            rows.append([
                oid, dt, sku, name, cat,
                str(qty), f"{line_gross:.2f}", f"{cost:.2f}", f"{disc:.2f}",
                "Amazon", state, status,
            ])

    # Inject deliberate issues (kept deterministic and clean to audit)
    dup_samples = [list(rows[15]), list(rows[120]), list(rows[290]), list(rows[440]), list(rows[610]), list(rows[820])]
    rows.extend(dup_samples)  # 6 duplicates (Excluded)
    # 6 blank discounts (Fixed)
    for idx in (40, 180, 320, 510, 700, 910):
        rows[idx][8] = ""
    # 4 blank ship-state (Fixed)
    for idx in (95, 255, 480, 780):
        rows[idx][10] = ""
    # 4 negative quantity rows (Excluded)
    for k, qty_bad in enumerate(["-1", "-2", "0", "-1"], start=1):
        rows.append([
            f"402-990000{k}-000{k}", f"2025-0{k+2}-14T11:00:00+05:30", "NP-K01",
            "Steel Vacuum Bottle 750ml", "Kitchen", qty_bad, "699.00", "320.00", "0.00",
            "Amazon", "Karnataka", "Delivered",
        ])
    # 2 invalid date rows (Excluded)
    rows.append([
        "402-9910001-1001", "2025-13-40", "NP-H03", "Matte Stoneware Vase",
        "Home Decor", "1", "1199.00", "540.00", "0.00", "Amazon", "Delhi", "Delivered",
    ])
    rows.append([
        "402-9910002-1002", "", "NP-K03", "Ceramic Mug Set (Pack of 2)",
        "Kitchen", "1", "549.00", "250.00", "0.00", "Amazon", "Maharashtra", "Delivered",
    ])
    return headers, rows


def fmt_inr(val: float) -> str:
    # Standard comma formatting with ₹ symbol (matches Flipkart Seller Hub style)
    return f"₹{val:,.2f}"


def generate_flipkart(rng: random.Random) -> tuple[list[str], list[list[str]]]:
    headers = [
        "Order Item ID", "Ordered On", "FSN", "Product Title", "Vertical",
        "Qty", "Selling Price Per Item", "Unit Cost", "Seller Discount",
        "Buyer State", "Order State",
    ]
    rows: list[list[str]] = []
    order_count = 910
    for i in range(1, order_count + 1):
        m = pick_month(rng)
        d = pick_day(rng, m)
        dt = f"{d:02d}-{m:02d}-{YEAR:04d}"
        oid = f"OD{3300000000 + i}"
        state = rng.choices(STATES, weights=STATE_WEIGHTS, k=1)[0]
        r_st = rng.random()
        if r_st < 0.052:
            status = "Buyer Cancelled"
        elif r_st < 0.132:
            status = "RTO"
        elif r_st < 0.195:
            status = "Customer Return"
        else:
            status = "Delivered"

        n_lines = 2 if rng.random() < 0.10 else 1
        chosen = rng.sample(MARKETPLACE_SKUS, k=n_lines)
        for _, fsn, name, cat, price, cost in chosen:
            # Slightly higher festive discount on Flipkart
            qty = rng.choices([1, 2, 3], weights=[0.76, 0.19, 0.05], k=1)[0]
            line_gross = round(price * qty, 2)
            disc = pick_discount(rng, line_gross, 0.42 if m >= 10 else 0.30)
            rows.append([
                oid, dt, fsn, name, cat,
                str(qty), fmt_inr(price), f"{cost:.2f}", f"{disc:.2f}",
                state, status,
            ])

    # Ensure clear DMY detection (> 12 day values are naturally frequent) + deliberate issues
    dup_samples = [list(rows[25]), list(rows[190]), list(rows[350]), list(rows[540]), list(rows[710]), list(rows[840])]
    rows.extend(dup_samples)  # 6 duplicates (Excluded)
    for idx in (35, 160, 290, 470, 620, 770):
        rows[idx][8] = ""  # 6 blank discounts (Fixed)
    for idx in (80, 240, 410, 690):
        rows[idx][4] = ""  # 4 blank vertical/category (Fixed)
    for k, qty_bad in enumerate(["-2", "0", "-1", "-3"], start=1):
        rows.append([
            f"OD33999000{k}", f"15-0{k+3}-2025", "FSN-H01", "Cotton Bedsheet Queen 300TC",
            "Home Furnishing", qty_bad, fmt_inr(1799.00), "860.00", "0.00", "Gujarat", "Delivered",
        ])
    rows.append([
        "OD339990101", "32-05-2025", "FSN-K04", "Spice Rack Revolving 12-Jar",
        "Kitchen", "1", fmt_inr(1299.00), "620.00", "0.00", "Delhi", "Delivered",
    ])
    rows.append([
        "OD339990102", "19-08-2025", "FSN-K02", "Borosilicate Tea Infuser 450ml",
        "Kitchen", "1", "invalid", "410.00", "0.00", "Karnataka", "Delivered",
    ])
    return headers, rows


def generate_shopify(rng: random.Random) -> tuple[list[str], list[list[str]]]:
    headers = [
        "Name", "Created at", "Lineitem sku", "Lineitem name", "Product Type",
        "Lineitem quantity", "Lineitem price", "Unit Cost", "Discount Amount",
        "Shipping Province", "Fulfillment Status",
    ]
    rows: list[list[str]] = []
    order_count = 970
    for i in range(1, order_count + 1):
        m = pick_month(rng)
        d = pick_day(rng, m)
        hr, mn, sc = rng.randint(7, 23), rng.randint(0, 59), rng.randint(0, 59)
        dt = f"{YEAR:04d}-{m:02d}-{d:02d} {hr:02d}:{mn:02d}:{sc:02d}"
        oid = f"#NP-{5000 + i}"
        state = rng.choices(STATES, weights=STATE_WEIGHTS, k=1)[0]
        r_st = rng.random()
        if r_st < 0.032:
            status = "cancelled"
        elif r_st < 0.086:
            status = "refunded"
        else:
            status = "fulfilled"

        # Slightly higher multi-item basket on DTC Shopify
        n_lines = 2 if rng.random() < 0.16 else 1
        chosen = rng.sample(MARKETPLACE_SKUS, k=n_lines)
        for sku, _, name, cat, price, cost in chosen:
            qty = rng.choices([1, 2, 3], weights=[0.68, 0.24, 0.08], k=1)[0]
            # DTC store prices match catalog directly; slightly lower discount frequency -> stronger profit margin
            line_gross = round(price * qty, 2)
            disc = pick_discount(rng, line_gross, 0.28 if m >= 10 else 0.18)
            rows.append([
                oid, dt, sku, name, cat,
                str(qty), f"{price:.2f}", f"{cost:.2f}", f"{disc:.2f}",
                state, status,
            ])

    dup_samples = [list(rows[10]), list(rows[175]), list(rows[390]), list(rows[600]), list(rows[850])]
    rows.extend(dup_samples)  # 5 duplicates (Excluded)
    for idx in (48, 210, 420, 640, 880):
        rows[idx][8] = ""  # 5 blank discount (Fixed)
    for idx in (130, 340, 560, 790):
        rows[idx][9] = ""  # 4 blank region (Fixed)
    for k, qty_bad in enumerate(["-1", "0", "-2"], start=1):
        rows.append([
            f"#NP-990{k}", f"2025-0{k+4}-12 10:15:00", "NP-H05", "Walnut Monitor Stand",
            "Desk & Office", qty_bad, "2499.00", "1190.00", "0.00", "Maharashtra", "fulfilled",
        ])
    rows.append([
        "#NP-9910", "not-a-date", "NP-T01", "Canvas Weekender Pouch",
        "Travel & Storage", "1", "649.00", "290.00", "0.00", "Tamil Nadu", "fulfilled",
    ])
    rows.append([
        "", "2025-11-11 12:00:00", "NP-T03", "Cork Coaster Set (6 pcs)",
        "Home Decor", "1", "399.00", "165.00", "0.00", "Telangana", "fulfilled",
    ])
    return headers, rows


def generate_blinkit(rng: random.Random) -> tuple[list[str], list[list[str]]]:
    headers = [
        "order_id", "created_at", "ean", "item_name", "l1_category",
        "qty_sold", "selling_price", "unit_cost", "offer_discount",
        "dark_store", "delivery_status",
    ]
    rows: list[list[str]] = []
    order_count = 720
    for i in range(1, order_count + 1):
        m = pick_month(rng)
        d = pick_day(rng, m)
        hr, mn = rng.randint(6, 23), rng.randint(0, 59)
        dt = f"{d:02d}-{m:02d}-{YEAR:04d} {hr:02d}:{mn:02d}"
        oid = f"BLK-{70000 + i}"
        store = rng.choice(DARK_STORES)
        r_st = rng.random()
        if r_st < 0.020:
            status = "Cancelled"
        elif r_st < 0.048:
            status = "Returned"
        else:
            status = "Delivered"

        n_lines = 2 if rng.random() < 0.22 else 1
        chosen = rng.sample(QUICK_SKUS, k=n_lines)
        for ean, name, cat, price, cost in chosen:
            qty = rng.choices([1, 2, 3, 4], weights=[0.50, 0.30, 0.14, 0.06], k=1)[0]
            line_gross = round(price * qty, 2)
            disc = pick_discount(rng, line_gross, 0.25)
            rows.append([
                oid, dt, ean, name, cat,
                str(qty), f"{price:.2f}", f"{cost:.2f}", f"{disc:.2f}",
                store, status,
            ])

    dup_samples = [list(rows[12]), list(rows[180]), list(rows[410]), list(rows[650]), list(rows[790])]
    rows.extend(dup_samples)  # 5 duplicates (Excluded)
    for idx in (30, 195, 360, 520, 710):
        rows[idx][8] = ""  # 5 blank discount (Fixed)
    for idx in (75, 285, 495, 675):
        rows[idx][4] = ""  # 4 blank category (Fixed)
    for k, qty_bad in enumerate(["-1", "-2", "0"], start=1):
        rows.append([
            f"BLK-9990{k}", f"18-0{k+5}-2025 14:20", "890110000101", "Cold Brew Coffee Can 250ml",
            "Beverages", qty_bad, "180.00", "92.00", "0.00", "BLR-Koramangala", "Delivered",
        ])
    rows.append([
        "BLK-99910", "29-02-2025 19:00", "890110000103", "Roasted Almond Crunch 200g",
        "Snacks", "1", "349.00", "178.00", "0.00", "MUM-Andheri", "Delivered",
    ])
    rows.append([
        "BLK-99911", "21-10-2025 20:10", "890110000104", "Dark Chocolate Oats 400g",
        "Breakfast", "2", "-50.00", "145.00", "0.00", "DEL-Saket", "Delivered",
    ])
    return headers, rows


def write_delimited(path: Path, headers: list[str], rows: list[list[str]], delimiter: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", encoding="utf-8", newline="") as fh:
        writer = csv.writer(fh, delimiter=delimiter)
        writer.writerow(headers)
        writer.writerows(rows)


def main() -> None:
    rng = random.Random(SEED)
    amz_h, amz_r = generate_amazon(rng)
    fk_h, fk_r = generate_flipkart(rng)
    sh_h, sh_r = generate_shopify(rng)
    blk_h, blk_r = generate_blinkit(rng)

    write_delimited(OUT_DIR / "amazon_fictional.tsv", amz_h, amz_r, "\t")
    write_delimited(OUT_DIR / "flipkart_fictional.csv", fk_h, fk_r, ",")
    write_delimited(OUT_DIR / "shopify_fictional.csv", sh_h, sh_r, ",")
    write_delimited(OUT_DIR / "blinkit_fictional.csv", blk_h, blk_r, ",")

    total = len(amz_r) + len(fk_r) + len(sh_r) + len(blk_r)
    print(f"Generated 4 fictional 12-month platform exports under {OUT_DIR}:")
    print(f"  amazon_fictional.tsv   : {len(amz_r):,} rows (tab-separated, line-total item-price)")
    print(f"  flipkart_fictional.csv : {len(fk_r):,} rows (comma-separated, DMY, ₹-formatted prices)")
    print(f"  shopify_fictional.csv  : {len(sh_r):,} rows (comma-separated, ISO datetimes)")
    print(f"  blinkit_fictional.csv  : {len(blk_r):,} rows (comma-separated, DMY timestamps, dark stores)")
    print(f"  TOTAL RAW ROWS         : {total:,}")


if __name__ == "__main__":
    main()
