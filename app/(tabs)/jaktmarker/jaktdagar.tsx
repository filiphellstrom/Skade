import { useCallback, useState } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { getDatabase } from "@/db/client";
import { hamtaJaktdagarForJaktmark, hamtaJaktmark } from "@/db/queries/jaktmark";
import type { JaktdagMedSummering, Jaktmark } from "@/db/types";
import { useFarger } from "@/theme/TemaContext";
import { avstand } from "@/theme/tokens";
import { Kort, Listrad } from "@/components/ui/Kort";
import { Skarm, TillbakaKnapp } from "@/components/ui/Delar";
import { Txt } from "@/components/ui/Txt";
import { antalDrevText, formateraDag, formateraVaraktighet } from "@/utils/format";

/**
 * Alla jaktdagar på en jaktmark (2026-12-03). Nås med "Visa jaktdagar" på
 * jaktmarken. Tryck på en jaktdag för att öppna den och radera den där.
 * När listan är tom kan jaktmarken raderas.
 */
export default function JaktdagarPaMarken() {
  const f = useFarger();
  const { jaktmarkId } = useLocalSearchParams<{ jaktmarkId: string }>();
  const [mark, setMark] = useState<Jaktmark | null>(null);
  const [jaktdagar, setJaktdagar] = useState<JaktdagMedSummering[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      let avbruten = false;
      (async () => {
        const db = await getDatabase();
        const [m, j] = await Promise.all([
          hamtaJaktmark(db, jaktmarkId),
          hamtaJaktdagarForJaktmark(db, jaktmarkId),
        ]);
        if (avbruten) return;
        if (!m) {
          router.replace("/jaktmarker");
          return;
        }
        setMark(m);
        setJaktdagar(j);
      })();
      return () => {
        avbruten = true;
      };
    }, [jaktmarkId]),
  );

  if (!mark || jaktdagar === null) {
    return (
      <View style={[styles.laddar, { backgroundColor: f.surface100 }]}>
        <ActivityIndicator size="large" color={f.brand} />
      </View>
    );
  }

  return (
    <Skarm>
      <View style={styles.topp}>
        <TillbakaKnapp />
        <Txt variant="title1" accessibilityRole="header">
          Jaktdagar på {mark.namn}
        </Txt>
      </View>
      {jaktdagar.length === 0 ? (
        <Kort>
          <Txt variant="body" farg="inkMuted">
            Inga jaktdagar på marken. Gå tillbaka om du vill radera jaktmarken.
          </Txt>
        </Kort>
      ) : (
        <>
          <Txt variant="caption" farg="inkMuted">
            Öppna en jaktdag och tryck Radera jaktdag för att ta bort den. En pågående jaktdag avslutas på Hem först.
          </Txt>
          <Kort lista>
            {jaktdagar.map((j, i) => (
              <Listrad
                key={j.id}
                forsta={i === 0}
                titel={formateraDag(j.datum)}
                undertitel={j.status === "avslutad" ? antalDrevText(j.antalDrev) : "Pågår"}
                hoger={formateraVaraktighet(j.totalDrevtid)}
                onPress={() =>
                  j.status === "avslutad"
                    ? router.push(`/jaktmarker/jaktdag/${j.id}`)
                    : router.push("/")
                }
              />
            ))}
          </Kort>
        </>
      )}
    </Skarm>
  );
}

const styles = StyleSheet.create({
  laddar: { flex: 1, justifyContent: "center", alignItems: "center" },
  topp: { gap: avstand.s4 },
});
