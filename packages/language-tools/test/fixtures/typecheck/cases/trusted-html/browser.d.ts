// As in `@types/trusted-types`.
declare class BrowserHTML {
  private constructor();
  private readonly brand: true;
}
type TrustedHTML = BrowserHTML;
interface Window {
  TrustedHTML: typeof BrowserHTML | undefined;
}
