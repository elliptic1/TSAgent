import { useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";

import { AppBar } from "../../components/ui/AppBar";
import type { AppBarAction, AppBarProps } from "../../components/ui/AppBar.types";
import { resetAndroidWorkspace } from "../../lib/android-workspace-navigation";
import { useAppUpdateAction } from "../app-update/useAppUpdateAction";
import { useAdaptiveWorkspaceLayout } from "../layout/adaptive-workspace-context";

/**
 * The Assistant's chat is the phone's first screen, so its bar switches to the thread list instead
 * of going back. The switch comes right before usage and the overflow menu, which puts it where the
 * list's bar has the button back, and other menus join the overflow to keep it there.
 */
export function AssistantAppBar(props: AppBarProps) {
  const gt = useGT();
  const navigation = useNavigation();
  const { layout } = useAdaptiveWorkspaceLayout();
  const appUpdate = useAppUpdateAction();
  // Split view shows the list, with its own buttons, beside the chat.
  if (layout.usesSplitView) return <AppBar {...props} />;

  const threads: AppBarAction = {
    accessibilityLabel: gt`Threads`,
    icon: "list.bullet.indent",
    prominent: true,
    alwaysVisible: true,
    onPress: () => resetAndroidWorkspace(navigation),
  };
  const update: AppBarAction[] = appUpdate
    ? [{ ...appUpdate, alwaysVisible: appUpdate.prominent, overflowOnly: !appUpdate.prominent }]
    : [];
  const menuItems = (props.menus ?? [])
    .flatMap((menu) => menu.items)
    .flatMap((item): AppBarAction[] =>
      "items" in item
        ? []
        : [
            {
              accessibilityLabel: item.title,
              icon: "ellipsis",
              selected: item.selected,
              disabled: item.disabled,
              overflowOnly: true,
              onPress: item.onPress,
            },
          ],
    );
  return (
    <AppBar
      {...props}
      onBackToList={undefined}
      actions={[...update, threads, ...(props.actions ?? []), ...menuItems]}
      menus={undefined}
    />
  );
}
