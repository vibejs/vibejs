// `setProp()` of a server render. Only `server.ts` imports it, so it is not in the browser bundle.
import { isFunction, isObject, toText } from '../shared.ts';
import { modelSync, setAttr, written } from './dom.ts';

/** The attributes that are not the lowercase name of their property. */
const ATTRIBUTES = new Map([
  ['className', 'class'],
  ['htmlFor', 'for'],
  ['httpEquiv', 'http-equiv'],
  ['acceptCharset', 'accept-charset'],
]);

/**
 * Writes the property `key` as its attribute: the HTML holds no properties, and the server's DOM
 * reflects few of them. An object has no attribute form, except as `value`.
 */
export function setServerProp(el: Element, key: string, v: unknown): void {
  written.set(el, { ...written.get(el), [key]: v });
  if (
    key === 'innerHTML' ||
    key === 'textContent' ||
    (key === 'value' && el.tagName === 'TEXTAREA')
  ) {
    Reflect.set(el, key === 'innerHTML' ? key : 'textContent', v == null ? '' : toText(v));
  } else if (key === 'value' || (!isObject(v) && !isFunction(v))) {
    setAttr(el, ATTRIBUTES.get(key) ?? key.toLowerCase(), v);
  }
  if (key === 'value') modelSync.get(el)?.();
}
