import test from 'node:test';
import assert from 'node:assert/strict';
import { popoverPlacement } from './popover-position.ts';

test('a menu that fits opens to the right of its button at full width', () => {
  assert.deepEqual(popoverPlacement({ anchorLeft: 300, anchorRight: 380, width: 448, viewportWidth: 1440 }), { align: 'left', maxWidth: 448 });
});

test('a menu near the right edge opens towards the left', () => {
  assert.deepEqual(popoverPlacement({ anchorLeft: 1100, anchorRight: 1180, width: 448, viewportWidth: 1280 }), { align: 'right', maxWidth: 448 });
});

test('on a phone the menu shrinks to the room on screen instead of running off it', () => {
  // The Edit button sits about 116px in (sidebar + padding) on a 375px screen.
  const placement = popoverPlacement({ anchorLeft: 116, anchorRight: 200, width: 448, viewportWidth: 375 });
  assert.equal(placement.align, 'left');
  assert.equal(placement.maxWidth, 375 - 16 - 116);
});
