"use client";

import React, { useEffect, useRef, useState } from "react";
import { usePWA } from "@/utils/PWAContext";
import styles from "./styles.module.css";

const LONG_PRESS_DURATION_MS = 800;

export default function PWAControls() {
  const {
    isOnline,
    hasUpdate,
    isReloading,
    reloadApp,
    hardReloadAndClearCache,
  } = usePWA();

  const [isPressing, setIsPressing] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [showBackOnline, setShowBackOnline] = useState(false);

  const longPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const backOnlineTimerRef = useRef<number | null>(null);
  const wasOfflineRef = useRef(false);

  useEffect(() => {
    const handleOffline = () => {
      wasOfflineRef.current = true;
      setShowBackOnline(false);
      if (backOnlineTimerRef.current !== null) {
        window.clearTimeout(backOnlineTimerRef.current);
        backOnlineTimerRef.current = null;
      }
    };

    const handleOnline = () => {
      if (wasOfflineRef.current) {
        wasOfflineRef.current = false;
        setShowBackOnline(true);
        if (backOnlineTimerRef.current !== null) {
          window.clearTimeout(backOnlineTimerRef.current);
        }
        backOnlineTimerRef.current = window.setTimeout(() => {
          setShowBackOnline(false);
          backOnlineTimerRef.current = null;
        }, 2500);
      }
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);

    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
      }
      if (backOnlineTimerRef.current !== null) {
        window.clearTimeout(backOnlineTimerRef.current);
      }
    };
  }, []);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    setIsPressing(false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isReloading || e.button !== 0 || !e.isPrimary) return;
    longPressTriggeredRef.current = false;
    setIsPressing(true);

    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
    }

    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setIsPressing(false);
      longPressTimerRef.current = null;
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        navigator.vibrate?.(30);
      }
      setFeedbackMessage("ล้างแคชและรีโหลดใหม่...");
      void hardReloadAndClearCache();
    }, LONG_PRESS_DURATION_MS);
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (isReloading) return;

    if (longPressTriggeredRef.current) {
      longPressTriggeredRef.current = false;
      return;
    }

    if (e.shiftKey) {
      setFeedbackMessage("ล้างแคชและรีโหลดใหม่...");
      void hardReloadAndClearCache();
      return;
    }

    setFeedbackMessage(
      hasUpdate ? "กำลังอัปเดตเวอร์ชันใหม่..." : "กำลังรีโหลด...",
    );
    void reloadApp();
  };

  const handleUpdateClick = () => {
    if (isReloading) return;
    setFeedbackMessage("กำลังอัปเดตเวอร์ชันใหม่...");
    void reloadApp();
  };

  const circumference = 2 * Math.PI * 19;

  return (
    <div className="exclude-from-capture">
      {/* Top-center Online/Offline status pill */}
      {!isOnline && (
        <div
          className={`${styles.statusPill} ${styles.statusOffline}`}
          role="status"
          aria-live="polite"
        >
          <span>📡 OFFLINE • ใช้ข้อมูลในเครื่อง</span>
        </div>
      )}

      {isOnline && showBackOnline && (
        <div
          className={`${styles.statusPill} ${styles.statusOnline}`}
          role="status"
          aria-live="polite"
        >
          <span>✅ กลับมาออนไลน์แล้ว</span>
        </div>
      )}

      {/* Brief reload / hard reload feedback toast */}
      {feedbackMessage && (
        <div className={styles.feedbackToast} role="status" aria-live="polite">
          <span>{feedbackMessage}</span>
        </div>
      )}

      {/* Top-right Floating Glass Reload Button */}
      <button
        type="button"
        onPointerDown={handlePointerDown}
        onPointerUp={clearLongPressTimer}
        onPointerLeave={clearLongPressTimer}
        onPointerCancel={clearLongPressTimer}
        onClick={handleClick}
        onContextMenu={(e) => e.preventDefault()}
        disabled={isReloading}
        aria-busy={isReloading}
        aria-label={
          hasUpdate
            ? "มีเวอร์ชันใหม่ แตะเพื่ออัปเดต หรือกดค้างเพื่อล้างแคชและรีโหลด"
            : "รีโหลดหน้า (แตะเพื่อรีโหลด, กดค้างเพื่อล้างแคชและรีโหลดใหม่)"
        }
        title={
          hasUpdate
            ? "มีเวอร์ชันใหม่ • แตะเพื่ออัปเดต / กดค้างเพื่อล้างแคช"
            : "แตะ: รีโหลด • กดค้าง: ล้างแคช & รีโหลดใหม่ (Shift+Click)"
        }
        className={`${styles.reloadButton} ${
          hasUpdate ? styles.reloadButtonUpdate : ""
        } ${isPressing ? styles.reloadButtonPressing : ""}`}
      >
        {/* Long-press progress ring */}
        <svg
          className={styles.progressRing}
          viewBox="0 0 44 44"
          aria-hidden="true"
        >
          <circle
            cx="22"
            cy="22"
            r="19"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={isPressing ? 0 : circumference}
            className={`${styles.progressCircle} ${
              isPressing ? styles.progressCircleActive : ""
            }`}
          />
        </svg>

        {/* Reload Icon */}
        <svg
          className={`${styles.reloadIcon} ${isReloading ? styles.spin : ""}`}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
          <polyline points="21 3 21 9 15 9" />
        </svg>

        {/* Update Indicator Dot */}
        {hasUpdate && <span className={styles.updateDot} aria-hidden="true" />}
      </button>

      {/* Dismissible Update Banner above GlassNavbar */}
      {hasUpdate && !updateBannerDismissed && (
        <div className={styles.updateBanner} role="status" aria-live="polite">
          <span className={styles.updateBannerText}>
            ⚡ มีเวอร์ชันใหม่พร้อมใช้งาน
          </span>
          <div className={styles.updateBannerActions}>
            <button
              type="button"
              onClick={handleUpdateClick}
              disabled={isReloading}
              className={styles.updateActionBtn}
            >
              {isReloading ? "กำลังอัปเดต..." : "อัปเดตเลย"}
            </button>
            <button
              type="button"
              onClick={() => setUpdateBannerDismissed(true)}
              className={styles.updateDismissBtn}
              aria-label="ปิดการแจ้งเตือนอัปเดต"
            >
              ✕
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
