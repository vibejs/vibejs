/** An error with its code, or another behavior with the words of the guide that explain it. */
type Difference = { error: string } | { guide: string };

const ON_THE_SERVER = 'Server HTML holds more';
const EMPTY_NUMBER = '`v-model.number` gives `undefined` for a field that is empty';
const BOOLEAN = 'A boolean prop that the parent does not pass is `undefined`';

/**
 * Every snippet that vibe.js does not run as Vue does. `docs/guides/coming-from-vue.md` explains
 * each; the test fails for a difference that is not here and for an entry that is out of date.
 */
export const differences: Record<string, Difference> = {
  'v-once': { error: 'VIBE2907' },
  'v-memo': { error: 'VIBE2906' },
  'v-if and v-show of a component': { error: 'VIBE2706' },
  'v-for without a key': { error: 'VIBE2203' },
  'v-if and v-for on one element': { error: 'VIBE2103' },
  'v-on with an object': { error: 'VIBE2302' },
  'a dynamic event name': { error: 'VIBE2303' },
  'a type that changes': { error: 'VIBE2507' },
  'a dynamic type that is a checkbox': { error: 'VIBE2507' },
  'defineModel with names, a default and without a parent value': { error: 'VIBE3321' },
  'defineModel with modifiers': { error: 'VIBE3321' },
  withDefaults: { error: 'VIBE3006' },
  'defineProps with an object': { error: 'VIBE3101' },
  '.once on a component event': { error: 'VIBE2305' },
  'a native event modifier on a component': { error: 'VIBE2305' },
  'a dynamic slot name': { error: 'VIBE2605' },
  'slots from a list': { error: 'VIBE2606' },
  'ref with a variable of the same name': { error: 'VIBE2701' },
  'component :is with an element name': { error: 'VIBE5207' },
  'a component in kebab-case': { error: 'VIBE2002' },
  Teleport: { error: 'VIBE2901' },
  KeepAlive: { error: 'VIBE2902' },
  Transition: { error: 'VIBE2903' },
  Suspense: { error: 'VIBE2905' },
  'a plain variable changed in a handler': { error: 'VIBE2512' },

  // Deliberate: rows are updated by the identity of their item, not by a new render of the list.
  'a plain item changed in place and a copy of its list': {
    guide: 'A plain object that was changed in place does not update its row',
  },
  // Deliberate: the content is DOM, so the slot does not know that it is empty.
  'a fallback when the content renders nothing': {
    guide: 'Slot fallback content renders only when the parent passes no content',
  },
  // Deliberate: a child exists before the element of its parent that holds it.
  'the order of the hooks': { guide: "`onBeforeMount` runs after the component's DOM is built" },
  // Deliberate: the types of props are gone when the app runs.
  'props of every kind': { guide: BOOLEAN },
  'an absent boolean prop and one that may be a string': { guide: BOOLEAN },
  // Deliberate: the text of an empty field has no place in a model of numbers.
  '.number': { guide: EMPTY_NUMBER },
  'type="number"': { guide: EMPTY_NUMBER },
  '.lazy.trim.number': { guide: EMPTY_NUMBER },
  // The values are read by `v-model` and mean nothing to the browser.
  'true-value and false-value': { guide: '`true-value` and `false-value` are not attributes' },
  // Vue's server drops these, and its page changes when it hydrates.
  'style with custom properties, !important and several values': { guide: ON_THE_SERVER },
  'a select with several values': { guide: ON_THE_SERVER },
};
