import { reactive, ref } from '@usevibejs/ui';
import { api, type CreateResult, type Todo } from './api.ts';
import { notify, toast, unwrap } from './notify.ts';

/** A store that uses the results of the client in many ways; none of them hides a failure. */
export function createTodos() {
  const items = reactive<Todo[]>([]);
  const state = ref<'idle' | 'busy' | 'failed'>('idle');
  const last = ref<CreateResult>();
  const failures = reactive(new Map<string, string>());

  async function load(): Promise<void> {
    state.value = 'busy';
    const r = await api.todos.list();
    state.value = r.ok ? 'idle' : 'failed';
    if (r.ok) items.splice(0, items.length, ...r.data);
  }

  async function create(title: string): Promise<string | undefined> {
    const r = await api.todos.create({ body: { title } });
    if (!r.ok) {
      const { error } = r;
      return error.code;
    }
    const { data } = r;
    items.push(data);
    return undefined;
  }

  /** The caller tells from `last` what happened. */
  async function createLater(title: string): Promise<void> {
    last.value = await api.todos.create({ body: { title } });
    if (last.value.ok) items.push(last.value.data);
  }

  async function rename(id: string, title: string): Promise<boolean> {
    const todo = items.find((item) => item.id === id);
    if (!todo) return false;
    const before = todo.title;
    todo.title = title;
    const r = await api.todos.create({ body: { title } });
    if (!r.ok) todo.title = before;
    return r.ok;
  }

  async function remove(id: string): Promise<void> {
    const r = await toast(api.todos.remove({ params: { id } }));
    if (r.ok) await load();
  }

  async function removeAll(ids: readonly string[]): Promise<void> {
    let removed = 0;
    for (const id of ids) {
      const r = await api.todos.remove({ params: { id } });
      if (r.ok) removed++;
    }
    notify(`${removed} of ${ids.length} removed`);
  }

  async function removeTogether(ids: readonly string[]): Promise<void> {
    const results = await Promise.all(ids.map((id) => api.todos.remove({ params: { id } })));
    results.forEach((r, i) => {
      if (!r.ok) failures.set(ids[i]!, r.error.code);
    });
    const settled = await Promise.allSettled(ids.map((id) => api.todos.one({ params: { id } })));
    for (const one of settled) {
      if (one.status === 'fulfilled' && !one.value.ok) failures.set('one', one.value.error.code);
    }
  }

  async function exists(id: string): Promise<boolean> {
    const r = await api.todos.one({ params: { id } });
    if (!r.ok && r.error.code === 'TODO_NOT_FOUND') return false;
    if (!r.ok) throw new Error(r.error.code);
    return true;
  }

  async function retry(id: string): Promise<void> {
    for (let i = 0; i < 3; i++) {
      const r = await api.todos.remove({ params: { id } });
      if (r.ok) return;
    }
    notify('Try again later');
  }

  const first = async () => unwrap(await api.todos.list()).at(0);
  const prefetch = () => api.todos.list().then((r) => (r.ok ? r.data : []));
  const titles = async () => {
    const [list, one] = await Promise.all([
      api.todos.list(),
      api.todos.one({ params: { id: '1' } }),
    ]);
    if (!list.ok || !one.ok) return notify('Loading failed');
    notify([one.data, ...list.data].map((todo) => todo.title).join());
  };

  async function refreshQuietly(): Promise<void> {
    // vibe-allow VIBE8709: the next refresh shows a failure that lasts
    const r = await api.todos.list();
    if (r.ok) items.splice(0, items.length, ...r.data);
  }

  return {
    items,
    state,
    last,
    failures,
    load,
    create,
    createLater,
    rename,
    remove,
    removeAll,
    removeTogether,
    exists,
    retry,
    first,
    prefetch,
    titles,
    refreshQuietly,
  };
}
