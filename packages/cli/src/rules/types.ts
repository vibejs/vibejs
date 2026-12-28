import type { Checker, Type } from 'typescript/sync';

/**
 * Whether `type` is a ref. `value` is the cheap test; the brand tells a ref from other objects,
 * also in `Readonly<Ref>`.
 */
export const isRefType = (type: Type): boolean =>
  type.getProperty('value') !== undefined &&
  type.getProperties().some((p) => p.name.includes('@RefSymbol'));

/** Whether a value of `type` is a string, a number or another value that cannot change. */
export const isPrimitive = (type: Type): boolean =>
  type.isUnionType()
    ? type.getTypes().every(isPrimitive)
    : // A branded id: `string & { brand }`.
      (type.isIntersectionType() && type.getTypes().some(isPrimitive)) ||
      type.isLiteralType() ||
      type.isTemplateLiteralType() ||
      (type.isIntrinsicType() &&
        /^(?:string|number|bigint|boolean|true|false|undefined|null)$/.test(type.intrinsicName));

/** Whether a value of `type` is data only: no functions, refs, class instances or unknown parts. */
export function isData(checker: Checker, type: Type, depth = 0): boolean {
  if (isPrimitive(type)) return true;
  if (type.isUnionType()) return type.getTypes().every((t) => isData(checker, t, depth));
  if (depth > 4 || !type.isObjectType() || isRefType(type)) return false;
  if (type.isTypeReference() && (checker.isArrayType(type) || type.isTupleType())) {
    return checker.getTypeArguments(type).every((t) => isData(checker, t, depth + 1));
  }
  const parts = [
    ...type.getProperties().map((p) => checker.getTypeOfSymbol(p)),
    ...type.getIndexInfos().map((info) => info.valueType),
  ];
  return parts.length > 0 && parts.every((t) => isData(checker, t, depth + 1));
}
