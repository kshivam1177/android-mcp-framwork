import { describe, expect, it } from 'vitest';
import { designateDefaultRequired } from '../orbit_learn_screen.js';
import type { ElementId } from '../../../testorbit/domain/types.js';
import { toElementId } from '../../../testorbit/domain/types.js';
import type { UiNode } from '../../../types.js';

/** Minimal interactive node for designation tests. */
function node(overrides: Partial<UiNode> & { ref: string }): UiNode {
  return {
    index: 0,
    bounds: { left: 0, top: 0, right: 100, bottom: 50 },
    centerX: 50,
    centerY: 25,
    clickable: false,
    enabled: true,
    focusable: false,
    scrollable: false,
    checkable: false,
    checked: false,
    depth: 0,
    ...overrides,
  };
}

/** Stable id of one node, by ref. */
function idFor(target: UiNode): ElementId {
  return toElementId(`screen.${target.ref}`);
}

describe('designateDefaultRequired', () => {
  it('designates the title element plus the primary action', () => {
    const title = node({ ref: 'e1', text: 'Checkout', bounds: { left: 0, top: 0, right: 400, bottom: 60 }, clickable: false });
    const back = node({ ref: 'e2', clickable: true });
    const pay = node({ ref: 'e3', clickable: true, contentDesc: 'Pay now' });
    const required = designateDefaultRequired([title, back, pay], idFor, title);
    expect(required).toEqual([toElementId('screen.e1'), toElementId('screen.e2')]);
  });

  it('skips a title that is not interactive and designates the first action', () => {
    const title = node({ ref: 'e1', text: 'Checkout', clickable: false });
    const pay = node({ ref: 'e2', clickable: true });
    // The title is not in the interactive list, so only the action is designated.
    const required = designateDefaultRequired([pay], idFor, title);
    expect(required).toEqual([toElementId('screen.e2')]);
  });

  it('falls back to the first interactive element with no title and no clickable action', () => {
    const field = node({ ref: 'e1', focusable: true });
    const required = designateDefaultRequired([field], idFor, undefined);
    expect(required).toEqual([toElementId('screen.e1')]);
  });

  it('returns an empty set when there is nothing interactive', () => {
    expect(designateDefaultRequired([], idFor, undefined)).toEqual([]);
  });

  it('does not duplicate the title when it is also the primary action', () => {
    const title = node({ ref: 'e1', text: 'Pay', clickable: true });
    const required = designateDefaultRequired([title], idFor, title);
    expect(required).toEqual([toElementId('screen.e1')]);
  });
});
