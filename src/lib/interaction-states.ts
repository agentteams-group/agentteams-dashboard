/**
 * One shared way to write the five interaction states (plan v3 A-5).
 *
 * Something "usable" must show its state at five moments: hover, active (pressed),
 * focus-visible (keyboard focus), disabled, and busy (loading / aria-busy).
 * The `Button` primitive already has hover / focus-visible / disabled and lacks pressed and "busy"; clickable surfaces
 * that build their own className, such as room items and task cards, each have a different subset. The most common result is that keyboard users
 * Tab onto them and can't see where focus is (room items only have `hover:bg-accent` + framer's whileTap).
 *
 * So the five states a "clickable surface" should carry are gathered in one place here; style values still use theme variables
 * (`--ring` / `--background`) without changing any color convention; `Button`'s focus ring and this one
 * are the same (`ring-ring/50` + 3px), looking identical wherever focus comes from.
 */

/**
 * For clickable surfaces other than `Button`, the four states besides hover (pressed, keyboard focus, disabled, busy).
 *
 * Split out because a selected state usually brings its own background (the current room is a light emerald): colliding with the generic
 * `hover:bg-accent` on one element, which one wins depends on stylesheet order — invisible and impossible to tune.
 * Hover is written by the caller as "change background only when not selected".
 */
export const INTERACTIVE_STATES_CLASS = [
  // Only color and displacement animate; transition duration is the same order as Button's transition-all.
  'transition-[background-color,border-color,box-shadow,transform] duration-150',
  // Pressed: same as Button's active, a 1px settle-back.
  'active:translate-y-px active:duration-75',
  // Keyboard focus: the same focus ring as Button (--ring, 3px; needs an offset to be visible on glass backgrounds).
  'outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1 focus-visible:ring-offset-background',
  // Disabled: no pointer response, plus a recognizable fade.
  'disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50',
  // Busy: the cursor first says "your click worked, it just isn't finished", so users don't click repeatedly.
  'aria-busy:cursor-progress',
].join(' ');

/**
 * The full five states (including hover background change), for clickable surfaces with no concept of selection.
 */
export const INTERACTIVE_SURFACE_CLASS = [
  INTERACTIVE_STATES_CLASS,
  // Hover
  'hover:bg-accent hover:text-accent-foreground',
].join(' ');

/**
 * Five states for clickable cards (task cards, project cards).
 *
 * Card feedback lives in displacement and border; it can't swap the background like a row: the `glass-card` background is
 * `--card-glass` (translucent + frosted glass), and once hover switches to `--accent` the glass texture vanishes.
 * `.hover-lift` only provides hover lift, with no keyboard focus / pressed / disabled, and the task card itself is a
 * `div`: the keyboard can't reach it at all and Tab shows no focus location — that is the part to fix.
 */
export const INTERACTIVE_CARD_CLASS = [
  'cursor-pointer transition-[transform,box-shadow,border-color] duration-200',
  // Hover: lift 2px, matching `.hover-lift`; only for those who accept motion (motion-safe).
  'motion-safe:hover:-translate-y-0.5 motion-safe:hover:shadow-[var(--elevation-card)]',
  // Pressed: sit back to the original position, shorter than hover.
  'active:translate-y-0 active:duration-75',
  // Keyboard focus: the same focus ring as Button.
  'outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-offset-1 focus-visible:ring-offset-background',
  // Disabled / busy: cards have no native disabled, so use the aria pair.
  'aria-disabled:pointer-events-none aria-disabled:opacity-50 aria-busy:cursor-progress',
].join(' ');

/**
 * Selected state of a clickable surface (current room, selected worker, expanded task card).
 *
 * Uses emerald rather than `--primary`: on this machine `--primary` is near-black / near-white (yellow in the high-contrast
 * theme), which would change the selected background entirely; emerald is the accent this product has used all along (the own side
 * of message bubbles and room icons use it). A-1 converged the six run-status colors, not the brand accent.
 */
export const SELECTED_SURFACE_CLASS = 'bg-emerald-500/10 border-emerald-500/30';

/**
 * Give a div button keyboard semantics: both Enter and Space trigger (Space also needs preventDefault,
 * otherwise the page scrolls first). Usage:
 * `onKeyDown={handleActivate(onClick)}`, together with `role="button" tabIndex={0}`.
 */
export function handleActivate(onClick: () => void) {
  return function HandleActivate(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Enter' && event.key !== ' ' && event.key !== 'Spacebar') return;
    // Space on a scroll container pages by default; take over from the browser here.
    event.preventDefault();
    onClick();
  };
}
