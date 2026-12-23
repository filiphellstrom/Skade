import type { SQLiteDatabase } from "expo-sqlite";
import { randomUUID } from "../../utils/uuid";
import { transaktion } from "../ko";
import { fasTider } from "../../utils/drevhandelser";
import type {
  Drev,
  DrevHandelse,
  DrevMedHundnamn,
  UnixTimestamp,
  Uuid,
} from "../types";

/**
 * Drevtiden som sparas i Drev.duration och visas i Historik och statistik
 * (beslut 2026-11-18): tiden från start till slut minus återgången.
 * Upptag och drev räknas, återgång inte. Ett drev utan faser får hela
 * tiden, precis som förut.
 */
async function beraknaDrevtid(
  db: SQLiteDatabase,
  drevId: Uuid,
  start: UnixTimestamp,
  slut: UnixTimestamp,
): Promise<number> {
  const handelser = await db.getAllAsync<DrevHandelse>(
    "SELECT * FROM DrevHandelse WHERE drevId = ?",
    [drevId],
  );
  const atergang = fasTider(handelser, start, slut).atergang;
  return Math.max(0, slut - start - atergang);
}

/**
 * Räknar om drevtiden för ett avslutat drev, till exempel när en
 * fashändelse tagits bort i drevvyn. Gör inget för ett pågående drev.
 */
export async function rattaDrevtid(
  db: SQLiteDatabase,
  drevId: Uuid,
): Promise<void> {
  const drev = await db.getFirstAsync<Drev>("SELECT * FROM Drev WHERE id = ?", [
    drevId,
  ]);
  if (!drev || drev.endTimestamp === null) {
    return;
  }
  const ny = await beraknaDrevtid(
    db,
    drevId,
    drev.startTimestamp,
    drev.endTimestamp,
  );
  if (ny !== drev.duration) {
    await db.runAsync(
      "UPDATE Drev SET duration = ?, updatedAt = ? WHERE id = ?",
      [ny, Math.floor(Date.now() / 1000), drevId],
    );
  }
}

/**
 * Låsskärmens Stoppa-knapp (Swift) skriver duration = slut - start och
 * vet inget om faserna. Körs vid appstart och när appen kommer tillbaka.
 *
 * Bara drev som faktiskt är fel läses (2026-12-23): hela tiden som
 * drevtid trots en återgång före slutet. Förut räknades varje drev med
 * återgång om, en till två frågor per drev, varje gång timern öppnades.
 */
export async function rattaDrevtiderMedAtergang(
  db: SQLiteDatabase,
): Promise<void> {
  const rader = await db.getAllAsync<{ id: Uuid }>(
    `SELECT DISTINCT d.id FROM Drev d
     JOIN DrevHandelse e ON e.drevId = d.id AND e.typ = 'atergang' AND e.tidpunkt < d.endTimestamp
     WHERE d.duration = d.endTimestamp - d.startTimestamp`,
  );
  for (const { id } of rader) {
    await rattaDrevtid(db, id);
  }
}

/**
 * Sida 3 ("Starta timer"): skapar ett nytt Drev med startTimestamp = nu.
 *
 * Databasen garanterar via idx_one_active_drev_per_jaktdag (unikt index på
 * Drev.jaktdagId WHERE endTimestamp IS NULL) att det aldrig kan finnas mer
 * än ett pågående drev per jaktdag samtidigt. Ett INSERT som bryter mot
 * detta kastar ett SQLite-fel som UI:t bör fånga och visa som "ett drev
 * pågår redan".
 */
