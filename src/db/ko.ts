import type { SQLiteDatabase } from "expo-sqlite";

/**
 * Skrivkö för appens enda databasanslutning (2026-12-23).
 *
 * expo-sqlites withTransactionAsync stänger inte ute andra anrop. Två
 * samtidiga transaktioner gav "cannot start a transaction within a
 * transaction" (kartan sparade vind medan man tryckte Avsluta drev), och
 * en vanlig skrivning som råkade komma mitt i en transaktion följde med
 * om transaktionen rullades tillbaka.
 *
 * Därför går alla skrivningar och transaktioner i tur och ordning:
 * - runAsync och execAsync på anslutningen köas automatiskt.
 * - Transaktioner körs med transaktion(), aldrig med
 *   db.withTransactionAsync. Inne i jobbet skrivs allt mot `tx`. En
 *   skrivning mot `db` där skulle vänta på sig själv.
 * - Läsningar köas inte.
 */

interface Ko {
  tx: SQLiteDatabase;
  kor<T>(jobb: () => Promise<T>): Promise<T>;
}

const koer = new WeakMap<SQLiteDatabase, Ko>();

export function laggTillSkrivko(db: SQLiteDatabase): Ko {
  const redan = koer.get(db);
  if (redan) {
    return redan;
  }

  const run = db.runAsync.bind(db) as (...a: unknown[]) => Promise<unknown>;
  const exec = db.execAsync.bind(db);
  let sist: Promise<unknown> = Promise.resolve();
  const kor = <T>(jobb: () => Promise<T>): Promise<T> => {
    const resultat = sist.then(jobb, jobb);
    sist = resultat.catch(() => {});
    return resultat;
  };

  // Anslutningen utan kö, för skrivningarna inne i en transaktion.
  const tx = {
    runAsync: run,
    execAsync: exec,
    getAllAsync: db.getAllAsync.bind(db),
    getFirstAsync: db.getFirstAsync.bind(db),
  } as unknown as SQLiteDatabase;

  Object.assign(db, {
    runAsync: (...a: unknown[]) => kor(() => run(...a)),
    execAsync: (sql: string) => kor(() => exec(sql)),
  });

  const ko: Ko = { tx, kor };
  koer.set(db, ko);
  return ko;
}

/** Kör jobbet helt eller inte alls. Skriv mot `tx`, inte mot `db`. */
export function transaktion(
  db: SQLiteDatabase,
  jobb: (tx: SQLiteDatabase) => Promise<void>,
): Promise<void> {
  const { tx, kor } = laggTillSkrivko(db);
  return kor(async () => {
    await tx.execAsync("BEGIN");
    try {
      await jobb(tx);
      await tx.execAsync("COMMIT");
    } catch (e) {
      await tx.execAsync("ROLLBACK").catch(() => {});
      throw e;
    }
  });
}
