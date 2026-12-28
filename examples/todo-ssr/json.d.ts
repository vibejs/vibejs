// `JSON.parse()` and `.json()` give `unknown` here, not `any`: nothing has checked the value yet.
// A schema gives it a type: `v.parse(Settings, JSON.parse(text))`.
interface JSON {
  parse(text: string, reviver?: (this: unknown, key: string, value: unknown) => unknown): unknown;
}
interface Body {
  json(): Promise<unknown>;
}
