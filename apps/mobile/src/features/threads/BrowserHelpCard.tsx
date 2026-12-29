import {
  secretRequestAnswerInput,
  secretRequestFailureMessage,
  type SecretRequestItem,
} from "@t3tools/client-runtime/secret-request";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { useNavigation } from "@react-navigation/native";
import { useGT, useMessages } from "gt-react-native";
import { useRef, useState } from "react";
import { Keyboard, View } from "react-native";

import { AppText as Text } from "../../components/ui/AppText";
import { Button } from "../../components/ui/Button";
import { useThreadServerBrowserTabs } from "../../state/preview";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";

/** Answers a browser card; resolves true once the server took the answer. */
export function useBrowserHelpAnswer(environmentId: EnvironmentId) {
  const m = useMessages();
  const answer = useAtomCommand(serverEnvironment.answerSecretRequest, {
    label: "answer browser request",
    reportFailure: false,
    reportDefect: false,
  });
  const inFlight = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async (
    item: Pick<SecretRequestItem, "id" | "threadId">,
    type: "done" | "decline",
  ): Promise<boolean> => {
    const input = secretRequestAnswerInput({ ...item, label: "" }, { type });
    if (input === null || inFlight.current) return false;
    inFlight.current = true;
    setSubmitting(true);
    setError(null);
    const result = await answer({ environmentId, input }).finally(() => {
      inFlight.current = false;
      setSubmitting(false);
    });
    if (result._tag === "Success") return true;
    if (!isAtomCommandInterrupted(result))
      setError(secretRequestFailureMessage(squashAtomCommandFailure(result), m));
    return false;
  };
  return { send, submitting, error };
}

export function BrowserHelpError(props: { readonly message: string | null }) {
  return props.message === null ? null : (
    <Text
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      className="font-sans text-sm text-danger-foreground"
    >
      {props.message}
    </Text>
  );
}

/** The agent waits while the user signs in on its browser tab. */
export function BrowserHelpCard(props: {
  readonly environmentId: EnvironmentId;
  readonly item: SecretRequestItem;
  readonly tabId: string;
}) {
  const gt = useGT();
  const navigation = useNavigation();
  const { item, tabId } = props;
  const { send, submitting, error } = useBrowserHelpAnswer(props.environmentId);
  const { tabs, loaded } = useThreadServerBrowserTabs({
    environmentId: props.environmentId,
    threadId: item.threadId,
    enabled: true,
  });
  const closed = loaded && !tabs.some((tab) => tab.tabId === tabId);
  return (
    <View className="mb-3 gap-3 rounded-[20px] border border-border bg-card-alt p-4">
      <View className="gap-1">
        <Text className="font-t3-bold text-base text-foreground" numberOfLines={2}>
          {gt`${{ site: item.label }} needs you`}
        </Text>
        <Text className="font-sans text-sm leading-5 text-foreground-muted" selectable>
          {closed ? gt`This browser tab has closed.` : item.reason}
        </Text>
      </View>
      <BrowserHelpError message={error} />
      <Button
        label={gt`Open browser`}
        tone="primary"
        fullWidth
        disabled={submitting || closed}
        onPress={() => {
          Keyboard.dismiss();
          navigation.navigate("ThreadBrowserPreview", {
            environmentId: props.environmentId,
            threadId: item.threadId,
            tabId,
            helpItemId: item.id,
          });
        }}
      />
      <Button
        label={gt`Not now`}
        tone="text"
        fullWidth
        disabled={submitting}
        onPress={() => void send(item, "decline")}
      />
    </View>
  );
}
