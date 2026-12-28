
const value = 1 as number | string

type __VibeProps = {};
type __VibeEmits = {};
const __vibe_setup = { value };
{
  const { value } = __vibe.unrefs(__vibe_setup);
  if (value.length) {
    __vibe.el(__vibe.tags.p)({ });
  }
  else if (value.toFixed()) {
    __vibe.el(__vibe.tags.p)({ });
  }
  else {
    __vibe.el(__vibe.tags.p)({ });
      __vibe.text(value);
  }
}
type __VibeSlots = {};
type __VibeExposed = {};
type __VibeRefs = {};
type __VibeModels = {};
export default __vibe.defineComponent<__VibeProps, __VibeEmits, __VibeSlots, __VibeExposed, __VibeModels>();
import * as __vibe from '@usevibejs/ui/tooling';
