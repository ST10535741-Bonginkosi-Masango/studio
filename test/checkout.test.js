import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";

// Exercise the route handlers with real SQLite constraints and transactional batches.
registerHooks({resolve(specifier, context, next) {
  if (specifier === "cloudflare:workers") return {url:"data:text/javascript,export const env = {}",shortCircuit:true};
  return next(specifier, context);
}});
const {env} = await import("cloudflare:workers");
const {GET: lookup} = await import("../src/pages/api/orders/[reference].js");
const {POST: createOrder, PATCH: correct} = await import("../src/pages/api/orders.js");
const {POST: itn} = await import("../src/pages/api/payments/itn.js");
const {POST: payment} = await import("../src/pages/api/payments/create.js");
const origin = "https://store.example";
const customer = {name:"A".repeat(100),email:"qa@example.test",phone:"0123456789",address:"Example",suburb:"Test",city:"Test",province:"Gauteng",postalCode:"0000"};
const items = [{slug:"print-collection-01",size:"A4",quantity:1}];
function setup() {
  const db = new DatabaseSync(":memory:");
  for (const file of ["0001_create_orders_table","0002_checkout_retries","0003_payment_handoff","0004_delivery_revision","0005_rejected_checkout_keys"]) db.exec(readFileSync(new URL("../migrations/"+file+".sql",import.meta.url),"utf8"));
  Object.assign(env,{PAYFAST_MODE:"sandbox", PAYFAST_MERCHANT_ID:"fixture", PAYFAST_MERCHANT_KEY:"fixture", PAYFAST_SITE_URL:origin,
    studio_orders:{prepare(sql) {const stmt=db.prepare(sql);return {bind(...args){return {
      first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})};}};},
    batch(statements){db.exec("BEGIN");try {statements.forEach(s=>s.run());db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}}}});
  return db;
}
const cookies=new Map();

