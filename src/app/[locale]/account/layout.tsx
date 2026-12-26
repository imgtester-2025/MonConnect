import type { Metadata } from "next";

/** Accounts, sign-in and sign-up (including invitation links) stay out of search results. */
export const metadata: Metadata = { robots: { index: false } };

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return children;
}
