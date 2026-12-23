import type { SQLiteDatabase } from "expo-sqlite";
import { transaktion } from "./ko";
import { sql as migration0001 } from "./migrations/0001_init";
import { sql as migration0002 } from "./migrations/0002_hund_arkiverad";
import { sql as migration0003 } from "./migrations/0003_jaktmark";
import { sql as migration0004 } from "./migrations/0004_jaktmark_skiftlage";
import { sql as migration0005 } from "./migrations/0005_bilder_dokument";
import { sql as migration0006 } from "./migrations/0006_drevhandelser";
import { sql as migration0007 } from "./migrations/0007_vader_fore";
import { sql as migration0008 } from "./migrations/0008_fallt_vilt";
import { sql as migration0009 } from "./migrations/0009_vind_vittring";
import { sql as migration0010 } from "./migrations/0010_hundspar";
import { sql as migration0011 } from "./migrations/0011_drevfaser";
import { sql as migration0012 } from "./migrations/0012_reparera";

/**
 * Migrationsfiler i ordning. Varje post motsvarar en fil i ./migrations
 * och det PRAGMA user_version databasen ska ha EFTER att filen körts.
 *
 * Manuellt underhållen lista (vi kör rå SQL, inte en ORM) - lägg till en ny
 * post här varje gång en ny migrationsfil läggs till i migrations/.
 */
const MIGRATIONS: { version: number; sql: string }[] = [
  { version: 1, sql: migration0001 },
  { version: 2, sql: migration0002 },
  { version: 3, sql: migration0003 },
  { version: 4, sql: migration0004 },
  { version: 5, sql: migration0005 },
  { version: 6, sql: migration0006 },
  { version: 7, sql: migration0007 },
  { version: 8, sql: migration0008 },
  { version: 9, sql: migration0009 },
  { version: 10, sql: migration0010 },
  { version: 11, sql: migration0011 },
  { version: 12, sql: migration0012 },
];

/**
 * Kör alla migrationer med version högre än databasens nuvarande
 * PRAGMA user_version, i stigande ordning. Idempotent - säkert att
 * anropa vid varje appstart.
 */
export async function runMigrations(db: SQLiteDatabase): Promise<void> {
  const result = await db.getFirstAsync<{ user_version: number }>(
    "PRAGMA user_version",
  );
  const currentVersion = result?.user_version ?? 0;

  const pending = MIGRATIONS.filter((m) => m.version > currentVersion).sort(
    (a, b) => a.version - b.version,
  );

  for (const migration of pending) {
    // Helt eller inte alls (2026-12-23): stängs appen mitt i ändringen
    // ligger databasen kvar som förut och ändringen körs om nästa gång.
    await transaktion(db, async (tx) => {
      await tx.execAsync(migration.sql);
      await tx.execAsync(`PRAGMA user_version = ${migration.version}`);
    });
  }
}
