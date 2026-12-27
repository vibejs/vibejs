import { computed, ref, toValue, type MaybeRefOrGetter } from '@usevibejs/ui';

/** A text that starts as `source` and can be edited and reset. */
export function useDraft(source: MaybeRefOrGetter<string>) {
  const initialText = toValue(source);
  const text = ref(initialText);
  const isChanged = computed(() => text.value !== toValue(source));
  const length = () => text.value.length;
  function reset() {
    text.value = toValue(source);
  }
  return { text, isChanged, length, reset, initialText };
}
