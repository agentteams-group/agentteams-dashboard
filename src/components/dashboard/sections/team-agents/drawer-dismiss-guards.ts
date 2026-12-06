'use client';

/**
 * Dismiss guards when a real drawer coexists with section dialogs (single implementation).
 *
 * Background: the drawer uses `modal={false}` (a real drawer, non-modal), and Radix's DismissableLayer
 * would dismiss the drawer too on "dialog grabbing focus / click / interaction". The workbench dual right column and
 * the card edit drawer have the same shape, so the guard is extracted here and shared (no separate copies).
 *
 * Semantics: `locked` = whether a section dialog is open; while open, block the three kinds of outside dismiss;
 * after the dialog closes, restore default behavior (clicking outside the drawer still closes it).
 */
export function drawerDismissGuards(locked: boolean) {
  const guard = (event: { preventDefault: () => void }) => {
    if (locked) event.preventDefault();
  };
  return { onInteractOutside: guard, onPointerDownOutside: guard, onFocusOutside: guard };
}
