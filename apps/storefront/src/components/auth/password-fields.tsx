"use client";

import { Field } from "@/components/ui/form";
import { PasswordInput } from "@/components/ui/password-input";

/** A new password must have at least 8 characters, a letter and a digit. Returns the problem, or null. */
export function passwordProblem(password: string): string | null {
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return "Use at least 8 characters, with a letter and a number";
  }
  return null;
}

export function NewPasswordField({
  value,
  onChange,
  error,
}: {
  value: string;
  onChange: (value: string) => void;
  error?: string | undefined;
}) {
  return (
    <Field
      label="New password"
      htmlFor="new-password"
      error={error}
      hint="At least 8 characters, with a letter and a number."
    >
      <PasswordInput
        id="new-password"
        autoComplete="new-password"
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
    </Field>
  );
}
