import { computed, ref } from '@usevibejs/ui';

export const isOpen = ref(false);
export const name = ref('a');
export const todos = ref(['x']);
export const total = computed(() => todos.value.length);
export const limit = 2;
