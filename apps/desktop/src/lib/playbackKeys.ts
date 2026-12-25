/** Elements where Space must keep its native meaning (typing, opening a list, activating a focused control). */
const NATIVE_SPACE = "input:not([type=range]), textarea, select, [contenteditable=''], [contenteditable=true], [role=textbox], [role=combobox]";
const ACTIVATES_ON_SPACE = "button, [role=button], [role=checkbox], [role=radio], [role=switch], [role=tab], [role=menuitem], a[href], summary";

export function spaceTogglesPlayback(target: Element): boolean {
  if (target.closest(NATIVE_SPACE) !== null) return false;
  const control = target.closest(ACTIVATES_ON_SPACE);
  if (control === null) return true;
  try {
    return !control.matches(":focus-visible");
  } catch {
    // An engine without :focus-visible: never steal Space from a focused control.
    return false;
  }
}
