#!/usr/bin/env python3
"""
Launch a temporary local HTTP server serving /docs, run live browser UI checks
with Playwright Chromium against the default 12-month 4-platform demo and
seller-friendly UX flows (click-to-filter platform table, removable chips,
single-store USD toggle, collapsible column mapper, multi-file batch combine,
zero console/page errors, desktop + mobile 0px overflow), and capture crisp
screenshots into assets/screenshots/.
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
            browser = p.chromium.launch()
            context = browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)
            page = context.new_page()
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(base_url, wait_until="networkidle")
            page.wait_for_function("document.getElementById('kpiNetSales').textContent.trim() !== '—'", timeout=15000)
            page.wait_for_timeout(500)

            kpis = {
                "net_sales": page.locator("#kpiNetSales").inner_text().strip(),
                "gross_sales": page.locator("#kpiGrossSales").inner_text().strip(),
                "profit": page.locator("#kpiProfit").inner_text().strip(),
                "orders": page.locator("#kpiOrders").inner_text().strip(),
                "aov": page.locator("#kpiAov").inner_text().strip(),
                "return_rate": page.locator("#kpiReturnRate").inner_text().strip(),
                "mom": page.locator("#kpiMomGrowth").inner_text().strip(),
            }
            print("Default 4-Platform Demo KPIs (INR):", kpis)
            assert kpis["net_sales"] == "₹4,486,773", kpis
            assert kpis["gross_sales"] == "₹5,065,921", kpis
            assert kpis["profit"] == "₹2,337,527", kpis
            assert kpis["orders"] == "3,200", kpis
            assert kpis["aov"] == "₹1,402.12", kpis
            assert kpis["return_rate"] == "8.5%", kpis
            assert kpis["mom"] == "-5.9%", kpis

            pills = page.locator(".source-pill").count()
            print("Default demo platform pills:", pills)
            assert pills == 4, pills

            desktop_overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            print(f"Desktop horizontal overflow px: {desktop_overflow}")
            assert desktop_overflow <= 1, desktop_overflow

            # 1. Desktop hero + 4-platform bar + filters + KPIs
            page.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })")
            page.wait_for_timeout(200)
            page.screenshot(path=str(SHOTS_DIR / "dashboard-desktop.png"), full_page=False)

            # 2. Overview tab (Key Takeaways + Monthly Trend + Channel Comparison)
            page.evaluate("() => { const y = document.getElementById('tabBtnOverview').getBoundingClientRect().top + window.scrollY - 72; window.scrollTo({ top: y, behavior: 'instant' }); }")
            page.wait_for_timeout(350)
            takeaways_count = page.locator("#takeawaysList li").count()
            print("Takeaways count:", takeaways_count)
            assert 3 <= takeaways_count <= 5, takeaways_count
            page.screenshot(path=str(SHOTS_DIR / "charts-insights.png"), full_page=False)

            # Test click-to-filter on Sales by Channel table
            first_ch_row = page.locator("#breakdownTableWrap tr[data-filter-channel]").first
            ch_name = first_ch_row.get_attribute("data-filter-channel")
            first_ch_row.click()
            page.wait_for_timeout(200)
            filtered_ch = page.locator("#filterChannel").input_value()
            print("Clicked platform row -> filtered channel:", filtered_ch)
            assert filtered_ch == ch_name, (filtered_ch, ch_name)
            # Click again to clear filter
            page.locator(f"#breakdownTableWrap tr[data-filter-channel='{ch_name}']").click()
            page.wait_for_timeout(200)
            assert page.locator("#filterChannel").input_value() == "ALL"

            # Test removing 1 demo platform chip (4 -> 3) then resetting back to 4
            page.locator(".source-pill button").first.click()
            page.wait_for_timeout(250)
            assert page.locator(".source-pill").count() == 3
            assert "Reset 4-Platform Demo" in page.locator("#btnSwitchDemo").inner_text()
            page.click("#btnSwitchDemo")
            page.wait_for_function("document.querySelectorAll('.source-pill').length === 4", timeout=10000)
            page.wait_for_timeout(250)

            # 3. Data Quality tab (multi-source Source File column!)
            page.click("#tabBtnQuality")
            page.wait_for_timeout(300)
            page.evaluate("() => { const y = document.getElementById('tabBtnQuality').getBoundingClientRect().top + window.scrollY - 72; window.scrollTo({ top: y, behavior: 'instant' }); }")
            page.wait_for_timeout(250)
            dq_head = page.locator("#dqHeadRow").inner_text() if page.locator("#dqHeadRow").count() else page.locator("#tabPanelQuality thead").inner_text()
            print("Data Quality thead:", repr(dq_head))
            assert "SOURCE FILE" in dq_head.upper(), dq_head
            page.screenshot(path=str(SHOTS_DIR / "data-quality.png"), full_page=False)

            # Switch to Single-Store USD Demo and verify exact parity
            page.evaluate("window.scrollTo({ top: 0, behavior: 'instant' })")
            page.click("#btnSwitchDemo")
            page.wait_for_function("document.getElementById('bannerBadge').textContent.includes('Single-Store')", timeout=10000)
            page.wait_for_timeout(300)
            usd_net = page.locator("#kpiNetSales").inner_text().strip()
            print("Single-Store USD Demo Net Sales:", usd_net)
            assert usd_net == "$253,547", usd_net
            page.click("#tabBtnOverview")
            # Switch back to 4-Platform Demo
            page.click("#btnSwitchDemo")
            page.wait_for_function("document.querySelectorAll('.source-pill').length === 4", timeout=10000)
            page.wait_for_timeout(250)

            # 4. Upload modal: Flipkart auto-matched (collapsed by default), then expanded for screenshot
            page.click("#btnOpenUploadNav")
            page.wait_for_timeout(200)
            page.set_input_files("#fileInput", str(FLIPKART_CSV))
            page.wait_for_selector("#mapperSection:not([hidden])", timeout=5000)
            page.wait_for_timeout(200)
            badge = page.locator("#presetBadge").inner_text().strip()
            print("Detected upload preset badge:", badge)
            assert "Flipkart" in badge, badge
            # Verify progressive disclosure: mapper table collapsed when all required fields matched
            assert page.locator("#mapperTableWrap").is_hidden(), "Expected mapperTableWrap collapsed by default when auto-matched"
            assert page.locator("#mapperStatusStrip").is_visible(), "Expected auto-match reassurance strip visible"
            # Capture clean auto-matched upload modal screenshot
            page.screenshot(path=str(SHOTS_DIR / "upload-mapper.png"), full_page=False)
            # Expand mapper table manually and confirm visible
            page.click("#btnToggleMapper")
            page.wait_for_timeout(150)
            assert page.locator("#mapperTableWrap").is_visible()

            # Test batch 4-file upload via modal
            page.set_input_files(
                "#fileInput",
                [str(AMAZON_TSV), str(FLIPKART_CSV), str(QUICK_CSV), str(EU_CSV)],
            )
            page.wait_for_selector("#batchQueueWrap:not([hidden])", timeout=5000)
            page.wait_for_timeout(200)
            assert page.locator(".batch-file-chip").count() == 4
            apply_lbl = page.locator("#btnApplyMapping").inner_text().strip()
            print("Batch apply button label:", apply_lbl)
            assert "Combine 4 platforms" in apply_lbl, apply_lbl
            page.click("#btnApplyMapping")
            page.wait_for_timeout(300)
            assert page.locator(".source-pill").count() == 4
            assert "Mixed currency symbols detected" in page.locator("#costNotice").inner_text()

            # Verify services CTA
            services_text = page.locator("#services").inner_text()
            assert "Message me on Upwork" in services_text, "Missing 'Message me on Upwork' in #services"

            # 5. Mobile viewport check (390x844)
            mobile_ctx = browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2)
            m_page = mobile_ctx.new_page()
            m_page.on("console", lambda msg: console_errors.append(f"[mobile] {msg.text}") if msg.type == "error" else None)
            m_page.on("pageerror", lambda err: page_errors.append(f"[mobile] {err}"))
            m_page.goto(base_url, wait_until="networkidle")
            m_page.wait_for_function("document.getElementById('kpiNetSales').textContent.trim() !== '—'", timeout=15000)
            m_page.wait_for_timeout(450)
            mobile_overflow = m_page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
            print(f"Mobile (390x844) horizontal overflow px: {mobile_overflow}")
            assert mobile_overflow <= 1, mobile_overflow
            m_page.screenshot(path=str(SHOTS_DIR / "dashboard-mobile.png"), full_page=False)
            mobile_ctx.close()
            browser.close()
    finally:
        httpd.shutdown()

    if console_errors or page_errors:
        print("Console errors:", console_errors)
        print("Page errors:", page_errors)
        sys.exit(1)

    print("UI checks passed (0 console/page errors, 12-mo 4-platform demo & seller UX verified, 5 screenshots updated).")


if __name__ == "__main__":
    main()
