import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { FoodDto } from "@trackalizer/shared";
import { useState } from "react";
import { useI18n } from "../i18n/index.tsx";
import { api } from "../lib/api.ts";
import { Icon } from "./Icon.tsx";

/** Star that marks a food as favourite; updates at once and reverts if saving fails. */
export function FavoriteButton({ food }: { food: FoodDto }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [favorite, setFavorite] = useState(food.favorite);
  const toggle = useMutation({
    mutationFn: (next: boolean) => api.setFavorite(food.id, next),
    onMutate: (next) => setFavorite(next),
    onError: (_err, next) => setFavorite(!next),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["foods"] }),
  });

  return (
    <button
      type="button"
      className={`shrink-0 rounded-md p-1 hover:bg-stone-100 dark:hover:bg-stone-800 ${favorite ? "text-amber-500" : "text-stone-400"}`}
      aria-pressed={favorite}
      aria-label={favorite ? t.foods.unfavorite : t.foods.favorite}
      title={favorite ? t.foods.unfavorite : t.foods.favorite}
      onClick={() => toggle.mutate(!favorite)}
    >
      <Icon name={favorite ? "star_fill" : "star"} />
    </button>
  );
}
