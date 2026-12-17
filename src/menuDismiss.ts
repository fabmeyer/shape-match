// A toolbar drop-down (<details class="toolbar-menu">, the Show menu) closes like a normal menu (#14):
// on a press anywhere outside it, and on Escape. A press outside still does what it does (turn the view,
// select a point); Escape only closes the menu, so it doesn't also clear the selection while a menu is open.

export type MenuAction = 'close' | 'keep';

// what an event does to an open menu; inside: the event's target is part of the menu
export function menuAction(open: boolean, event: { type: string; key?: string }, inside: boolean): MenuAction {
  if (!open) return 'keep';
  if (event.type === 'keydown') return event.key === 'Escape' ? 'close' : 'keep';
  if (event.type === 'pointerdown') return inside ? 'keep' : 'close';
  return 'keep';
}

export function dismissMenusOutside(menus: HTMLDetailsElement[]): void {
  // capture: before the canvas and the other key handlers see the event
  window.addEventListener('pointerdown', (e) => {
    for (const menu of menus) {
      if (menuAction(menu.open, e, menu.contains(e.target as Node)) === 'close') menu.open = false;
    }
  }, true);
  window.addEventListener('keydown', (e) => {
    const open = menus.filter((menu) => menuAction(menu.open, e, false) === 'close');
    if (open.length === 0) return;
    for (const menu of open) {
      menu.open = false;
      menu.querySelector('summary')?.focus();
    }
    e.stopPropagation(); // Escape closes the menu and does nothing else
  }, true);
}
