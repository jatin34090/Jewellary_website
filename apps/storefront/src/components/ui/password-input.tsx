"use client";

import type { InputHTMLAttributes } from "react";
import { useState } from "react";

import { inputClass } from "./form";

/**
 * Password input with a button that shows or hides the text. The toggle is skipped in the tab order so it
 * does not get in the way of the form, but screen readers can still reach it by its label.
 */
export function PasswordInput(props: InputHTMLAttributes<HTMLInputElement>) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <input
        {...props}
        type={visible ? "text" : "password"}
        className={`${inputClass} pr-11 ${props.className ?? ""}`}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
        onClick={() => {
          setVisible((value) => !value);
        }}
        className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-muted transition-colors hover:text-brown"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          className="size-5"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"
          />
          <circle cx="12" cy="12" r="3" />
          {visible ? <path strokeLinecap="round" d="M3 3l18 18" /> : null}
        </svg>
      </button>
    </div>
  );
}
