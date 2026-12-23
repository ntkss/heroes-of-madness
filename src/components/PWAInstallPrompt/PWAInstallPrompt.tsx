"use client";

import React, { useState, useEffect } from "react";
import {
  requestNotificationPermission,
  getNotificationPermissionState,
  sendLocalNotification,
  notifyMuster,
  NotificationPermissionState,
} from "@/utils/notifications";
import { usePWA } from "@/utils/PWAContext";
import styles from "./styles.module.css";

export default function PWAInstallPrompt({
  senderName,
}: {
  senderName?: string;
}) {
  const {
    isIOS,
    isStandalone,
    hasUpdate,
    isReloading,
    promptInstall,
    reloadApp,
    hardReloadAndClearCache,
  } = usePWA();

  const [showIOSModal, setShowIOSModal] = useState(false);
  const [notifState, setNotifState] =
    useState<NotificationPermissionState>("default");
  const [isMusterSending, setIsMusterSending] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setNotifState(getNotificationPermissionState());
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, []);

  // Handle PWA installation
  const handleInstallClick = async () => {
    if (isIOS) {
      setShowIOSModal(true);
      return;
    }

    const result = await promptInstall();
    if (result === "unavailable") {
      alert(
        "สามารถติดตั้งแอปได้โดยแตะที่เมนูการตั้งค่าของเบราว์เซอร์ แล้วเลือก 'ติดตั้งแอป' (Install App) หรือ 'เพิ่มไปยังหน้าจอโฮม'",
      );
    }
  };

  // Handle Notification Toggle
  const handleNotificationClick = async () => {
    if (notifState === "granted") {
      await sendLocalNotification("🔔 ระบบแจ้งเตือนเปิดใช้งานอยู่แล้ว", {
        body: "คุณจะได้รับการแจ้งเตือนผลการสุ่มทีม และแจ้งเตือนระดมพลเวลา 12:30 และ 18:00 น.",
      });
    } else {
      const granted = await requestNotificationPermission();
      setNotifState(granted ? "granted" : "denied");
    }
  };

  // Handle Manual Call-to-Arms (เรียกระดมพล)
  const handleCallToArms = async () => {
    if (isMusterSending) return;
    setIsMusterSending(true);
    try {
      await notifyMuster("manual", senderName);
      alert(
        `📢 เรียกระดมพลสำเร็จ! ส่งสัญญาณเตือนเข้าเครื่องผู้เล่น และแจ้งเตือนเข้ากลุ่ม LINE เรียบร้อยแล้ว`,
      );
    } catch (err) {
      console.error("Muster error:", err);
    } finally {
      setIsMusterSending(false);
    }
  };

  return (
    <>
      <div className={styles.wrapper}>
        {/* Mode Status Pill */}
        <div className={styles.statusRow}>
          <span
            className={`${styles.modeBadge} ${
              isStandalone
                ? styles.modeBadgeStandalone
                : styles.modeBadgeBrowser
            }`}
          >
            {isStandalone
              ? "📱 โหมด WebApp (Standalone)"
              : "🌐 โหมดเบราว์เซอร์"}
          </span>
        </div>

        <div className={styles.container}>
          {/* 1. Install PWA Button (Visible if not in standalone mode) */}
          {!isStandalone && (
            <button
              type="button"
              onClick={handleInstallClick}
              className={`${styles.actionBtn} ${styles.installBtn}`}
              title="ติดตั้งสัญลักษณ์แอป Heroes of Madness ลงหน้าจอโฮม"
            >
              <span>📲 ติดตั้งแอป (PWA)</span>
            </button>
          )}

          {/* 2. Update Available Button */}
          {hasUpdate && (
            <button
              type="button"
              onClick={reloadApp}
              disabled={isReloading}
              className={`${styles.actionBtn} ${styles.updateBtn}`}
              title="มีเวอร์ชันใหม่พร้อมใช้งาน แตะเพื่ออัปเดตทันที"
            >
              <span>{isReloading ? "⏳ กำลังอัปเดต..." : "⚡ อัปเดตแอป"}</span>
            </button>
          )}

          {/* 3. Force Reload & Clear Cache Button */}
          <button
            type="button"
            onClick={hardReloadAndClearCache}
            disabled={isReloading}
            className={`${styles.actionBtn} ${styles.reloadBtn}`}
            title="ล้างแคชของ Service Worker และรีโหลดหน้าเว็บใหม่ทั้งหมด"
          >
            <span>
              {isReloading ? "⏳ กำลังรีโหลด..." : "🔄 รีโหลด & ล้างแคช"}
            </span>
          </button>

          {/* 4. Notification Control */}
          <button
            type="button"
            onClick={handleNotificationClick}
            className={`${styles.actionBtn} ${
              notifState === "granted"
                ? styles.notifyBtnActive
                : styles.notifyBtnInactive
            }`}
            title="เปิด/ตรวจสอบการแจ้งเตือนสุ่มทีมและเรียกระดมพล"
          >
            <span>
              {notifState === "granted"
                ? "🔔 แจ้งเตือน: เปิดแล้ว"
                : "🔕 เปิดแจ้งเตือน"}
            </span>
          </button>

          {/* 5. Call to Arms Button (เรียกระดมพล) */}
          <button
            type="button"
            onClick={handleCallToArms}
            disabled={isMusterSending}
            className={`${styles.actionBtn} ${styles.musterBtn}`}
            title="เรียกระดมพลผู้เล่นทุกคนเข้าเล่นเกมเดี๋ยวนี้ (ส่งแจ้งเตือนเข้าเครื่อง & กลุ่ม LINE)"
          >
            <span>
              {isMusterSending ? "⏳ กำลังระดมพล..." : "📢 เรียกระดมพล"}
            </span>
          </button>
        </div>
      </div>

      {/* iOS Safari Installation Guide Modal */}
      {showIOSModal && (
        <div
          className={styles.modalOverlay}
          onClick={() => setShowIOSModal(false)}
        >
          <div
            className={styles.modalCard}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={styles.modalHeader}>
              <h3 className={styles.modalTitle}>
                <span>📲</span> ติดตั้งลงหน้าจอโฮม (iOS)
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSModal(false)}
                className={styles.closeBtn}
                aria-label="ปิดหน้าต่างแนะนำการติดตั้ง"
              >
                ✕
              </button>
            </div>

            <div className={styles.stepList}>
              <div className={styles.stepItem}>
                <span className={styles.stepNumber}>1</span>
                <span className={styles.stepText}>
                  แตะปุ่ม <strong>แชร์ ⎋ (Share)</strong> ที่แถบเมนูด้านล่างของ
                  Safari
                </span>
              </div>
              <div className={styles.stepItem}>
                <span className={styles.stepNumber}>2</span>
                <span className={styles.stepText}>
                  เลื่อนลงมาแล้วแตะที่{" "}
                  <strong>➕ เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong>
                </span>
              </div>
              <div className={styles.stepItem}>
                <span className={styles.stepNumber}>3</span>
                <span className={styles.stepText}>
                  แตะ <strong>เพิ่ม (Add)</strong> ที่มุมขวาบน
                  เพื่อเปิดใช้งานแบบแอปเต็มจอและรับการแจ้งเตือน
                </span>
              </div>
            </div>

            <div className={styles.modalFooter}>
              <button
                type="button"
                onClick={() => setShowIOSModal(false)}
                className={styles.confirmBtn}
              >
                เข้าใจแล้ว
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
