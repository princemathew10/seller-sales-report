# Seller Sales Report

A calm, executive sales report and dashboard for small online sellers and quick-commerce brands — built with **only free tools, no paid APIs, and no backend server**.

> **Fictional Data Notice:** All built-in sample orders, products, prices, channels, and metrics belong to **100% fictional stores** created solely for demonstration and testing — **"Northpine Everyday (Fictional)"** (default 12-month 4-platform demo in `₹`) and **"Northpine Home & Goods (Fictional)"** (single-store 12-month demo in `$`).

## Live Demo

Open the live browser dashboard on GitHub Pages (zero login, zero upload — everything stays in your browser):

**[https://princemathew10.github.io/seller-sales-report/](https://princemathew10.github.io/seller-sales-report/)**

- **12-Month 4-Platform Demo (Default):** opens directly with `4,222` fictional rows merged across **Amazon Seller Central** (`.tsv`, line-total prices), **Flipkart Seller Hub** (`DD-MM-YYYY`, `₹`-formatted prices, RTO/returns), **Shopify** (ISO datetimes), and **Blinkit** (quick-commerce dark stores). Click any platform chip `×` to remove it live, or click any row in the **Sales by Channel** table to filter the entire dashboard.
- **Single-Store USD Demo:** click **Single-Store Demo** in the source bar to switch to the original `4,976`-row fictional CSV (`Northpine Home & Goods`, `$`).
- **Your Own Files:** click **Upload your files** (or **+ Add platform**) to select one or multiple marketplace exports at once. Column mapping collapses automatically when all required fields match, and expands automatically if any column needs attention.

---

## Compatible Platforms (Single or Multi-Platform)

Drop in order exports from **one storefront** or select **multiple files at once** to merge **multiple platforms** into a single unified report inside your browser:

- **Global & Regional Marketplaces:** Amazon Seller Central (`.tsv`/`.txt`/`.csv`), Flipkart Seller Hub, Meesho, Myntra, Etsy, eBay, Shopee, Lazada, Mercado Libre, TikTok Shop
- **Direct-to-Consumer (DTC):** Shopify, WooCommerce, custom CSV/Excel spreadsheets
- **Quick Commerce:** Blinkit, Zepto, Swiggy Instamart, BigBasket, Instacart, DoorDash, GrabMart
- **Format Auto-Detection:** comma (`,`), semicolon (`;`), and tab (`\t`) delimiters · `.csv`, `.tsv`, `.txt`, `.xlsx`, `.xls` · ISO timestamps (`2025-11-02T14:22:09+00:00`), `DD/MM/YYYY`, `MM/DD/YYYY`, `DD.MM.YYYY` dot dates · multi-currency cleaning (`$`, `₹`, `£`, `€`, `AED`, `A$`, `C$`, `S$`, `R$`, `RM`, `₱`, `¥`, Indian lakhs commas, European decimal commas `49,95`) · marketplace status normalization (`Shipped`, `Fulfilled`, `Completed` → `delivered`; `RTO`, `Refunded`, `Customer Return` → `returned`; `Buyer Cancelled`, `Canceled` → `cancelled`) · optional `unit_cost` and `status` columns so real marketplace exports load without manual edits.

---

## The Seller's Problem

Sellers across Amazon, Flipkart, Shopify, and quick-commerce apps download incompatible exports every week:

- **Inconsistent formats:** different column names, tab vs semicolon delimiters, mixed `DD/MM/YYYY` vs `MM/DD/YYYY` dates, RTO/refund terminology, and currency symbols break manual spreadsheet formulas.
- **Hard to combine channels:** checking total net sales, profit, and returns across multiple marketplaces usually means slow copy-pasting.
- **Hidden data errors:** duplicates, blanks, and negative quantities silently distort monthly totals.
- **Privacy concerns:** sellers don't want to upload sensitive sales spreadsheets to unknown servers.

## What This Solves

- **Instant executive overview:** calm 4-tab layout (`Overview`, `Products`, `Data Quality`, `Metrics & Sheets`) so you see what matters without an overwhelming wall of charts.
- **100% browser-only privacy:** every file is parsed and analyzed strictly inside your browser tab — **no data is uploaded to any server**.
- **Transparent Data Quality log:** automatically fixes common formatting issues, excludes duplicates/invalid rows, and lists every flagged row and why (with a `Source File` column when combining multiple platforms).
- **Dynamic Key Takeaways:** 3–4 concise, plain-English bullets computed live from the active filters (never hardcoded).
- **One-click 4-tab Excel report:** downloads `Summary`, `Monthly`, `Products`, and `Issues` as a formatted `.xlsx` workbook.
- **Free Google Sheets companion:** includes a Google Apps Script (`google-sheets/Code.gs`) supporting global formats, 4 native charts, and weekly auto-refresh.

---

## Screenshots

### Desktop Dashboard (Hero, Platform Strip, Filters & KPIs)
![Desktop dashboard showing hero section, supported platforms, privacy banner, filters, and KPI cards](./assets/screenshots/dashboard-desktop.png)

### Executive Overview Tab (Key Takeaways, Monthly Trend & Channel/Return Views)
![Tabbed overview showing Key Takeaways, monthly combo chart, and channel/category/region breakdown switcher](./assets/screenshots/charts-insights.png)

### Data Quality Log Tab
![Data quality tab showing summary stats, reason chips, search, and row-level log](./assets/screenshots/data-quality.png)

### Auto-Detected Platform Upload Modal (Flipkart Example)
![Upload modal auto-detecting Flipkart Seller Hub format with date order, price mode, and column matching](./assets/screenshots/upload-mapper.png)

### Mobile Layout (`390×844`)
![Mobile responsive layout of the dashboard](./assets/screenshots/dashboard-mobile.png)

---

## How to Use It

### 1. Web Dashboard (`/docs`)
1. Open the dashboard (hosted via GitHub Pages or served locally from `docs/`).
2. It opens directly with the 12-month **4-Platform Fictional Demo** (`Northpine Everyday` across Amazon, Flipkart, Shopify & Blinkit). Click **Single-Store Demo** to toggle to the single-store USD sample (`Northpine Home & Goods`).
3. Use the **Date** (`Full Year`, `Q4`, `Last 90d`, `Last 30d`), **Category**, **Platform / Channel**, and **Currency symbol** *(symbol only — no conversion)* filters — or click any platform row inside **Sales by Channel** to filter instantly.
4. Click **Upload your files** (or **+ Add platform**) to select one or multiple `.csv`, `.tsv`, `.txt`, `.xlsx`, or `.xls` exports at once. Required column matching collapses automatically when recognized, or click **Review or edit columns** to inspect/adjust.
5. Switch between **Overview**, **Products**, **Data Quality**, and **Metrics & Sheets**, and click **Download Excel report** anytime.

### 2. Google Sheets Version (Weekly Auto-Refresh)
Follow the plain-English setup guide in [`google-sheets/SETUP.md`](./google-sheets/SETUP.md) to install [`google-sheets/Code.gs`](./google-sheets/Code.gs) in any free Google Sheet.

### 3. Run Locally & Verify Calculations
```bash
pip install -r requirements.txt
python3 scripts/generate_sample_data.py         # Regenerate fictional single-store CSV
python3 scripts/generate_multi_platform_demo.py # Regenerate 12-month 4-platform demo exports
python3 scripts/verify_metrics.py               # Verify pandas vs JS + global platforms + edge cases
python3 -m http.server 8080 --directory docs
```

---

## Metric Definitions

| Metric | Exact Definition |
| --- | --- |
| **Gross sales** | `quantity × unit_price`, excluding cancelled orders |
| **Net sales** | `gross sales − discounts − returned line values after discount` |
| **Profit** | `net sales − unit_cost × quantity of delivered items` *(if a file omits `unit_cost`, cost defaults to `0` with an inline notice)* |
| **Orders** | distinct delivered `order_id` |
| **Average order value** | `net sales of delivered orders ÷ orders` |
| **Return rate** | `returned orders ÷ (delivered + returned orders)` |
| **Month-on-month growth in net sales** | `(this month net sales − previous month net sales) ÷ previous month net sales` |

---

## Verification Summary

All calculations are independently verified in **pandas** against the exact JavaScript modules in `docs/js/` (`0.00` / `0.000000%` diff, **0 mismatches**):

- **Default 12-month 4-platform fictional dataset (`4,222` raw → `4,178` clean, `44` excluded, format-standardized across timestamps/currencies/statuses):**
  - Gross sales: `₹5,065,921.00` · Net sales: `₹4,486,772.64` · Profit: `₹2,337,526.64`
  - Orders: `3,200` · AOV: `₹1,402.12` · Return rate: `8.49%` · Latest MoM: `-5.94%`
  - Channels: Shopify (`₹1,611,636.93`), Amazon (`₹1,411,837.03`), Flipkart (`₹1,054,768.39`), Blinkit (`₹408,530.29`)
- **Single-store 12-month fictional dataset (`4,976` raw → `4,914` clean, `90` auto-fixed, `62` excluded):**
  - Gross sales: `$291,039.00` · Net sales: `$253,546.96` · Profit: `$146,944.46`
  - Orders: `3,107` · AOV: `$81.61` · Return rate: `8.9390%` · Latest MoM: `11.6681%`
- **Global Platform & Multi-Platform Merge Tests Passed:**
  - Amazon Seller Central TSV (line-total `item-price`, ISO timestamps, `Shipped`/`Returned`/`Cancelled`)
  - Flipkart Seller Hub CSV (`DD-MM-YYYY`, `₹1,299.00`, `RTO`/`Customer Return`/`Buyer Cancelled`)
  - Quick Commerce CSV (`created_at` datetime, `ean`, `dark_store`, omitted `status` & `unit_cost`)
  - European Semicolon CSV (`;`, `DD.MM.YYYY`, `€49,95`, `Fulfilled`/`Refunded`/`Canceled`)
  - Combined 4-Platform Fixture Merge (`15` rows across 4 channels, net `2,214.95`, exact parity vs pandas)
- **Additional Tests Passed:** `.xlsx` round-trip, 4-tab Excel export, 3 filtered subsets, and 5 malformed fixtures (`empty.csv`, `header_only.csv`, `missing_columns.csv`, `wrong_formats.csv`, `all_invalid.csv`).

---

## What I can build for you

Need a tailored version built around your actual store exports and weekly workflow? I build clean, low-maintenance reporting tools using free tools you already own:

- **Multi-Platform Sales Dashboards:** merge exports from Amazon, Flipkart, Shopify, Etsy, Blinkit, Zepto, or WooCommerce into one unified view of revenue, profit, and returns.
- **Automated Data Cleanup:** fix mixed date formats, international currencies, duplicates, RTO/refund statuses, and missing fields automatically before reporting.
- **Weekly Google Sheets Reports:** Google Apps Script automations that refresh KPI tabs and charts every week with zero ongoing subscription fees.
- **Share-Ready Excel Packs:** one-click formatted Excel workbooks covering executive summary, monthly trends, product rankings, and full data quality logs.

Spending too much time cleaning marketplace spreadsheets? Let's simplify it.

**Message me on Upwork**
