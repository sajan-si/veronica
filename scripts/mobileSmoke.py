"""Exercise the local production build without external accounts or model calls."""
import os
from base64 import b64encode, b64decode
import subprocess
from time import sleep
from playwright.sync_api import sync_playwright

# A non-routable dummy issuer in production format avoids a development
# handshake redirect. This test has no secrets and only exercises guest flows.
issuer = b64encode(b"clerk.example.invalid$").decode().rstrip("=")
env = dict(os.environ, CLERK_SECRET_KEY="sk_live_placeholder",
           NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="pk_live_" + issuer)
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
        page.route("**/*", lambda r: r.continue_() if r.request.url.startswith(base + "/") else r.abort())
        page.route("**/api/alternatives", lambda r: r.fulfill(json={"success":True,"data":{"alternatives":[]}}))
        # The standalone demo must work after the HTML loads with no services.
        demo = browser.new_page(viewport={"width": 375, "height": 812})
        demo.on("pageerror", lambda error: errors.append(str(error)))
        demo.goto(base + "/demo.html")
        demo.context.set_offline(True)
        assert demo.locator("td").nth(2).inner_text() == "7.54 g"
        demo.get_by_role("button", name="Standard").click()
        assert demo.locator("td").nth(2).inner_text() == "37.7 g"
        assert demo.locator("#verdict").inner_text() == "Why grade E?"
        demo.get_by_role("button", name="Milk Chocolate", exact=True).click()
        demo.get_by_role("button", name="Whole pack").click()
        assert demo.locator("td").nth(2).inner_text() == "29.38 g"
        demo.get_by_role("button", name="Frontier Butter Kaju Biscuits").click()
        assert "withheld" in demo.locator("#verdict").inner_text()
        assert demo.locator("td").nth(3).inner_text() == "Unknown"
        assert demo.evaluate("document.documentElement.scrollWidth <= innerWidth")
        demo.close()
        print("Offline label demo and all portion controls passed.")

        # Simulate a slow vision response. Even when an upstream request
        # ignores cancellation, its result must not replace the new photo.
        page.goto(base + "/dashboard/ImageUpload", wait_until="networkidle")
        page.evaluate("""() => {
          const original = window.fetch;
          window.fetch = (url, options) => {
            if (url !== '/api/analyzeImage') return original(url, options);
            return new Promise(resolve => {
              window.finishScan = (name) => resolve(Response.json({success:true, data:{
                product_name:name, product_category:'Cereals', ingredients:[],
                nutrition_source:'package_scan',
                nutrition:{label_basis:'per_100g', serving_size:'50g', calories:386, total_fat_g:10.7},
                nutrition_validation:{status:'extracted',serving_amounts:{total_fat_g:5.4},excludes_preparation:true}
              }}));
              window.photoSignal = options.signal;
            });
          };
        }""")
        photo = {"name":"label.png", "mimeType":"image/png",
                 "buffer":b64decode("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAD0lEQVQImWN4hwQYiOMAAIiwLKGsY06FAAAAAElFTkSuQmCC")}
        choose = page.get_by_label("Choose food label photo")
        analyze = page.get_by_role("button", name="Analyze label", exact=True)
        choose.set_input_files(photo)
        analyze.click()
        page.wait_for_function("!!window.finishScan")
        # Return no function to Playwright. A bare assignment evaluates to
        # the completion callback and can finish the pending scan immediately.
        page.evaluate("() => { window.oldScan = window.finishScan; }")
        page.get_by_role("button", name="Cancel scan").click()
        assert page.evaluate("window.photoSignal.aborted")
        analyze.click()
        page.wait_for_function("window.oldScan !== window.finishScan")
        choose.set_input_files({**photo, "name":"replacement.png"})
        assert page.evaluate("window.photoSignal.aborted")
        page.evaluate("() => { window.replacedScan = window.finishScan; }")
        analyze.click()
        page.wait_for_function("window.replacedScan !== window.finishScan")
        page.evaluate("window.finishScan('New cereal')")
        page.get_by_role("heading", name="New cereal").wait_for()
        page.evaluate("window.oldScan('Old cereal'); window.replacedScan('Wrong cereal')")
        # The full details also show standard amounts. Check only the
        # portion table so a static label cannot satisfy this assertion.
        portions = page.locator("section[lang] dl")
        portions.get_by_text("5.4 g", exact=True).wait_for()
        portions.get_by_text("193 kcal", exact=True).wait_for()
        page.get_by_role("button", name="Standard", exact=False).click()
        portions.get_by_text("10.7 g", exact=True).wait_for()
        portions.get_by_text("386 kcal", exact=True).wait_for()
        assert page.get_by_role("heading", name="New cereal").is_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        page.get_by_role("button", name="Scan another label").click()
        page.get_by_text("Upload from gallery").wait_for()
        print("Label cancellation, replacement, serving and restart passed.")

        page.goto(base + "/dashboard/BarcodeScanning", wait_until="networkidle")
        assert page.url.startswith(base + "/dashboard/"), "Unexpected redirect"

        def lookup(code):
            page.locator('input[placeholder*="barcode"]').fill(code)
            page.get_by_role("button", name="Search", exact=True).click()
            page.get_by_text("Scan Another Product", exact=True).wait_for()
            overflow = page.evaluate("""Array.from(document.querySelectorAll('body *'))
              .filter(el => el.getBoundingClientRect().right > innerWidth + 1)
              .map(el => el.tagName + ' ' + el.className).slice(0,5)""")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), overflow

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
        # A Chromium worker can retain its own network context even after
        # page emulation goes offline. Shut down the origin and open a fresh
        # tab so a cached reader must work without React state or HTTP.
        server.terminate()
        server.wait(timeout=8)
        page.close()
        page = ctx.new_page()
        page.set_default_timeout(12000)
        page.on("pageerror", lambda error: errors.append(str(error)))
        response = page.goto(base + "/home", wait_until="load")
        assert response.from_service_worker, "Expected the installed offline reader"
        print("Offline restart", page.title(), response.status)
        page.locator("#code").fill("7622201761561")
        page.locator("form button").click()
        page.get_by_text("Grade E", exact=False).wait_for()
        assert not errors, errors
        print("Mobile comparison, translation, offline lookup and offline restart passed.")
        browser.close()
finally:
    if server.poll() is None:
        server.terminate()
        server.wait(timeout=8)
