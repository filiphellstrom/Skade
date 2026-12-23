/**
 * Databasen mot riktig SQLite (node:sqlite), med samma migrationer som i
 * appen. Allt innehåll är påhittat.
 */
import { test } from "node:test";
import assert from "node:assert/strict";

/* eslint-disable @typescript-eslint/no-require-imports */
const Module = require("node:module");
const { DatabaseSync } = require("node:sqlite");

// Modulerna som bara finns i telefonen ersätts i testet.
let lopnummer = 0;
const ersatt: Record<string, unknown> = {
  "expo-crypto": { randomUUID: () => `id-${++lopnummer}` },
  "expo-location": {},
  "react-native": { Platform: { OS: "ios" } },
  // Väderhämtningens databasanrop används inte här.
  "@/db/queries/jaktmark": {},
  "@/db/queries/vader": {},
};
const laddaOriginal = Module._load;
Module._load = function (namn: string, ...resten: unknown[]) {
  return namn in ersatt ? ersatt[namn] : laddaOriginal.call(this, namn, ...resten);
};

const { runMigrations } = require("../migrate");
const { laggTillSkrivko, transaktion } = require("../ko");
const drev = require("../queries/drev");
const statistik = require("../queries/statistik");

/** Samma anrop som appen använder ur expo-sqlite. */
function oppna(felVid?: RegExp) {
  const sqlite = new DatabaseSync(":memory:");
  const paus = () => new Promise((r) => setImmediate(r));
  const db = {
    async execAsync(sql: string) {
      await paus();
      if (felVid?.test(sql)) throw new Error("avbruten");
      sqlite.exec(sql);
    },
    async runAsync(sql: string, p: unknown[] = []) {
      await paus();
      return sqlite.prepare(sql).run(...p);
    },
    async getAllAsync(sql: string, p: unknown[] = []) {
      await paus();
      return sqlite.prepare(sql).all(...p).map((r: object) => ({ ...r }));
    },
    async getFirstAsync(sql: string, p: unknown[] = []) {
      await paus();
      const r = sqlite.prepare(sql).get(...p);
      return r ? { ...r } : null;
    },
  };
  laggTillSkrivko(db);
  return { db, sqlite };
}

async function medData() {
  const { db, sqlite } = oppna();
  await db.execAsync("PRAGMA foreign_keys = ON;");
  await runMigrations(db);
  sqlite.exec(`
    INSERT INTO Profil (id, namn, createdAt, updatedAt) VALUES ('p', 'Testare', 1, 1);
    INSERT INTO Jaktmark (id, profilId, namn, createdAt, updatedAt) VALUES ('m', 'p', 'Testskogen', 1, 1);
    INSERT INTO Hund (id, profilId, namn, createdAt, updatedAt) VALUES ('h1', 'p', 'Rex', 1, 1), ('h2', 'p', 'Bella', 1, 1);
    INSERT INTO Jaktdag (id, profilId, jaktmarkId, datum, status, createdAt, updatedAt)
      VALUES ('j', 'p', 'm', 1000, 'pagar', 1, 1);
  `);
  const laggDrev = (id: string, hund: string, art: string | null) =>
    sqlite
      .prepare(
        `INSERT INTO Drev (id, jaktdagId, hundId, startTimestamp, endTimestamp, duration, species, createdAt, updatedAt)
         VALUES (?, 'j', ?, 1000, 1600, 600, ?, 1, 1)`,
      )
      .run(id, hund, art);
  return { db, sqlite, laggDrev };
}

test("statistiken delar upp drevtiden per viltart", async () => {
  const { db, laggDrev } = await medData();
  laggDrev("d1", "h1", "Räv");
  laggDrev("d2", "h1", "Hare");
  laggDrev("d3", "h1", "Hare");
  laggDrev("d4", "h1", null);
  const [rex] = await statistik.hamtaStatistikPerHund(db, "p");
  const delar = rex.viltartFordelning.map((v: { namn: string; antal: number }) => [v.namn, v.antal]);
  assert.deepEqual(new Map(delar), new Map([["Hare", 2], ["Räv", 1], ["Okänt", 1]]));
});

