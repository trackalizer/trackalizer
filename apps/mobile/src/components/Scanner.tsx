import { useMutation } from "@tanstack/react-query";
import type { FoodDto } from "@trackalizer/shared";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { ApiError } from "../lib/api.ts";
import { errorText, useI18n } from "../i18n/index.ts";
import { useOffPhotoPrompt, type OffUploadState } from "../lib/off.ts";
import { OffUploadStatus } from "./OffUploadStatus.tsx";
import { useSession } from "../lib/session.tsx";
import { useTheme } from "../lib/theme.ts";
import { Body, Button, ErrorText, Muted } from "./ui.tsx";

/**
 * Camera barcode scanner (EAN/UPC); looks the product up and hands it on – for an own food that
 * Open Food Facts still needs photos of, it asks for them first.
 */
export function Scanner({ onFound, onUnknown }: { onFound: (food: FoodDto) => void; onUnknown: (barcode: string) => void }) {
  const { t, lang } = useI18n();
  const c = useTheme();
  const { api } = useSession();
  const [permission, requestPermission] = useCameraPermissions();
  const busy = useRef(false);
  const [upload, setUpload] = useState<OffUploadState>(null);
  const offPrompt = useOffPhotoPrompt(api, t, setUpload);

  const lookup = useMutation({
    mutationFn: (code: string) => api.foodByBarcode(code, lang),
    // Awaited, so the camera stays paused while photos for Open Food Facts are taken
    onSuccess: (food) => offPrompt(food, () => onFound(food)),
    onSettled: () => {
      busy.current = false;
    },
  });

  if (!permission) return <ActivityIndicator />;
  if (!permission.granted) {
    return (
      <View style={{ gap: 12 }}>
        <Body>{t.scan.permission}</Body>
        <Button title={t.scan.allow} icon="photo-camera" onPress={() => void requestPermission()} />
      </View>
    );
  }

  const failed = lookup.error;
  const notFound = failed instanceof ApiError && failed.status === 404;
  return (
    <View style={{ gap: 12 }}>
      {!failed && (
        <View style={{ height: 320, borderRadius: 12, overflow: "hidden", borderWidth: 2, borderColor: c.brand }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e"] }}
            onBarcodeScanned={({ data }) => {
              if (busy.current || lookup.isPending) return;
              busy.current = true;
              lookup.mutate(data);
            }}
          />
        </View>
      )}
      {upload ? <OffUploadStatus status={upload} /> : lookup.isPending ? <ActivityIndicator color={c.brand} /> : !failed && <Muted>{t.scan.hint}</Muted>}
      {failed && (
        <>
          <ErrorText>{notFound ? t.scan.notFound(lookup.variables ?? "") : errorText(t, failed)}</ErrorText>
          {notFound && lookup.variables && (
            <Button title={t.scan.create} icon="add" onPress={() => onUnknown(lookup.variables!)} />
          )}
          <Button title={t.scan.again} icon="qr-code-scanner" variant="secondary" onPress={() => lookup.reset()} />
        </>
      )}
    </View>
  );
}
