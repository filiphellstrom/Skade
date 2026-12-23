import { useEffect, useState } from "react";
import { kontoKlient } from "@/konto/klient";
import { lasSakert, sparaSakert } from "@/utils/lagring";

type Jag = { id: string; namn: string };
const NYCKEL = "jaktlag:jag";

/**
 * Den inloggade användaren, eller null. vantar = sessionen har inte lästs in än.
 *
 * Går servern inte att nå används den som var inloggad senast, så att
 * sparade planer och eftersök går att läsa utan täckning (2026-12-23).
 * Svarar servern att ingen är inloggad glöms den.
 */
export function useJag(): { jag: Jag | null; vantar: boolean } {
  const { data, error, isPending } = kontoKlient.useSession();
  const u = data?.user;
  const id = u?.id;
  const namn = u ? u.name || "Namnlös" : "";
  // undefined = inte läst än.
  const [sparad, setSparad] = useState<Jag | null | undefined>(undefined);
  const serverSvaradeInte = !u && !!error && (!error.status || error.status >= 500);

  useEffect(() => {
    let avbruten = false;
    lasSakert(NYCKEL).then((t) => {
      if (avbruten) return;
      try {
        setSparad(t ? (JSON.parse(t) as Jag) : null);
      } catch {
        setSparad(null);
      }
    });
    return () => {
      avbruten = true;
    };
  }, []);

  useEffect(() => {
    if (id) {
      sparaSakert(NYCKEL, JSON.stringify({ id, namn }));
    } else if (!isPending && !serverSvaradeInte) {
      sparaSakert(NYCKEL, "");
    }
  }, [id, namn, isPending, serverSvaradeInte]);

  if (id) return { jag: { id, namn }, vantar: false };
  if (serverSvaradeInte) return { jag: sparad ?? null, vantar: sparad === undefined };
  return { jag: null, vantar: isPending };
}
