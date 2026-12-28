// Facts of WAI-ARIA 1.3 and of the HTML standard that the rule about accessible markup reads.
const words = (text: string): ReadonlySet<string> => new Set(text.trim().split(/\s+/));

export const ROLES: ReadonlySet<string> = words(`
  alert alertdialog application article banner blockquote button caption cell checkbox code
  columnheader combobox comment complementary contentinfo definition deletion dialog directory
  document emphasis feed figure form generic grid gridcell group heading image img insertion link
  list listbox listitem log main mark marquee math menu menubar menuitem menuitemcheckbox
  menuitemradio meter navigation none note option paragraph presentation progressbar radio
  radiogroup region row rowgroup rowheader scrollbar search searchbox sectionfooter sectionheader
  separator slider spinbutton status strong subscript suggestion superscript switch tab table
  tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem`);

/** The state that a role cannot do without. */
export const ROLE_NEEDS: Partial<Record<string, string[]>> = {
  checkbox: ['aria-checked'],
  combobox: ['aria-expanded'],
  heading: ['aria-level'],
  menuitemcheckbox: ['aria-checked'],
  menuitemradio: ['aria-checked'],
  meter: ['aria-valuenow'],
  radio: ['aria-checked'],
  scrollbar: ['aria-controls', 'aria-valuenow'],
  slider: ['aria-valuenow'],
  switch: ['aria-checked'],
};

/** Roles of content, which take the role of a control from a button, a link or a field. */
export const CONTENT_ROLES: ReadonlySet<string> = words(`
  article banner document heading image img list listitem main none note paragraph presentation
  region`);

/** The words of `autocomplete`; `section-*` is free. */
export const AUTOCOMPLETE: ReadonlySet<string> = words(`
  off on name honorific-prefix given-name additional-name family-name honorific-suffix nickname
  username new-password current-password one-time-code organization-title organization
  street-address address-line1 address-line2 address-line3 address-level4 address-level3
  address-level2 address-level1 country country-name postal-code cc-name cc-given-name
  cc-additional-name cc-family-name cc-number cc-exp cc-exp-month cc-exp-year cc-csc cc-type
  transaction-currency transaction-amount language bday bday-day bday-month bday-year sex url
  photo tel tel-country-code tel-national tel-area-code tel-local tel-extension email impp
  webauthn shipping billing home work mobile fax pager`);

export const INPUT_TYPES: ReadonlySet<string> = words(`
  button checkbox color date datetime-local email file hidden image month number password radio
  range reset search submit tel text time url week`);

/** Elements that take a click from the keyboard, or whose click is that of what they hold. */
export const CLICKABLE: ReadonlySet<string> = words(`
  a area audio button details dialog form input label option select summary textarea video`);

/** Attributes that name other elements of the page by their ids. */
export const ID_REFERENCES: readonly string[] = [
  'for',
  'aria-labelledby',
  'aria-describedby',
  'aria-controls',
  'aria-owns',
  'list',
  'form',
  'popovertarget',
];
