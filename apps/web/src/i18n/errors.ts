import { ApiError } from "../lib/api.ts";
import type { Messages } from "./de.ts";

/** Error as returned by the Better Auth client. */
interface AuthError {
  status?: number;
  code?: string;
  message?: string;
}

/** Text for an error from our API or from Better Auth, in the current language. */
export function errorText(t: Messages, err: unknown, fallback = t.errors.generic): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "unauthorized":
        return t.errors.unauthorized;
      case "not_found":
        return t.errors.notFound;
      case "forbidden":
        return t.errors.forbidden;
      case "out_of_range":
        return t.errors.outOfRange(Number(err.params.min), Number(err.params.max));
      case "invalid_time":
        return t.errors.invalidTime;
      case "off_unavailable":
        return t.errors.offUnavailable;
      case "missing_profile":
        return t.errors.missingProfile;
      case "image_too_large":
        return t.errors.imageTooLarge;
      case "invalid_image":
        return t.errors.invalidImage;
      case "invalid_ingredient":
        return t.errors.invalidIngredient;
      case "food_in_use":
        return t.errors.foodInUse;
      case "shopping_booked":
        return t.shopping.alreadyBooked;
      case "receipt_duplicate":
      case "receipt_open_lines":
      case "receipt_done":
      case "price_recipe":
        return t.receipts.errors[err.code];
      case "vehicle_has_trips":
      case "vehicle_not_tax":
      case "trip_future":
      case "trip_before_start":
      case "trip_overlap":
      case "trip_order":
      case "trip_cancelled":
      case "reminder_done":
        return t.vehicles.errors[err.code];
      case "inventory_document_exists":
      case "task_done":
        return t.inventory.errors[err.code];
      case "csv_empty":
      case "csv_columns":
      case "portfolio_format":
      case "portfolio_account_mismatch":
      case "booking_imported":
        return t.budget.errors[err.code];
      case "stock_exists":
      case "stock_no_price":
        return t.stock.errors[err.code];
      case "invalid_barcode":
        return t.errors.invalidBarcode;
      case "invalid_input":
        return t.errors.invalidInput;
      case "backup_storage_unreachable":
        return t.errors.backupStorageUnreachable;
      case "invalid_apk":
        return t.errors.invalidApk;
      case "apk_wrong_package":
        return t.errors.apkWrongPackage;
      case "apk_debug_signed":
        return t.errors.apkDebugSigned;
      case "file_too_large":
        return t.errors.fileTooLarge;
      case "price_fetch_too_soon":
        return t.errors.priceFetchTooSoon;
      case "mfp_unrecognized":
        return t.imports.unrecognized;
      case "ai_not_configured":
      case "ai_refused":
      case "ai_unreadable":
      case "ai_invalid_key":
      case "ai_model_not_found":
      case "ai_rate_limited":
      case "ai_unreachable":
      case "ai_failed":
        return t.errors.ai[err.code];
    }
    if (err.code.startsWith("polar_")) return t.polar.errors[err.code] ?? fallback;
    if (err.code in t.bookingSource.errors) return t.bookingSource.errors[err.code as keyof typeof t.bookingSource.errors];
    if (err.code in t.paperless.errors) return t.paperless.errors[err.code as keyof typeof t.paperless.errors];
    if (err.code in t.off.errors) return t.off.errors[err.code as keyof typeof t.off.errors];
    if (err.code in t.calendar.errors) return t.calendar.errors[err.code as keyof typeof t.calendar.errors];
    return fallback;
  }

  const auth = err as AuthError | null;
  if (auth?.status === 429) return t.errors.tooManyRequests;
  switch (auth?.code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return t.errors.invalidCredentials;
    case "USER_ALREADY_EXISTS":
    case "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL":
      return t.errors.userExists;
    case "INVALID_PASSWORD":
      return t.errors.wrongPassword;
    case "PASSWORD_TOO_SHORT":
      return t.errors.passwordTooShort;
    case "SIGNUP_DISABLED":
      return t.errors.signupDisabled;
    case "SETUP_CODE_INVALID":
      return t.errors.setupCodeInvalid;
    case "LAST_ADMIN":
      return t.errors.lastAdmin;
    case "BANNED_USER":
      return t.errors.banned;
    case "INVALID_CODE":
    case "INVALID_BACKUP_CODE":
      return t.errors.invalidCode;
    case "ACCOUNT_TEMPORARILY_LOCKED":
    case "TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE":
      return t.errors.twoFactorLocked;
    case "INVALID_TWO_FACTOR_COOKIE":
      return t.errors.twoFactorExpired;
  }
  return fallback;
}
