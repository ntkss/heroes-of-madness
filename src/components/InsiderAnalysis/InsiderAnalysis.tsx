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
  savePlayerInsiderAnalysis,
} from "@/utils/firebase";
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

const THINKING_STATUS_MESSAGES = [
  "⚡ กำลังเชื่อมต่อ Gemini AI ส่องวงใน...",
  "📊 สแกนประวัติแมตช์ สถิติเลน และโพเดียม...",
  "🧠 วิเคราะห์จุดแข็ง-จุดอ่อน และทำนายอันดับ...",
  "🔥 กำลังปั่นคำแซวแบบมีจังหวะจะโคน...",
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

  // Total character budget across all revealed fields for smooth sequential streaming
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

  // Cycle AI thinking status messages while waiting for Gemini response
  useEffect(() => {
    if (!isLoading) return;
    const interval = setInterval(() => {
      setStatusTick((prev) => (prev + 1) % THINKING_STATUS_MESSAGES.length);
    }, 1250);
    return () => clearInterval(interval);
  }, [isLoading]);

  // Sequential running-text reveal when fresh AI response arrives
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
      isFetchingRef.current = true;
      setIsLoading(true);
      setErrorMsg(null);
      setStatusTick(0);

      try {
        const headers: Record<string, string> = {
          "Content-Type": "application/json",
        };
        if (forceReset && user) {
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
          message?: string;
          error?: string;
        };

        if (!res.ok || !payload.analysis) {
          throw new Error(
            payload.message || "ไม่สามารถเรียกใช้ AI คลุกวงในได้ในขณะนี้",
          );
        }

        const result = payload.analysis;

        // Persist into Firestore /players/{id} and LocalStorage fallback
        await savePlayerInsiderAnalysis(player.id, result);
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
    [digest, player.id, user, onAnalysisSaved],
  );

  // Trigger ONLY when user opens /players/[slug] and cache is missing or stale
  useEffect(() => {
    const visitKey = `${player.id}:${digest.dataHash}`;
    if (triggeredHashRef.current === visitKey) return;
    if (cachedAnalysis) {
      triggeredHashRef.current = visitKey;
      return;
    }

    triggeredHashRef.current = visitKey;
    const timer = setTimeout(() => {
      void runInsiderGeneration(false);
    }, 0);

    return () => clearTimeout(timer);
  }, [player.id, digest.dataHash, cachedAnalysis, runInsiderGeneration]);

  const handleAdminReset = useCallback(async () => {
    if (!isAdmin || isLoading) return;
    setGeneratedAnalysis(null);
    await savePlayerInsiderAnalysis(player.id, null);
    onAnalysisSaved?.(null);
    await runInsiderGeneration(true);
  }, [isAdmin, isLoading, player.id, onAnalysisSaved, runInsiderGeneration]);

  // Purely slice sequential revealed text across sections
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
      className={styles.insiderBox}
      aria-label="คลุกวงใน วิเคราะห์ผู้เล่นด้วย AI"
    >
      <div className={styles.headerRow}>
        <div className={styles.titleGroup}>
          <h3 className={styles.titleText}>
            <span>🎙️</span>
            <span>คลุกวงใน</span>
          </h3>
          <span className={styles.aiBadge}>GEMINI AI</span>
          {analysis && !isLoading && (
            <span
              className={isFromCache ? styles.cacheBadge : styles.liveBadge}
              title={
                isFromCache
                  ? "โหลดจาก Cache เพื่อประหยัด Token"
                  : "วิเคราะห์สดจาก Gemini AI"
              }
            >
              {isFromCache ? "⚡ CACHED" : "✨ FRESH"}
            </span>
          )}
        </div>

        <div className={styles.controlsGroup}>
          {isTyping && (
            <button
              type="button"
              onClick={skipTypingAnimation}
              className={styles.skipBtn}
            >
              ⚡ แสดงทั้งหมด
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={handleAdminReset}
              disabled={isLoading}
              className={styles.resetBtn}
              title="รีเซ็ต AI Cache และวิเคราะห์ใหม่ (Admin Only)"
            >
              {isLoading ? "RUNNING..." : "🔄 RESET AI"}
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
              {`>>> ANALYZING ${player.name.toUpperCase()} • MATCHES:${digest.allTimeMatches} • WR:${digest.allTimeWinrate}% • PODIUM:${digest.currentPodiumRank ? `#${digest.currentPodiumRank}` : "UNRANKED"} • SCANNING LANES & STREAKS...`}
            </span>
          </div>
        </div>
      )}

      {/* Error / Key Missing Notice */}
      {!isLoading && errorMsg && !analysis && (
        <div className={styles.errorBox}>
          <span>⚠️ {errorMsg}</span>
          {isAdmin && (
            <button
              type="button"
              onClick={handleAdminReset}
              className={`${styles.resetBtn} w-max`}
            >
              🔄 ลองวิเคราะห์ใหม่
            </button>
          )}
        </div>
      )}

      {/* AI Analysis Content */}
      {!isLoading && analysis && (
        <>
          {/* Future Podium Prediction */}
          <div className={styles.predictionBox}>
            <div className={styles.predictionHeader}>
              <span className={styles.predictionLabel}>
                🔮 ทำนายอนาคตจบซีซัน {digest.activeSeasonId}
              </span>
              <span className={styles.predictionRankBadge}>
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

          {/* Casual Rhyming Roasting Commentary */}
          {(revealed.summary || !isTyping) && (
            <p className={styles.summaryText}>
              {revealed.summary}
              {isTyping && revealed.activeSection === "summary" && (
                <span className={styles.cursor} />
              )}
            </p>
          )}

          {/* Strengths & Weaknesses */}
          {(revealed.strengths.length > 0 ||
            revealed.weaknesses.length > 0 ||
            !isTyping) && (
            <div className={styles.swGrid}>
              <div className={styles.strengthBox}>
                <span className={styles.swTitleStrength}>💪 จุดแข็ง</span>
                <ul className={styles.swList}>
                  {revealed.strengths.map((item, idx) => (
                    <li key={idx} className={styles.swItem}>
                      <span className="text-emerald-400 shrink-0">▸</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className={styles.weaknessBox}>
                <span className={styles.swTitleWeakness}>🩹 จุดอ่อน</span>
                <ul className={styles.swList}>
                  {revealed.weaknesses.map((item, idx) => (
                    <li key={idx} className={styles.swItem}>
                      <span className="text-rose-400 shrink-0">▸</span>
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {/* Rhyming Punchline */}
          {(revealed.roastLine || !isTyping) && (
            <blockquote className={styles.roastQuote}>
              “{revealed.roastLine}”
              {isTyping && revealed.activeSection === "roast" && (
                <span className={styles.cursor} />
              )}
            </blockquote>
          )}

          {/* Metadata Footer */}
          <div className={styles.metaFooter}>
            <span>
              วิเคราะห์จาก {analysis.totalMatchesAtGen ?? digest.allTimeMatches}{" "}
              แมตช์ • {formatGeneratedTime(analysis.generatedAt)}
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