export async function startaDrev(
  db: SQLiteDatabase,
  params: { jaktdagId: Uuid; hundId: Uuid },
): Promise<Drev> {
  const id = randomUUID();
  const now = Math.floor(Date.now() / 1000);

  await db.runAsync(
    `INSERT INTO Drev (id, jaktdagId, hundId, startTimestamp, endTimestamp, duration, species, outcome, createdAt, updatedAt)
     VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, ?, ?)`,
    [id, params.jaktdagId, params.hundId, now, now, now],
  );

  return {
    id,
    jaktdagId: params.jaktdagId,
    hundId: params.hundId,
    startTimestamp: now,
    endTimestamp: null,
    duration: null,
    species: null,
    outcome: null,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Stoppar ett pågående drev: sätter endTimestamp = nu och beräknar
 * duration en gång (sparas, räknas inte om vid varje läsning - beslutat
 * 2026-08-23).
 */
export async function stoppaDrev(
  db: SQLiteDatabase,
  drevId: Uuid,
  /**
   * 2026-11-04: valfri sluttid - används när drevet stoppas medan det står
   * i tappt och man svarar att drevet slutade vid tappten. Måste vara
   * efter starttiden, annars används nu.
   */
  sluttid?: UnixTimestamp,
): Promise<Drev> {
  const drev = await db.getFirstAsync<Drev>("SELECT * FROM Drev WHERE id = ?", [
    drevId,
  ]);

  if (!drev) {
    throw new Error(`Drev med id ${drevId} hittades inte.`);
  }
  if (drev.endTimestamp !== null) {
    throw new Error("Drevet är redan stoppat.");
  }

  const now = Math.floor(Date.now() / 1000);
  const slut =
    sluttid !== undefined && sluttid > drev.startTimestamp && sluttid <= now
      ? sluttid
      : now;
  let duration = slut - drev.startTimestamp;

  await transaktion(db, async (tx) => {
    // Händelser efter den bakåtdaterade sluttiden (t.ex. ett återupptag
    // som registrerades efter tappten) hör inte längre till drevet.
    await tx.runAsync(
      "DELETE FROM DrevHandelse WHERE drevId = ? AND tidpunkt > ?",
      [drevId, slut],
    );
    // 2026-11-18: återgången räknas inte i drevtiden.
    duration = await beraknaDrevtid(tx, drevId, drev.startTimestamp, slut);
    await tx.runAsync(
      "UPDATE Drev SET endTimestamp = ?, duration = ?, updatedAt = ? WHERE id = ?",
      [slut, duration, now, drevId],
    );
  });

  return { ...drev, endTimestamp: slut, duration, updatedAt: now };
}

/**
 * Sprint 3 (2026-08-29, utökad efter "Det behövs"): sätter valfri
 * kombination av hund, start-/sluttid och viltart/utfall på ett (oftast
 * nyss stoppat, ibland ett äldre från historiken) drev - se
 * app/jaktdag/[jaktdagId]/drev/[drevId].tsx. Ersätter den tidigare
 * uppdateraDrevViltartUtfall() som bara kunde ändra viltart/utfall.
 *
 * hundId uppdateras för sig (inget att räkna om). start-/sluttid hanteras
 * tillsammans eftersom duration måste räknas om utifrån båda - saknas det
 * ena hämtas drevets nuvarande värde som utgångspunkt. Kastar fel om den
 * nya sluttiden inte längre är efter den nya starttiden (samma
 * felmeddelande oavsett vilket av de två fälten som orsakade det - UI:t
 * validerar redan innan Spara går att trycka, det här är ett sista skydd).
 * Viltart/utfall: tom sträng sparas som NULL, inte som "" - oförändrat.
 */
export async function uppdateraDrev(
  db: SQLiteDatabase,
  drevId: Uuid,
  params: {
    hundId?: Uuid;
    startTimestamp?: UnixTimestamp;
    endTimestamp?: UnixTimestamp;
    species?: string;
    outcome?: string;
  },
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);

  // Allt i ett steg, så att ett drev aldrig blir halvt ändrat.
  await transaktion(db, async (tx) => {
  if (params.hundId !== undefined) {
    await tx.runAsync(
      "UPDATE Drev SET hundId = ?, updatedAt = ? WHERE id = ?",
      [params.hundId, now, drevId],
    );
    // Migration 0010: drevets hundspår följer med till den nya hunden.
    await tx.runAsync(
      "UPDATE Spar SET hundId = ?, updatedAt = ? WHERE drevId = ? AND typ = 'hund'",
      [params.hundId, now, drevId],
    );
    // Händelser och fällt vilt följer också med (2026-12-23).
    await tx.runAsync(
      "UPDATE DrevHandelse SET hundId = ?, updatedAt = ? WHERE drevId = ? AND hundId <> ?",
      [params.hundId, now, drevId, params.hundId],
    );
    await tx.runAsync(
      "UPDATE FalltVilt SET hundId = ?, updatedAt = ? WHERE drevId = ? AND hundId IS NOT ?",
      [params.hundId, now, drevId, params.hundId],
    );
  }

  if (
    params.startTimestamp !== undefined ||
    params.endTimestamp !== undefined
  ) {
    const drev = await tx.getFirstAsync<Drev>(
      "SELECT * FROM Drev WHERE id = ?",
      [drevId],
    );
    if (!drev) {
      throw new Error(`Drev med id ${drevId} hittades inte.`);
    }

    const nyStart = params.startTimestamp ?? drev.startTimestamp;
    const nySlut = params.endTimestamp ?? drev.endTimestamp;

    if (nySlut !== null && nySlut <= nyStart) {
      throw new Error("Sluttiden måste vara efter starttiden.");
    }

    // 2026-11-18: återgången räknas inte i drevtiden.
    const duration =
      nySlut !== null
        ? await beraknaDrevtid(tx, drevId, nyStart, nySlut)
        : null;

    await tx.runAsync(
      "UPDATE Drev SET startTimestamp = ?, endTimestamp = ?, duration = ?, updatedAt = ? WHERE id = ?",
      [nyStart, nySlut, duration, now, drevId],
    );
  }

  if (params.species !== undefined) {
    await tx.runAsync(
      "UPDATE Drev SET species = ?, updatedAt = ? WHERE id = ?",
      [params.species.trim() || null, now, drevId],
    );
  }
  if (params.outcome !== undefined) {
    await tx.runAsync(
      "UPDATE Drev SET outcome = ?, updatedAt = ? WHERE id = ?",
      [params.outcome.trim() || null, now, drevId],
    );
  }
  });
}

/** Hämtar det pågående drevet för en jaktdag, om något finns. */
export async function hamtaPagaendeDrev(
  db: SQLiteDatabase,
  jaktdagId: Uuid,
): Promise<Drev | null> {
  const row = await db.getFirstAsync<Drev>(
    "SELECT * FROM Drev WHERE jaktdagId = ? AND endTimestamp IS NULL",
    [jaktdagId],
  );
  return row ?? null;
}

/**
 * Hämtar ett pågående drev för en specifik HUND (oavsett jaktdag) - inte
 * att förväxla med hamtaPagaendeDrev() ovan som söker per jaktdag.
 * Används som skydd i arkiveraHund()/raderaHund() (src/db/queries/hund.ts)
 * så att en hund inte kan arkiveras eller raderas medan dess timer går.
 */
export async function hamtaPagaendeDrevForHund(
  db: SQLiteDatabase,
  hundId: Uuid,
): Promise<Drev | null> {
  const row = await db.getFirstAsync<Drev>(
    "SELECT * FROM Drev WHERE hundId = ? AND endTimestamp IS NULL",
    [hundId],
  );
  return row ?? null;
}

/**
 * Hämtar ett specifikt drev via id - används av
 * app/jaktdag/[jaktdagId]/drev/[drevId].tsx (viltart/utfall-vyn) för att
 * ladda drevet man precis stoppade.
 */
export async function hamtaDrev(
  db: SQLiteDatabase,
  drevId: Uuid,
): Promise<Drev | null> {
  const row = await db.getFirstAsync<Drev>("SELECT * FROM Drev WHERE id = ?", [
    drevId,
  ]);
  return row ?? null;
}

/**
 * Sprint 3: samma som hamtaDrev() men med hundens namn inbakat (JOIN) -
 * används av app/jaktdag/[jaktdagId]/drev/[drevId].tsx när skärmen öppnas
 * för att redigera/radera ett äldre drev från historiken, inte bara ett
 * precis stoppat (då räcker det redan man vet vilken hund det gäller).
 */
export async function hamtaDrevMedHundnamn(
  db: SQLiteDatabase,
  drevId: Uuid,
): Promise<DrevMedHundnamn | null> {
  const row = await db.getFirstAsync<DrevMedHundnamn>(
    `SELECT d.*, h.namn AS hundNamn
     FROM Drev d
     JOIN Hund h ON h.id = d.hundId
     WHERE d.id = ?`,
    [drevId],
  );
  return row ?? null;
}

/**
 * Sprint 3: raderar ett drev permanent - "Radera drev" i
 * app/jaktdag/[jaktdagId]/drev/[drevId].tsx, nåbart både direkt efter ett
 * stopp och från historiken, om man registrerat fel drev. Blockerad om
 * drevet fortfarande pågår (samma försiktighetsprincip som
 * arkiveraHund()/raderaHund() - normalt inte möjligt att nå hit för ett
 * pågående drev, men skyddar mot det ändå).
 */
export async function raderaDrev(
  db: SQLiteDatabase,
  drevId: Uuid,
): Promise<void> {
  const drev = await db.getFirstAsync<Drev>("SELECT * FROM Drev WHERE id = ?", [
    drevId,
  ]);

  if (!drev) {
    throw new Error(`Drev med id ${drevId} hittades inte.`);
  }
  if (drev.endTimestamp === null) {
    throw new Error("Kan inte radera ett pågående drev.");
  }

  await transaktion(db, async (tx) => {
    // Migration 0006-0008: drevets händelser och väder går bort med drevet.
    // Fällt vilt ligger kvar på jaktdagen (drevId NULL) - viltet raderas
    // aldrig automatiskt.
    await tx.runAsync("DELETE FROM DrevHandelse WHERE drevId = ?", [drevId]);
    await tx.runAsync("DELETE FROM Vader WHERE drevId = ?", [drevId]);
    // Migration 0010: drevets hundspår.
    await tx.runAsync("DELETE FROM Spar WHERE drevId = ?", [drevId]);
    await tx.runAsync("UPDATE FalltVilt SET drevId = NULL WHERE drevId = ?", [
      drevId,
    ]);
    await tx.runAsync("DELETE FROM Drev WHERE id = ?", [drevId]);
  });
}

/** Hämtar senaste (nyast startade) drevet för en jaktdag, oavsett status. */
export async function hamtaSenasteDrev(
  db: SQLiteDatabase,
  jaktdagId: Uuid,
): Promise<Drev | null> {
  const row = await db.getFirstAsync<Drev>(
    "SELECT * FROM Drev WHERE jaktdagId = ? ORDER BY startTimestamp DESC LIMIT 1",
    [jaktdagId],
  );
  return row ?? null;
}
