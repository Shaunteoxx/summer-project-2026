import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spentAmount, incomeAmount } from "../lib/entryFields.js";

describe("spentAmount", () => {
  it("is 0 for income, matching incomeAmount's type awareness", () => {
    assert.equal(spentAmount({ type: "income", amount: 100 }), 0);
    assert.equal(spentAmount({ type: "income", amount: 100, paidBack: 0 }), 0);
    assert.equal(incomeAmount({ type: "income", amount: 100 }), 100);
  });

  it("keeps an expense's value, with and without paidBack", () => {
    assert.equal(spentAmount({ type: "expense", amount: 10 }), 10);
    assert.equal(spentAmount({ type: "expense", amount: 10, paidBack: 0 }), 10);
    assert.equal(spentAmount({ type: "expense", amount: 10, paidBack: 4 }), 6);
    assert.equal(spentAmount({ type: "expense", amount: 10, paidBack: 14 }), 0);
  });
});