test("obsolete keyless checkout pages are rejected before saving an unpayable order", async () => {
  const db = setup();
  const response = await createOrder({
    request: new Request(origin, {
      method: "POST",
      headers: {origin, "Content-Type": "application/json"},
      body: JSON.stringify({customer,items}),
    }),
  });

  assert.equal(response.status,409);
  assert.equal(db.prepare("SELECT count(*) AS n FROM orders").get().n,0);
});
async function order(context) {
  const response=await createOrder(context);
  if(response.ok) {
    const {order}=await response.clone().json();
    cookies.set(order.reference,response.headers.get("set-cookie").split(";")[0]);
  }
  return response;
}
function request(body,key=randomUUID(),extra={},method="POST") {
  return {request:new Request(origin,{method,headers:{origin,"Content-Type":"application/json","Idempotency-Key":key,cookie:cookies.get(body.reference)||"",...extra},body:JSON.stringify(body)})};
}
test("a lost creation response and changed-payload retry leave exactly one complete order",async()=>{
  const db=setup(), key=randomUUID();
  const first=await order(request({customer,items},key));
  assert.equal(first.status,201);
  const {reference: ref, acceptedDigest} = (await first.json()).order;
  const retry=await order(request({customer,items},key));
  assert.equal((await retry.json()).order.reference,ref);
  const corrected = {...customer,address:"Corrected address"};
  const conflict=await order(request({customer:corrected,items},key));
  assert.equal(conflict.status,409);
  const version=(await conflict.json()).revision;
  const amend=(details)=>correct(request({customer:details,items},key,{"If-Match":JSON.stringify(String(version))},"PATCH"));
  const updates=await Promise.all([amend(corrected),amend(corrected)]);
  assert.deepEqual(updates.map(r=>r.status),[200,200]);
  assert.equal((await order(request({customer,items},key))).status,409);
  assert.equal((await amend(customer)).status,409);
  assert.equal(db.prepare("select delivery_address from orders where id=?").get(ref).delivery_address,corrected.address);
  assert.equal((await order(request({customer:corrected,items:[{...items[0],quantity:2}]},key))).status,409);
  assert.equal(db.prepare("select count(*) as n from order_items").get().n,1);
  assert.equal(db.prepare("select count(*) as n from orders").get().n,1);
  assert.equal((await payment(request({reference:ref,acceptedDigest}))).status,409);
  const accepted = (await updates[0].json()).order.acceptedDigest;
  assert.equal((await payment(request({reference:ref,acceptedDigest:accepted}))).status,200);
  assert.equal((await payment(request({reference:ref,acceptedDigest:accepted}))).status,409);
  db.prepare("update orders set last_payment_handoff = unixepoch() - 121 where id = ?").run(ref);
  // An older signed PayFast form may still be usable after any retry delay.
  // Never issue a second handoff for the same pending order.
  assert.equal((await payment(request({reference:ref,acceptedDigest:accepted}))).status,409);
  assert.equal((await order(request({customer,items},key))).status,409);
  assert.equal(db.prepare("select delivery_address from orders where id=?").get(ref).delivery_address,corrected.address);
  for(const invalid of [{name:"a".repeat(101)},{email:"a".repeat(96)+"@b.test"}]) {
    assert.equal((await order(request({customer:{...customer,...invalid},items}))).status,400);
  }
});
test("live mode returns PayFast production checkout destination", async () => {
  setup();
  const created = await order(request({customer,items}));
  const {reference,acceptedDigest} = (await created.json()).order;
  env.PAYFAST_MODE = "live";
  try {
    const response = await payment(request({reference,acceptedDigest}));
    assert.equal(response.status,200);
    assert.equal((await response.json()).action,"https://www.payfast.co.za/eng/process");
  } finally {
    env.PAYFAST_MODE = "sandbox";
  }
});
test("order status and payment require proof of the same guest checkout",async()=>{
  setup();
  const buy=async()=> (await (await order(request({customer,items}))).json()).order.reference;
  const ref=await buy(), other=await buy();
  for(const cookie of ["",cookies.get(other)]) {
    const context=request({reference:ref},undefined,{cookie});
    assert.equal((await lookup({...context,params:{reference:ref}})).status,404);
    assert.equal((await payment(context)).status,404);
  }
  const context=request({reference:ref});
  const view=await lookup({...context,params:{reference:ref}});
  assert.equal(view.status,200);
  assert.ok(!(await view.text()).includes(customer.email));
  assert.equal((await payment(context)).status,409);
  const reviewURL = new URL(origin + "/api/orders/" + ref + "?review=delivery");
  const review = await lookup({request:new Request(reviewURL,{headers:{cookie:cookies.get(ref)}}),params:{reference:ref}});
  const {deliveryReview} = await review.json();
  assert.ok(deliveryReview.details.some(([label,value]) => label === "Address" && value === customer.address));
  assert.equal((await payment(request({reference:ref,acceptedDigest:deliveryReview.digest}))).status,200);
});
test("an interrupted payment handoff remains claimed and the unpaid order is recoverable", async () => {
  const db = setup();
  const created = await order(request({customer,items}));
  const {reference,acceptedDigest} = (await created.json()).order;

  const issued = await payment(request({reference,acceptedDigest}));
  assert.equal(issued.status,200);

  // Simulate a customer closing the PayFast tab and returning much later.
  db.prepare("UPDATE orders SET last_payment_handoff = unixepoch() - 86400 WHERE id = ?").run(reference);
  const recovered = await lookup({...request({reference}),params:{reference}});
  assert.equal(recovered.status,200);
  const saved = await recovered.json();
  assert.equal(saved.paymentStatus,"pending");
  assert.equal(saved.paymentHandoffIssued,true);
  assert.equal(saved.reference,reference);
  assert.equal(saved.items.length,1);

  // An abandoned or interrupted form is not safe to issue again.
  assert.equal((await payment(request({reference,acceptedDigest}))).status,409);
  assert.equal(db.prepare("SELECT payment_status FROM orders WHERE id=?").get(reference).payment_status,"pending");
});

