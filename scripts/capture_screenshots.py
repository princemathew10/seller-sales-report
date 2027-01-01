#!/usr/bin/env python3
"""
Launch a temporary local HTTP server serving /docs, run live browser UI checks
with Playwright Chromium (zero console/page errors, KPI DOM parity, filters,
currency symbol switch, upload modal + column mapper, mobile overflow check),
and capture crisp screenshots into assets/screenshots/.
"""

from __future__ import annotations

import functools
import http.server
import socketserver
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

REPO_ROOT = Path(__file__).resolve().parent.parent
DOCS_DIR = REPO_ROOT / "docs"
SHOTS_DIR = REPO_ROOT / "assets" / "screenshots"
WRONG_FORMATS_CSV = REPO_ROOT / "tests" / "fixtures" / "wrong_formats.csv"


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        pass


def start_temp_server() -> tuple[socketserver.TCPServer, int]:
    handler = functools.partial(QuietHandler, directory=str(DOCS_DIR))
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def main() -> None:
    SHOTS_DIR.mkdir(parents=True, exist_ok=True)
    httpd, port = start_temp_server()
    base_url = f"http://127.0.0.1:{port}/"
    console_errors: list[str] = []
    page_errors: list[str] = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
            page = context.new_page()

            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(base_url, wait_until="networkidle")
            page.wait_for_function("document.getElementById('kpiNetSales').textContent.trim() !== '—'", timeout=10000)
            page.wait_for_timeout(500)

            # Verify live DOM KPI values match verified pandas numbers
            kpis = {
                "net_sales": page.locator("#kpiNetSales").inner_text().strip(),
                "gross_sales": page.locator("#kpiGrossSales").inner_text().strip(),
                "profit": page.locator("#kpiProfit").inner_text().strip(),
                "orders": page.locator("#kpiOrders").inner_text().strip(),
                "aov": page.locator("#kpiAov").inner_text().strip(),
                "return_rate": page.locator("#kpiReturnRate").inner_text().strip(),
                "mom": page.locator("#kpiMomGrowth").inner_text().strip(),
            }
            print("DOM KPIs:", kpis)

            expected = {
                "net_sales": "$253,547",
                "gross_sales": "$291,039",
                "profit": "$146,944",
                "orders": "3,107",
                "aov": "$81.61",
                "return_rate": "8.9%",
                "mom": "+11.7%",
            }
            for k, exp in expected.items():
                if kpis[k] != exp:
                    raise AssertionError(f"DOM KPI mismatch for {k}: got '{kpis[k]}', expected '{exp}'")

            # Verify desktop has no horizontal overflow
            desktop_overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            print(f"Desktop horizontal overflow px: {desktop_overflow}")
            if desktop_overflow > 1:
                raise AssertionError(f"Desktop horizontal overflow detected: {desktop_overflow}px")

            # Verify sample-data banner reset button is hidden while sample data is active
            if page.locator("#btnBackToSample").is_visible():
                raise AssertionError("#btnBackToSample should be hidden while fictional sample data is loaded")

            # Verify 5 insights rendered
            insight_count = page.locator(".insight-item").count()
            print(f"Rendered insights count: {insight_count}")
            if not (3 <= insight_count <= 5):
                raise AssertionError(f"Expected 3-5 insights in DOM, got {insight_count}")

            # 1. Desktop hero + banner + filters + KPIs
            page.evaluate("window.scrollTo(0, 0)")
            page.wait_for_timeout(300)
            page.screenshot(path=str(SHOTS_DIR / "dashboard-desktop.png"), full_page=False)

            # 2. Charts & insights view
            page.evaluate("() => { const y = document.getElementById('insights').getBoundingClientRect().top + window.scrollY - 76; window.scrollTo({ top: y, behavior: 'instant' }); }")
            page.wait_for_timeout(300)
            page.screenshot(path=str(SHOTS_DIR / "charts-insights.png"), full_page=False)

            # 3. Data Quality panel (header + summary stats + chips + top rows)
            page.evaluate("() => { const y = document.getElementById('data-quality').getBoundingClientRect().top + window.scrollY - 76; window.scrollTo({ top: y, behavior: 'instant' }); }")
            page.wait_for_timeout(300)
            page.screenshot(path=str(SHOTS_DIR / "data-quality.png"), full_page=False)

            # Test interactive controls: currency symbol -> £ (no conversion)
            page.evaluate("window.scrollTo(0, 0)")
            page.select_option("#filterCurrency", "£")
            page.wait_for_timeout(200)
            net_gbp = page.locator("#kpiNetSales").inner_text().strip()
            print("Currency switch (£) Net Sales:", net_gbp)
            if net_gbp != "£253,547":
                raise AssertionError(f"Expected £253,547 (symbol only), got {net_gbp}")
            page.select_option("#filterCurrency", "$")

            # Test category filter
            page.select_option("#filterCategory", "Kitchen")
            page.wait_for_timeout(200)
            kitchen_net = page.locator("#kpiNetSales").inner_text().strip()
            print("Category filter (Kitchen) Net Sales:", kitchen_net)
            if kitchen_net != "$75,490":
                raise AssertionError(f"Expected Kitchen Net Sales $75,490, got {kitchen_net}")
            page.click("#btnResetFilters")
            page.wait_for_timeout(200)

            # Test Data Quality filter button
            page.locator("#data-quality").scroll_into_view_if_needed()
            page.click("[data-dq-filter='Excluded']")
            page.wait_for_timeout(150)
            dq_info_excl = page.locator("#dqPaginationInfo").inner_text().strip()
            print("DQ Excluded filter text:", dq_info_excl)
            if "of 62 flagged rows" not in dq_info_excl:
                raise AssertionError(f"Expected 62 excluded rows, got '{dq_info_excl}'")
            page.click("[data-dq-filter='ALL']")

            # Test return rate toggle
            page.click("[data-return-view='channel']")
            page.wait_for_timeout(250)
            page.click("[data-return-view='category']")

            # 4. Open Upload modal & load wrong_formats.csv to screenshot column mapper
            page.evaluate("window.scrollTo(0, 0)")
            page.click("#btnOpenUploadNav")
            page.wait_for_timeout(200)
            page.set_input_files("#fileInput", str(WRONG_FORMATS_CSV))
            page.wait_for_selector("#mapperSection:not([hidden])", timeout=5000)
            page.wait_for_timeout(300)
            page.screenshot(path=str(SHOTS_DIR / "upload-mapper.png"), full_page=False)
            page.click("#btnCancelModal")
            page.wait_for_timeout(200)

            # 5. Services footer check (screenshot extra check optional; verify text exists)
            services_text = page.locator("#services").inner_text()
            if "Message me on Upwork" not in services_text:
                raise AssertionError("Missing 'Message me on Upwork' in #services")

            # Mobile viewport check (390x844)
            mobile_ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
            m_page = mobile_ctx.new_page()
            m_page.on("console", lambda msg: console_errors.append(f"[mobile] {msg.text}") if msg.type == "error" else None)
            m_page.on("pageerror", lambda err: page_errors.append(f"[mobile] {err}"))
            m_page.goto(base_url, wait_until="networkidle")
            m_page.wait_for_function("document.getElementById('kpiNetSales').textContent.trim() !== '—'", timeout=10000)
            m_page.wait_for_timeout(450)

            mobile_overflow = m_page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            print(f"Mobile (390x844) horizontal overflow px: {mobile_overflow}")
            if mobile_overflow > 1:
                raise AssertionError(f"Mobile horizontal overflow detected: {mobile_overflow}px")

            m_page.screenshot(path=str(SHOTS_DIR / "dashboard-mobile.png"), full_page=False)
            mobile_ctx.close()
            browser.close()
    finally:
        httpd.shutdown()

    if console_errors or page_errors:
        print("Console errors:", console_errors)
        print("Page errors:", page_errors)
        sys.exit(1)

    print("UI checks passed with 0 console errors, 0 page errors, and 5 screenshots saved.")


if __name__ == "__main__":
    main()
