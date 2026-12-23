import { useState } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import { DATABASE_NAME } from "@/db/client";
import { useSystemFarger } from "@/theme/TemaContext";

/**
 * Visas om databasen inte går att öppna (2026-12-23). Förut blev det en tom
 * skärm utan väg vidare. Ligger utanför temat och profilen, som kommer ur
 * samma databas.
 */
export function DatabasFel({ onForsok }: { onForsok: () => void }) {
  const f = useSystemFarger();
  const [delfel, setDelfel] = useState(false);

  const dela = async () => {
    try {
      const fil = new File(Paths.document, "SQLite", DATABASE_NAME);
      await Sharing.shareAsync(fil.uri, { dialogTitle: "Spara en kopia av databasen" });
    } catch {
      setDelfel(true);
    }
  };

  const knapp = (titel: string, onPress: () => void) => (
    <Pressable accessibilityRole="button" onPress={onPress} style={[styles.knapp, { backgroundColor: f.surface300 }]}>
      <Text style={[styles.text, { color: f.ink }]}>{titel}</Text>
    </Pressable>
  );

  return (
    <View style={[styles.sida, { backgroundColor: f.surface100 }]}>
      <Text style={[styles.rubrik, { color: f.ink }]}>Appen kunde inte öppna databasen</Text>
      <Text style={[styles.text, { color: f.ink }]}>
        Dina uppgifter ligger kvar i telefonen. Radera inte appen.
      </Text>
      {knapp("Försök igen", onForsok)}
      {Platform.OS !== "web" && knapp("Spara en kopia av databasen", dela)}
      {delfel && <Text style={[styles.text, { color: f.signal }]}>Kopian kunde inte delas.</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  sida: { flex: 1, justifyContent: "center", padding: 24, gap: 16 },
  rubrik: { fontSize: 22, fontWeight: "700", textAlign: "center" },
  text: { fontSize: 17, textAlign: "center" },
  knapp: { minHeight: 56, borderRadius: 14, justifyContent: "center", padding: 12 },
});
