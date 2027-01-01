#!/usr/bin/env python3
"""
Launch a temporary local HTTP server serving /docs, run live browser UI checks
with Playwright Chromium (zero console/page errors, KPI DOM parity, tabs,
currency symbol switch, Flipkart preset auto-detection, mobile overflow check),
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
FLIPKART_CSV = REPO_ROOT / "tests" / "fixtures" / "flipkart_export.csv"
AMAZON_TSV = REPO_ROOT / "tests" / "fixtures" / "amazon_export.tsv"
QUICK_CSV = REPO_ROOT / "tests" / "fixtures" / "quick_commerce_export.csv"
EU_CSV = REPO_ROOT / "tests" / "fixtures" / "eu_semicolon_export.csv"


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
            page.wait_for_timeout(450)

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

            desktop_overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            print(f"Desktop horizontal overflow px: {desktop_overflow}")
            if desktop_overflow > 1:
                raise AssertionError(f"Desktop horizontal overflow detected: {desktop_overflow}px")

            if page.locator("#btnBackToSample").is_visible():
                raise AssertionError("#btnBackToSample should be hidden while fictional sample data is active")

            takeaway_count = page.locator("#takeawaysList li").count()
            print(f"Takeaways count: {takeaway_count}")
            if not (3 <= takeaway_count <= 5):
                raise AssertionError(f"Expected 3-5 takeaways, got {takeaway_count}")

            # 1. Desktop hero + platform strip + filters + KPIs
            page.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })")
            page.wait_for_timeout(250)
            page.screenshot(path=str(SHOTS_DIR / "dashboard-desktop.png"), full_page=False)

            # 2. Overview tab: Key Takeaways + Monthly Trend + Channel/Return charts
            page.evaluate("() => { const y = document.getElementById('tabBtnOverview').getBoundingClientRect().top + window.scrollY - 72; window.scrollTo({ top: y, behavior: 'instant' }); }")
            page.wait_for_timeout(350)
            page.screenshot(path=str(SHOTS_DIR / "charts-insights.png"), full_page=False)

            # Verify breakdown switches
            page.click("[data-breakdown='category']")
            page.wait_for_timeout(200)
            page.click("[data-breakdown='region']")
            page.wait_for_timeout(200)
            page.click("[data-breakdown='channel']")

            # 3. Data Quality tab
            page.click("#tabBtnQuality")
            page.wait_for_timeout(300)
            page.evaluate("() => { const y = document.getElementById('tabBtnQuality').getBoundingClientRect().top + window.scrollY - 72; window.scrollTo({ top: y, behavior: 'instant' }); }")
            page.wait_for_timeout(250)
            page.screenshot(path=str(SHOTS_DIR / "data-quality.png"), full_page=False)

            # Verify DQ Excluded filter
            page.click("[data-dq-filter='Excluded']")
            page.wait_for_timeout(150)
            dq_info_excl = page.locator("#dqPaginationInfo").inner_text().strip()
            print("DQ Excluded filter text:", dq_info_excl)
            if "of 62 flagged rows" not in dq_info_excl:
                raise AssertionError(f"Expected 62 excluded rows, got '{dq_info_excl}'")
            page.click("[data-dq-filter='ALL']")

            # Currency symbol switch check (£, symbol only)
            page.click("#tabBtnOverview")
            page.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })")
            page.select_option("#filterCurrency", "₹")
            page.wait_for_timeout(150)
            assert page.locator("#kpiNetSales").inner_text().strip() == "₹253,547"
            page.select_option("#filterCurrency", "$")

            # 4. Open Upload modal & load Flipkart export CSV to screenshot auto-detected preset
            page.click("#btnOpenUploadNav")
            page.wait_for_timeout(200)
            page.set_input_files("#fileInput", str(FLIPKART_CSV))
            page.wait_for_selector("#mapperSection:not([hidden])", timeout=5000)
            page.wait_for_timeout(250)
            badge = page.locator("#presetBadge").inner_text().strip()
            print("Detected upload preset badge:", badge)
            if "Flipkart" not in badge:
                raise AssertionError(f"Expected Flipkart preset detection, got '{badge}'")
            page.screenshot(path=str(SHOTS_DIR / "upload-mapper.png"), full_page=False)

            # Test loading Flipkart + merging Amazon TSV in live UI!
            page.click("#btnApplyMapping")
            page.wait_for_timeout(300)
            fk_net = page.locator("#kpiNetSales").inner_text().strip()
            print("Live Flipkart Net Sales (INR):", fk_net)
            assert fk_net == "₹1,649", fk_net
            page.click("#btnAddPlatform")
            page.wait_for_timeout(150)
            page.set_input_files("#fileInput", str(AMAZON_TSV))
            page.wait_for_selector("#mapperSection:not([hidden])", timeout=5000)
            page.wait_for_timeout(200)
            amz_badge = page.locator("#presetBadge").inner_text().strip()
            print("Second platform preset badge:", amz_badge)
            assert "Amazon" in amz_badge, amz_badge
            page.click("#btnAddToReport")
            page.wait_for_timeout(250)
            pills_cnt = page.locator(".source-pill").count()
            print("Active merged platform pills:", pills_cnt)
            assert pills_cnt == 2, pills_cnt

            # Test batch multi-file upload via Combine platforms button
            page.click("#btnBackToSample")
            page.wait_for_timeout(200)
            page.click("#btnCombineHero")
            page.wait_for_timeout(150)
            page.set_input_files(
                "#fileInput",
                [str(AMAZON_TSV), str(FLIPKART_CSV), str(QUICK_CSV), str(EU_CSV)],
            )
            page.wait_for_selector("#batchQueueWrap:not([hidden])", timeout=5000)
            page.wait_for_timeout(250)
            batch_chips = page.locator(".batch-file-chip").count()
            apply_label = page.locator("#btnApplyMapping").inner_text().strip()
            print("Batch staged files:", batch_chips, "apply button:", apply_label)
            assert batch_chips == 4, batch_chips
            assert "Combine & analyze 4 files" in apply_label, apply_label
            page.click("#btnApplyMapping")
            page.wait_for_timeout(300)
            batch_pills = page.locator(".source-pill").count()
            batch_banner = page.locator("#bannerText").inner_text()
            print("Batch merged pills:", batch_pills, "banner:", batch_banner)
            assert batch_pills == 4, batch_pills
            assert "4 platform files combined" in batch_banner, batch_banner

            # Remove 1 source pill via × button -> verify 3 remain
            page.locator(".source-pill button").first.click()
            page.wait_for_timeout(200)
            after_rm_pills = page.locator(".source-pill").count()
            print("Pills after removing 1 source:", after_rm_pills)
            assert after_rm_pills == 3, after_rm_pills

            # Back to fictional sample data -> verify 4,976 rows restored
            page.click("#btnBackToSample")
            page.wait_for_timeout(250)
            restored_banner = page.locator("#bannerText").inner_text()
            assert "4,976" in restored_banner, restored_banner

            # Test 1-click Try 4-Platform Demo (Fictional)
            page.click("#btnTryMultiDemo")
            page.wait_for_timeout(300)
            demo_pills = page.locator(".source-pill").count()
            demo_banner = page.locator("#bannerText").inner_text()
            demo_notice = page.locator("#costNotice").inner_text()
            print("4-Platform demo pills:", demo_pills, "banner:", demo_banner)
            print("Mixed-currency / omitted column notice:", demo_notice)
            assert demo_pills == 4, demo_pills
            assert "4 platform files combined" in demo_banner, demo_banner
            assert "Mixed currency symbols detected" in demo_notice, demo_notice

            # Verify services CTA
            services_text = page.locator("#services").inner_text()
            if "Message me on Upwork" not in services_text:
                raise AssertionError("Missing 'Message me on Upwork' in #services")

            # 5. Mobile viewport check (390x844)
            mobile_ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
            m_page = mobile_ctx.new_page()
            m_page.on("console", lambda msg: console_errors.append(f"[mobile] {msg.text}") if msg.type == "error" else None)
            m_page.on("pageerror", lambda err: page_errors.append(f"[mobile] {err}"))
            m_page.goto(base_url, wait_until="networkidle")
            m_page.wait_for_function("document.getElementById('kpiNetSales').textContent.trim() !== '—'", timeout=10000)
            m_page.wait_for_timeout(400)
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

    print("UI checks passed (0 console/page errors, multi-platform merge verified, 5 screenshots updated).")


if __name__ == "__main__":
    main()
