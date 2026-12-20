export const inputClass =
  "mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-slate-900 focus:border-teal-600";

export function Notice({ tone, children }: { tone: "info" | "error"; children: React.ReactNode }) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`mt-4 rounded-md p-3 text-sm ${tone === "error" ? "bg-alert-100 text-alert-700" : "bg-teal-100 text-teal-700"}`}
    >
      {children}
    </p>
  );
}
