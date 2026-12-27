import { ref, useTemplateRef } from '@usevibejs/ui'
import Item from './Item.vibe'
function _setup(__props: any, __ctx: any) {




const text = ref('')
const items = ref([{ id: 1, done: false }])
const fixed = { a: 1 }
const count = ref(0)

return { text, items, fixed, count }
}
