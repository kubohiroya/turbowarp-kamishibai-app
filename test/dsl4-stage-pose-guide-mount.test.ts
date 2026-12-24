import assert from 'node:assert/strict';
import {test} from 'vitest';

import {createDsl4StagePoseFeedbackPresenter} from '../src/dsl4/platform/stage-pose-feedback-presenter.js';
import {createFakeDocument} from './helpers/fake-dom.ts';

test('puts the guide on the stage, not in the app shell, which has no size of its own', () => {
  const document = createFakeDocument();
  const stage = document.createElement('div');
  const shell = document.createElement('section');
  const mount = document.createElement('div');
  document.body.appendChild(stage);
  stage.appendChild(shell);
  shell.appendChild(mount);
  Object.assign(mount, {
    closest: (selector: string) => {
      assert.equal(selector, '[data-dsl4-app-shell]');
      return Object.assign(shell, {parentElement: stage});
    },
  });
  const presenter = createDsl4StagePoseFeedbackPresenter({
    container: mount as unknown as HTMLElement,
  });
  const guides = (parent: typeof stage) =>
    parent.children.filter(({dataset}) => dataset.dsl4StagePoseGuide === 'true').length;
  assert.equal(guides(stage), 1);
  assert.equal(guides(mount), 0);
  presenter.dispose();
  assert.equal(guides(stage), 0);
});
