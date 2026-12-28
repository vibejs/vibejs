
import { ref } from '@usevibejs/ui'
const count = ref(0)
// defineProps is not called
/* defineEmits() neither */
const label = 'defineModel()'

type __VibeProps = {};
type __VibeEmits = {};
const __vibe_setup = { label, count };
{
  const { label, count } = __vibe.unrefs(__vibe_setup);
  __vibe.el(__vibe.tags.p)({ title: label });
    __vibe.text(count);
}
type __VibeSlots = {};
type __VibeExposed = {};
type __VibeRefs = {};
type __VibeModels = {};
export default __vibe.defineComponent<__VibeProps, __VibeEmits, __VibeSlots, __VibeExposed, __VibeModels>();
import * as __vibe from '@usevibejs/ui/tooling';
