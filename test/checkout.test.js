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
const {POST: order} = await import("../src/pages/api/orders.js");
const {POST: itn} = await import("../src/pages/api/payments/itn.js");
const {POST: payment} = await import("../src/pages/api/payments/create.js");
const origin = "https://store.example";
const customer = {name:"A".repeat(100),email:"qa@example.test",phone:"0123456789",address:"Example",suburb:"Test",city:"Test",province:"Gauteng",postalCode:"0000"};
const items = [{slug:"print-collection-01",size:"A4",quantity:1}];
function setup() {
  const db = new DatabaseSync(":memory:");
  for (const file of ["0001_create_orders_table","0002_checkout_retries","0003_payment_handoff"]) db.exec(readFileSync(new URL("../migrations/"+file+".sql",import.meta.url),"utf8"));
  Object.assign(env,{PAYFAST_MODE:"sandbox", PAYFAST_MERCHANT_ID:"fixture", PAYFAST_MERCHANT_KEY:"fixture", PAYFAST_SITE_URL:origin,
    studio_orders:{prepare(sql) {const stmt=db.prepare(sql);return {bind(...args){return {
      first:()=>stmt.get(...args),run:()=>({meta:stmt.run(...args)})};}};},
    batch(statements){db.exec("BEGIN");try {statements.forEach(s=>s.run());db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}}}});
  return db;
}
function request(body,key=randomUUID()) {
  return {request:new Request(origin,{method:"POST",headers:{origin,"Content-Type":"application/json","Idempotency-Key":key},body:JSON.stringify(body)})};
}
test("a lost creation response and changed-payload retry leave exactly one complete order",async()=>{
  const db=setup(), key=randomUUID();
  const first=await order(request({customer,items},key));
  assert.equal(first.status,201);
  const ref=(await first.json()).order.reference;
  const retry=await order(request({customer,items},key));
  assert.equal((await retry.json()).order.reference,ref);
  assert.equal((await order(request({customer:{...customer,name:"Other"},items},key))).status,409);
  assert.equal(db.prepare("select count(*) as n from order_items").get().n,1);
  assert.equal(db.prepare("select count(*) as n from orders").get().n,1);
  assert.equal((await payment(request({reference:ref}))).status,200);
  assert.equal((await payment(request({reference:ref}))).status,409);
  db.prepare("update orders set last_payment_handoff = unixepoch() - 121 where id = ?").run(ref);
  assert.equal((await payment(request({reference:ref}))).status,200);
  for(const invalid of [{name:"a".repeat(101)},{email:"a".repeat(96)+"@b.test"}]) {
    assert.equal((await order(request({customer:{...customer,...invalid},items}))).status,400);
  }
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
