import { applyTextModel as _applyTextModel, child as _child, createKeyed as _createKeyed, enter as _enter, insert as _insert, next as _next, nthChild as _nthChild, renderEffect as _renderEffect, setAttr as _setAttr, setDynamicProps as _setDynamicProps, setStyle as _setStyle, setText as _setText, template as _template, toDisplayString as _toDisplayString, txt as _txt, unref as _unref } from '@usevibejs/ui/internal'
import { ref } from '@usevibejs/ui'
import { subtitle } from './state.ts'
function _setup(__props: any, __ctx: any) {



const color = ref('red')
const attrs = ref({ id: 'main' })
const name = ref('title')
const version = ref(1)

return { color, attrs, name, version }
}
const _t0 = _template("<section><h1> </h1><input></section>")
const _t1 = _template("<main><svg></svg><p>styled</p><div></div><!----></main>")
function _render($setup: any, $props: any, $ctx: any) {
  const _n7 = _t1()
  const _n4 = _child(_n7)
  const _n5 = _next(_n4)
  const _n6 = _next(_n5)
  const _n8 = _next(_n6)
  _renderEffect(() => _setAttr(_n4, "viewBox", '0 0 10 10'))
  _renderEffect(() => _setAttr(_n4, "data-color", $setup.color))
  _renderEffect(() => _setStyle(_n5, (["margin: 0", ({ color: $setup.color })])))
  _renderEffect(() => _setDynamicProps(_n6, ([{ "class": ("box") }, ($setup.attrs), { [($setup.name) || ""]: ($setup.color), "title": ("static") }])))
  _enter(_n7, _n8)
  const _n3 = _createKeyed(() => $setup.version, () => {
    const _n2 = _t0()
    const _n0 = _txt(_child(_n2))
    const _n1 = _nthChild(_n2, 1)
    _renderEffect(() => _setText(_n0, "v" + _toDisplayString($setup.version) + " " + _toDisplayString(_unref(subtitle))))
    _applyTextModel(_n1, () => _unref(subtitle), ($event) => { subtitle.value = $event })
    return _n2
  })
  _insert(_n3, _n7, _n8)
  return _n7
}
const _sfc = { setup: _setup, render: _render }
export default _sfc
