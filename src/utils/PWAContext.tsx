"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  initMusterScheduler,
  registerServiceWorker,
} from "@/utils/notifications";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

interface PWAContextType {
  isStandalone: boolean;
  isIOS: boolean;
  isOnline: boolean;
  canInstall: boolean;
  hasUpdate: boolean;
  isReloading: boolean;
  promptInstall: () => Promise<"accepted" | "dismissed" | "unavailable">;
  checkForUpdate: () => Promise<boolean>;
  reloadApp: () => Promise<void>;
  hardReloadAndClearCache: () => Promise<void>;
}

const PWAContext = createContext<PWAContextType | undefined>(undefined);

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone ===
      true
  );
}

function detectIOS(): boolean {
  if (typeof window === "undefined") return false;
  const userAgent = window.navigator.userAgent.toLowerCase();
  return (
    /iphone|ipad|ipod/.test(userAgent) ||
    (window.navigator.platform === "MacIntel" &&
      window.navigator.maxTouchPoints > 1)
  );
}

function postClearCacheMessage(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    const timer = window.setTimeout(finish, 800);
    try {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        window.clearTimeout(timer);
        finish();
      };
      worker.postMessage({ type: "CLEAR_CACHE" }, [channel.port2]);
    } catch {
      window.clearTimeout(timer);
      finish();
    }
  });
}

