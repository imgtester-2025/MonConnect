import { inputClass } from "@/components/auth/field";
import { PassCard } from "@/components/pass/pass-card";
import type { Dictionary, Locale } from "@/lib/i18n";
import { localName, type PassDesignRow } from "@/lib/pass";

export interface Address { line1: string; line2: string; town: string; postcode: string }
export const emptyAddress: Address = { line1: "", line2: "", town: "", postcode: "" };

export function isAddressFilled(a: Address): boolean {
  return a.line1.trim().length >= 3 && a.town.trim().length >= 2;
}

export function DesignPicker({ designs, value, onChange, locale, t }: {
  designs: PassDesignRow[]; value: string; onChange: (code: string) => void; locale: Locale; t: Dictionary;
}) {
  return (
    <fieldset>
      <legend className="text-xl font-semibold text-sea-900">{t.pass.order.designLegend}</legend>
      <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {designs.map((d) => (
          <label key={d.code} className={`cursor-pointer rounded-2xl border-2 bg-white p-2 focus-within:ring-2 focus-within:ring-teal-600 ${value === d.code ? "border-teal-600" : "border-transparent"}`}>
            <input type="radio" name="design" value={d.code} checked={value === d.code} onChange={() => onChange(d.code)} className="sr-only" />
            <PassCard design={d.code} name="" detail="" chip="PC" label="" className="w-full" />
            <span className="mt-1 block text-center text-sm font-semibold text-sea-900">{localName(d, locale)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function AddressInputs({ value, onChange, t }: { value: Address; onChange: (a: Address) => void; t: Dictionary }) {
  const o = t.pass.order;
  const set = (key: keyof Address) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [key]: e.target.value });
  return (
    <>
      <label className="block text-sm font-medium">{o.line1}
        <input className={inputClass} value={value.line1} onChange={set("line1")} maxLength={100} autoComplete="address-line1" required />
      </label>
      <label className="block text-sm font-medium">{o.line2}
        <input className={inputClass} value={value.line2} onChange={set("line2")} maxLength={100} autoComplete="address-line2" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm font-medium">{o.town}
          <input className={inputClass} value={value.town} onChange={set("town")} maxLength={60} autoComplete="address-level2" required />
        </label>
        <label className="block text-sm font-medium">{o.postcode}
          <input className={inputClass} value={value.postcode} onChange={set("postcode")} maxLength={10} autoComplete="postal-code" required />
        </label>
      </div>
    </>
  );
}
