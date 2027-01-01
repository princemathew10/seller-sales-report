# Google Sheets Setup Guide (No Coding Required)

This free Google Sheets companion uses Google Apps Script to import your order CSV, clean duplicates and bad rows automatically, build a formatted **Summary** tab with 4 native charts, and refresh itself every week.

> **Sample Data Note:** The built-in sample dataset (`Northpine Home & Goods`) is **100% fictional** and exists solely for testing and demonstration.

---

## Step 1: Create a New Google Sheet

1. Go to [Google Sheets](https://sheets.google.com) and create a **Blank spreadsheet**.
2. Name it `Seller Sales Report`.

## Step 2: Paste the Script

1. In the top menu, click **Extensions → Apps Script**.
2. Delete the starter `function myFunction() {}` code in `Code.gs`.
3. Open [`Code.gs`](./Code.gs) from this project, copy the entire file, and paste it into the Apps Script editor.
4. *(Optional)* Change `CURRENCY_SYMBOL: '$'` near the top to `£`, `€`, `₹`, `A$`, or `C$`. *(Note: this only changes the displayed symbol — no currency conversion is performed.)*
5. Click the **Save** icon (or press `Ctrl+S` / `Cmd+S`), then close the Apps Script tab.

## Step 3: Load Orders and Run the First Refresh

1. Reload your Google Sheet. After a few seconds, a new **Sales Report** menu will appear at the top.
2. To test with the fictional sample dataset, click **Sales Report → Import Fictional Sample CSV**.
3. The first time you run the script, Google will ask you to authorize it:
   - Click **OK** → choose your Google account.
   - If you see *"Google hasn't verified this app"*, click **Advanced → Go to (your project name) (unsafe) → Allow**. *(That screen appears because you created the script inside your own Google account.)*
4. Wait ~10–20 seconds. Three new tabs will be created automatically:
   - **`Clean_Orders`**: validated, standardized rows with `line_gross` and `line_net`.
   - **`Data_Quality`**: summary counts plus every row that was auto-fixed or excluded, and why.
   - **`Summary`**: all 7 KPI metrics, exact definitions, Monthly/Category/Channel/Region tables, Top 5 & Bottom 5 Products, and **4 charts**:
     - Monthly Net Sales & Profit
     - Net Sales & Profit by Category
     - Net Sales by Channel
     - Return Rate by Category

## Step 4: Use Your Own CSV Data

You have two easy options:

- **Option A — Google Drive CSV (best for weekly auto-refresh):**
  1. Upload your order CSV to Google Drive.
  2. Open the file in Drive and copy the **File ID** from the URL: `https://drive.google.com/file/d/<FILE_ID>/view`.
  3. In your Sheet, click **Sales Report → Import CSV from Google Drive File ID**, paste the ID, and click **OK**.
  4. The script remembers this File ID so weekly refreshes automatically pull the latest version if you replace/update the file in Drive.
- **Option B — Paste directly:**
  1. Create or open the **`Raw_Orders`** tab and paste your header row + order rows.
  2. Click **Sales Report → Refresh Report Now**.

Common column names from **Amazon, Flipkart, Shopify, Meesho, Myntra, Blinkit, Zepto, Swiggy Instamart, BigBasket, WooCommerce, Etsy, eBay, TikTok Shop, Shopee, Lazada, and Mercado Libre** (such as `Purchase Date`, `Ordered On`, `Qty`, `Item Price`, `FSN`, `ASIN`, `Buyer State`, `Dark Store`, `Order State`, `RTO`, `Refunded`, `₹`, `€`, `£`, `AED`) are matched and cleaned automatically.

## Step 5: Turn On Weekly Auto-Refresh

1. Click **Sales Report → Enable Weekly Auto-Refresh (Mondays 8 AM)**.
2. Google will automatically run `weeklyRefreshJob()` once every week without you opening the sheet.
3. To pause or stop it later, click **Sales Report → Disable Weekly Auto-Refresh**.

## Metric Definitions Used in the Sheet

- **Gross sales** = quantity × unit_price, excluding cancelled orders
- **Net sales** = gross sales − discounts − returned line values after discount
- **Profit** = net sales − unit_cost × quantity of delivered items
- **Orders** = distinct delivered `order_id`
- **Average order value** = net sales of delivered orders ÷ orders
- **Return rate** = returned orders ÷ (delivered + returned orders)
- **Month-on-month growth in net sales** = (this month − previous month) ÷ previous month

## Troubleshooting

- **"Raw_Orders is missing required columns"**: Check that row 1 includes `order_id`, `order_date`, `product`, `quantity`, and `unit_price` (or common equivalents listed in `HEADER_SYNONYMS` inside `Code.gs`). `unit_cost` and `status` are optional (`unit_cost` defaults to `0` and `status` defaults to `delivered` when omitted).
- **Menu doesn't show up**: Refresh the browser tab once after pasting `Code.gs`.
- **Sample CSV download fails**: If your repository is private, download `docs/data/sample_orders_fictional.csv` manually and paste it into the `Raw_Orders` tab, then run **Sales Report → Refresh Report Now**.
