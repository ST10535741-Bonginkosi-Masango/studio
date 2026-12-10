"""Regression checks in shared Chromium. Requires local Astro on port 4321 and a fresh QA tab."""
import json
import subprocess
from shutil import which

base = "http://127.0.0.1:4321"

browser_executable = which("coderabbit-agent-browser")
if not browser_executable:
    raise RuntimeError("coderabbit-agent-browser is required")

def browser(*args: str) -> str:
    # Fixed CLI and test-authored arguments; no shell or user-supplied commands.
    return subprocess.check_output([browser_executable, *args], text=True).strip()  # noqa: S603

def js(code):
    return json.loads(browser("eval", code))

browser("open", base + "/product/print-collection-01/")
assert js('localStorage.getItem("studio-cart") === null && localStorage.getItem("studio-cart-v2") === null && !sessionStorage.getItem("studio-pending-order") && !sessionStorage.getItem("studio-checkout-draft")'), "Use a clean local test profile"
try:
    # Simulate a full storage quota, then restore the normal write path.
    js('window.saveItem = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error("quota") }; true')
    browser("click", "#add-to-cart")
    assert js('document.querySelector("#message").textContent.includes("could not be saved")')
    js('Storage.prototype.setItem = window.saveItem; true')
    assert js("""(async () => {
        await navigator.locks.request("studio-cart", () => {
            document.querySelector("#add-to-cart").click();
            document.querySelector("#size").value = "A3";
        });
        await navigator.locks.request("studio-cart", () => {});
        return studioCart.read().items[0].size === "A4" && studioCart.read().items[0].price === 350;
    })()""")
    browser("open", base + "/cart/")
    assert js('!document.querySelector("#cart-layout").hidden')
    browser("click", "#checkout-link")
    browser("wait", "--fn", 'document.querySelector("#submit-order")?.textContent === "Continue to payment"')
    browser("fill", '[name="name"]', "QA <example> Shopper")
    browser("wait", "--fn", 'JSON.parse(sessionStorage.getItem("studio-checkout-draft"))?.name === "QA <example> Shopper"')
    browser("back")
    browser("forward")
    browser("reload")
    browser("wait", "--fn", 'document.querySelector("[name=name]")?.value === "QA <example> Shopper"')
    assert js('document.querySelector("example") === null')
    browser("set", "media", "dark")
    for width, height in [(320, 640), (640, 320)]:
        browser("set", "viewport", str(width), str(height))
        assert js("""document.documentElement.style.fontSize="200%";
          getComputedStyle(document.body).backgroundColor === "rgb(32, 31, 28)"
          && parseInt(getComputedStyle(document.querySelector("label")).fontSize) >= 26
          && document.documentElement.scrollWidth <= innerWidth""")
    browser("set", "viewport", "1280", "800")
    js('document.documentElement.style.fontSize=""; true')
    # A prior interrupted attempt froze a different basket. A server-confirmed
    # rejection must release it and keep the delivery draft.
    js("""sessionStorage.setItem("studio-checkout-attempt", JSON.stringify({
        key:"interrupted-key", items:[{slug:"print-collection-01",size:"A4",quantity:2}]
    })); true""")
    browser("reload")
    browser("wait", "--text", "Recover saved order")
    # Lose the next order response, then return the saved order on retry.
    # Intercept only this page's API calls; no form is sent to PayFast.
    assert js("""
      for (const [name, value] of Object.entries({email:"qa@example.test",phone:"0123456789",
        address:"Test",suburb:"Test",city:"Test",province:"Gauteng",postalCode:"1234"}))
        document.querySelector('[name="'+name+'"]').value=value;
      window.keys=[]; window.paymentCalls=0; window.rejectFirst=true; window.unconfirmedRejection=true;
      window.fetch = async (url, opts) => {
        if (!opts.signal) throw Error("missing timeout");
        if (url === "/api/orders") {
          if (window.rejectFirst) {
            window.rejectFirst=false;
            if (opts.headers["Idempotency-Key"] !== "interrupted-key" ||
                JSON.parse(opts.body).items[0].quantity !== 2) throw Error("Frozen basket lost");
            return Response.json({error:"Invalid phone number",attempt:"unsaved"}, {status:400});
          }
          if (keys.length === 1 && unconfirmedRejection) {
            unconfirmedRejection=false;
            if (opts.headers["Idempotency-Key"] !== keys[0]) throw Error("Lost attempt key");
            return Response.json({error:"Unconfirmed rejection"}, {status:400});
          }
          if (JSON.parse(opts.body).items[0].quantity !== 1) throw Error("Corrected basket ignored");
          keys.push(opts.headers["Idempotency-Key"]);
          if (keys.length === 1) throw Error("interrupted");
          if (keys.length === 2) return Response.json({error:"Saved order conflict",revision:0}, {status:409});
          if (opts.method !== "PATCH" || opts.headers["If-Match"] !== '"0"') throw Error("Missing version");
          if (JSON.parse(opts.body).customer.address !== "Corrected address") throw Error("Address lost");
          return Response.json({success:true,order:{reference:"synthetic",acceptedDigest:"snapshot",paymentStatus:"pending",total:350,
            items:[{slug:"print-collection-01",name:"Golden Hour",size:"A4",quantity:1,lineTotal:350}]}}, {status:200});
        }
        if (JSON.parse(opts.body).acceptedDigest !== "snapshot") throw Error("Missing accepted snapshot");
        paymentCalls++;
        return Response.json({error:"sandbox unavailable"}, {status:503});
      };
      true""")
    js('document.querySelector("#checkout-form").requestSubmit(); true')
    browser("wait", "--text", "Invalid phone number")
    assert js('sessionStorage.getItem("studio-checkout-attempt") === null && JSON.parse(sessionStorage.getItem("studio-checkout-draft")).name === "QA <example> Shopper"')
    js('document.querySelector("#checkout-form").requestSubmit(); true')
    browser("wait", "--text", "interrupted")
    js('document.querySelector("#checkout-form").requestSubmit(); true')
    browser("wait", "--text", "Unconfirmed rejection")
    assert js('JSON.parse(sessionStorage.getItem("studio-checkout-attempt")).key === keys[0]')
    browser("fill", "[name=address]", "Corrected address")
    js('document.querySelector("#checkout-form").requestSubmit(); true')
    assert js('document.querySelector("#checkout-error").textContent') == "Saved order conflict"
    assert js('JSON.parse(sessionStorage.getItem("studio-checkout-draft")).address === "Corrected address" && paymentCalls === 0')
    js("""(async () => { await studioCart.update(state => { state.items = [
        {slug:"print-collection-01",size:"A4",quantity:3},
        {slug:"print-collection-02",size:"A3",quantity:1}
    ]; }); return true; })()""")
    js('document.querySelector("#checkout-form").requestSubmit(); true')
    browser("wait", "--text", "Your saved order is ready")
    assert js("""keys.length === 3 && keys[0] && keys.every(key => key === keys[0])
        && paymentCalls === 0 && !sessionStorage.getItem("studio-checkout-draft")
        && document.querySelector("#customer-fields").hidden
        && window.studioCart.read().items.map(item => item.quantity).join() === "2,1" """)
    js('document.querySelector("#checkout-form").requestSubmit(); true')
    browser("wait", "--text", "sandbox unavailable")
    # New browsing context shares the cart but has a separate JS runtime.
    assert js("""(async () => {
        const frame=document.createElement("iframe");
        frame.src="/shop/";
        await new Promise(resolve => { frame.onload=resolve; document.body.append(frame); });
        const peer=frame.contentWindow.studioCart;
        const bought=[{slug:"print-collection-01",size:"A4",quantity:1}];
        await peer.reconcile("synthetic",bought);
        await Promise.all([peer.reconcile("second",bought), studioCart.reconcile("second",bought)]);
        frame.remove();
        return studioCart.read().items.map(i=>i.quantity).join() === "1,1";
    })()""")
    # An old product tab overwrites only the old key after reconciliation.
    js('localStorage.setItem("studio-cart", JSON.stringify([{slug:"print-collection-03",size:"A4",quantity:1}])); true')
    browser("open", base + "/cart/")
    assert js('studioCart.read().items.length === 3 && studioCart.read().reconciled.includes("second")')
    js('(async () => { await studioCart.update(() => {}); localStorage.setItem("studio-cart", "{broken"); return true; })()')
    browser("reload")
    browser("click", "#repair-cart")
    browser("wait", "--text", "Your saved cart was repaired.")
    assert js('!studioCart.read().invalid && studioCart.read().items.length === 3 && studioCart.read().reconciled.includes("second")')
    browser("open", base + "/checkout/")
    # An unavailable saved order must never open a fresh submission.
    js('sessionStorage.setItem("studio-pending-order", crypto.randomUUID()); true')
    # Keep the local page available while forcing its lookup to fail.
    browser("network", "route", "**/api/orders/*", "--abort")
    browser("reload")
    browser("wait", "--text", "Reload to check your saved order")
    assert js('document.querySelector("#submit-order").disabled')
    browser("open", base + "/gallery/")
    assert js("""(() => {
        const luminance = value => {
            const rgb = value.match(/\\d+/g).map(n => n / 255).map(n => n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4);
            return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
        };
        return [[".gallery-intro h1 em", "body"], [".double-intro h2 em", ".double-section"]].every(([fg,bg]) =>
            (luminance(getComputedStyle(document.querySelector(fg)).color) + 0.05) /
            (luminance(getComputedStyle(document.querySelector(bg)).backgroundColor) + 0.05) >= 3);
    })()""")
    for collection, expected in [("photography", 30), ("double-exposure", 31), ("all", 61)]:
        browser("click", f'[data-filter="{collection}"]')
        assert js('document.querySelectorAll("[data-collection]:not([hidden]) img").length') == expected
        assert js(f'document.querySelector("[data-filter={collection}]").getAttribute("aria-pressed")') == "true"
    assert js("""(async () => {
        const photos = [...document.querySelectorAll("[data-collection] img")];
        return new Set(photos.map(i => i.src)).size === 61 &&
            (await Promise.all(photos.map(async i => {
                const image = new Image(); image.src = i.src; await image.decode(); return !!i.alt;
            }))).every(Boolean);
    })()""")
    browser("open", base + "/shop/")
    assert js("""(async () => {
        const sections = [...document.querySelectorAll(".shop-collection")];
        if (sections.map(s => s.querySelector("h2").textContent).join() !== "Photography,Double Exposure"
            || sections.map(s => s.querySelectorAll(".product").length).join() !== "3,1") return false;
        for (const card of document.querySelectorAll(".product")) {
            const response = await fetch(card.href);
            if (!response.ok) return false;
            const page = new DOMParser().parseFromString(await response.text(), "text/html");
            const art = page.querySelector(".artwork-image img");
            if (art.getAttribute("src") !== card.querySelector("img").getAttribute("src")
                || art.alt !== card.querySelector("img").alt
                || page.querySelector("h1").textContent.trim() !== card.querySelector("h3").textContent.trim()
                || card.querySelector(".price").textContent.trim() !== "From " + page.querySelector("#price").textContent.trim()) return false;
        }
        return true;
    })()""")
    # Fresh receipt with a recovered order and no acceptance in tab storage.
    browser("network", "unroute", "**/api/orders/*")
    receipt_pattern = "**/api/orders/synthetic*"
    def mock_receipt(digest, address):
        browser("network", "unroute", receipt_pattern)
        browser("network", "route", receipt_pattern, "--body", json.dumps({
            "reference": "synthetic", "paymentStatus": "pending", "total": 350,
            "deliveryReview": {"digest": digest, "details": [["Address", address]]},
        }))
    js('sessionStorage.removeItem("studio-accepted:synthetic"); true')
    mock_receipt("first-version", "First address")
    browser("open", base + "/order-confirmation/?reference=synthetic")
    browser("wait", "--text", "First address")
    js('document.querySelector("astro-dev-toolbar")?.remove(); true')
    assert js("""(() => {
        window.paymentAttempts = [];
        const realFetch = window.fetch;
        window.fetch = (url, opts) => {
            if (url !== "/api/payments/create") return realFetch(url, opts);
            const {acceptedDigest} = JSON.parse(opts.body);
            paymentAttempts.push(acceptedDigest);
            if (acceptedDigest !== "second-version")
                return Response.json({code:"delivery_review_required"}, {status:409});
            return Response.json({error:"Confirmed mock handoff"}, {status:503});
        };
        const retry = document.querySelector("#retry-payment");
        retry.click();
        return retry.hidden && paymentAttempts.length === 0;
    })()""")
    browser("click", "#confirm-delivery")
    mock_receipt("second-version", "Corrected in another tab")
    browser("click", "#retry-payment")
    browser("wait", "--text", "Corrected in another tab")
    assert js('document.querySelector("#retry-payment").hidden && paymentAttempts.join() === "first-version"')
    browser("click", "#confirm-delivery")
    browser("click", "#retry-payment")
    browser("wait", "--text", "Confirmed mock handoff")
    assert js('paymentAttempts.join() === "first-version,second-version"')
finally:
    browser("network", "unroute", "**/api/orders/synthetic*")
    browser("network", "unroute", "**/api/orders/*")
    browser("eval", 'localStorage.removeItem("studio-cart"); localStorage.removeItem("studio-cart-v2"); for(const k of ["studio-pending-order","studio-checkout-draft","studio-checkout-attempt","studio-accepted:synthetic"]) sessionStorage.removeItem(k)')
    browser("set", "media", "light")
    browser("set", "viewport", "1280", "800")
    browser("open", base + "/shop/")
print("Shopping browser checks passed")
