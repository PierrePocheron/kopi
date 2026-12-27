import {test, assertEqual} from './harness.js';
import {placePanel} from '../extension/core/placement.js';

const primary = {x: 0, y: 32, width: 1920, height: 1048};
const secondary = {x: 1920, y: 0, width: 1280, height: 1024};
const panel = {panelWidth: 340, panelHeight: 400};

test('placement: pointer inside the area', () => {
    assertEqual(placePanel({pointerX: 100, pointerY: 100, ...panel, workArea: primary}), {x: 100, y: 100});
});

test('placement: pushed back from the bottom-right corner', () => {
    assertEqual(placePanel({pointerX: 1900, pointerY: 1000, ...panel, workArea: primary}), {x: 1572, y: 672});
});

test('placement: pushed in from the top-left corner', () => {
    assertEqual(placePanel({pointerX: 0, pointerY: 0, ...panel, workArea: primary}), {x: 8, y: 40});
});

test('placement: second monitor', () => {
    assertEqual(placePanel({pointerX: 3190, pointerY: 10, ...panel, workArea: secondary}), {x: 2852, y: 10});
});

test('placement: panel larger than the area aligns on top-left edge', () => {
    const small = {x: 10, y: 20, width: 200, height: 300};
    assertEqual(placePanel({pointerX: 150, pointerY: 150, ...panel, workArea: small}), {x: 10, y: 20});
});

test('placement: custom margin and integer output', () => {
    assertEqual(placePanel({pointerX: 0.4, pointerY: 0.4, ...panel, workArea: primary, margin: 0}), {x: 0, y: 32});
    assertEqual(placePanel({pointerX: 100.6, pointerY: 100.2, ...panel, workArea: primary}), {x: 101, y: 100});
});
