import { useCallback, useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, StyleSheet, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { getDatabase } from "@/db/client";
import {
  avslutaJaktdag,
  hamtaPagaendeJaktdag,
  hamtaSenasteFore,
  skapaJaktdag,
} from "@/db/queries/jaktdag";
import { hamtaPagaendeDrev } from "@/db/queries/drev";
import { synkaLasskarm } from "@/liveActivity";
import {
  hamtaEllerSkapaJaktmark,
  hamtaJaktmarkerMedSummering,
  namnNyckel,
} from "@/db/queries/jaktmark";
import type { Fore, Jaktdag, JaktmarkMedSummering, Uuid } from "@/db/types";
import { FORE_VAL, fragaOmPlats } from "@/utils/vader";
import { ValChip } from "@/components/ui/Delar";
import { useProfil } from "@/contexts/ProfilContext";
import { avstand } from "@/theme/tokens";
import { SelectableCard } from "@/components/SelectableCard";
import { InlineBanner } from "@/components/InlineBanner";
import { Knapp } from "@/components/ui/Knapp";
import { Etikett, Falt, Skarm, TillbakaKnapp } from "@/components/ui/Delar";
import { Txt } from "@/components/ui/Txt";
import { formateraDag } from "@/utils/format";

function idagVidMidnatt(): number {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

const NY = "__ny__";

/**
 * Sida 1 i jaktdagsflödet: "Ny jaktdag". Datum är alltid idag (beslutat
 * tidigare - jaktdagar loggas när de sker).
 *
 * Sprint 6: välj bland befintliga jaktmarker (senast använda först) eller
 * skriv en ny. Ett nytt namn som redan finns (skiftlägesokänsligt, med
 * svenska regler - "älgmyren" = "Älgmyren") återanvänder den befintliga
 * marken i stället för att skapa en dubblett, se
 * hamtaEllerSkapaJaktmark() i src/db/queries/jaktmark.ts.
 */
export default function NyJaktdag() {
  const { profil } = useProfil();
  // "Starta jaktdag" från en jaktplan skickar med jaktmarkens namn.
  const { jaktmark: forvaldMark } = useLocalSearchParams<{ jaktmark?: string }>();

  const [marker, setMarker] = useState<JaktmarkMedSummering[] | null>(null);
  const [val, setVal] = useState<Uuid | typeof NY | null>(null);
  const [nyttNamn, setNyttNamn] = useState("");
  const [sparar, setSparar] = useState(false);
  const [fel, setFel] = useState<string | null>(null);
  // 2026-11-04: före för dagen. Förslag = senaste före på samma mark
  // inom 3 dagar, tills man själv tryckt på en chip.
  const [fore, setFore] = useState<Fore | null>(null);
  const [foreRord, setForeRord] = useState(false);
  // En pågående jaktdag (man kom hit från en jaktplan): fortsätt den eller
  // avsluta den först. undefined = inte läst än.
  const [pagaende, setPagaende] = useState<
    { dag: Jaktdag; drev: boolean } | null | undefined
  >(undefined);

  useEffect(() => {
    if (foreRord || !val || val === NY) {
      return;
    }
    let avbruten = false;
    (async () => {
      const db = await getDatabase();
      const forslag = await hamtaSenasteFore(db, val);
      if (!avbruten) setFore(forslag);
    })();
    return () => {
      avbruten = true;
    };
  }, [val, foreRord]);

  useFocusEffect(
    useCallback(() => {
      let avbruten = false;
      (async () => {
        const db = await getDatabase();
        const m = await hamtaJaktmarkerMedSummering(db, profil.id);
        const dag = await hamtaPagaendeJaktdag(db, profil.id);
        const drev = dag ? await hamtaPagaendeDrev(db, dag.id) : null;
        if (!avbruten) {
          setPagaende(dag ? { dag, drev: drev !== null } : null);
          setMarker(m);
          const onskad = forvaldMark?.trim().toLowerCase();
          const traff = onskad ? m.find((x) => x.namn.trim().toLowerCase() === onskad) : undefined;
          if (onskad && !traff) setNyttNamn((n) => n || (forvaldMark ?? "").trim());
          // Förvald mark från planen, annars: ingen mark än → direkt till fritextfältet.
          setVal((v) => v ?? traff?.id ?? (onskad || m.length === 0 ? NY : null));
        }
      })();
      return () => {
        avbruten = true;
      };
    }, [profil.id, forvaldMark]),
  );

  const matchning =
    val === NY && nyttNamn.trim() && marker
      ? marker.find((m) => namnNyckel(m.namn) === namnNyckel(nyttNamn))
      : undefined;

  const kanStarta =
    pagaende !== undefined &&
    !pagaende?.drev &&
    val !== null &&
    (val !== NY || nyttNamn.trim().length > 0);

  const starta = async () => {
    if (!kanStarta || sparar) {
      return;
    }
    setFel(null);
    setSparar(true);
    try {
      const db = await getDatabase();
      if (pagaende) {
        await avslutaJaktdag(db, pagaende.dag.id);
        setPagaende(null);
      }
      const jaktmarkId =
        val === NY ? (await hamtaEllerSkapaJaktmark(db, profil.id, nyttNamn)).id : (val as Uuid);
      const jaktdag = await skapaJaktdag(db, {
        profilId: profil.id,
        datum: idagVidMidnatt(),
        jaktmarkId,
        fore,
      });
      router.replace(`/jaktdag/${jaktdag.id}/valj-hund`);
      // Platsbehörighet frågas här, aldrig mitt i ett drev. Markens
      // position sparas inte här utan vid första drevet (src/utils/vader.ts):
      // jaktdagen startas ofta hemifrån (2026-12-23).
      void fragaOmPlats().then(() => synkaLasskarm(profil.id));
    } catch (e) {
      setFel(e instanceof Error ? e.message : "Kunde inte skapa jaktdagen. Försök igen.");
      setSparar(false);
    }
  };

  const fortsatt = () => {
    if (!pagaende) return;
    const { dag } = pagaende;
    router.replace(`/jaktdag/${dag.id}/${dag.aktivHundId ? "timer" : "valj-hund"}`);
  };

  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Skarm
        sidfot={
          <Knapp
            titel={pagaende ? "Avsluta den och starta ny" : "Starta jaktdag"}
            variant={pagaende ? "sekundar" : "primar"}
            onPress={starta}
            disabled={!kanStarta}
            laddar={sparar}
          />
        }
      >
        <View style={styles.topp}>
          <TillbakaKnapp />
          <View>
            <Txt variant="title1" accessibilityRole="header">
              Ny jaktdag
            </Txt>
            <Txt variant="body" farg="inkMuted">
              {new Date().toLocaleDateString("sv-SE", { weekday: "long", day: "numeric", month: "long" })}
            </Txt>
          </View>
        </View>

        {pagaende && (
          <View style={styles.lista}>
            <InlineBanner
              typ="info"
              text={
                pagaende.drev
                  ? `Jaktdagen på ${pagaende.dag.jaktmark} pågår och ett drev går. Stoppa drevet innan du startar en ny.`
                  : `Jaktdagen på ${pagaende.dag.jaktmark} pågår redan.`
              }
            />
            <Knapp titel="Fortsätt den" onPress={fortsatt} />
          </View>
        )}

        <View>
          <Etikett>JAKTMARK</Etikett>
          <View style={styles.lista}>
            {marker?.map((m) => (
              <SelectableCard
                key={m.id}
                typ="radio"
                titel={m.namn}
                undertitel={m.senastDatum ? `Senast ${formateraDag(m.senastDatum)}` : "Inte använd än"}
                vald={val === m.id}
                onPress={() => setVal(m.id)}
              />
            ))}
            {!!marker?.length && (
              <SelectableCard typ="radio" titel="Ny jaktmark" vald={val === NY} onPress={() => setVal(NY)} />
            )}
          </View>

          {val === NY && (
            <View style={styles.nytt}>
              <Falt
                etikett={marker?.length ? "Namn på ny jaktmark" : "Namn på jaktmarken"}
                value={nyttNamn}
                onChangeText={setNyttNamn}
                placeholder="T.ex. Storskogen"
                autoCapitalize="sentences"
                autoFocus={!!marker?.length}
                returnKeyType="done"
                onSubmitEditing={starta}
              />
              {matchning && (
                <Txt variant="caption" farg="inkMuted">
                  {matchning.namn} finns redan och används för jaktdagen.
                </Txt>
              )}
            </View>
          )}
        </View>

        <View>
          <Etikett>FÖRE (FRIVILLIGT)</Etikett>
          <View style={styles.chips}>
            {FORE_VAL.map((f) => (
              <ValChip
                key={f.varde}
                titel={f.titel}
                vald={fore === f.varde}
                hojd={48}
                onPress={() => {
                  setForeRord(true);
                  setFore((nu) => (nu === f.varde ? null : f.varde));
                }}
              />
            ))}
          </View>
        </View>

        {fel && <InlineBanner text={fel} typ="error" />}
      </Skarm>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  topp: { gap: avstand.s4 },
  lista: { gap: avstand.s2 },
  nytt: { marginTop: avstand.s3, gap: avstand.s2 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: avstand.s2 },
});
