
const user = { name: 'Ada' }
const unused = 1

type __VibeProps = {};
type __VibeEmits = {};
const __vibe_setup = { user };
{
  const { user } = __vibe.unrefs(__vibe_setup);
  const __vibe_unknown = {};
  __vibe.el(__vibe.tags.p)({ });
    __vibe.text(user.name);
    __vibe.text(`${__vibe.piece(user.name)}!`);
    __vibe.text(__vibe_unknown.missing);
  __vibe.text((x => x)(user));
}
type __VibeSlots = {};
type __VibeExposed = {};
type __VibeRefs = {};
type __VibeModels = {};
export default __vibe.defineComponent<__VibeProps, __VibeEmits, __VibeSlots, __VibeExposed, __VibeModels>();
import * as __vibe from '@usevibejs/ui/tooling';
