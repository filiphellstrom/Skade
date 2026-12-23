import { ActivityIndicator, StyleSheet, View } from "react-native";
import { useFarger } from "@/theme/TemaContext";
import { Txt } from "./Txt";

/** Snurran medan en skärm läser, eller ett fel om läsningen misslyckades. */
export function Laddning({ fel }: { fel: boolean }) {
  const f = useFarger();
  return (
    <View style={[styles.sida, { backgroundColor: f.surface100 }]}>
      {fel ? (
        <Txt variant="body" style={styles.text}>
          Kunde inte läsa uppgifterna. Byt flik och försök igen.
        </Txt>
      ) : (
        <ActivityIndicator size="large" color={f.brand} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sida: { flex: 1, justifyContent: "center", alignItems: "center", padding: 24 },
  text: { textAlign: "center" },
});
