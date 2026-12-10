"""Regression checks in shared Chromium. Requires local Astro on port 4321 and a fresh QA tab."""
import json
import subprocess

base = "http://127.0.0.1:4321"

def browser(*args):
    return subprocess.check_output(["coderabbit-agent-browser", *args], text=True).strip()

def js(code):
    return json.loads(browser("eval", code))

browser("open", base + "/product/print-collection-01/")
assert js('localStorage.getItem("studio-cart") === null && !sessionStorage.getItem("studio-pending-order") && !sessionStorage.getItem("studio-checkout-draft")'), "Use a clean local test profile"
try:
    # Simulate a full storage quota, then restore the normal write path.
    js('window.saveItem = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error("quota") }; true')
    browser("click", "#add-to-cart")
    assert js('document.querySelector("#message").textContent.includes("could not be saved")')
    js('Storage.prototype.setItem = window.saveItem; true')
    browser("click", "#add-to-cart")
    browser("open", base + "/cart/")
    assert js('!document.querySelector("#cart-layout").hidden')
    browser("click", "#checkout-link")
    browser("fill", '[name="name"]', "QA <example> Shopper")
    browser("back")
    browser("forward")
    browser("reload")
    assert js('document.querySelector("[name=name]").value') == "QA <example> Shopper"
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
    # Lose the first order response, then return the saved order on retry.
    # Intercept only this page's API calls; no form is sent to PayFast.
    assert js("""
      for (const [name, value] of Object.entries({email:"qa@example.test",phone:"0123456789",
        address:"Test",suburb:"Test",city:"Test",province:"Gauteng",postalCode:"1234"}))
        document.querySelector('[name="'+name+'"]').value=value;
      window.keys=[];
      window.fetch = async (url, opts) => {
        if (!opts.signal) throw Error("missing timeout");
        if (url === "/api/orders") {
          keys.push(opts.headers["Idempotency-Key"]);
          if (keys.length === 1) throw Error("interrupted");
          return Response.json({success:true,order:{reference:"synthetic",paymentStatus:"pending",total:350,items:[]}});
        }
        return Response.json({error:"sandbox unavailable"}, {status:503});
      };
      true""")
    browser("click", "#submit-order")
    browser("wait", "--text", "interrupted")
    browser("click", "#submit-order")
    browser("wait", "--text", "sandbox unavailable")
    assert js('keys.length===2 && keys[0] && keys[0]===keys[1] && !sessionStorage.getItem("studio-checkout-draft") && document.querySelector("#customer-fields").hidden && localStorage.getItem("studio-cart")===null')
    # An unavailable saved order must never open a fresh submission.
    js('sessionStorage.setItem("studio-pending-order", crypto.randomUUID()); true')
    # Keep the local page available while forcing its lookup to fail.
    browser("network", "route", "**/api/orders/*", "--abort")
    browser("reload")
    browser("wait", "--text", "Reload to check your saved order")
    assert js('document.querySelector("#submit-order").disabled')
finally:
    browser("network", "unroute", "**/api/orders/*")
    browser("eval", 'localStorage.removeItem("studio-cart"); for(const k of ["studio-pending-order","studio-checkout-draft","studio-checkout-attempt"]) sessionStorage.removeItem(k)')
    browser("set", "media", "light")
    browser("set", "viewport", "1280", "800")
    browser("open", base + "/shop/")
print("Shopping browser checks passed")
