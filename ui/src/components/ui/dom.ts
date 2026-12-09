/** DOM helpers shared by the app's global key and mouse handling. */

/** an element the user types into (a text field or editable text): keys and right-clicks there belong to it */
export function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}
