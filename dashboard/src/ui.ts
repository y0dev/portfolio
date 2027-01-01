export const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--dr-amber-deep)]";
export const BUTTON = `rounded-md border border-dr-border px-3 py-1.5 text-sm text-dr-text enabled:hover:bg-dr-hover disabled:opacity-50 aria-pressed:bg-dr-hover aria-pressed:font-semibold ${FOCUS}`;
export const PRIMARY = `rounded-md px-4 py-1.5 text-sm font-semibold bg-[var(--dr-amber)] text-[oklch(17%_0.01_72)] enabled:hover:brightness-110 disabled:opacity-50 ${FOCUS}`;
export const DANGER = `rounded-md px-3 py-1.5 text-sm font-semibold bg-red-700 text-white enabled:hover:bg-red-800 disabled:opacity-50 ${FOCUS}`;
export const INPUT = `w-full rounded-md border border-dr-border bg-transparent px-3 py-2 text-sm text-dr-text ${FOCUS}`;
export const LINK = `underline ${FOCUS}`;
