import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { Game } from './game.ts';
import { allTasks } from './target.ts';
import { getPoint } from './controlNet.ts';
import { prepareAttempt } from './attempt.ts';
import { Tutorial } from './tutorial.ts';
import type { ProgressStorage } from './progress.ts';
import './accounts.css';

function fixture() {
  const root = document.createElement('div');
  root.innerHTML = `
    <section id="titleScreen"><button id="titlePlay"></button></section>
    <section id="boardScreen"><ol id="boardPath"></ol><button id="boardTutorial"></button></section>
    <section id="orderScreen"><h2 id="orderTitle"></h2><p id="orderText"></p><p id="orderBest"></p><p id="orderStatus" hidden></p>
      <button id="orderStart"></button><button id="orderBack"></button></section>
    <section id="resultScreen"></section><button id="toBoard"></button>
    <div id="tutorialBackdrop" hidden></div>
    <section id="tutorial" hidden><p id="tutorialProgress"></p><h2 id="tutorialTitle"></h2><p id="tutorialText"></p>
      <div id="tutorialWeight" hidden><svg><path id="tutorialCurve"></path></svg><button id="tutorialWeightButton"></button></div>
      <button id="tutorialBack"></button><button id="tutorialNext"></button><button id="tutorialSkip"></button>
      <p id="tutorialNote" hidden></p>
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

// a player who has finished the tutorial
const NO_TUTORIAL = { finished: true, start() {}, pause() {}, resume() {}, stop() {}, handedIn() {}, boardLocked() {} };

const click = (id: string) => (document.getElementById(id) as HTMLButtonElement).click();

afterEach(() => {
  document.body.querySelectorAll('[data-tutorial-test]').forEach((el) => el.remove());
});

describe('tutorial and game flow', () => {
  it('puts the tutorial top right on wide screens, bottom centre on narrow ones, clear of player controls', async () => {
    const root = fixture();
    root.dataset.tutorialTest = '';
    const tutorial = root.querySelector<HTMLElement>('#tutorial')!;
    tutorial.className = 'tutorial';
    tutorial.hidden = false;
    root.querySelector<HTMLElement>('#tutorialTitle')!.textContent = 'A tutorial step';
    root.querySelector<HTMLElement>('#tutorialText')!.textContent =
      'Follow the instructions to explore the surface and continue with the tutorial. '.repeat(5);
    root.insertAdjacentHTML('beforeend', `<section id="accountBar"><details id="accountMenu" open>
      <summary>User menu: <strong>Player</strong></summary><div class="account-menu-items">
      <button>Sync now / retry</button><button>Leaderboard</button><a>Send feedback</a><button>Sign out</button>
      <button>Delete my account</button><p id="accountSync">Your progress is synchronized.</p>
      </div></details></section>`);
    const bar = root.querySelector<HTMLElement>('#accountBar')!;
    const originalWidth = window.innerWidth;
    const originalHeight = window.innerHeight;
    try {
      for (const [width, height] of [[1280, 720], [800, 600], [600, 480], [320, 480], [320, 240]]) {
        await page.viewport(width, height);
        const panel = tutorial.getBoundingClientRect();
        const account = bar.getBoundingClientRect();
        if (width > 700) {
          // top right of the 3D view: left of the 330 px side panel, below the toolbar (64 px without one)
          expect(panel.right).toBeCloseTo(window.innerWidth - 346);
          expect(panel.top).toBeCloseTo(76);
        } else {
          expect(panel.left + panel.width / 2).toBeCloseTo(window.innerWidth / 2);
          expect(window.innerHeight - panel.bottom).toBeCloseTo(18);
        }
        expect(
          panel.left < account.right && panel.right > account.left
          && panel.top < account.bottom && panel.bottom > account.top,
        ).toBe(false);
        expect(account.top).toBeGreaterThanOrEqual(0);
      }
      // a lesson is large and in the middle of the screen
      tutorial.classList.add('lesson');
      await page.viewport(1280, 720);
      const lesson = tutorial.getBoundingClientRect();
      expect(lesson.left + lesson.width / 2).toBeCloseTo(640);
      expect(lesson.width).toBeGreaterThan(600);
    } finally {
      await page.viewport(originalWidth, originalHeight);
    }
  });

  it('starts fresh three-dimensional Tent variations when re-entered from the Board', async () => {
    const root = fixture();
    root.dataset.tutorialTest = '';
    const tasks = allTasks();
    const starts: typeof tasks = [];
    let seed = 0;
    const game = new Game(tasks, {
      loadTask: (task) => starts.push(task),
      prepareAttempt: (task) => prepareAttempt(task, ++seed, async () => ({
        noise: { rms: 0, hausdorff: 0 }, start: { rms: 0.1, hausdorff: 0.1 },
      })),
      showBest: () => {}, tutorial: NO_TUTORIAL,
    }, storage({ 'shape-match/progress/v1': JSON.stringify({ best: { leaf: { stars: 1, match: 50 } } }) }));
    for (let attempt = 0; attempt < 2; attempt++) {
      game.showBoard();
      const tent = root.querySelectorAll<HTMLButtonElement>('#boardPath .space-button')[3];
      expect(tent.textContent).toBe('4');
      tent.click();
      expect(document.getElementById('orderTitle')!.textContent).toBe('Level 4 · Tent');
      click('orderStart');
      await vi.waitFor(() => expect(starts).toHaveLength(attempt + 1));
    }
    for (let axis = 0; axis < 3; axis++) {
      const count = starts[0].start.countU * starts[0].start.countV;
      const difference = Math.max(...Array.from({ length: count }, (_, k) =>
        Math.abs(getPoint(starts[0].start, k)[axis] - getPoint(starts[1].start, k)[axis])));
      expect(difference).toBeGreaterThan(0.001);
    }
  });

  it('reports start failures, retries, and keeps the same attempt when returning from a Hand-in', async () => {
    const root = fixture();
    root.dataset.tutorialTest = '';
    const tasks = allTasks();
    const shape = tasks.find((task) => task.randomStart)!;
    const prepare = vi.fn().mockRejectedValueOnce(new Error('No valid start')).mockResolvedValue(shape);
    const loadTask = vi.fn();
    const game = new Game(tasks, {
      loadTask, prepareAttempt: prepare, showBest: () => {},
      tutorial: NO_TUTORIAL,
    }, storage());
    game.play(shape);
    await vi.waitFor(() => expect(document.getElementById('orderStatus')!.textContent).toContain('No valid start'));
    expect(loadTask).not.toHaveBeenCalled();
    expect((document.getElementById('orderStart') as HTMLButtonElement).disabled).toBe(false);
    click('orderStart');
    await vi.waitFor(() => expect(loadTask).toHaveBeenCalledTimes(1));
    game.handIn(shape, { rms: 0.1, hausdorff: 0.2, stars: 0, passed: false, match: 0 });
    const stay = root.querySelector<HTMLButtonElement>('#resultScreen button')!;
    stay.click();
    expect(loadTask).toHaveBeenCalledTimes(1);
    game.play(shape);
    await vi.waitFor(() => expect(loadTask).toHaveBeenCalledTimes(2));
    expect(prepare).toHaveBeenCalledTimes(3);
    game.showTitle();
  });

  it('does not open a pending attempt after the learner leaves the Order', async () => {
    const root = fixture();
    root.dataset.tutorialTest = '';
    const tasks = allTasks();
    const shape = tasks.find((task) => task.randomStart)!;
    let finish!: (task: typeof shape) => void;
    const loadTask = vi.fn();
    const game = new Game(tasks, {
      loadTask, prepareAttempt: () => new Promise((resolve) => { finish = resolve; }), showBest: () => {},
      tutorial: NO_TUTORIAL,
    }, storage());
    game.play(shape);
    click('orderBack');
    finish(shape);
    await Promise.resolve();
    expect(loadTask).not.toHaveBeenCalled();
    expect(document.getElementById('boardScreen')!.hidden).toBe(false);
  });

  function tutorialGame(store: ProgressStorage, onLoad = () => {}) {
    const tutorial = new Tutorial(store, () => { throw new Error('storage failed'); });
    const tasks = allTasks();
    const game = new Game(tasks, {
      loadTask: onLoad, prepareAttempt: async (task) => task, showBest: () => {}, tutorial,
    }, store);
    return { tutorial, game, tasks };
  }
  const shown = (id: string) => !document.getElementById(id)!.hidden;
  const resultButton = (text: string) => [...document.querySelectorAll<HTMLButtonElement>('#resultScreen button')]
    .find((b) => b.textContent === text)!;

  it('offers the tutorial to existing players, who may skip it, and replays without deleting progress', () => {
    const root = fixture();
    root.dataset.tutorialTest = '';
    // finished the v1 tutorial and solved Level 1: the v2 one is offered once more
    const original = JSON.stringify({ best: { level1: { stars: 2, match: 90 } }, hintUsed: {} });
    const store = storage({ 'shape-match/progress/v1': original, 'shape-match/tutorial/v1': 'seen' });
    let surface = 0;
    let loads = 0;
    const { game } = tutorialGame(store, () => { surface = 0; loads++; });
    game.showTitle();
    click('titlePlay');
    expect(shown('tutorial')).toBe(true);
    expect(shown('tutorialSkip')).toBe(true);
    surface = 7;
    click('tutorialSkip');
    expect(surface).toBe(7);
    expect(store.getItem('shape-match/tutorial/v2')).toBe('done');
    expect(store.getItem('shape-match/progress/v1')).toBe(original);
    game.showTitle();
    click('titlePlay');
    expect(shown('boardScreen')).toBe(true);
    click('boardTutorial');
    expect(loads).toBe(2);
    expect(surface).toBe(0);
    expect(shown('tutorial')).toBe(true);
    expect(shown('tutorialSkip')).toBe(true);
    expect(store.getItem('shape-match/progress/v1')).toBe(original);
    // leaving a replay for the Board ends it
    game.showBoard();
    expect(shown('boardScreen')).toBe(true);
    expect(shown('tutorial')).toBe(false);
  });

  it('makes a new player finish it: no Skip, the Board stays locked until a Hand-in of Level 1 Passed', () => {
    const root = fixture();
    root.dataset.tutorialTest = '';
    const store = storage();
    const { tutorial, game, tasks } = tutorialGame(store);
    game.showTitle();
    click('titlePlay');
    expect(shown('tutorial')).toBe(true);
    expect(shown('tutorialSkip')).toBe(false);
    expect(shown('tutorialBackdrop')).toBe(true); // the first step is a lesson
    click('tutorialNext');
    expect(shown('tutorialBackdrop')).toBe(false); // a hands-on step: the Workbench is free
    tutorial.action('rotate');

    // the Board is asked for: back to the Workbench, at the same step, with a note
    game.showBoard();
    expect(shown('boardScreen')).toBe(false);
    expect(shown('tutorial')).toBe(true);
    expect(document.getElementById('tutorialTitle')!.textContent).toBe('Select a control point');
    expect(document.getElementById('tutorialNote')!.textContent).toContain('Finish the tutorial first');

    // a Hand-in that did not pass: the Result's Board button also leads back to the tutorial
    game.handIn(tasks[0], { rms: 0.1, hausdorff: 0.2, stars: 0, passed: false, match: 10 });
    expect(shown('resultScreen')).toBe(true);
    expect(shown('tutorial')).toBe(false);
    resultButton('Board').click();
    expect(shown('boardScreen')).toBe(false);
    expect(shown('tutorial')).toBe(true);
    expect(store.getItem('shape-match/tutorial/v2')).toBeNull();

    // a Pass finishes it, and the Board opens
    game.handIn(tasks[0], { rms: 0, hausdorff: 0, stars: 1, passed: true, match: 60 });
    expect(store.getItem('shape-match/tutorial/v2')).toBe('done');
    expect(store.getItem('shape-match/progress/v1')).toContain('"stars":1');
    game.showBoard();
    expect(shown('boardScreen')).toBe(true);
    expect(shown('tutorial')).toBe(false);
    game.showTitle();
  });
});
