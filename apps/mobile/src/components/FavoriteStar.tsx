import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable } from "react-native";
import { useI18n } from "../i18n/index.ts";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { Icon } from "./ui.tsx";

/** Star that marks a food as favourite (shown in the "Favoriten" list when adding). */
export function FavoriteStar({ foodId, initial }: { foodId: string; initial: boolean }) {
  const { t } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const queryClient = useQueryClient();
  const [favorite, setFavorite] = useState(initial);
  const toggle = useMutation({
    mutationFn: (next: boolean) => api.setFavorite(foodId, next),
    onMutate: (next) => setFavorite(next),
    onError: (_e, next) => setFavorite(!next),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ["foods"] });
      void queryClient.invalidateQueries({ queryKey: ["food", foodId] });
    },
  });
  return (
    <Pressable
      onPress={() => toggle.mutate(!favorite)}
      hitSlop={12}
      accessibilityRole="button"
      accessibilityLabel={favorite ? t.favorites.remove : t.favorites.add}
    >
      <Icon name={favorite ? "star" : "star-border"} size={26} color={favorite ? c.warn : c.muted} />
    </Pressable>
  );
}
