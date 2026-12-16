"use client";

import React, {
  useState,
  useEffect,
  useMemo,
  useRef,
  useCallback,
} from "react";
import { User } from "firebase/auth";
import {
  DbPlayer,
  Match,
  PlayerInsiderAnalysis,
  Season,
  getLocalInsiderAnalysis,
  isFirebaseConfigured,
  savePlayerInsiderAnalysis,
} from "@/utils/firebase";
import { useAuth } from "@/utils/AuthContext";
import GoogleLoginButton from "@/components/GoogleLoginButton";
import { buildPlayerInsiderDigest, isInsiderCacheValid } from "@/utils/insider";
import styles from "./styles.module.css";

interface InsiderAnalysisProps {
  player: DbPlayer;
  allPlayers: DbPlayer[];
  allMatches: Match[];
  seasons: Season[];
  activeSeasonId: number;
  isAdmin: boolean;
  user: User | null;
  onAnalysisSaved?: (analysis: PlayerInsiderAnalysis | null) => void;
}

const CLIENT_COOLDOWN_PREFIX = "hom_insider_cd_v1_";
const CLIENT_AUTO_COOLDOWN_MS = 60_000;

const THINKING_STATUS_MESSAGES = [
  "กำลังเชื่อมต่อ Gemini AI ส่องวงใน...",
  "สแกนประวัติแมตช์ สถิติเลน และโพเดียม...",
  "วิเคราะห์จุดแข็ง-จุดอ่อน และทำนายอันดับ...",
  "กำลังเรียบเรียงคำแซวแบบมีจังหวะ...",
];

function sliceSequentialList(
  items: string[],
  startOffset: number,
  budget: number,
): { list: string[]; nextOffset: number } {
  let offset = startOffset;
  const list: string[] = [];
  for (const item of items) {
    const avail = Math.max(0, budget - offset);
    if (avail > 0) {
      list.push(item.slice(0, avail));
    }
    offset += item.length;
  }
  return { list, nextOffset: offset };
}

