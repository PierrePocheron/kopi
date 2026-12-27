import {test, assert, assertEqual} from './harness.js';
import {PanelState} from '../extension/core/panelState.js';

const text = (id, s) => ({id, kind: 'text', text: s});
const three = () => [text(1, 'alpha'), text(2, 'beta'), text(3, 'gamma')];

test('panelState: empty list is inert', () => {
    const s = new PanelState([]);
    assertEqual(s.selectedIndex, -1);
    assertEqual(s.selected, null);
    s.move(1);
    s.move(-1);
    assertEqual(s.selectedIndex, -1);
    assertEqual(s.entryForDigit(1), null);
});

test('panelState: initial selection is the first entry', () => {
    const s = new PanelState(three());
    assertEqual(s.selectedIndex, 0);
    assertEqual(s.selected.id, 1);
});

test('panelState: move clamps without wrapping', () => {
    const s = new PanelState(three());
    s.move(-1);
    assertEqual(s.selectedIndex, 0);
    s.move(5);
    assertEqual(s.selectedIndex, 2);
    s.move(1);
    assertEqual(s.selectedIndex, 2);
});

test('panelState: setQuery filters and resets selection', () => {
    const s = new PanelState(three());
    s.move(2);
    s.setQuery('a');
    assertEqual(s.query, 'a');
    assertEqual(s.selectedIndex, 0);
    assertEqual(s.visible.length, 3);
    s.setQuery('gam');
    assertEqual(s.visible.map(e => e.id), [3]);
});

test('panelState: query without result gives an inert state', () => {
    const s = new PanelState(three());
    s.setQuery('zzz');
    assertEqual(s.visible, []);
    assertEqual(s.selectedIndex, -1);
    assertEqual(s.selected, null);
    s.move(1);
    assertEqual(s.entryForDigit(1), null);
});

test('panelState: entryForDigit bounds', () => {
    const s = new PanelState(three());
    assertEqual(s.entryForDigit(0), null);
    assertEqual(s.entryForDigit(10), null);
    assertEqual(s.entryForDigit(4), null);
    assertEqual(s.entryForDigit(1).id, 1);
    assertEqual(s.entryForDigit(3).id, 3);
});

test('panelState: digits address the first nine of the filtered list', () => {
    const many = Array.from({length: 12}, (_, i) => text(i + 1, `item ${i + 1}`));
    const s = new PanelState(many);
    s.move(11);
    assertEqual(s.entryForDigit(9).id, 9);
    assertEqual(s.entryForDigit(10), null);
    s.setQuery('item 1');
    assertEqual(s.entryForDigit(2).id, 10);
});

test('panelState: setEntries clamps selection and keeps query', () => {
    const s = new PanelState(three());
    s.move(2);
    s.setEntries([text(1, 'alpha')]);
    assertEqual(s.selectedIndex, 0);
    s.setQuery('alp');
    s.setEntries([text(1, 'alpha'), text(4, 'alpine')]);
    assertEqual(s.query, 'alp');
    assertEqual(s.visible.length, 2);
});

test('panelState: setEntries to empty then back', () => {
    const s = new PanelState(three());
    s.setEntries([]);
    assertEqual(s.selectedIndex, -1);
    s.setEntries(three());
    assert(s.selectedIndex === 0);
});
