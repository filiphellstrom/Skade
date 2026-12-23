/**
 * Migration 0012 – rättar data efter två fel (2026-12-23). Ingen tabell
 * ändras.
 *
 * 1. Ett drev som bytt hund i drevvyn lämnade händelser och fällt vilt
 *    kvar på den gamla hunden. De flyttas till drevets hund.
 * 2. Två jaktdagar kunde pågå samtidigt (start från en jaktplan). Bara den
 *    nyaste syntes. Äldre pågående jaktdagar utan pågående drev avslutas,
 *    så att de syns i Historik igen.
 */
export const sql = `
UPDATE DrevHandelse
SET hundId = (SELECT d.hundId FROM Drev d WHERE d.id = DrevHandelse.drevId)
WHERE EXISTS (
  SELECT 1 FROM Drev d WHERE d.id = DrevHandelse.drevId AND d.hundId <> DrevHandelse.hundId
);

UPDATE FalltVilt
SET hundId = (SELECT d.hundId FROM Drev d WHERE d.id = FalltVilt.drevId)
WHERE EXISTS (
  SELECT 1 FROM Drev d WHERE d.id = FalltVilt.drevId AND d.hundId IS NOT FalltVilt.hundId
);

UPDATE Jaktdag
SET status = 'avslutad', avslutadAt = updatedAt
WHERE status = 'pagar'
  AND EXISTS (
    SELECT 1 FROM Jaktdag n
    WHERE n.profilId = Jaktdag.profilId AND n.status = 'pagar'
      AND (n.createdAt > Jaktdag.createdAt OR (n.createdAt = Jaktdag.createdAt AND n.id > Jaktdag.id))
  )
  AND NOT EXISTS (
    SELECT 1 FROM Drev d WHERE d.jaktdagId = Jaktdag.id AND d.endTimestamp IS NULL
  );
`;