export default function InsiderAnalysis({
  player,
  allPlayers,
  allMatches,
  seasons,
  activeSeasonId,
  isAdmin,
  user,
  onAnalysisSaved,
}: InsiderAnalysisProps) {
  const { loading: authLoading } = useAuth();
  const [generatedAnalysis, setGeneratedAnalysis] =
    useState<PlayerInsiderAnalysis | null>(null);
  const [wasLoadedFromServerCache, setWasLoadedFromServerCache] =
    useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusTick, setStatusTick] = useState(0);

  // Typewriter streaming reveal state (used only on fresh AI generation)
  const [isTyping, setIsTyping] = useState(false);
  const [typedChars, setTypedChars] = useState(0);

  const triggeredHashRef = useRef<string | null>(null);
  const isFetchingRef = useRef(false);

  const digest = useMemo(
    () =>
      buildPlayerInsiderDigest({
        player,
        allPlayers,
        allMatches,
        seasons,
        activeSeasonId,
      }),
    [player, allPlayers, allMatches, seasons, activeSeasonId],
  );

  // Check Firestore & LocalStorage caches purely in memo without cascading setState
  const cachedAnalysis = useMemo(() => {
    const firestoreCached = player.insiderAnalysis || null;
    if (isInsiderCacheValid(firestoreCached, digest.dataHash)) {
      return firestoreCached;
    }
    const localCached = getLocalInsiderAnalysis(player.id);
    if (isInsiderCacheValid(localCached, digest.dataHash)) {
      return localCached;
    }
    return null;
  }, [player.id, player.insiderAnalysis, digest.dataHash]);

  const analysis =
    generatedAnalysis && isInsiderCacheValid(generatedAnalysis, digest.dataHash)
      ? generatedAnalysis
      : cachedAnalysis;

  const isFromCache =
    Boolean(analysis) && (!generatedAnalysis || wasLoadedFromServerCache);

  const totalContentLength = useMemo(() => {
    if (!analysis) return 0;
    const swLen =
      analysis.strengths.join("").length + analysis.weaknesses.join("").length;
    return (
      analysis.predictedRank.length +
      analysis.predictionReason.length +
      analysis.summary.length +
      analysis.roastLine.length +
      swLen
    );
  }, [analysis]);

  useEffect(() => {
    if (!isLoading) return;
    const interval = setInterval(() => {
      setStatusTick((prev) => (prev + 1) % THINKING_STATUS_MESSAGES.length);
    }, 1250);
    return () => clearInterval(interval);
  }, [isLoading]);

  useEffect(() => {
    if (!isTyping || !analysis || totalContentLength === 0) return;

    const timer = setInterval(() => {
      setTypedChars((prev) => {
        const next = prev + 4;
        if (next >= totalContentLength) {
          setIsTyping(false);
          return totalContentLength;
        }
        return next;
      });
    }, 18);

    return () => clearInterval(timer);
  }, [isTyping, analysis, totalContentLength]);

  const skipTypingAnimation = useCallback(() => {
    setTypedChars(totalContentLength);
    setIsTyping(false);
  }, [totalContentLength]);

  const runInsiderGeneration = useCallback(
    async (forceReset: boolean) => {
      if (isFetchingRef.current) return;

      // Client-side spam-refresh cooldown guard (skipped on explicit Admin reset)
      if (!forceReset && typeof window !== "undefined") {
        try {
          const cdRaw = localStorage.getItem(
            `${CLIENT_COOLDOWN_PREFIX}${player.id}`,
          );
          if (cdRaw) {
            const parsedCd = JSON.parse(cdRaw) as {
              ts: number;
              hash: string;
            };
            if (
              parsedCd.hash === digest.dataHash &&
              Date.now() - parsedCd.ts < CLIENT_AUTO_COOLDOWN_MS
            ) {
              const waitSec = Math.ceil(
                (CLIENT_AUTO_COOLDOWN_MS - (Date.now() - parsedCd.ts)) / 1000,
              );
              setErrorMsg(
                `Token Guard: เพิ่งเรียกวิเคราะห์ไป รออีก ${waitSec} วินาที`,
              );
              return;
            }
          }
          localStorage.setItem(
            `${CLIENT_COOLDOWN_PREFIX}${player.id}`,
            JSON.stringify({ ts: Date.now(), hash: digest.dataHash }),
          );
        } catch {
          // Ignore storage errors
        }
      }

      isFetchingRef.current = true;
      setIsLoading(true);
      setErrorMsg(null);
      setStatusTick(0);

      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (user) {
          try {
            const idToken = await user.getIdToken();
            if (idToken) {
              headers.Authorization = `Bearer ${idToken}`;
            }
          } catch {
            // Proceed; server validates authorization
          }
        }

        const res = await fetch("/api/insider", {
          method: "POST",
          headers,
          body: JSON.stringify({
            digest,
            forceReset,
          }),
        });

        const payload = (await res.json()) as {
          analysis?: PlayerInsiderAnalysis;
          cached?: boolean;
          persistedServerSide?: boolean;
          message?: string;
          error?: string;
        };

        if (!res.ok || !payload.analysis) {
          throw new Error(
            payload.message || "ไม่สามารถเรียกใช้ AI คลุกวงในได้ในขณะนี้",
          );
        }

        const result = payload.analysis;

        await savePlayerInsiderAnalysis(player.id, result, {
          syncFirestore: !payload.persistedServerSide && isAdmin,
        });
        onAnalysisSaved?.(result);

        setGeneratedAnalysis(result);
        setWasLoadedFromServerCache(Boolean(payload.cached));

        const prefersReducedMotion =
          typeof window !== "undefined" &&
          window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        if (payload.cached || prefersReducedMotion) {
          setIsTyping(false);
        } else {
          setTypedChars(0);
          setIsTyping(true);
        }
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ";
        setErrorMsg(msg);
      } finally {
        setIsLoading(false);
        isFetchingRef.current = false;
      }
    },
    [digest, player.id, user, isAdmin, onAnalysisSaved],
  );

  useEffect(() => {
    const visitKey = `${player.id}:${digest.dataHash}:${user ? user.uid : "guest"}`;
    if (triggeredHashRef.current === visitKey) return;
    if (cachedAnalysis) {
      triggeredHashRef.current = visitKey;
      return;
    }
    if (authLoading) return;
    if (isFirebaseConfigured && !user) return;

    const timer = setTimeout(() => {
      if (triggeredHashRef.current === visitKey) return;
      triggeredHashRef.current = visitKey;
      void runInsiderGeneration(false);
    }, 0);

    return () => clearTimeout(timer);
  }, [
    player.id,
    digest.dataHash,
    cachedAnalysis,
    authLoading,
    user,
    runInsiderGeneration,
  ]);

  const handleAdminReset = useCallback(async () => {
    if (!isAdmin || isLoading) return;
    setGeneratedAnalysis(null);
    await savePlayerInsiderAnalysis(player.id, null);
    onAnalysisSaved?.(null);
    await runInsiderGeneration(true);
  }, [isAdmin, isLoading, player.id, onAnalysisSaved, runInsiderGeneration]);

  const revealed = useMemo(() => {
    if (!analysis) {
      return {
        predictedRank: "",
        predictionReason: "",
        summary: "",
        strengths: [] as string[],
        weaknesses: [] as string[],
        roastLine: "",
        activeSection: "",
      };
    }

    if (!isTyping) {
      return {
        predictedRank: analysis.predictedRank,
        predictionReason: analysis.predictionReason,
        summary: analysis.summary,
        strengths: analysis.strengths,
        weaknesses: analysis.weaknesses,
        roastLine: analysis.roastLine,
        activeSection: "",
      };
    }

    let offset = 0;
    const predictedRank = analysis.predictedRank.slice(
      0,
      Math.max(0, typedChars - offset),
    );
    offset += analysis.predictedRank.length;

    const predictionReason = analysis.predictionReason.slice(
      0,
      Math.max(0, typedChars - offset),
    );
    offset += analysis.predictionReason.length;

    const summary = analysis.summary.slice(0, Math.max(0, typedChars - offset));
    offset += analysis.summary.length;

    const strengthsRes = sliceSequentialList(
      analysis.strengths,
      offset,
      typedChars,
    );
    offset = strengthsRes.nextOffset;

    const weaknessesRes = sliceSequentialList(
      analysis.weaknesses,
      offset,
      typedChars,
    );
    offset = weaknessesRes.nextOffset;

    const roastLine = analysis.roastLine.slice(
      0,
      Math.max(0, typedChars - offset),
    );

    let activeSection = "roast";
    if (predictedRank.length < analysis.predictedRank.length) {
      activeSection = "predictedRank";
    } else if (predictionReason.length < analysis.predictionReason.length) {
      activeSection = "predictionReason";
    } else if (summary.length < analysis.summary.length) {
      activeSection = "summary";
    } else if (
      strengthsRes.list.join("").length < analysis.strengths.join("").length
    ) {
      activeSection = "strengths";
    } else if (
      weaknessesRes.list.join("").length < analysis.weaknesses.join("").length
    ) {
      activeSection = "weaknesses";
    }

    return {
      predictedRank,
      predictionReason,
      summary,
      strengths: strengthsRes.list,
      weaknesses: weaknessesRes.list,
      roastLine,
      activeSection,
    };
  }, [analysis, isTyping, typedChars]);

  const formatGeneratedTime = (ts?: number) => {
    if (!ts) return "-";
    return new Date(ts).toLocaleString("th-TH", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  return (
    <section
      className={styles.insiderSection}
      aria-label="คลุกวงใน วิเคราะห์ผู้เล่นด้วย AI"
    >
      <div className={styles.headerRow}>
        <div className={styles.titleGroup}>
          <h3 className={styles.titleText}>
            <svg
              className="w-3.5 h-3.5 text-neon-blue shrink-0"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
              <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
              <line x1="12" x2="12" y1="19" y2="22" />
            </svg>
            <span>คลุกวงใน</span>
          </h3>
          {analysis && !isLoading && (
            <span className="inline-flex items-center gap-1.5">
              <span
                className={
                  isFromCache ? styles.statusDotCached : styles.statusDotLive
                }
                aria-hidden="true"
              />
              <span className={styles.statusMeta}>
                {isFromCache ? "แคช" : "วิเคราะห์สด"}
              </span>
            </span>
          )}
        </div>

        <div className={styles.controlsGroup}>
          {isTyping && (
            <button
              type="button"
              onClick={skipTypingAnimation}
              className={styles.textActionBtn}
            >
              แสดงทั้งหมด
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={handleAdminReset}
              disabled={isLoading}
              className={styles.resetActionBtn}
              title="รีเซ็ต AI Cache และวิเคราะห์ใหม่ (Admin Only)"
            >
              <svg
                className={`w-3 h-3 ${isLoading ? "animate-spin" : ""}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
                <path d="M21 3v5h-5" />
                <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
                <path d="M8 16H3v5" />
              </svg>
              <span>{isLoading ? "กำลังวิเคราะห์..." : "รีเซ็ต AI"}</span>
            </button>
          )}
        </div>
      </div>

      {/* Loading State with Running Animation */}
      {isLoading && (
        <div className={styles.loadingPanel} role="status" aria-live="polite">
          <div className={styles.scannerTrack}>
            <progress
              aria-label="กำลังวิเคราะห์คลุกวงในด้วย AI"
              className={styles.scannerProgress}
            />
            <div className={styles.scannerBeam} />
          </div>
          <div className={styles.runningStatusLine}>
            <span className={styles.pulseDot} />
            <span>{THINKING_STATUS_MESSAGES[statusTick]}</span>
          </div>
          <div className={styles.tickerViewport} aria-hidden="true">
            <span className={styles.tickerText}>
              {`ANALYZING ${player.name.toUpperCase()} · MATCHES:${digest.allTimeMatches} · WR:${digest.allTimeWinrate}% · PODIUM:${digest.currentPodiumRank ? `#${digest.currentPodiumRank}` : "UNRANKED"}`}
            </span>
          </div>
        </div>
      )}

      {/* Auth check in progress when no cache is available */}
      {!isLoading && !analysis && authLoading && (
        <div className="font-thai text-xs text-slate-400 py-1">
          กำลังตรวจสอบสิทธิ์ผู้ใช้...
        </div>
      )}

      {/* Google Login Gate when uncached & user not signed in */}
      {!isLoading &&
        !analysis &&
        !authLoading &&
        isFirebaseConfigured &&
        !user && (
          <div className="flex flex-col gap-3 py-1">
            <p className="font-thai text-[13.5px] text-slate-300 leading-relaxed">
              ยังไม่มีบทวิเคราะห์ล่าสุดสำหรับผู้เล่นนี้ เข้าสู่ระบบด้วย Google
              เพื่อเริ่มวิเคราะห์คลุกวงในด้วย AI
            </p>
            <GoogleLoginButton label="เข้าสู่ระบบด้วย Google เพื่อวิเคราะห์" />
          </div>
        )}

      {/* Error / Key Missing Notice */}
      {!isLoading && errorMsg && !analysis && (
        <div className={styles.errorNotice}>
          <span>{errorMsg}</span>
          {isAdmin && (
            <button
              type="button"
              onClick={handleAdminReset}
              className={styles.resetActionBtn}
            >
              ลองใหม่
            </button>
          )}
        </div>
      )}

      {/* AI Analysis Content — flat typography, zero nested boxes */}
      {!isLoading && analysis && (
        <>
          <div className={styles.predictionBlock}>
            <div className={styles.predictionTop}>
              <span className={styles.predictionLabel}>
                คาดการณ์จบซีซัน {digest.activeSeasonId}
              </span>
              <span className={styles.predictionRank}>
                {revealed.predictedRank}
                {isTyping && revealed.activeSection === "predictedRank" && (
                  <span className={styles.cursor} />
                )}
              </span>
            </div>
            {(revealed.predictionReason || !isTyping) && (
              <p className={styles.predictionReason}>
                {revealed.predictionReason}
                {isTyping && revealed.activeSection === "predictionReason" && (
                  <span className={styles.cursor} />
                )}
              </p>
            )}
          </div>

          {(revealed.summary || !isTyping) && (
            <p className={styles.summaryText}>
              {revealed.summary}
              {isTyping && revealed.activeSection === "summary" && (
                <span className={styles.cursor} />
              )}
            </p>
          )}

          {(revealed.strengths.length > 0 ||
            revealed.weaknesses.length > 0 ||
            !isTyping) && (
            <div className={styles.swGrid}>
              <div className={styles.swColumn}>
                <span className={styles.swHeading}>
                  <span className={styles.dotStrength} aria-hidden="true" />
                  <span>จุดแข็ง</span>
                </span>
                <ul className={styles.swList}>
                  {revealed.strengths.map((item, idx) => (
                    <li key={idx} className={styles.swItem}>
                      <span className={styles.swBullet}>•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className={styles.swColumn}>
                <span className={styles.swHeading}>
                  <span className={styles.dotWeakness} aria-hidden="true" />
                  <span>จุดอ่อน</span>
                </span>
                <ul className={styles.swList}>
                  {revealed.weaknesses.map((item, idx) => (
                    <li key={idx} className={styles.swItem}>
                      <span className={styles.swBullet}>•</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {(revealed.roastLine || !isTyping) && (
            <blockquote className={styles.roastQuote}>
              “{revealed.roastLine}”
              {isTyping && revealed.activeSection === "roast" && (
                <span className={styles.cursor} />
              )}
            </blockquote>
          )}

          <div className={styles.metaFooter}>
            <span>
              วิเคราะห์จาก {analysis.totalMatchesAtGen ?? digest.allTimeMatches}{" "}
              แมตช์ · {formatGeneratedTime(analysis.generatedAt)}
            </span>
            {analysis.tokenUsage?.totalTokens ? (
              <span>{analysis.tokenUsage.totalTokens} tokens</span>
            ) : null}
          </div>
        </>
      )}
    </section>
  );
}
