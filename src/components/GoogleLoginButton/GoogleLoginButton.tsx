"use client";

import React, { useState } from "react";
import { useAuth } from "@/utils/AuthContext";
import styles from "./styles.module.css";

interface GoogleLoginButtonProps {
  label?: string;
  className?: string;
  onSuccess?: () => void;
}

export default function GoogleLoginButton({
  label = "เข้าสู่ระบบด้วย Google",
  className = "",
  onSuccess,
}: GoogleLoginButtonProps) {
  const { login } = useAuth();
  const [submitting, setSubmitting] = useState(false);

  const handleClick = async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await login();
      onSuccess?.();
    } catch (err) {
      console.error("[GoogleLoginButton] Login failed or cancelled:", err);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={submitting}
      className={`${styles.googleBtn} ${className}`.trim()}
    >
      <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
        <path
          fill="#EA4335"
          d="M12 5c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 1.09 14.97 0 12 0 7.31 0 3.26 2.69 1.29 6.61l3.66 2.84C5.81 6.86 8.65 5 12 5z"
        />
        <path
          fill="#4285F4"
          d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.71 2.88c2.17-2 3.71-4.94 3.71-8.7z"
        />
        <path
          fill="#FBBC05"
          d="M4.95 14.55c-.22-.66-.35-1.36-.35-2.05s.13-1.39.35-2.05L1.29 7.61C.47 9.23 0 11.06 0 13s.47 3.77 1.29 5.39l3.66-2.84z"
        />
        <path
          fill="#34A853"
          d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.71-2.88c-1.08.72-2.45 1.16-4.22 1.16-3.35 0-6.19-1.86-7.05-4.45L1.29 17.76C3.26 21.69 7.31 24 12 24z"
        />
      </svg>
      <span>{submitting ? "กำลังเข้าสู่ระบบ..." : label}</span>
    </button>
  );
}
