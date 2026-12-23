import { StyleSheet, useWindowDimensions, View } from "react-native";
import { Txt } from "@/components/ui/Txt";
import { formateraTid } from "@/hooks/useElapsedTime";
import { avstand } from "@/theme/tokens";

interface TimerDisplayProps {
  sekunder: number;
  pagar: boolean;
  /** Ersätter "Drevet pågår"/"Redo att starta", t.ex. "Söker 12:34" eller "Tappt 2:13". */
  status?: string | null;
}

/** Drevtiden i timer-numeral med tabulära siffror. */
export function TimerDisplay({ sekunder, pagar, status }: TimerDisplayProps) {
  const { height } = useWindowDimensions();
  // Mindre siffror och luft på små skärmar (2026-12-23), se timer.tsx.
  const liten = height < 700 ? styles.siffrorSma : height < 900 ? styles.siffrorMellan : null;
  return (
    <View style={[styles.container, liten && styles.tat]} accessibilityRole="timer">
      <Txt variant="timerNumeral" style={liten} farg={pagar ? "ink" : "inkMuted"} adjustsFontSizeToFit numberOfLines={1}>
        {formateraTid(sekunder)}
      </Txt>
      <Txt variant={status ? "bodyStrong" : "caption"} farg={status ? "ink" : "inkMuted"}>
        {status ?? (pagar ? "Drevet pågår" : "Redo att starta")}
      </Txt>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { alignItems: "center", gap: avstand.s4 },
  tat: { gap: avstand.s1 },
  siffrorMellan: { fontSize: 80, lineHeight: 84 },
  siffrorSma: { fontSize: 60, lineHeight: 64 },
});
