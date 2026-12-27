// The type of what `v-html`, `:innerHTML` and `:srcdoc` accept.

declare const Trusted: unique symbol;

/** `TrustedHTML` of the browser, when the types of the app declare it (`@types/trusted-types`). */
type BrowserTrustedHTML = typeof globalThis & Window extends { TrustedHTML: infer C }
  ? NonNullable<C> extends { prototype: infer T }
    ? T
    : never
  : never;

/** The brand of `TrustedHtml`; type errors show its name. */
interface MadeByTrustHtml {
  readonly [Trusted]: true;
}

/** HTML that may run in the page. Only `trustHtml()` and the browser's Trusted Types make it. */
// oxlint-disable-next-line typescript/no-redundant-type-constituents -- `never` only without the browser type
export type TrustedHtml = (string & MadeByTrustHtml) | BrowserTrustedHTML;

/**
 * Marks `html` as safe to run in the page. It does not change or check the text, so call it only on
 * constant markup, or on what a sanitizer returned: `trustHtml(DOMPurify.sanitize(text))`. Text of
 * a user that skips the sanitizer can run code in the browser of everyone who sees it.
 */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the caller vouches for the text
export const trustHtml = (html: string): TrustedHtml => html as TrustedHtml;
