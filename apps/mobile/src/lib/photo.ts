import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

export interface Photo {
  /** Local file, for the preview. */
  uri: string;
  /** JPEG as base64, for the AI request. */
  data: string;
}

/**
 * Size sent to the AI. Photos: 1568 px on the longer side – more detail does not help and only costs tokens.
 * Screenshots ("screenshot"): tall images with small text, so up to the provider's maximum
 * (2576 px on the longer side, 3.75 megapixels) – a 1080×3819 app screenshot stays legible.
 */
const LIMITS = {
  photo: { maxSide: 1568, maxPixels: Infinity },
  screenshot: { maxSide: 2576, maxPixels: 3_750_000 },
  /** Photos kept for Open Food Facts: enough detail for others to read the label. */
  off: { maxSide: 2000, maxPixels: Infinity },
} as const;

/**
 * Takes a photo (system camera) or picks one from the gallery and scales it for an AI request;
 * null when cancelled or the camera permission was refused.
 */
export async function pickPhoto(source: "camera" | "gallery", kind: PhotoKind = "photo"): Promise<Photo | null> {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ["images"], quality: 1 };
  if (source === "camera" && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return null;
  const result = source === "camera" ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
  const asset = result.canceled ? null : result.assets[0];
  return asset ? preparePhoto(asset.uri, kind, asset.width, asset.height) : null;
}

export type PhotoKind = keyof typeof LIMITS;

/** Scales a local image (picked or shared from another app) for an AI request; size read if not given. */
export async function preparePhoto(uri: string, kind: PhotoKind, width?: number, height?: number): Promise<Photo> {
  const ctx = ImageManipulator.manipulate(uri);
  if (!width || !height) {
    const probe = await ImageManipulator.manipulate(uri).renderAsync();
    width = probe.width;
    height = probe.height;
  }
  const { maxSide, maxPixels } = LIMITS[kind];
  const scale = Math.min(1, maxSide / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
  if (scale < 1) ctx.resize({ width: Math.round(width * scale), height: Math.round(height * scale) });
  const image = await ctx.renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85, base64: true });
  return { uri: saved.uri, data: saved.base64! };
}
