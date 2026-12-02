import test from "node:test";
import assert from "node:assert/strict";
import { invoiceAddress, invoiceEmailMessage } from "./address";

test("the invoice address is the invoice inbox on the sending domain", () => {
  assert.equal(invoiceAddress("HG Capital <jobs@mail.hgcapitalpartners.com>"), "invoices@mail.hgcapitalpartners.com");
  assert.equal(invoiceAddress("jobs@Mail.Example.com"), "invoices@mail.example.com");
});

test("with no sending domain it's the production one", () => {
  assert.equal(invoiceAddress(null), "invoices@mail.hgcapitalpartners.com");
  assert.equal(invoiceAddress(""), "invoices@mail.hgcapitalpartners.com");
  assert.equal(invoiceAddress("not an address"), "invoices@mail.hgcapitalpartners.com");
});

test("the message for contractors names the address and signs with the partner's first name", () => {
  const m = invoiceEmailMessage("invoices@mail.hgcapitalpartners.com", "Pieter");
  assert.match(m, /^Hi, please email your invoices for HG Capital to invoices@mail\.hgcapitalpartners\.com\. /);
  assert.match(m, /one invoice per email\. Thanks, Pieter$/);
  assert.doesNotMatch(m, /—/);
  assert.match(invoiceEmailMessage("invoices@mail.hg.test", "  "), /per email\. Thanks$/);
});
