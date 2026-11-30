import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { generateDailyPuzzle, simulateBoard } from '../src/engine/index.mjs';
import { renderCircuitBoard } from '../src/ui/board.mjs';

const postedDate = '2026-11-28';
const puzzle = generateDailyPuzzle(postedDate);
const boardSvg = renderCircuitBoard(puzzle, simulateBoard(puzzle));

test('the feed shows the posted UTC board and a guest click requests the game entry through Devvit', async (t) => {
  const elements = new Map();
  const getElement = (key) => {
    if (!elements.has(key)) {
      elements.set(key, {
        addEventListener(event, callback) { this[event] = callback; },
        querySelector: getElement, setAttribute() {},
      });
    }
    return elements.get(key);
  };
  const effects = [];
  // Node runs each test file in its own process. Supply the Reddit host normally injected in the WebView.
  globalThis.devvit = {
    context: { postId: 't3_fixture', postData: { dateStr: postedDate } },
    entrypoints: { game: 'https://game.example/game.html' },
  };
  globalThis.addEventListener = () => {};
  globalThis.parent = { postMessage: (message) => effects.push(message) };
  globalThis.document = { documentElement: {}, getElementById: getElement, querySelector: getElement };
  const browserExports = registerHooks({
    resolve(specifier, context, next) {
      return next(specifier, { ...context, conditions: [...context.conditions, 'browser'] });
    },
  });
  t.after(() => browserExports.deregister());
  await import('../src/client/preview.mjs');
  assert.equal(getElement('issue').dateTime, postedDate);
  assert.equal(getElement('board').innerHTML, boardSvg);
  assert.equal(effects.length, 0);
  const event = { type: 'click', isTrusted: true, preventDefault() { this.prevented = true; } };
  getElement('play').click(event);
  assert.equal(event.prevented, true);
  assert.deepEqual(effects.filter((message) => message.immersiveMode).map((message) => [
    message.type, message.immersiveMode.immersiveMode, message.immersiveMode.entryUrl,
  ]), [['devvit-internal', 2, 'https://game.example/game.html']]);
});
