import { useState } from "react";
import { Button, TextInput, View } from "react-native";
import { ThemedText } from "@/components/themed-text";
import { ThemedView } from "@/components/themed-view";
import { OPENAI_REALTIME_BASE_URL } from "@/services/api/types";
import { isBrokerOrigin, openAIRealtimeService } from "@/services/voice/openAIRealtimeService";

export function BrokerUnlock({ onUnlock }: { onUnlock: () => void }) {
  const [token, setToken] = useState("");
  const valid = /^[!-~]{32,256}$/.test(token.trim()) && !token.trim().startsWith("sk-");

  return (
    <ThemedView style={{ flex: 1, justifyContent: "center", padding: 28 }}>
      <ThemedText type="title">Case</ThemedText>
      {isBrokerOrigin(OPENAI_REALTIME_BASE_URL) ? (
        <View style={{ gap: 16, marginTop: 24 }}>
          <ThemedText>{OPENAI_REALTIME_BASE_URL}</ThemedText>
          <ThemedText>
            Enter your private broker token only if you trust this server.
            Use 32–256 printable characters without spaces. Never enter an OpenAI key.
          </ThemedText>
          <TextInput
            accessibilityLabel="Broker token"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            importantForAutofill="noExcludeDescendants"
            style={{ padding: 12, backgroundColor: "white", color: "black", borderRadius: 8 }}
            value={token}
            onChangeText={setToken}
          />
          <Button title="Continue" disabled={!valid} onPress={() => {
            openAIRealtimeService.setSessionToken(token);
            setToken("");
            onUnlock();
          }} />
        </View>
      ) : (
        <ThemedText>Set EXPO_PUBLIC_CASE_REALTIME_URL to your HTTPS broker origin and rebuild.</ThemedText>
      )}
    </ThemedView>
  );
}
