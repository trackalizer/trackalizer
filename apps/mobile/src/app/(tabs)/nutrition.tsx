import { useLocalSearchParams, useRouter } from "expo-router";
import { View } from "react-native";
import { DiaryView } from "../../components/nutrition/DiaryView.tsx";
import { FoodsView } from "../../components/nutrition/FoodsView.tsx";
import { PeriodView } from "../../components/nutrition/PeriodView.tsx";
import { Segmented } from "../../components/ui.tsx";
import { useI18n } from "../../i18n/index.ts";

type Tab = "diary" | "period" | "foods";

/**
 * Nutrition area: diary, history (week/month) and own foods behind a switch at the top. The choice
 * lives in the route (`tab`, `date`), so the overview and the history can open a specific day.
 */
export default function NutritionScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const param = useLocalSearchParams<{ tab?: string }>().tab;
  const tab: Tab = param === "period" || param === "foods" ? param : "diary";

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 14, paddingTop: 10 }}>
        <Segmented
          stretch
          value={tab}
          options={[
            { value: "diary", label: t.nutrition.diary },
            { value: "period", label: t.nutrition.period },
            { value: "foods", label: t.nutrition.foods },
          ]}
          onChange={(v) => router.setParams({ tab: v })}
        />
      </View>
      <View style={{ flex: 1 }}>{tab === "diary" ? <DiaryView /> : tab === "period" ? <PeriodView /> : <FoodsView />}</View>
    </View>
  );
}
