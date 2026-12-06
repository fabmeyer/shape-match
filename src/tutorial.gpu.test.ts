import { afterEach, describe, expect, it } from 'vitest';
import { Game } from './game.ts';
import { allTasks } from './target.ts';
import { Tutorial } from './tutorial.ts';
import type { ProgressStorage } from './progress.ts';

function fixture() {
  const root = document.createElement('div');
  root.innerHTML = `
    <section id="titleScreen"><button id="titlePlay"></button><button id="titleTutorial"></button></section>
    <section id="boardScreen"><ol id="boardPath"></ol></section>
    <section id="orderScreen"><h2 id="orderTitle"></h2><p id="orderText"></p><p id="orderBest"></p>
      <button id="orderStart"></button><button id="orderBack"></button></section>
    <section id="resultScreen"></section><button id="toBoard"></button>
    <section id="tutorial" hidden><p id="tutorialProgress"></p><h2 id="tutorialTitle"></h2><p id="tutorialText"></p>
      <div id="tutorialWeight" hidden><svg><path id="tutorialCurve"></path></svg><button id="tutorialWeightButton"></button></div>
      <button id="tutorialBack"></button><button id="tutorialNext"></button><button id="tutorialSkip"></button>
    </section>`;
  document.body.append(root);
  return root;
}

function storage(initial: Record<string, string> = {}): ProgressStorage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
  };
}

const click = (id: string) => (document.getElementById(id) as HTMLButtonElement).click();

afterEach(() => {
  document.body.querySelectorAll('[data-tutorial-test]').forEach((el) => el.remove());
});

describe('tutorial and game flow', () => {
  it('offers the tutorial to existing players, preserves edits on skip, and replays without deleting progress', () => {
    const root = fixture();
    root.dataset.tutorialTest = '';
    const original = JSON.stringify({ best: { level1: { stars: 2, match: 90 } }, hintUsed: {} });
    const store = storage({ 'shape-match/progress/v1': original });
    const tutorial = new Tutorial(store, () => { throw new Error('storage failed'); });
    let surface = 0;
    let loads = 0;
    const game = new Game(allTasks(), {
      loadTask: () => { surface = 0; loads++; },
      showBest: () => {},
      shouldOfferTutorial: () => tutorial.shouldOffer(),
      startTutorial: () => tutorial.start(),
      dismissTutorial: () => tutorial.dismiss(),
    }, store);
    game.showTitle();
    click('titlePlay');
    expect(document.getElementById('tutorial')!.hidden).toBe(false);
    surface = 7;
    click('tutorialSkip');
    expect(surface).toBe(7);
    expect(store.getItem('shape-match/tutorial/v1')).toBe('seen');
    expect(store.getItem('shape-match/progress/v1')).toBe(original);
    game.showTitle();
    click('titlePlay');
    expect(document.getElementById('boardScreen')!.hidden).toBe(false);
    game.showTitle();
    click('titleTutorial');
    expect(loads).toBe(2);
    expect(surface).toBe(0);
    expect(document.getElementById('tutorial')!.hidden).toBe(false);
    expect(store.getItem('shape-match/progress/v1')).toBe(original);
  });

  it('records tutorial completion only after a guided Hand-in and retains normal game progress', () => {
    const root = fixture();
    root.dataset.tutorialTest = '';
    const store = storage();
    const tutorial = new Tutorial(store, () => { throw new Error('storage failed'); });
    const tasks = allTasks();
    const game = new Game(tasks, {
      loadTask: () => {},
      showBest: () => {},
      shouldOfferTutorial: () => tutorial.shouldOffer(),
      startTutorial: () => tutorial.start(),
      dismissTutorial: () => tutorial.dismiss(),
    }, store);
    click('titlePlay');
    click('tutorialNext');
    tutorial.action('rotate');
    tutorial.action('select');
    tutorial.action('move');
    for (let i = 0; i < 4; i++) click('tutorialNext');
    expect(document.getElementById('tutorialTitle')!.textContent).toBe('Hand in');
    expect(store.getItem('shape-match/tutorial/v1')).toBeNull();
    tutorial.action('hand-in');
    game.handIn(tasks[0], { rms: 0, hausdorff: 0, stars: 3, passed: true, match: 100 });
    expect(store.getItem('shape-match/tutorial/v1')).toBe('seen');
    expect(store.getItem('shape-match/progress/v1')).toContain('"stars":3');
    expect(document.getElementById('resultScreen')!.hidden).toBe(false);
    game.showTitle();
  });
});