test("två transaktioner och en skrivning samtidigt går i tur och ordning", async () => {
  const { db, sqlite } = await medData();
  const skriv = (id: string) => (tx: typeof db) =>
    tx.runAsync("INSERT INTO Hund (id, profilId, namn, createdAt, updatedAt) VALUES (?, 'p', ?, 1, 1)", [id, id]);
  const misslyckad = transaktion(db, async (tx: typeof db) => {
    await skriv("borta")(tx);
    throw new Error("nej");
  });
  const enskild = skriv("kvar1")(db);
  const lyckad = transaktion(db, async (tx: typeof db) => {
    await skriv("kvar2")(tx);
  });
  await assert.rejects(misslyckad);
  await Promise.all([enskild, lyckad]);
  const ids = sqlite.prepare("SELECT id FROM Hund ORDER BY id").all().map((r: { id: string }) => r.id);
  assert.deepEqual(ids, ["h1", "h2", "kvar1", "kvar2"]);
});

test("en avbruten databasändring kan köras om", async () => {
  // Avbryt mitt i migration 11, sedan en vanlig start på samma databas.
  const { db, sqlite } = oppna();
  const exec = db.execAsync;
  let avbryt = true;
  db.execAsync = async (sql: string) => {
    if (avbryt && sql === "PRAGMA user_version = 11") throw new Error("appen stängdes");
    return exec(sql);
  };
  // Kön byggs om så att den ser ersättningen.
  const om = { ...db };
  await assert.rejects(runMigrations(om));
  assert.equal(sqlite.prepare("PRAGMA user_version").get().user_version, 10);
  avbryt = false;
  await runMigrations({ ...db });
  assert.equal(sqlite.prepare("PRAGMA user_version").get().user_version, 12);
});

test("byter drevet hund följer händelser och fällt vilt med", async () => {
  const { db, sqlite, laggDrev } = await medData();
  laggDrev("d1", "h1", "Räv");
  sqlite.exec(`
    INSERT INTO DrevHandelse (id, jaktdagId, hundId, drevId, typ, tidpunkt, createdAt, updatedAt)
      VALUES ('e', 'j', 'h1', 'd1', 'drev', 1000, 1, 1);
    INSERT INTO FalltVilt (id, jaktdagId, drevId, hundId, art, antal, tidpunkt, createdAt, updatedAt)
      VALUES ('f', 'j', 'd1', 'h1', 'Räv', 1, 1600, 1, 1);
  `);
  await drev.uppdateraDrev(db, "d1", { hundId: "h2" });
  assert.equal(sqlite.prepare("SELECT hundId FROM DrevHandelse").get().hundId, "h2");
  assert.equal(sqlite.prepare("SELECT hundId FROM FalltVilt").get().hundId, "h2");
});

test("migration 12 lagar halvt flyttade drev och dubbla pågående jaktdagar", async () => {
  const { db, sqlite, laggDrev } = await medData();
  laggDrev("d1", "h2", null);
  sqlite.exec(`
    INSERT INTO DrevHandelse (id, jaktdagId, hundId, drevId, typ, tidpunkt, createdAt, updatedAt)
      VALUES ('e', 'j', 'h1', 'd1', 'drev', 1000, 1, 1);
    INSERT INTO Jaktdag (id, profilId, jaktmarkId, datum, status, createdAt, updatedAt)
      VALUES ('ny', 'p', 'm', 2000, 'pagar', 2, 2);
    PRAGMA user_version = 11;
  `);
  await runMigrations(db);
  assert.equal(sqlite.prepare("SELECT hundId FROM DrevHandelse").get().hundId, "h2");
  const status = sqlite.prepare("SELECT id, status FROM Jaktdag ORDER BY id").all().map((r: object) => ({ ...r }));
  assert.deepEqual(status, [{ id: "j", status: "avslutad" }, { id: "ny", status: "pagar" }]);
});

test("bara drev med fel drevtid räknas om efter återgång", async () => {
  const { db, sqlite, laggDrev } = await medData();
  laggDrev("d1", "h1", null);
  sqlite.exec(`
    INSERT INTO DrevHandelse (id, jaktdagId, hundId, drevId, typ, tidpunkt, createdAt, updatedAt)
      VALUES ('e', 'j', 'h1', 'd1', 'atergang', 1400, 1, 1);
  `);
  await drev.rattaDrevtiderMedAtergang(db);
  assert.equal(sqlite.prepare("SELECT duration FROM Drev").get().duration, 400);
});
