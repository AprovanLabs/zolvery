// Lets another way of working the page, such as voice, choose from a closed menu.

export interface ClosedMenu {
  labels: string[];
  choose(i: number): void;
}

const menus = new WeakMap<Element, ClosedMenu>();

/** Registers the choices behind a menu's control. Returns the way to forget them. */
export function menuAt(control: Element, menu: ClosedMenu) {
  menus.set(control, menu);
  return () => void menus.delete(control);
}

export const menuOf = (control: Element) => menus.get(control) ?? null;
