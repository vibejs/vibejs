
let input: Element | null = null
let label = 'a'
let other = 'b'

type __VibeProps = {};
type __VibeEmits = {};
function __vibe_lets() { return { input, label }; }
const __vibe_setup = { other, ...__vibe_lets() };
{
  const { input, label, other } = __vibe.unrefs(__vibe_setup);
  const __vibe_w = __vibe.writable<typeof __vibe_setup, 'input'>(__vibe_setup);
  __vibe.el(__vibe.tags.button)({ ref: (el) => { __vibe_w.input = el }, onClick: () => { __vibe_w.label = 'b' } });
    __vibe.text(label);
    __vibe.text(other);
}
type __VibeSlots = {};
type __VibeExposed = {};
type __VibeRefs = {};
type __VibeModels = {};
export default __vibe.defineComponent<__VibeProps, __VibeEmits, __VibeSlots, __VibeExposed, __VibeModels>();
import * as __vibe from '@usevibejs/ui/tooling';
