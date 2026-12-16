// the side panel's tabs: Task (Match, Hand in, Explain), Shape (points, weights, knots, reset), Explore (math views).
// Accessible tabs: role="tab" buttons with aria-selected and aria-controls, Left/Right/Home/End move between them.
// A pure helper first (tested in panelTabs.test.ts), then the DOM part.

export type PanelTab = 'task' | 'shape' | 'explore';

// the tab a key moves to from index i of count tabs, or undefined for any other key
export function tabFromKey(key: string, i: number, count: number): number | undefined {
  if (key === 'ArrowRight') return (i + 1) % count;
  if (key === 'ArrowLeft') return (i - 1 + count) % count;
  if (key === 'Home') return 0;
  if (key === 'End') return count - 1;
  return undefined;
}

export class PanelTabs {
  onShow?: (tab: PanelTab) => void; // after a tab became visible (e.g. redraw canvases that had no size)
  private tabs: HTMLButtonElement[];
  private current: PanelTab = 'task';

  constructor(list: HTMLElement) {
    this.tabs = [...list.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    this.tabs.forEach((tab, i) => {
      tab.addEventListener('click', () => this.show(tab.dataset.tab as PanelTab));
      tab.addEventListener('keydown', (e) => {
        const next = tabFromKey(e.key, i, this.tabs.length);
        if (next === undefined) return;
        e.preventDefault();
        this.show(this.tabs[next].dataset.tab as PanelTab);
        this.tabs[next].focus();
      });
    });
    this.show('task');
  }

  get active(): PanelTab {
    return this.current;
  }

  show(name: PanelTab): void {
    this.current = name;
    for (const tab of this.tabs) {
      const on = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', String(on));
      tab.tabIndex = on ? 0 : -1; // one Tab stop for the whole list; arrows move inside it
      document.getElementById(tab.getAttribute('aria-controls')!)!.hidden = !on;
    }
    this.onShow?.(name);
  }
}
