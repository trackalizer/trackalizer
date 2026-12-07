import type { FoodDto, OffCaseDto, OffPhotoKind } from "@trackalizer/shared";
import { useQueryClient } from "@tanstack/react-query";
import * as SecureStore from "expo-secure-store";
import { Alert } from "react-native";
import type { Messages } from "../i18n/de.ts";
import type { Api } from "./api.ts";
import { pickPhoto } from "./photo.ts";

export const OFF_CASES_QUERY = ["off", "cases"] as const;
const SNOOZE_KEY = "offPhotoSnooze";
const SNOOZE_DAYS = 30;

/** Photos of a case that are still wanted: required or recommended, neither ours nor at OFF. */
export function missingPhotos(c: OffCaseDto): OffPhotoKind[] {
  if (c.status !== "open") return [];
  return c.photos.filter((p) => (p.need === "required" || p.need === "recommended") && !p.ours && !p.atOff).map((p) => p.kind);
}

async function snoozed(): Promise<Record<string, number>> {
  try {
    return JSON.parse((await SecureStore.getItemAsync(SNOOZE_KEY)) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

async function snooze(foodId: string): Promise<void> {
  const now = Date.now();
  // Keep only running snoozes
  const map = Object.fromEntries(Object.entries(await snoozed()).filter(([, until]) => until > now));
  map[foodId] = now + SNOOZE_DAYS * 86_400_000;
  await SecureStore.setItemAsync(SNOOZE_KEY, JSON.stringify(map));
}

/** Progress of photo uploads, for a status line. */
export type OffUploadState =
  | { state: "uploading"; kind: OffPhotoKind; index: number; total: number }
  | { state: "done"; saved: number }
  | { state: "failed" }
  | null;

/**
 * Takes one photo for a case with the camera and uploads it; false when cancelled.
 * `onUploading` runs once the photo is taken, while it goes to the server.
 */
export async function takeOffPhoto(api: Api, foodId: string, kind: OffPhotoKind, onUploading?: () => void): Promise<boolean> {
  const photo = await pickPhoto("camera", "off");
  if (!photo) return false;
  onUploading?.();
  await api.saveOffPhoto(foodId, { kind, image: { mediaType: "image/jpeg", data: photo.data } });
  return true;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * After a scan: when Open Food Facts still needs photos of this own food, asks for them while the
 * product is at hand ("Not now" stays quiet for 30 days); shows the upload in `onProgress`, then
 * goes on. Resolves when done, so the scanner stays paused meanwhile.
 */
export function useOffPhotoPrompt(api: Api, t: Messages, onProgress: (s: OffUploadState) => void = () => {}) {
  const qc = useQueryClient();
  return async (food: FoodDto, next: () => void): Promise<void> => {
    if (!food.mine || food.source !== "own" || !food.barcode) return next();
    let cases: OffCaseDto[];
    try {
      cases = await qc.fetchQuery({ queryKey: OFF_CASES_QUERY, queryFn: () => api.offCases(), staleTime: 60_000 });
    } catch {
      return next();
    }
    const c = cases.find((x) => x.foodId === food.id);
    const missing = c ? missingPhotos(c) : [];
    if (!missing.length || ((await snoozed())[food.id] ?? 0) > Date.now()) return next();
    const o = t.off;
    const take = await new Promise<boolean>((resolve) =>
      Alert.alert(
        o.promptTitle,
        o.promptText(missing.map((k) => o.photoKinds[k]).join(", ")),
        [
          { text: o.notNow, style: "cancel", onPress: () => resolve(false) },
          { text: o.takePhotos, onPress: () => resolve(true) },
        ],
        { cancelable: true, onDismiss: () => resolve(false) },
      ),
    );
    if (!take) {
      await snooze(food.id).catch(() => undefined);
      return next();
    }
    let saved = 0;
    try {
      for (const [i, kind] of missing.entries()) {
        if (!(await takeOffPhoto(api, food.id, kind, () => onProgress({ state: "uploading", kind, index: i + 1, total: missing.length })))) break;
        saved++;
      }
      onProgress(saved ? { state: "done", saved } : null);
      if (saved) await pause(1200);
    } catch {
      // The scan goes on; the list shows what is still missing
      onProgress({ state: "failed" });
      await pause(2500);
    }
    onProgress(null);
    void qc.invalidateQueries({ queryKey: OFF_CASES_QUERY });
    next();
  };
}
