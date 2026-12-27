import { ref, type Ref } from '@usevibejs/ui';

export const isOpen: Ref<boolean> = ref(false);
export const count: Ref<number> = ref(0);
export const search: Ref<string> = ref('a');
export const todos: Ref<string[]> = ref(['x', 'y']);
export const limit = 2;
export const upper = (text: string): string => text.toUpperCase();