test("cart-cleared unpaid orders can be found again using the saved order reference", async () => {
  setup();
  const created = await order(request({customer,items}));
  const {reference} = (await created.json()).order;

  // The order endpoint uses the HttpOnly checkout cookie, not the reference alone.
  const recovered = await lookup({...request({reference}),params:{reference}});
  assert.equal(recovered.status,200);
  const saved = await recovered.json();
  assert.equal(saved.paymentStatus,"pending");
  assert.equal(saved.items[0].slug,items[0].slug);
  assert.equal(saved.items[0].quantity,1);
});

test("browser recovery UI persists only the order reference and blocks a second handoff", () => {
  const checkout = readFileSync(new URL("../src/pages/checkout.astro",import.meta.url),"utf8");
  const cart = readFileSync(new URL("../src/pages/cart.astro",import.meta.url),"utf8");
  const confirmation = readFileSync(new URL("../src/pages/order-confirmation.astro",import.meta.url),"utf8");
  assert.match(checkout,/studio-pending-order-reference/);
  assert.match(checkout,/Do not try to pay again/);
  assert.match(cart,/pending-order-status/);
  assert.match(confirmation,/order\.paymentHandoffIssued/);
  assert.match(confirmation,/Do not retry or create another payment/);
});

test("recovery returns the saved snapshot even when a print is removed or repriced",async()=>{
  const db=setup();
  for (const slug of ["print-collection-01", "retired-print"]) {
    const reference=randomUUID(), key=randomUUID();
    const saved=[{slug,name:"Old print",size:"A4",quantity:1,unitPrice:225,lineTotal:225}];
    const requestDigest=createHash("sha256").update(JSON.stringify({customer:{...customer,notes:""},items:saved})).digest("hex");
    db.prepare(`insert into orders (id, checkout_key, request_digest, customer_name, customer_email,
      customer_phone, delivery_address, delivery_suburb, delivery_city, delivery_province,
      delivery_postal_code, total_amount) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(reference,key,requestDigest,...Object.values(customer),225);
    db.prepare("insert into order_items (order_id,product_slug,product_name,print_size,quantity,unit_price,line_total) values (?,?,?,?,?,?,?)")
      .run(reference,slug,"Old print","A4",1,225,225);
    const result=await order(request({customer,items:[{slug,size:"A4",quantity:1}]},key));
    assert.equal(result.status,200);
    const data=(await result.json()).order;
    assert.equal(data.reference,reference);
    assert.equal(data.total,225);
    assert.deepEqual(data.items,saved);
  }
});

test("payment creation will not claim a handoff using a stale customer snapshot",async()=>{
  const db=setup();
  const reference=(await (await order(request({customer,items}))).json()).order.reference;
  const original=env.studio_orders.prepare;
  env.studio_orders.prepare=sql=>{
    const statement=original(sql);
    if (sql.includes("SET last_payment_handoff")) {
      // A correction won the race after payment creation read the order.
      db.prepare("update orders set request_digest = ? where id = ?").run("new-digest",reference);
    }
    return statement;
  };
  assert.equal((await payment(request({reference,acceptedDigest:db.prepare("SELECT request_digest FROM orders WHERE id=?").get(reference).request_digest}))).status,409);
  assert.equal(db.prepare("select last_payment_handoff from orders where id=?").get(reference).last_payment_handoff,null);
  env.studio_orders.prepare=original;
  assert.equal((await payment(request({reference,acceptedDigest:db.prepare("SELECT request_digest FROM orders WHERE id=?").get(reference).request_digest}))).status,200);
});

test("only a verified matching notification settles an order; references cannot be reused",async t=>{
  const db=setup();
  const create=async()=> (await (await order(request({customer,items}))).json()).order.reference;
  const ref=await create(), other=await create();
  let validation="VALID";
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    assert.equal(url,"https://sandbox.payfast.co.za/eng/query/validate");
    assert.ok(opts.signal);
    return new Response(validation);
  });
  async function notify(changes={},ip="197.97.145.145",badSig=false) {
    const params=new URLSearchParams({m_payment_id:ref,pf_payment_id:"test-id",merchant_id:"fixture",amount_gross:"350.00",payment_status:"COMPLETE",...changes});
    // PayFast protocol fixture: its wire signature is MD5, not a password hash.
    params.set("signature",badSig?"0".repeat(32):createHash("md5").update(params.toString()).digest("hex"));
    return (await itn({request:new Request(origin,{method:"POST",headers:{"CF-Connecting-IP":ip},body:params})})).status;
  }
  assert.equal(await notify({},undefined,true),400);
  assert.equal(await notify({},"127.0.0.1"),403);
  assert.equal(await notify({merchant_id:"other"}),400);
  validation="INVALID";
  assert.equal(await notify(),400);
  validation="VALID";
  assert.equal(await notify({amount_gross:"349.99"}),400);
  assert.equal(await notify({payment_status:"PENDING"}),200);
  const status=id=>db.prepare("select payment_status from orders where id=?").get(id).payment_status;
  assert.equal(status(ref),"pending");
  assert.equal(await notify(),200);
  assert.equal(await notify(),200);
  assert.equal(await notify({m_payment_id:other}),409);
  assert.equal(status(other),"pending");
  assert.equal(status(ref),"paid");
  assert.equal((await payment(request({reference:ref}))).status,409);
});


test("live ITNs are validated against PayFast production before settlement", async t => {
  const db = setup();
  const created = await order(request({customer,items}));
  const {reference} = (await created.json()).order;
  t.mock.method(globalThis,"fetch",async url => {
    assert.equal(url,"https://www.payfast.co.za/eng/query/validate");
    return new Response("VALID");
  });
  env.PAYFAST_MODE = "live";
  try {
    const params = new URLSearchParams({m_payment_id:reference,pf_payment_id:"live-fixture-id",merchant_id:"fixture",amount_gross:"350.00",payment_status:"COMPLETE"});
    params.set("signature",createHash("md5").update(params.toString()).digest("hex"));
    const response = await itn({request:new Request(origin,{method:"POST",headers:{"CF-Connecting-IP":"197.97.145.145"},body:params})});
    assert.equal(response.status,200);
    assert.equal(db.prepare("SELECT payment_status FROM orders WHERE id=?").get(reference).payment_status,"paid");
  } finally {
    env.PAYFAST_MODE = "sandbox";
  }
});

test("a definitive rejection retires the key and fences delayed valid submissions", async () => {
  const db = setup();
  const key = randomUUID();
  const rejected = await order(request({customer,items:[{...items[0],quantity:0}]},key));
  assert.equal(rejected.status,400);
  assert.equal((await rejected.json()).attempt,"unsaved");
  const delayed = await order(request({customer,items},key));
  assert.equal(delayed.status,400);
  assert.equal((await delayed.json()).attempt,"unsaved");
  assert.equal(db.prepare("SELECT count(*) AS n FROM orders").get().n,0);
  assert.equal((await order(request({customer,items}))).status,201);
});

test("validation and basket conflicts do not retire a key that already saved an order", async () => {
  setup();
  const key = randomUUID();
  const saved = await order(request({customer,items},key));
  const invalid = await order(request({customer:{...customer,phone:"123"},items},key));
  assert.equal(invalid.status,400);
  assert.equal((await invalid.json()).attempt,undefined);
  assert.equal((await order(request({customer,items:[]},key))).status,409);
  const retry = await order(request({customer,items},key));
  assert.equal(retry.status,200);
  assert.equal((await saved.json()).order.reference,(await retry.json()).order.reference);
});
