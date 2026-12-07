/** Round profile picture; initials of the name when there is no photo. */
export function Avatar({ name, image, className = "size-8 text-xs" }: { name: string; image?: string | null; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
  return image ? (
    <img src={image} alt="" className={`shrink-0 rounded-full object-cover ${className}`} />
  ) : (
    <span
      aria-hidden
      className={`inline-flex shrink-0 items-center justify-center rounded-full bg-brand-700 font-semibold text-white ${className}`}
    >
      {initials || "?"}
    </span>
  );
}
