
const value = 1 as number | string | null

type __VibeProps = {};
type __VibeEmits = {};
const __vibe_setup = { value };
{
  const { value } = __vibe.unrefs(__vibe_setup);
  if (typeof value === 'number') {
    __vibe.el(__vibe.tags.p)({ });
      __vibe.text(value);
  }
  else if (typeof value === 'string') {
    __vibe.el(__vibe.tags.p)({ });
      __vibe.text(value);
  }
  else {
    __vibe.el(__vibe.tags.p)({ });
  }
  {
    __vibe.el(__vibe.tags.p)({ });
  }
  if (value) {
    __vibe.el(__vibe.tags.p)({ });
  }
  if (value) {
    __vibe.el(__vibe.tags.p)({ });
  }
  {
    __vibe.el(__vibe.tags.p)({ });
  }
  if (value) {
    var __vibe_c0 = __vibe.component(Comp)({ });
  }
  else {
    __vibe.el(__vibe.tags.p)({ });
  }
}
type __VibeSlots = {};
type __VibeExposed = {};
type __VibeRefs = {};
type __VibeModels = {};
export default __vibe.defineComponent<__VibeProps, __VibeEmits, __VibeSlots, __VibeExposed, __VibeModels>();
import * as __vibe from '@usevibejs/ui/tooling';
