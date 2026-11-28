import { test } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { cashInvoicesQuery } from "../src/lib/vat-cash-query.ts";

test("касовата отчетност изключва анулирани и бъдещи фактури и събира плащанията по период", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create table invoices (id int, date date, annulled_at timestamptz, partial_credit boolean);
      create table payments (invoice_id int, date date, amount int, money_account text);
      insert into invoices values (1,'2026-10-01',null,false), (2,'2026-11-01',now(),false), (3,'2026-12-01',null,false);
      insert into payments values (1,'2026-10-20',100,'503'), (1,'2026-11-10',200,'503'), (1,'2026-11-11',50,'724'),
        (2,'2026-11-10',100,'503'), (3,'2026-11-10',100,'503');`);
    const sql = cashInvoicesQuery("select i.id, i.partial_credit from invoices i", "true");
    const { rows } = await db.query(sql, ["2026-11-01", "2026-11-30"]);
    assert.deepEqual(rows, [{ id: 1, partial_credit: false, before: 100, upto: 300 }]);
  } finally { await db.close(); }
});
