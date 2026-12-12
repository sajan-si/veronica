"""Exercise the local production build without external accounts or model calls."""
import os
import subprocess
from time import sleep
from playwright.sync_api import sync_playwright

# Synthetic test configuration only. No real user session or Clerk requests.
env = dict(os.environ, CLERK_SECRET_KEY="sk_test_placeholder",
           NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="pk_test_ZXhhbXBsZS5jbGVyay5hY2NvdW50cy5kZXYk")
server = subprocess.Popen(["node_modules/.bin/next", "start", "-H", "localhost", "-p", "3410"], env=env)
try:
    sleep(2)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        ctx = browser.new_context(viewport={"width": 375, "height": 812}, is_mobile=True, has_touch=True)
        page = ctx.new_page()
        page.set_default_timeout(12000)
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("response", lambda r: print("HTTP", r.status, r.url[:120]) if r.status >= 400 else None)
        page.on("pageerror", lambda error: print("Browser error", str(error)[:320]))
        base = "http://localhost:3410"
        page.route("**/api/alternatives", lambda r: r.fulfill(json={"success":True,"data":{"alternatives":[]}}))
        page.goto(base + "/dashboard/BarcodeScanning", wait_until="networkidle")

        def lookup(code):
            page.locator('input[placeholder*="barcode"]').fill(code)
            page.get_by_role("button", name="Search", exact=True).click()
            page.get_by_text("Scan Another Product", exact=True).wait_for()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), "Page overflows a phone screen"

        lookup("7622201761561")
        page.get_by_text("7.54 g", exact=True).first.wait_for()
        page.get_by_text("हिन्दी", exact=True).click()
        page.get_by_text("English", exact=True).click()
        page.get_by_text("Compare with another packet").click()
        page.get_by_text("Scan Another Product", exact=True).click()
        lookup("7622202216831")
        page.get_by_text("Compare packets", exact=True).wait_for()
        page.get_by_text("Scan Another Product", exact=True).click()
        page.wait_for_function("!!navigator.serviceWorker.controller")
        ctx.set_offline(True)
        lookup("7622201761561")
        page.goto(base + "/home", wait_until="load")
        page.locator("#code").fill("7622201761561")
        page.locator("form button").click()
        page.get_by_text("Grade E", exact=False).wait_for()
        assert not errors, errors
        print("Mobile comparison, translation, offline lookup and offline restart passed.")
        browser.close()
finally:
    server.terminate()
    server.wait(timeout=8)
