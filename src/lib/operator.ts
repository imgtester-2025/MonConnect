/** Who runs the site: the public `legal.operator` setting, edited in Admin → Settings. */
export const operatorFields = ["name", "company_number", "address", "email", "ico_number"] as const;
export type OperatorField = (typeof operatorFields)[number];
export type Operator = Record<OperatorField, string>;

export function parseOperator(value: unknown): Operator {
  const v = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return Object.fromEntries(operatorFields.map((f) => [f, typeof v[f] === "string" ? (v[f] as string).trim() : ""])) as Operator;
}

/** The law expects at least a name, an address and an email before people join or pay. */
export function operatorComplete(o: Operator): boolean {
  return Boolean(o.name && o.address && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(o.email));
}
