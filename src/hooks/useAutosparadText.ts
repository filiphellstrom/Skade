import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

const DROJ_MS = 600;

/**
 * Ett textfält som sparar sig självt (2026-12-23): en stund efter senaste
 * tecknet, när fältet lämnas, när skärmen stängs och när appen läggs
 * undan. Förut försvann jaktdagboken om man öppnade ett drev innan man
 * tryckt Spara.
 */
export function useAutosparadText(spara: (text: string) => Promise<void>) {
  const [text, setText] = useState("");
  const [fel, setFel] = useState(false);
  // Text som skrivits men inte sparats än. null = inget väntar.
  const vantar = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const sparaNu = useCallback(() => {
    if (timer.current) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    const nytt = vantar.current;
    if (nytt === null) {
      return;
    }
    spara(nytt).then(
      () => {
        if (vantar.current === nytt) vantar.current = null;
        setFel(false);
      },
      () => setFel(true),
    );
  }, [spara]);

  const andra = useCallback(
    (nytt: string) => {
      setText(nytt);
      vantar.current = nytt;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(sparaNu, DROJ_MS);
    },
    [sparaNu],
  );

  /** Fyller fältet från databasen, utan att skriva över det som väntar. */
  const fyll = useCallback((sparad: string) => {
    if (vantar.current === null) setText(sparad);
  }, []);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") sparaNu();
    });
    return () => {
      sub.remove();
      sparaNu();
    };
  }, [sparaNu]);

  return { text, andra, fyll, sparaNu, fel };
}
