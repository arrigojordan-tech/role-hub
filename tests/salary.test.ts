import { test } from "node:test";
import assert from "node:assert/strict";
import { formatSalary, normalize, parseSalary } from "../src/lib/sources/salary";

const p = (t: string, trusted = false) => parseSalary(t, { trusted });

test("compensation fields", () => {
  assert.deepEqual(p("€80K – €100K • Offers Equity", true), { min: 80000, max: 100000, currency: "EUR", period: "year" });
  assert.deepEqual(p("$120,000 - $150,000", true), { min: 120000, max: 150000, currency: "USD", period: "year" });
  assert.deepEqual(p("OTE $25k - $35k", true), { min: 25000, max: 35000, currency: "USD", period: "year" });
  assert.deepEqual(p("£60,000 per year", true), { min: 60000, max: 60000, currency: "GBP", period: "year" });
  assert.deepEqual(p("80-100k EUR", true), { min: 80000, max: 100000, currency: "EUR", period: "year" });
  assert.deepEqual(p("USD 50 - 70 per hour", true), { min: 50, max: 70, currency: "USD", period: "hour" });
  assert.deepEqual(p("CA$110,000 – CA$140,000", true), { min: 110000, max: 140000, currency: "CAD", period: "year" });
  assert.deepEqual(p("€5.000 - €6.500 gross per month", true), { min: 5000, max: 6500, currency: "EUR", period: "month" });
});

test("free text needs pay words nearby", () => {
  assert.equal(p("Scaled the app to $8B in trading volume and $1.6M in fees."), null);
  assert.equal(p("We raised $50M from top investors in 2024."), null);
  assert.deepEqual(p("The base salary range for this role is $150,000—$180,000 USD plus equity."), { min: 150000, max: 180000, currency: "USD", period: "year" });
  assert.deepEqual(p("Compensation: 90k–110k EUR annually, depending on experience."), { min: 90000, max: 110000, currency: "EUR", period: "year" });
  assert.equal(p("Salary: competitive"), null);
});

test("normalize converts to yearly EUR and rejects nonsense", () => {
  assert.deepEqual(normalize({ min: 100000, max: 120000, currency: "USD", period: "year" }), { min: 100000, max: 120000, currency: "USD", period: "year", min_eur: 86000, max_eur: 103200 });
  assert.equal(normalize({ min: 50, max: 50, currency: "EUR", period: "hour" })?.min_eur, 104000);
  assert.equal(normalize({ min: 5000, max: 6000, currency: "EUR", period: "month" })?.max_eur, 72000);
  assert.equal(normalize({ min: 8_000_000_000, max: 8_000_000_000, currency: "USD", period: "year" }), null);
  assert.equal(normalize({ min: 0, max: 0, currency: "USD", period: "year" }), null);
  assert.equal(normalize({ min: 100, max: 100, currency: "XYZ", period: "year" }), null);
});

test("formatSalary", () => {
  assert.equal(formatSalary({ min_eur: 80000, max_eur: 100000, currency: "EUR" }), "€80k–100k/yr");
  assert.equal(formatSalary({ min_eur: 86000, max_eur: 103200, currency: "USD" }), "≈€86k–103k/yr");
  assert.equal(formatSalary({ min_eur: null, max_eur: null }), null);
});

test("a period word nearby doesn't make a yearly amount monthly", () => {
  assert.equal(p("Salary: £78,840 - £87,600. In your first month you will meet the team.")?.period, "year");
  assert.equal(normalize({ min: 67000, max: 67000, currency: "EUR", period: "month" })?.period, "year");
  assert.equal(p("Pay: $45 per hour", true)?.period, "hour");
});
