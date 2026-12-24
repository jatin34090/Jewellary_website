import type { Metadata } from "next";

import { ForgotPasswordVerifyForm } from "@/components/auth/forgot-password-verify-form";

export const metadata: Metadata = {
  title: "Enter your code",
  robots: { index: false, follow: false },
};

export default function ForgotPasswordVerifyPage() {
  return <ForgotPasswordVerifyForm />;
}
