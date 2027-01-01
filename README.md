# Seller Sales Report

An automated sales report and interactive dashboard designed for small online sellers — built using **only free tools, no paid APIs, and no backend server**.

> **Fictional Data Notice:** All sample orders, products, prices, channels, and metrics shown in this demo belong to **"Northpine Home & Goods"**, a **100% fictional store** created solely for portfolio demonstration and testing.

**Live Demo:** [https://princemathew10.github.io/seller-sales-report/](https://princemathew10.github.io/seller-sales-report/)

---

## The Seller's Problem

Small online sellers often pull order exports from Shopify, Etsy, Amazon, or spreadsheets at the end of the week or month — only to hit the same frustrations:

- **Messy exports:** duplicate rows, blank fields, mixed date formats (`03/15/2025` vs `15-Mar-2025` vs `2025-03-15`), and negative quantities break manual formulas.
- **Revenue vs. real profit:** order totals hide discounts, customer returns, cancelled orders, and product costs.
- **Hard to spot issues early:** it takes too long to see which products drive profit, which SKUs get returned too often, or which channel brings higher-value orders.
- **Privacy concerns:** sellers don't want to upload sensitive customer or revenue spreadsheets to random third-party web tools.

## What This Solves

- **Instant browser-based dashboard:** opens immediately with 12 months of fictional sample data (~5,000 rows) ready to explore.
- **100% private file uploads:** upload your own `.csv`, `.xlsx`, or `.xls` export with interactive column matching and downloadable templates. **All processing happens in your browser — no data is uploaded to any server.**
- **Transparent Data Quality log:** automatically fixes common formatting issues, excludes broken or duplicate rows, and shows a searchable table listing **every row fixed or excluded, and why**.
- **Plain-English insights:** dynamically calculates 3 to 5 clear takeaways from whatever data or filters you view (never hardcoded).
- **One-click Excel report:** download a formatted 4-tab `.xlsx` workbook (`Summary`, `Monthly`, `Products`, `Issues`).
- **Free Google Sheets companion:** includes a Google Apps Script version that imports CSV orders, cleans them, builds a formatted `Summary` tab with 4 charts, and refreshes automatically on a weekly trigger.
- **Independently verified math:** an automated test suite compares every metric calculated in **pandas** against the dashboard's **JavaScript** engine to guarantee zero mismatches.

---

## Screenshots

### Desktop Dashboard (Hero, Filters & KPIs)
![Desktop dashboard showing hero section, privacy banner, filters, and KPI cards](./assets/screenshots/dashboard-desktop.png)

### Plain-English Insights & Charts
![Dynamic plain-English insights and monthly trend chart](./assets/screenshots/charts-insights.png)

### Data Quality Panel (Every Row Fixed or Excluded)
![Data quality panel showing summary stats, reason chips, and row-level log](./assets/screenshots/data-quality.png)

### Upload & Column Matching (100% In-Browser)
![Upload modal with privacy notice, downloadable templates, and interactive column matching](./assets/screenshots/upload-mapper.png)

### Mobile Layout (`390×844`)
![Mobile responsive layout of the dashboard](./assets/screenshots/dashboard-mobile.png)

---

## How to Use It

### 1. Web Dashboard (No Installation Needed)
1. Open the [live demo](https://princemathew10.github.io/seller-sales-report/).
2. Click **Try the demo** to explore the 12-month fictional dataset (`Northpine Home & Goods`).
3. Use the **Date**, **Category**, **Sales channel**, and **Currency symbol** *(symbol only — no conversion)* filters.
4. Click **Download Excel report** to export `Summary`, `Monthly`, `Products`, and `Issues` tabs.
5. Click **Upload CSV / Excel** to analyze your own orders privately in your browser (or grab the downloadable CSV/Excel template first).

### 2. Google Sheets Version (Weekly Auto-Refresh)
See the plain-English, step-by-step instructions in [`google-sheets/SETUP.md`](./google-sheets/SETUP.md) to install [`google-sheets/Code.gs`](./google-sheets/Code.gs) in any free Google Sheet.

### 3. Run Locally & Verify Calculations
```bash
# Install Python dependencies used for sample data generation & verification
pip install -r requirements.txt

# (Optional) Regenerate the fictional 12-month sample CSV (~4,976 rows)
python3 scripts/generate_sample_data.py

# Run independent pandas-vs-JavaScript verification & edge-case tests
python3 scripts/verify_metrics.py

# Serve the static dashboard locally
python3 -m http.server 8080 --directory docs
```

---

## Metric Definitions

These exact definitions are displayed inside the dashboard, used in the Excel export, implemented in Google Apps Script, and verified by `scripts/verify_metrics.py`:

| Metric | Exact Definition |
| --- | --- |
| **Gross sales** | `quantity × unit_price`, excluding cancelled orders |
| **Net sales** | `gross sales − discounts − returned line values after discount` |
| **Profit** | `net sales − unit_cost × quantity of delivered items` |
| **Orders** | distinct delivered `order_id` |
| **Average order value** | `net sales of delivered orders ÷ orders` |
| **Return rate** | `returned orders ÷ (delivered + returned orders)` |
| **Month-on-month growth in net sales** | `(this month net sales − previous month net sales) ÷ previous month net sales` |

---

## Verification Summary

All metrics were calculated independently in **pandas** and compared against the exact JavaScript modules powering `/docs` (`docs/js/parser.js`, `docs/js/engine.js`, `docs/js/exporter.js`):

- **Full 12-month fictional dataset (`4,976` raw rows → `4,914` clean, `90` auto-fixed, `62` excluded):**
  - Gross sales: `$291,039.00` (pandas) vs `$291,039.00` (JS) — diff `0.00`
  - Net sales: `$253,546.96` (pandas) vs `$253,546.96` (JS) — diff `0.00`
  - Profit: `$146,944.46` (pandas) vs `$146,944.46` (JS) — diff `0.00`
  - Orders: `3,107` (pandas) vs `3,107` (JS) — diff `0`
  - Average order value: `$81.61` (pandas) vs `$81.61` (JS) — diff `0.00`
  - Return rate: `8.9390%` (pandas) vs `8.9390%` (JS) — diff `0.000000%`
  - Latest MoM growth (Dec vs Nov): `11.6681%` (pandas) vs `11.6681%` (JS) — diff `0.000000%`
- **Additional automated checks passed:**
  - `.xlsx` input round-trip (`openpyxl` → SheetJS) and 4-tab Excel report export (`Summary`, `Monthly`, `Products`, `Issues`)
  - Filtered subsets (Q4 + Kitchen + Shopify Store, single month with `MoM = None`, 0-row filter with no `NaN`)
  - Edge cases: `empty.csv` (0 bytes), `header_only.csv` (0 rows), `missing_columns.csv`, `wrong_formats.csv` (row-by-row fix/exclude parity), and `all_invalid.csv`

---

## Project Structure

```text
seller-sales-report/
├── data/sample_orders_fictional.csv   # 12-month fictional sample export
├── docs/                              # GitHub Pages static site (HTML, CSS, JS)
│   ├── index.html
│   ├── css/styles.css
│   ├── js/                            # parser, engine, exporter, charts, app
│   ├── data/sample_orders_fictional.csv
│   └── vendor/                        # Vendored Chart.js & SheetJS (free OSS)
├── google-sheets/
│   ├── Code.gs                        # Google Apps Script version
│   └── SETUP.md                       # Non-technical setup guide
├── scripts/
│   ├── generate_sample_data.py        # Fictional sample CSV generator
│   ├── verify_metrics.py              # Independent pandas-vs-JS test suite
│   └── capture_screenshots.py         # Playwright UI & mobile overflow checks
├── tests/
│   ├── run_js_engine.mjs              # Node harness running /docs JS modules
│   └── fixtures/                      # Empty, header-only, missing & bad files
└── assets/screenshots/                # Desktop & mobile screenshots
```

---

## What I can build for you

Need a tailored version built around your actual store exports and weekly workflow? I build practical, low-maintenance reporting tools using free or existing tools you already own:

- **Custom Sales & Profit Dashboards:** combine exports from Shopify, Etsy, Amazon, WooCommerce, or spreadsheets into one clean dashboard with your exact KPIs and filters.
- **Automated Spreadsheet Cleanup:** remove duplicates, standardize mixed dates, flag broken rows, and catch missing costs automatically before they skew your numbers.
- **Scheduled Google Sheets Reports:** set up Google Apps Script workflows that refresh summary tabs, trend charts, and return alerts every week with no ongoing software fees.
- **Export-Ready Management Packs:** one-click Excel workbooks with executive summary, monthly trends, product rankings, and audit logs ready to share with partners or accountants.

Have messy order spreadsheets eating up your week? Let's simplify them.

**Message me on Upwork**
