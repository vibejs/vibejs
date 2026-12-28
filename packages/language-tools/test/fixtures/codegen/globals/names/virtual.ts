
const items = [1]

type __VibeProps = {};
type __VibeEmits = {};
const __vibe_setup = { items };
{
  const { items } = __vibe.unrefs(__vibe_setup);
  const __vibe_unknown = {};
  __vibe.el(__vibe.tags.p)({ title: String(items.length), onClick: () => { __vibe_unknown.alert(__vibe_unknown.window.innerWidth) } });
    __vibe.text(Math.max(...items));
    __vibe.text({ items, missing: __vibe_unknown.missing });
  for (const [{ a = __vibe_unknown.fallback }] of __vibe.vFor(items)) {
    __vibe.el(__vibe.tags.p)({ });
      __vibe.text(a);
  }
}
type __VibeSlots = {};
type __VibeExposed = {};
type __VibeRefs = {};
type __VibeModels = {};
export default __vibe.defineComponent<__VibeProps, __VibeEmits, __VibeSlots, __VibeExposed, __VibeModels>();
import * as __vibe from '@usevibejs/ui/tooling';
