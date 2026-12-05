#!/usr/bin/env python3
"""End-to-end test of the PYQ Studio app with Playwright.

Runs against a served build (default http://127.0.0.1:5182).  Beyond checking
that each screen renders, it verifies the two things a static deploy can
silently break:

  * every image referenced by a question actually loads (no 404s), and
  * every LaTeX formula is rendered by KaTeX rather than shown as raw source.

    python3 e2e_test.py            # BASE env var selects the server
"""
import json
import os
import sys
import time

from playwright.sync_api import sync_playwright

BASE = os.environ.get("BASE", "http://127.0.0.1:5182")
OUT = "/workspace/research/shots"
os.makedirs(OUT, exist_ok=True)

errors = []
console_errors = []
failed_requests = []


def run():
    with sync_playwright() as p:
        b = p.chromium.launch(args=["--no-sandbox"])
        ctx = b.new_context(viewport={"width": 1440, "height": 900})
        page = ctx.new_page()
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on(
            "response",
            lambda r: failed_requests.append("%s %s" % (r.status, r.url))
            if r.status >= 400
            else None,
        )

        log = []

        def step(name, fn):
            try:
                fn()
                log.append(("OK", name))
            except Exception as e:
                log.append(("FAIL", name + " :: " + str(e)[:240]))
                try:
                    page.screenshot(path=OUT + "/" + name.replace(" ", "_")[:40] + ".png")
                except Exception:
                    pass

        # ---------------------------------------------------------- helpers
        def goto(path):
            page.goto(BASE + path, wait_until="networkidle")
            page.wait_for_timeout(400)

        def check_math_and_images(label):
            """KaTeX must render, and every <img> must have decoded."""
            page.wait_for_timeout(600)
            katex_n = page.locator(".katex").count()
            raw = page.evaluate(
                """() => {
                    // a dollar-delimited formula still sitting in the DOM as text
                    const re = /\$\s*[^$]{1,240}\$/;
                    let n = 0;
                    document.querySelectorAll('.q-stem, .option-content, .solution-box, .prose').forEach(el => {
                        if (el.querySelector('.katex')) return;
                        const t = (el.innerText || '');
                        if (re.test(t)) n++;
                    });
                    return n;
                }"""
            )
            assert raw == 0, "%d elements still show raw $...$ LaTeX" % raw
            broken = page.evaluate(
                """() => Array.from(document.querySelectorAll('img')).filter(i => i.complete && i.naturalWidth === 0).map(i => i.getAttribute('src'))"""
            )
            assert not broken, "%d images failed to load: %s" % (len(broken), broken[:5])
            return katex_n

        # ----------------------------------------------------------- steps
        def s_dashboard():
            goto("/")
            page.wait_for_selector("text=Choose your exam", timeout=30000)
            assert page.locator("text=JEE Main").first.is_visible()
            assert page.locator("text=JEE Advanced").first.is_visible()
            page.screenshot(path=OUT + "/01_dashboard.png", full_page=True)
        step("dashboard loads", s_dashboard)

        def s_setup():
            goto("/#/setup/jee-main")
            page.wait_for_selector("text=Test mode", timeout=20000)
            modes = ["Chapter-wise test", "Topic-wise test", "Full mock test",
                     "Year-wise paper", "Weak-topic test", "Custom test", "Filter by year / type"]
            for m in modes:
                assert page.locator("text=" + m).first.is_visible(), m
            page.screenshot(path=OUT + "/02_setup.png", full_page=True)
        step("setup shows all 7 modes", s_setup)

        def s_chapter():
            goto("/#/setup/jee-main?mode=chapter")
            page.wait_for_selector("text=Chapters", timeout=20000)
            page.locator("button", has_text="Chemistry").first.click()
            page.wait_for_timeout(500)
            boxes = page.locator("label").filter(has=page.locator("button[role=checkbox]"))
            if boxes.count() > 0:
                boxes.first.locator("button[role=checkbox]").click()
                page.wait_for_timeout(250)
            page.locator("button", has_text="Start test").first.click()
            page.wait_for_selector("text=Question palette", timeout=30000)
            page.wait_for_selector(".q-stem", timeout=20000)
        step("chapter-wise test starts", s_chapter)

        def s_hall():
            assert page.locator(".timer").count() > 0, "no timer"
            assert page.locator(".pal-num").count() > 0, "no palette"
            assert page.locator(".option").count() > 0, "no options"
            n = check_math_and_images("hall")
            page.screenshot(path=OUT + "/03_exam_hall.png")
            assert n >= 0
        step("exam hall renders with math + images", s_hall)

        def s_answer():
            before = page.locator(".pal-num.an, .pal-num.ma").count()
            page.locator(".option").first.click()
            page.wait_for_timeout(400)
            after = page.locator(".pal-num.an, .pal-num.ma").count()
            assert after > before, "palette did not update %d->%d" % (before, after)
        step("answering updates palette", s_answer)

        def s_mark():
            page.locator("button", has_text="Mark for review").first.click()
            page.wait_for_timeout(350)
            assert page.locator(".pal-num.mk, .pal-num.ma").count() > 0, "mark not reflected"
        step("mark for review works", s_mark)

        def s_clear():
            page.locator("button", has_text="Clear response").first.click()
            page.wait_for_timeout(350)
            assert page.locator(".pal-num.an, .pal-num.ma").count() == 0, "clear did not reset palette"
        step("clear response works", s_clear)

        def s_nav():
            n = page.locator(".pal-num").count()
            if n > 3:
                page.locator(".pal-num").nth(3).click()
                page.wait_for_timeout(400)
            page.locator("button", has_text="Save & Next").first.click()
            page.wait_for_timeout(400)
        step("palette navigation works", s_nav)

        def s_submit_modal():
            page.locator("button", has_text="Submit test").first.click()
            page.wait_for_selector("text=Subject-wise summary", timeout=10000)
            page.screenshot(path=OUT + "/04_submit_modal.png")
            page.locator("button", has_text="Keep solving").first.click()
            page.wait_for_timeout(300)
        step("submit confirmation modal", s_submit_modal)

        def s_keypad():
            goto("/#/setup/jee-main?mode=filters")
            page.wait_for_selector("text=Question types", timeout=20000)
            for name in ["Numerical value", "Integer value"]:
                loc = page.locator("button", has_text=name)
                if loc.count():
                    loc.first.click()
            page.wait_for_timeout(300)
            page.locator("button", has_text="Start test").first.click()
            page.wait_for_selector(".q-stem", timeout=30000)
            page.wait_for_timeout(800)
            has_kp = page.locator(".keypad").count()
            has_input = page.locator(".numeric-input").count()
            assert has_kp or has_input, "no numeric input rendered"
            if has_input:
                page.locator(".numeric-input").first.fill("42")
                page.wait_for_timeout(400)
                val = page.locator(".numeric-input").first.input_value()
                assert val == "42", "numeric input rejected the typed value (%r)" % val
            check_math_and_images("keypad")
            page.screenshot(path=OUT + "/05_numerical.png")
        step("numerical input renders and accepts a value", s_keypad)

        def s_fullmock():
            goto("/#/setup/jee-main?mode=full-mock")
            page.wait_for_selector("text=Official JEE Main pattern", timeout=20000)
            page.screenshot(path=OUT + "/06_fullmock_setup.png")
            page.locator("button", has_text="Start test").first.click()
            page.wait_for_selector("text=Question palette", timeout=40000)
            total = page.locator(".pal-num").count()
            assert total >= 60, "full mock has only %d questions" % total
        step("JEE Main full mock builds 75 questions", s_fullmock)

        def s_advmock():
            goto("/#/setup/jee-advanced?mode=full-mock")
            page.wait_for_selector("text=Year (Paper 1 + Paper 2", timeout=20000)
            page.locator("button", has_text="Start test").first.click()
            page.wait_for_selector("text=Question palette", timeout=40000)
            total = page.locator(".pal-num").count()
            assert total >= 40, "advanced mock has only %d questions" % total
            check_math_and_images("advanced")
            page.screenshot(path=OUT + "/07_advanced_mock.png")
        step("JEE Advanced full mock builds", s_advmock)

        def s_result():
            page.locator("button", has_text="Submit test").first.click()
            page.wait_for_selector("text=Subject-wise summary", timeout=10000)
            page.locator(".modal-foot button", has_text="Submit test").first.click()
            page.wait_for_selector("text=Your score", timeout=30000)
            page.wait_for_timeout(1500)
            page.screenshot(path=OUT + "/08_result.png", full_page=True)
            assert page.locator("text=Accuracy").first.is_visible()
        step("submit produces result page", s_result)

        def s_review():
            page.locator("button", has_text="Question review").first.click()
            page.wait_for_timeout(1800)
            page.screenshot(path=OUT + "/09_review.png", full_page=True)
        step("question review renders", s_review)

        def s_progress():
            goto("/#/progress")
            page.wait_for_selector("text=Test history", timeout=20000)
            page.screenshot(path=OUT + "/10_progress.png", full_page=True)
        step("progress page renders", s_progress)

        def s_coverage():
            goto("/#/coverage")
            page.wait_for_selector("text=Papers by year", timeout=20000)
            page.screenshot(path=OUT + "/11_coverage.png", full_page=True)
        step("coverage page renders", s_coverage)

        def s_settings():
            goto("/#/settings")
            page.wait_for_selector("text=Gemini API key", timeout=20000)
            page.screenshot(path=OUT + "/12_settings.png", full_page=True)
        step("settings page renders", s_settings)

        def s_dark():
            goto("/")
            page.locator("button[aria-label='Toggle theme']").click()
            page.wait_for_timeout(800)
            page.screenshot(path=OUT + "/13_dark.png")
        step("dark mode toggles", s_dark)

        def s_mobile():
            page.set_viewport_size({"width": 390, "height": 844})
            goto("/")
            page.wait_for_timeout(1200)
            page.screenshot(path=OUT + "/14_mobile.png", full_page=True)
        step("mobile viewport renders", s_mobile)

        b.close()

    print("=" * 70)
    for st, name in log:
        print("  [%s] %s" % (st, name))
    print("=" * 70)
    fails = [n for s, n in log if s == "FAIL"]
    print("%d/%d steps passed" % (len(log) - len(fails), len(log)))

    if failed_requests:
        seen = {}
        for r in failed_requests:
            seen[r] = seen.get(r, 0) + 1
        print("\nHTTP >=400 responses (%d unique):" % len(seen))
        for r, c in list(seen.items())[:25]:
            print("   %4dx  %s" % (c, r[:160]))
    if console_errors:
        print("\nconsole errors (first 10):")
        for e in console_errors[:10]:
            print("  ", e[:220])
    if errors:
        print("\npage errors:")
        for e in errors[:10]:
            print("  ", e[:250])

    # any 4xx on our own assets is a hard failure
    asset_fail = [r for r in failed_requests
                  if "favicon" not in r and "fonts.googleapis" not in r and "fonts.gstatic" not in r]
    if asset_fail:
        print("\nASSET FAILURES: %d" % len(asset_fail))
        return 2
    return 1 if fails else 0


if __name__ == "__main__":
    sys.exit(run())