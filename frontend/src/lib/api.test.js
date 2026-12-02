import test from "node:test";
import assert from "node:assert/strict";
import { formatIDR, orderTotal, validateEmail, validateWhatsApp, visitorsText } from "./api.js";

test("validateEmail and validateWhatsApp", () => {
  assert.equal(validateEmail("nama@email.com"), true);
  assert.equal(validateEmail("salah-format"), false);
  assert.equal(validateWhatsApp("081234567890"), true);
  assert.equal(validateWhatsApp("6281234567890"), true);
  assert.equal(validateWhatsApp("12345"), false);
});

test("visitorsText and orderTotal", () => {
  assert.equal(visitorsText({ adults: 2, children: 1 }), "2 dewasa, 1 anak");
  assert.equal(visitorsText({ adults: 0, children: 0 }), "0 pengunjung");

  const tickets = [
    { id: "tiket-masuk", price: 25000 },
    { id: "anjungan", price: 15000 },
  ];
  const total = orderTotal(
    {
      items: [
        { id: "tiket-masuk", qty: 2 },
        { id: "anjungan", qty: 2 },
      ],
      serviceFee: 5000,
    },
    tickets,
  );
  assert.equal(total, 85000);
  assert.match(formatIDR(85000), /85\.000/);
});
