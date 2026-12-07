import { useMutation } from "@tanstack/react-query";
import type { AiOdometerDto, AiPumpDto } from "@trackalizer/shared";
import { Alert } from "react-native";
import { errorText, useI18n } from "../../i18n/index.ts";
import { pickPhoto, type Photo } from "../../lib/photo.ts";
import { useSession } from "../../lib/session.tsx";
import { Button, ErrorText } from "../ui.tsx";

export type PhotoReadKind = "odometer" | "pump";
type Result<K extends PhotoReadKind> = K extends "odometer" ? AiOdometerDto : AiPumpDto;

/** Reads a dashboard or fuel pump photo with the AI. */
export function usePhotoRead<K extends PhotoReadKind>(kind: K, onRead: (r: Result<K>) => void) {
  const { api } = useSession();
  return useMutation({
    mutationFn: async (photo: Photo | "camera" | "gallery") => {
      const p = typeof photo === "string" ? await pickPhoto(photo, "photo") : photo;
      if (!p) return null;
      const image = { mediaType: "image/jpeg" as const, data: p.data };
      return (kind === "odometer" ? api.aiOdometer({ image }) : api.aiPump({ image })) as Promise<Result<K>>;
    },
    onSuccess: (r) => r && onRead(r),
  });
}

/** "Read from the dashboard" / "Photograph the fuel pump": camera or gallery, then the AI fills the fields. */
export function PhotoReadButton<K extends PhotoReadKind>({ kind, onRead }: { kind: K; onRead: (r: Result<K>) => void }) {
  const { t } = useI18n();
  const k = t.vehicles;
  const read = usePhotoRead(kind, onRead);
  return (
    <>
      <Button
        title={kind === "odometer" ? k.photoOdometer : k.photoPump}
        icon={kind === "odometer" ? "speed" : "local-gas-station"}
        variant="secondary"
        busy={read.isPending}
        onPress={() =>
          Alert.alert(kind === "odometer" ? k.photoOdometer : k.photoPump, undefined, [
            { text: t.common.cancel, style: "cancel" },
            { text: k.photoGallery, onPress: () => read.mutate("gallery") },
            { text: k.photoCamera, onPress: () => read.mutate("camera") },
          ])
        }
      />
      {read.error && <ErrorText>{errorText(t, read.error)}</ErrorText>}
    </>
  );
}
