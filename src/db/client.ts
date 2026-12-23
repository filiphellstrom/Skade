import * as SQLite from "expo-sqlite";
import { laggTillSkrivko } from "./ko";
import { runMigrations } from "./migrate";
import { rattaDrevtiderMedAtergang } from "./queries/drev";

export const DATABASE_NAME = "skade.db";

let dbLofte: Promise<SQLite.SQLiteDatabase> | null = null;

/**
 * Öppnar (eller återanvänder) databasanslutningen. Aktiverar foreign keys
 * och kör okörda migrationer - se OBS i 0001_init.ts om varför
 * PRAGMA foreign_keys måste sättas explicit i SQLite.
 *
 * Alla som anropar samtidigt får samma öppning. Misslyckas den kan man
 * försöka igen (app/_layout.tsx visar då ett fel i stället för en tom
 * skärm).
 */
export function getDatabase(): Promise<SQLite.SQLiteDatabase> {
  dbLofte ??= oppna().catch((e) => {
    dbLofte = null;
    throw e;
  });
  return dbLofte;
}

async function oppna(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync(DATABASE_NAME);
  laggTillSkrivko(db);
  await db.execAsync("PRAGMA foreign_keys = ON;");
  await runMigrations(db);
  // Drev stoppade från låsskärmen medan appen var stängd (2026-11-18).
  try {
    await rattaDrevtiderMedAtergang(db);
  } catch {
    // Får aldrig hindra appen från att starta.
  }
  return db;
}