export function PWAProvider({ children }: { children: React.ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [hasUpdate, setHasUpdate] = useState(false);
  const [isReloading, setIsReloading] = useState(false);

  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const waitingWorkerRef = useRef<ServiceWorker | null>(null);
  const reloadingForUpdateRef = useRef(false);
  const hasReloadedRef = useRef(false);

  const triggerWindowReload = useCallback(() => {
    if (hasReloadedRef.current) return;
    hasReloadedRef.current = true;
    window.location.reload();
  }, []);

  useEffect(() => {
    let isMounted = true;
    let removeUpdateFoundListener: (() => void) | null = null;
    let lastUpdateCheck = Date.now();

    // 1. Defer initial environment detection to avoid synchronous setState in effect
    const initTimer = window.setTimeout(() => {
      if (!isMounted) return;
      setIsStandalone(detectStandalone());
      setIsIOS(detectIOS());
      setIsOnline(window.navigator.onLine);
    }, 0);

    // 2. Listen for display-mode changes
    const standaloneMql = window.matchMedia("(display-mode: standalone)");
    const handleDisplayModeChange = () => {
      if (isMounted) setIsStandalone(detectStandalone());
    };
    standaloneMql.addEventListener("change", handleDisplayModeChange);

    // 3. Listen for online/offline transitions
    const handleOnline = () => {
      if (isMounted) setIsOnline(true);
    };
    const handleOffline = () => {
      if (isMounted) setIsOnline(false);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    // 4. Capture Android/Chrome install prompt globally
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      if (isMounted) setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const handleAppInstalled = () => {
      if (isMounted) {
        setDeferredPrompt(null);
        setIsStandalone(true);
      }
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    window.addEventListener("appinstalled", handleAppInstalled);

    // 5. Initialize daily muster scheduler globally once
    const cleanupScheduler = initMusterScheduler();

    // 6. Listen for SW controller change (after SKIP_WAITING)
    const handleControllerChange = () => {
      if (reloadingForUpdateRef.current) {
        triggerWindowReload();
      }
    };
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener(
        "controllerchange",
        handleControllerChange,
      );
    }

    // 7. Register Service Worker & track updates
    registerServiceWorker().then((registration) => {
      if (!isMounted || !registration) return;
      registrationRef.current = registration;

      if (registration.waiting) {
        waitingWorkerRef.current = registration.waiting;
        setHasUpdate(true);
      }

      const handleUpdateFound = () => {
        const newWorker = registration.installing;
        if (!newWorker) return;

        newWorker.addEventListener("statechange", () => {
          if (
            newWorker.state === "installed" &&
            navigator.serviceWorker.controller
          ) {
            waitingWorkerRef.current = newWorker;
            if (isMounted) setHasUpdate(true);
          }
        });
      };

      registration.addEventListener("updatefound", handleUpdateFound);
      removeUpdateFoundListener = () => {
        registration.removeEventListener("updatefound", handleUpdateFound);
      };
    });

    // 8. Check for SW updates when user returns to app (throttled to 60s)
    const handleVisibilityChange = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastUpdateCheck > 60000
      ) {
        lastUpdateCheck = Date.now();
        registrationRef.current?.update().catch(() => {});
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      isMounted = false;
      window.clearTimeout(initTimer);
      standaloneMql.removeEventListener("change", handleDisplayModeChange);
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener(
        "beforeinstallprompt",
        handleBeforeInstallPrompt,
      );
      window.removeEventListener("appinstalled", handleAppInstalled);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener(
          "controllerchange",
          handleControllerChange,
        );
      }
      removeUpdateFoundListener?.();
      cleanupScheduler();
    };
  }, [triggerWindowReload]);

  const promptInstall = useCallback(async (): Promise<
    "accepted" | "dismissed" | "unavailable"
  > => {
    if (!deferredPrompt) return "unavailable";
    await deferredPrompt.prompt();
    const choiceResult = await deferredPrompt.userChoice;
    if (choiceResult.outcome === "accepted") {
      setDeferredPrompt(null);
      setIsStandalone(true);
    }
    return choiceResult.outcome;
  }, [deferredPrompt]);

  const checkForUpdate = useCallback(async (): Promise<boolean> => {
    const registration = registrationRef.current;
    if (!registration) return false;
    try {
      await registration.update();
      if (registration.waiting) {
        waitingWorkerRef.current = registration.waiting;
        setHasUpdate(true);
        return true;
      }
      return Boolean(waitingWorkerRef.current);
    } catch {
      return false;
    }
  }, []);

  const reloadApp = useCallback(async (): Promise<void> => {
    if (isReloading) return;
    setIsReloading(true);

    const waiting =
      waitingWorkerRef.current || registrationRef.current?.waiting;

    if (waiting) {
      reloadingForUpdateRef.current = true;
      waiting.postMessage({ type: "SKIP_WAITING" });
      // Fallback if controllerchange does not fire promptly
      window.setTimeout(() => {
        triggerWindowReload();
      }, 1200);
      return;
    }

    try {
      await Promise.race([
        registrationRef.current?.update() ?? Promise.resolve(),
        new Promise((resolve) => window.setTimeout(resolve, 600)),
      ]);
    } catch {
      // Proceed to reload even if update check fails
    }

    triggerWindowReload();
  }, [isReloading, triggerWindowReload]);

  const hardReloadAndClearCache = useCallback(async (): Promise<void> => {
    if (isReloading) return;
    setIsReloading(true);

    try {
      if ("caches" in window) {
        const cacheKeys = await window.caches.keys();
        await Promise.all(cacheKeys.map((key) => window.caches.delete(key)));
      }
    } catch (err) {
      console.warn("[PWA] Failed clearing caches directly:", err);
    }

    const activeWorker = registrationRef.current?.active;
    if (activeWorker) {
      await postClearCacheMessage(activeWorker);
    }

    const waiting =
      waitingWorkerRef.current || registrationRef.current?.waiting;
    if (waiting) {
      reloadingForUpdateRef.current = true;
      waiting.postMessage({ type: "SKIP_WAITING" });
      window.setTimeout(() => {
        triggerWindowReload();
      }, 1200);
      return;
    }

    triggerWindowReload();
  }, [isReloading, triggerWindowReload]);

  return (
    <PWAContext.Provider
      value={{
        isStandalone,
        isIOS,
        isOnline,
        canInstall: Boolean(deferredPrompt),
        hasUpdate,
        isReloading,
        promptInstall,
        checkForUpdate,
        reloadApp,
        hardReloadAndClearCache,
      }}
    >
      {children}
    </PWAContext.Provider>
  );
}

export function usePWA(): PWAContextType {
  const context = useContext(PWAContext);
  if (context === undefined) {
    throw new Error("usePWA must be used within a PWAProvider");
  }
  return context;
}
