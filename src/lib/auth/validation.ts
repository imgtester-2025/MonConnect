import { z } from "zod";

export const signInSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(200),
});

/** The emailed sign-up code. Supabase can be set to send 6 to 10 digits; spaces from copying are fine. */
export const emailCode = z.string().transform((v) => v.replace(/\s/g, "")).pipe(z.string().regex(/^\d{6,10}$/));

export const signUpSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(10).max(200),
  displayName: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .refine((v) => !/https?:\/\/|www\./i.test(v), "Display names can't contain links"),
  locality: z.string().regex(/^[a-z0-9-]+$/),
  acceptTerms: z.literal(true),
  acceptDeals: z.literal(true),
});

export type SignUpInput = z.infer<typeof signUpSchema>;
