"use client";

import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import Link from "next/link";
import {
  Match,
  MatchMode,
  DbPlayer,
  RankConfig,
  SeasonPlayerStat,
  Season,
  getWeightedWinrate,
  getRequiredMinMatches,
  getAllTimeMinMatches,
  togglePlayerFeedback,
  PlayerFeedback,
  getPlayerReadableSlug,
} from "@/utils/firebase";
import styles from "./styles.module.css";
import PodiumStandings from "@/components/PodiumStandings";
import { useAuth } from "@/utils/AuthContext";
import { normalizeLane } from "@/constants/heroes";
import { ConsolidatedWinRateChart } from "@/components/Charts";
import { useBadgeConfig } from "@/utils/badgeConfig";
import { isUnderdogComeback } from "@/utils/winrate";

interface HistoryDashboardProps {
  matches: Match[];
  onDeleteMatch: (id: string) => void;
  onDeleteAllMatches: (mode?: MatchMode) => void;
  onUpdateWinner: (
    id: string,
    winner: "teamA" | "teamB",
    underdogMvp?: string | null,
    resultImageUrl?: string | null,
  ) => Promise<void> | void;
  onUpdateUnderdogMvp?: (id: string, underdogMvp: string | null) => void;
  availablePlayers: DbPlayer[];
  rankConfig: RankConfig;
  isAdmin?: boolean;
  activeSeasonId?: number;
  seasons?: Season[];
  activeMode?: MatchMode;
  onModeChange?: (mode: MatchMode) => void;
}

// Client-side image compression helper using Canvas for match result screenshots
// Uses ObjectURL + immediate Canvas memory release to prevent mobile Safari WebKit OOM
const compressMatchResultImage = (
  file: File,
  maxWidth = 1024,
  maxHeight = 768,
): Promise<string> => {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new window.Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const canvas = document.createElement("canvas");
      let width = img.width;
      let height = img.height;

      if (width > height) {
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
      } else {
        if (height > maxHeight) {
          width = Math.round((width * maxHeight) / height);
          height = maxHeight;
        }
      }

      canvas.width = width;
      canvas.height = height;

      const ctx = canvas.getContext("2d");
      if (!ctx) {
        canvas.width = 0;
        canvas.height = 0;
        reject(new Error("Canvas context could not be created"));
        return;
      }

      ctx.drawImage(img, 0, 0, width, height);
      const compressedBase64 = canvas.toDataURL("image/jpeg", 0.72);
      // Free WebKit GPU canvas memory immediately on mobile devices
      canvas.width = 0;
      canvas.height = 0;
      resolve(compressedBase64);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(objectUrl);
      reject(err);
    };
    img.src = objectUrl;
  });
};

interface MatchCardProps {
  match: Match;
  availablePlayers: DbPlayer[];
  isAdmin: boolean;
  getPlayerDisplayName: (idOrName: string) => string;
  getPlayerKey: (idOrName: string) => string;
  formatDate: (timestamp: number) => string;
  editingMatchId: string | null;
  setEditingMatchId: (id: string | null) => void;
  handleWinnerChange: (
    id: string,
    winner: "teamA" | "teamB",
    underdogMvp?: string | null,
    resultImageUrl?: string | null,
  ) => Promise<void> | void;
  onUpdateUnderdogMvp?: (id: string, underdogMvp: string | null) => void;
  handleDelete: (id: string) => void;
}

function MatchCardComponent({
  match,
  availablePlayers,
  isAdmin,
  getPlayerDisplayName,
  getPlayerKey,
  formatDate,
  editingMatchId,
  setEditingMatchId,
  handleWinnerChange,
  handleDelete,
  onUpdateUnderdogMvp,
}: MatchCardProps) {
  const { user } = useAuth();
  const [prevFeedback, setPrevFeedback] = useState(match.feedback);
  const [localFeedback, setLocalFeedback] = useState<{
    [playerKey: string]: PlayerFeedback;
  }>(match.feedback || {});
  const [selectedWinner, setSelectedWinner] = useState<
    "teamA" | "teamB" | null
  >(match.winner);
  const [pendingResultImage, setPendingResultImage] = useState<
    string | null | undefined
  >(undefined);
  const [imageError, setImageError] = useState<string>("");
  const [isSavingResult, setIsSavingResult] = useState<boolean>(false);
  const [isLightboxOpen, setIsLightboxOpen] = useState<boolean>(false);

  // Lock page scrollbar when fullscreen image lightbox is open
  useEffect(() => {
    if (!isLightboxOpen) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [isLightboxOpen]);

  const effectiveDraftImage =
    pendingResultImage !== undefined
      ? pendingResultImage
      : match.resultImageUrl || null;

  const handleResultImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImageError("");
    if (file.size > 15 * 1024 * 1024) {
      setImageError("ขนาดไฟล์ใหญ่เกินไป (สูงสุด 15MB)");
      return;
    }
    try {
      const compressed = await compressMatchResultImage(file);
      setPendingResultImage(compressed);
    } catch {
      setImageError("ไม่สามารถประมวลผลรูปภาพได้");
    } finally {
      e.target.value = "";
    }
  };

  const handleSaveOutcome = async () => {
    if (!selectedWinner || isSavingResult) return;
    setIsSavingResult(true);
    try {
      await handleWinnerChange(
        match.id,
        selectedWinner,
        undefined,
        pendingResultImage,
      );
      setPendingResultImage(undefined);
    } finally {
      setIsSavingResult(false);
    }
  };

  // Sync localFeedback if match updates
  if (match.feedback !== prevFeedback) {
    setPrevFeedback(match.feedback);
    setLocalFeedback(match.feedback || {});
  }

  const handleFeedbackClick = async (
    playerKey: string,
    type: "likes" | "dislikes",
  ) => {
    if (!user) {
      alert("Please log in to rate player performance.");
      return;
    }

    const updatedFb = await togglePlayerFeedback(
      match.id,
      playerKey,
      type,
      user.uid,
    );

    if (updatedFb) {
      setLocalFeedback((prev) => {
        const pKeyLower = playerKey.toLowerCase();
        return {
          ...prev,
          [playerKey]: updatedFb,
          [pKeyLower]: updatedFb,
        };
      });
    }
  };

  const badgeConfig = useBadgeConfig();
  const isUnderdog = Boolean(
    match.isUnderdogMatch ||
    (match.predictedWinRateDiff !== undefined &&
      match.predictedWinRateDiff >= 7),
  );
  const isComeback = isUnderdogComeback(match);

  const renderRoster = (
    team: string[],
    lanes: string[] | undefined,
    heroes: string[] | undefined,
    side: "teamA" | "teamB",
  ) => {
    const defaultLanes = ["Exp", "Jungle", "Mid", "Gold", "Roam"];
    return (
      <div className={styles.rosterList}>
        {team.map((playerNameOrId, idx) => {
          const pKey = getPlayerKey(playerNameOrId);
          const name = getPlayerDisplayName(playerNameOrId);
          const dbPlayer = availablePlayers.find(
            (p) => p.id.toLowerCase() === pKey.toLowerCase(),
          );
          const lane = lanes ? normalizeLane(lanes[idx]) : defaultLanes[idx];
          const hero = heroes ? heroes[idx] : undefined;
          const feedback = localFeedback[pKey] ||
            localFeedback[pKey.toLowerCase()] || { likes: 0, dislikes: 0 };
          const userVote =
            user && feedback.userVotes ? feedback.userVotes[user.uid] : null;
          const isLiked = userVote === "likes";
          const isDisliked = userVote === "dislikes";

          const isWinningUnderdogPlayer = Boolean(
            isComeback &&
            ((side === "teamA" && match.winner === "teamA") ||
              (side === "teamB" && match.winner === "teamB")),
          );

          const isUnderdogMvp = Boolean(
            match.underdogMvp &&
            (pKey.toLowerCase() === match.underdogMvp.toLowerCase() ||
              (dbPlayer &&
                dbPlayer.id.toLowerCase() ===
                  match.underdogMvp.toLowerCase()) ||
              (dbPlayer &&
                dbPlayer.name.toLowerCase() ===
                  match.underdogMvp.toLowerCase())),
          );

          return (
            <div key={idx} className={styles.rosterRow}>
              <div className={styles.rosterPlayerInfo}>
                <div className={styles.miniAvatar}>
                  <img
                    src={
                      dbPlayer?.avatar ||
                      `https://api.dicebear.com/9.x/pixel-art/svg?seed=${pKey}&backgroundColor=1a1a2e`
                    }
                    alt={name}
                    className="object-cover w-full h-full"
                  />
                </div>
                <div className={styles.playerMeta}>
                  <div className="flex items-center gap-1">
                    <span className={styles.playerName}>{name}</span>
                    {isWinningUnderdogPlayer && (
                      <span className={styles.playerComebackBadge}>
                        {badgeConfig.underdogComeback.icon}{" "}
                        {badgeConfig.underdogComeback.name}
                      </span>
                    )}
                    {isUnderdogMvp && (
                      <span className={styles.playerMvpBadge}>
                        {badgeConfig.underdogLosingMvp.icon}{" "}
                        {badgeConfig.underdogLosingMvp.name}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className={styles.playerLaneBadge}>{lane}</span>
                    {hero && (
                      <span className={styles.playerHeroBadge}>• {hero}</span>
                    )}
                  </div>
                </div>
              </div>

              <div className={styles.playerActions}>
                <Link
                  href={`/players/${getPlayerReadableSlug(dbPlayer, pKey)}`}
                  className={styles.profileLinkBtn}
                >
                  PROFILE 👤
                </Link>

                <div className={styles.feedbackContainer}>
                  <button
                    onClick={() => handleFeedbackClick(pKey, "likes")}
                    className={`${styles.likeBtn} ${isLiked ? styles.activeLikeBtn : ""} ${!user ? styles.disabledFeedbackBtn : ""}`}
                    title={
                      !user
                        ? "Log in to rate performance"
                        : isLiked
                          ? "Click to remove like"
                          : "Like performance"
                    }
                  >
                    👍{" "}
                    <span className={styles.feedbackCount}>
                      {feedback.likes}
                    </span>
                  </button>
                  <button
                    onClick={() => handleFeedbackClick(pKey, "dislikes")}
                    className={`${styles.dislikeBtn} ${isDisliked ? styles.activeDislikeBtn : ""} ${!user ? styles.disabledFeedbackBtn : ""}`}
                    title={
                      !user
                        ? "Log in to rate performance"
                        : isDisliked
                          ? "Click to remove dislike"
                          : "Dislike performance"
                    }
                  >
                    👎{" "}
                    <span className={styles.feedbackCount}>
                      {feedback.dislikes}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  const getModeBadge = (mode?: MatchMode) => {
    switch (mode) {
      case "HERO_ROV":
        return {
          icon: "🔥",
          label: "HERO – ROV",
          className: styles.modeBadgeHeroRov,
        };
      case "HERO_MLBB":
        return {
          icon: "⚡",
          label: "HERO – MLBB",
          className: styles.modeBadgeHeroMlbb,
        };
      default:
        return {
          icon: "⚔️",
          label: "TEAM + LANE",
          className: styles.modeBadgeTeamLane,
        };
    }
  };

  const losingTeamPlayers =
    match.winner === "teamA"
      ? match.teamB
      : match.winner === "teamB"
        ? match.teamA
        : [];

  const modeBadgeInfo = getModeBadge(match.mode);

  return (
    <div
      className={`${styles.matchCardContainer} ${isUnderdog ? styles.underdogMatchCardContainer : ""}`}
    >
      <div className={styles.matchCard}>
        {/* Match Details */}
        <div className={styles.matchDetails}>
          {/* Header labels */}
          <div className={styles.matchDetailsHeader}>
            <div className="flex items-center gap-2">
              <span className={styles.matchDetailsHeaderTag}>MATCH LOG</span>
              {isUnderdog && (
                <span className={styles.underdogHeaderTag}>
                  {badgeConfig.underdogMatch.icon}{" "}
                  {badgeConfig.underdogMatch.name.toUpperCase()} • UNDERDOG
                </span>
              )}

              <span
                className={`${styles.modeBadge} ${modeBadgeInfo.className}`}
              >
                {modeBadgeInfo.icon} {modeBadgeInfo.label}
              </span>
            </div>
            <span className={styles.matchDetailsHeaderDate}>
              {formatDate(match.createdAt)}
            </span>
          </div>

          {/* Team roster grid */}
          <div className={styles.rosterGrid}>
            {/* Blue */}
            <div className={styles.rosterCol}>
              <span className={styles.rosterLabelBlue}>
                BLUE TEAM{" "}
                {match.underdogTeam === "teamA"
                  ? `🛡️ (ทีม${badgeConfig.underdogComeback.name})`
                  : ""}
              </span>
              {renderRoster(
                match.teamA,
                match.teamALanes,
                match.teamAHeroes,
                "teamA",
              )}
            </div>
            {/* Red */}
            <div className={styles.rosterCol}>
              <span className={styles.rosterLabelRed}>
                RED TEAM{" "}
                {match.underdogTeam === "teamB"
                  ? `🛡️ (ทีม${badgeConfig.underdogComeback.name})`
                  : ""}
              </span>
              {renderRoster(
                match.teamB,
                match.teamBLanes,
                match.teamBHeroes,
                "teamB",
              )}
            </div>
          </div>
        </div>

        {/* Action column */}
        <div className={styles.matchActionsCol}>
          {/* Winner tag */}
          {match.winner && editingMatchId !== match.id ? (
            <div className={styles.winnerWrapper}>
              <span className={styles.winnerLabel}>WINNER</span>
              <span
                className={`${styles.winnerTag} ${
                  match.winner === "teamA"
                    ? styles.winnerTagBlue
                    : styles.winnerTagRed
                }`}
              >
                {match.winner === "teamA" ? "BLUE TEAM" : "RED TEAM"}
              </span>
              {isAdmin && (
                <button
                  onClick={() => {
                    setSelectedWinner(match.winner);
                    setPendingResultImage(undefined);
                    setImageError("");
                    setEditingMatchId(match.id);
                  }}
                  className={styles.editWinnerBtn}
                  title="Edit match result"
                >
                  ✎ EDIT RESULT
                </button>
              )}

              {/* Saved Match Result Screenshot Preview */}
              {match.resultImageUrl && (
                <div className={styles.savedResultImageBox}>
                  <button
                    type="button"
                    onClick={() => setIsLightboxOpen(true)}
                    className={styles.savedResultThumbBtn}
                    title="คลิกเพื่อดูรูปผลการแข่งขันขนาดเต็ม"
                  >
                    <img
                      src={match.resultImageUrl}
                      alt="Match Result Screenshot"
                      className={styles.savedResultThumbImg}
                    />
                    <span className={styles.savedResultThumbLabel}>
                      📸 VIEW RESULT
                    </span>
                  </button>
                </div>
              )}

              {/* Underdog Comeback (Upset Victory) Section */}
              {isUnderdog && match.winner && isComeback && (
                <div className={styles.upsetVictorySection}>
                  <span className={styles.upsetVictoryHeaderTag}>
                    {badgeConfig.upsetVictory.icon}{" "}
                    {badgeConfig.upsetVictory.name.toUpperCase()}!
                  </span>
                  <span className={styles.upsetVictoryDesc}>
                    {badgeConfig.underdogComeback.icon}{" "}
                    {badgeConfig.underdogComeback.name} +0.20 WIN ยกทีม!
                  </span>
                </div>
              )}

              {/* Underdog Losing MVP Section - only shown when underdog team loses */}
              {isUnderdog && match.winner && !isComeback && (
                <div className={styles.underdogMvpSection}>
                  <span className={styles.underdogMvpHeaderTag}>
                    {badgeConfig.underdogLosingMvp.icon}{" "}
                    {badgeConfig.underdogLosingMvp.name} (+0.35 WIN)
                  </span>

                  {match.underdogMvp ? (
                    <div className={styles.underdogMvpDisplay}>
                      <span className={styles.underdogMvpName}>
                        🎖️ {getPlayerDisplayName(match.underdogMvp)}
                      </span>
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => onUpdateUnderdogMvp?.(match.id, null)}
                          className={styles.underdogMvpClearBtn}
                          title="Clear Underdog MVP"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ) : (
                    isAdmin && (
                      <div className="flex flex-col gap-1 w-full mt-1">
                        <select
                          className={styles.underdogMvpSelect}
                          defaultValue=""
                          onChange={(e) => {
                            if (e.target.value) {
                              onUpdateUnderdogMvp?.(match.id, e.target.value);
                            }
                          }}
                        >
                          <option value="" disabled>
                            🎖️ เลือก {badgeConfig.underdogLosingMvp.name}...
                          </option>
                          {losingTeamPlayers.map((pKey) => (
                            <option key={pKey} value={pKey}>
                              {getPlayerDisplayName(pKey)}
                            </option>
                          ))}
                        </select>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className={styles.pendingWrapper}>
              <span className={styles.pendingLabel}>
                {editingMatchId === match.id
                  ? "EDIT OUTCOME"
                  : "PENDING OUTCOME"}
              </span>
              {isAdmin && (
                <div className={styles.pendingBtnGrid}>
                  <div className="flex gap-2 w-full">
                    <button
                      type="button"
                      onClick={() => setSelectedWinner("teamA")}
                      className={`${styles.pendingBtnBlue} ${
                        selectedWinner === "teamA"
                          ? styles.pendingBtnBlueActive
                          : ""
                      }`}
                    >
                      {selectedWinner === "teamA" ? "✓ " : "👑 "}BLUE WIN
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedWinner("teamB")}
                      className={`${styles.pendingBtnRed} ${
                        selectedWinner === "teamB"
                          ? styles.pendingBtnRedActive
                          : ""
                      }`}
                    >
                      {selectedWinner === "teamB" ? "✓ " : "👑 "}RED WIN
                    </button>
                  </div>

                  {/* Screenshot Upload Area below BLUE WIN / RED WIN */}
                  <div className={styles.resultImageUploadSection}>
                    {effectiveDraftImage ? (
                      <div className={styles.resultImagePreviewCard}>
                        <button
                          type="button"
                          onClick={() => setIsLightboxOpen(true)}
                          className={styles.resultImagePreviewThumbBtn}
                          title="คลิกเพื่อดูรูปขยาย"
                        >
                          <img
                            src={effectiveDraftImage}
                            alt="Match Result Preview"
                            className={styles.resultImagePreviewImg}
                          />
                        </button>
                        <div className={styles.resultImagePreviewActions}>
                          <label className={styles.resultImageChangeBtn}>
                            📷 CHANGE
                            <input
                              type="file"
                              accept="image/*"
                              onChange={handleResultImageUpload}
                              className="hidden"
                              disabled={isSavingResult}
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => setPendingResultImage(null)}
                            className={styles.resultImageRemoveBtn}
                            disabled={isSavingResult}
                          >
                            ✕ REMOVE
                          </button>
                        </div>
                      </div>
                    ) : (
                      <label className={styles.resultImageUploadBtn}>
                        <span>📸 + แนบรูปผลแข่ง (CAP)</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleResultImageUpload}
                          className="hidden"
                          disabled={isSavingResult}
                        />
                      </label>
                    )}
                    {imageError && (
                      <span className={styles.resultImageErrorText}>
                        {imageError}
                      </span>
                    )}
                  </div>

                  {/* Save & Cancel Buttons */}
                  <button
                    type="button"
                    onClick={handleSaveOutcome}
                    disabled={!selectedWinner || isSavingResult}
                    className={styles.saveOutcomeBtn}
                  >
                    {isSavingResult ? "⏳ SAVING..." : "💾 SAVE RESULT"}
                  </button>

                  {editingMatchId === match.id && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedWinner(match.winner);
                        setPendingResultImage(undefined);
                        setImageError("");
                        setEditingMatchId(null);
                      }}
                      className={styles.cancelBtn}
                      disabled={isSavingResult}
                    >
                      ✕ CANCEL
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Fullscreen Lightbox Modal for Match Result Screenshot (Portal to body so CRT transform doesn't offset it) */}
          {isLightboxOpen &&
            (effectiveDraftImage || match.resultImageUrl) &&
            typeof document !== "undefined" &&
            createPortal(
              <div
                className="fixed inset-0 z-[9999] bg-black/90 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-hidden"
                style={{
                  position: "fixed",
                  inset: 0,
                  zIndex: 9999,
                  overflow: "hidden",
                }}
                onClick={() => setIsLightboxOpen(false)}
              >
                <div
                  className="bg-slate-950 border-2 border-neon-yellow/80 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-[0_0_40px_rgba(255,210,0,0.25)]"
                  style={{ maxHeight: "90vh", overflow: "hidden" }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 bg-black/80 shrink-0">
                    <span className="font-pixel text-[8.5px] sm:text-[10px] text-neon-yellow uppercase tracking-wider truncate">
                      📸 MATCH RESULT SCREENSHOT • {formatDate(match.createdAt)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsLightboxOpen(false)}
                      className="font-pixel text-[8px] text-slate-300 hover:text-white bg-rose-950/60 hover:bg-rose-600 border border-rose-500/50 px-2.5 py-1 cursor-pointer transition-colors uppercase shrink-0"
                    >
                      ✕ CLOSE
                    </button>
                  </div>
                  <div
                    className="p-2 sm:p-4 overflow-hidden flex items-center justify-center bg-black/60"
                    style={{ overflow: "hidden" }}
                  >
                    <img
                      src={(effectiveDraftImage || match.resultImageUrl) ?? ""}
                      alt="Match Result Fullscreen"
                      className="max-w-full max-h-[78vh] w-auto h-auto object-contain border border-slate-800"
                      style={{
                        maxHeight: "78vh",
                        maxWidth: "100%",
                        objectFit: "contain",
                      }}
                    />
                  </div>
                </div>
              </div>,
              document.body,
            )}

          {/* Delete button */}
          {isAdmin && (
            <button
              onClick={() => handleDelete(match.id)}
              className={styles.deleteBtn}
              title="Delete match log record"
            >
              <svg className={styles.deleteIcon} viewBox="0 0 24 24">
                <path d="M9 3v1H4v2h1v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V6h1V4h-5V3H9m2 2h2v1h-2V5m-3 3h2v10H8V8m4 0h2v10h-2V8m4 0h2v10h-2V8z" />
              </svg>
              DELETE LOG
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function HistoryDashboard({
  matches,
  onDeleteMatch,
  onDeleteAllMatches,
  onUpdateWinner,
  onUpdateUnderdogMvp,
  availablePlayers,
  rankConfig,
  isAdmin = false,
  activeSeasonId = 1,
  seasons,
  activeMode = "TEAM_LANE",
  onModeChange,
}: HistoryDashboardProps) {
  const [selectedSeasonId, setSelectedSeasonId] = React.useState<number | null>(
    null,
  );
  const [activeTab, setActiveTab] = React.useState<
    "history" | "stats" | "winrate_graph"
  >("history");
  const [statsSubTab, setStatsSubTab] = React.useState<"season" | "alltime">(
    "season",
  );
  const [editingMatchId, setEditingMatchId] = React.useState<string | null>(
    null,
  );
  const [deletingMatchId, setDeletingMatchId] = React.useState<string | null>(
    null,
  );
  const [isDeletingMatch, setIsDeletingMatch] = React.useState(false);
  const [internalSelectedMode, setInternalSelectedMode] =
    React.useState<MatchMode>("TEAM_LANE");
  const selectedMode = activeMode || internalSelectedMode;

  const handleModeChange = (newMode: MatchMode) => {
    setInternalSelectedMode(newMode);
    onModeChange?.(newMode);
  };

  // Determine effective season ID (defaults to activeSeasonId or 1 if selectedSeasonId is null)
  const effectiveSeasonId =
    selectedSeasonId !== null
      ? selectedSeasonId
      : activeSeasonId !== undefined
        ? activeSeasonId
        : 1;

  // Derive available season options dynamically from activeSeasonId, seasons archive, and matches
  const seasonOptions = React.useMemo(() => {
    const seasonIdsSet = new Set<number>();
    const activeId = activeSeasonId !== undefined ? activeSeasonId : 1;
    seasonIdsSet.add(activeId);

    if (seasons && seasons.length > 0) {
      seasons.forEach((s) => seasonIdsSet.add(s.id));
    }

    matches.forEach((m) => {
      const sId = m.seasonId !== undefined ? Number(m.seasonId) : 1;
      seasonIdsSet.add(sId);
    });

    const sortedIds = Array.from(seasonIdsSet).sort((a, b) => b - a);

    return sortedIds.map((id) => {
      const isCurrent = id === activeId;
      const archiveSeason = seasons?.find((s) => s.id === id);
      const baseName = archiveSeason?.name
        ? archiveSeason.name.toUpperCase()
        : `SEASON ${id}`;
      const label = isCurrent ? `${baseName} (CURRENT)` : baseName;
      return { id, label };
    });
  }, [activeSeasonId, seasons, matches]);

  // Filter matches of selected season
  const seasonMatches = React.useMemo(() => {
    return matches.filter((m) => {
      const mSeasonId = m.seasonId !== undefined ? Number(m.seasonId) : 1;
      return mSeasonId === effectiveSeasonId;
    });
  }, [matches, effectiveSeasonId]);

  // Filter matches by selected mode (strictly isolated, no ALL option)
  const modeFilteredMatches = React.useMemo(() => {
    return seasonMatches.filter((m) => {
      const matchMode = m.mode || "TEAM_LANE";
      return matchMode === selectedMode;
    });
  }, [seasonMatches, selectedMode]);

  // Dynamic minimum matches threshold for ranking qualification
  const seasonFinishedMatchCount = React.useMemo(() => {
    return modeFilteredMatches.filter((m) => !!m.winner).length;
  }, [modeFilteredMatches]);

  const allTimeFinishedMatchCount = React.useMemo(() => {
    return matches.filter(
      (m) => !!m.winner && (m.mode || "TEAM_LANE") === selectedMode,
    ).length;
  }, [matches, selectedMode]);

  const effectiveMinMatches = React.useMemo(() => {
    if (statsSubTab === "season") {
      return getRequiredMinMatches(
        seasonFinishedMatchCount,
        rankConfig.minMatches,
      );
    }
    return getAllTimeMinMatches(
      allTimeFinishedMatchCount,
      rankConfig.minMatches,
    );
  }, [
    statsSubTab,
    seasonFinishedMatchCount,
    allTimeFinishedMatchCount,
    rankConfig.minMatches,
  ]);

  const getPlayerKey = React.useCallback(
    (nameOrId: string) => {
      const key = (nameOrId || "").toLowerCase().trim();
      const found = availablePlayers.find(
        (p) =>
          (p.alias && p.alias.toLowerCase() === key) ||
          p.id.toLowerCase() === key ||
          p.id === nameOrId ||
          p.name.toLowerCase() === key,
      );
      return found ? found.id.toLowerCase() : key;
    },
    [availablePlayers],
  );
  const handlePurgeAllClick = () => {
    const modeLabel =
      selectedMode === "HERO_ROV"
        ? "RANDOM HERO – ROV"
        : selectedMode === "HERO_MLBB"
          ? "RANDOM HERO – MLBB"
          : "RANDOM TEAM + LANE";
    const confirmDelete = window.confirm(
      `⚠️ DANGER! ARE YOU SURE YOU WANT TO PURGE ALL [${modeLabel}] MATCH LOGS FROM THE CABINET DATABASE?\nTHIS ACTION CANNOT BE UNDONE!`,
    );
    if (confirmDelete) {
      onDeleteAllMatches(selectedMode);
    }
  };

  const formatDate = (timestamp: number) => {
    const d = new Date(timestamp);
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
  };

  const handleDelete = (id: string) => {
    setDeletingMatchId(id);
  };

  const handleConfirmDeleteLog = async () => {
    if (!deletingMatchId) return;
    setIsDeletingMatch(true);
    try {
      await onDeleteMatch(deletingMatchId);
      setDeletingMatchId(null);
    } catch (e) {
      console.error("Delete match log failed:", e);
    } finally {
      setIsDeletingMatch(false);
    }
  };

  const handleWinnerChange = async (
    id: string,
    winner: "teamA" | "teamB",
    underdogMvp?: string | null,
    resultImageUrl?: string | null,
  ) => {
    await onUpdateWinner(id, winner, underdogMvp, resultImageUrl);
    setEditingMatchId(null);
  };

  const getPlayerDisplayName = (idOrName: string) => {
    const key = (idOrName || "").toLowerCase().trim();
    const player = availablePlayers.find(
      (p) =>
        (p.alias && p.alias.toLowerCase() === key) ||
        p.id.toLowerCase() === key ||
        p.id === idOrName ||
        p.name.toLowerCase() === key,
    );
    return player ? player.name : idOrName;
  };

  // Dynamically compute player statistics from player documents (single source of truth) and matches logs (for unregistered players)
  const playerStats = React.useMemo(() => {
    const statsMap: Record<
      string,
      {
        wins: number;
        losses: number;
        matches: number;
        allTimeWins: number;
        allTimeMatches: number;
        allTimeLosses: number;
        dbPlayer?: DbPlayer;
      }
    > = {};

    const isTargetSeasonActive = effectiveSeasonId === activeSeasonId;
    const targetArchiveSeason = seasons?.find(
      (s) => s.id === effectiveSeasonId,
    );
    const hasArchiveStats = !!(
      targetArchiveSeason?.fighterStats &&
      targetArchiveSeason.fighterStats.length > 0
    );

    // 1. Initialize stats map
    if (selectedMode === "TEAM_LANE") {
      availablePlayers.forEach((player) => {
        let dbMatches = 0;
        let dbWinrate = 0;
        let dbWins = 0;
        let dbLosses = 0;

        if (isTargetSeasonActive) {
          dbMatches = Number(player.total_match_played) || 0;
          dbWinrate = Number(player.winrate) || 0;
          dbWins = Math.round((dbWinrate / 100) * dbMatches);
          dbLosses = dbMatches - dbWins;
        } else if (hasArchiveStats && targetArchiveSeason) {
          const arch = targetArchiveSeason.fighterStats.find(
            (s) =>
              s.id.toLowerCase() === player.id.toLowerCase() ||
              (player.alias &&
                s.alias.toLowerCase() === player.alias.toLowerCase()) ||
              s.name.toLowerCase() === player.name.toLowerCase(),
          );
          if (arch) {
            dbMatches = Number(arch.total_match_played) || 0;
            dbWinrate = Number(arch.winrate) || 0;
            dbWins =
              arch.wins !== undefined
                ? arch.wins
                : Math.round((dbWinrate / 100) * dbMatches);
            dbLosses =
              arch.losses !== undefined ? arch.losses : dbMatches - dbWins;
          }
        }

        const atMatches =
          player.allTimeMatches !== undefined
            ? Number(player.allTimeMatches)
            : Number(player.total_match_played) || 0;
        const atWinrate =
          player.allTimeWinrate !== undefined
            ? Number(player.allTimeWinrate)
            : Number(player.winrate) || 0;
        const atWins =
          player.allTimeWins !== undefined
            ? Number(player.allTimeWins)
            : Math.round((atWinrate / 100) * atMatches);
        const atLosses = atMatches - atWins;

        statsMap[player.id.toLowerCase()] = {
          wins: dbWins,
          losses: dbLosses,
          matches: dbMatches,
          allTimeWins: atWins,
          allTimeMatches: atMatches,
          allTimeLosses: atLosses,
          dbPlayer: player,
        };
      });
    } else {
      // For HERO_ROV and HERO_MLBB modes, initialize with 0 so statistics are 100% isolated to this mode
      availablePlayers.forEach((player) => {
        statsMap[player.id.toLowerCase()] = {
          wins: 0,
          losses: 0,
          matches: 0,
          allTimeWins: 0,
          allTimeMatches: 0,
          allTimeLosses: 0,
          dbPlayer: player,
        };
      });
    }

    const getPlayerKey = (nameOrId: string) => {
      const key = (nameOrId || "").toLowerCase().trim();
      const found = availablePlayers.find(
        (p) =>
          (p.alias && p.alias.toLowerCase() === key) ||
          p.id.toLowerCase() === key ||
          p.id === nameOrId ||
          p.name.toLowerCase() === key,
      );
      return found ? found.id.toLowerCase() : key;
    };

    // 2. Accumulate stats from matches log strictly for the selected mode
    // For TEAM_LANE: registered players' stats come from DB fields in active season,
    // or from archived season stats if frozen. If viewing an archived season without
    // frozen stats, accumulate from match logs.
    // For HERO_ROV/HERO_MLBB: all stats are 100% derived from match logs.
    const accumulateForRegistered =
      selectedMode !== "TEAM_LANE" ||
      (!isTargetSeasonActive && !hasArchiveStats);

    matches.forEach((match) => {
      if (!match.winner) return;
      if ((match.mode || "TEAM_LANE") !== selectedMode) return;

      const matchSeasonId =
        match.seasonId !== undefined ? Number(match.seasonId) : 1;
      const isCurrentSeason = matchSeasonId === effectiveSeasonId;

      const teamAPlayers = match.teamA || [];
      const teamBPlayers = match.teamB || [];

      const winningTeam =
        match.winner === "teamA" ? teamAPlayers : teamBPlayers;
      const losingTeam = match.winner === "teamA" ? teamBPlayers : teamAPlayers;

      winningTeam.forEach((playerNameOrId) => {
        const key = getPlayerKey(playerNameOrId);
        if (!statsMap[key]) {
          statsMap[key] = {
            wins: 0,
            losses: 0,
            matches: 0,
            allTimeWins: 0,
            allTimeLosses: 0,
            allTimeMatches: 0,
          };
        }
        if (accumulateForRegistered || !statsMap[key].dbPlayer) {
          if (isCurrentSeason) {
            statsMap[key].wins += 1;
            statsMap[key].matches += 1;
          }
          statsMap[key].allTimeWins += 1;
          statsMap[key].allTimeMatches += 1;
        }
      });

      losingTeam.forEach((playerNameOrId) => {
        const key = getPlayerKey(playerNameOrId);
        if (!statsMap[key]) {
          statsMap[key] = {
            wins: 0,
            losses: 0,
            matches: 0,
            allTimeWins: 0,
            allTimeLosses: 0,
            allTimeMatches: 0,
          };
        }
        if (accumulateForRegistered || !statsMap[key].dbPlayer) {
          if (isCurrentSeason) {
            statsMap[key].losses += 1;
            statsMap[key].matches += 1;
          }
          statsMap[key].allTimeLosses += 1;
          statsMap[key].allTimeMatches += 1;
        }
      });
    });

    const statsList = Object.entries(statsMap).map(([key, data]) => {
      const seasonWinrate =
        data.matches > 0 ? (data.wins / data.matches) * 100 : 0;
      const allTimeWinrate =
        data.allTimeMatches > 0
          ? (data.allTimeWins / data.allTimeMatches) * 100
          : 0;
      const name = data.dbPlayer
        ? data.dbPlayer.name
        : key.charAt(0).toUpperCase() + key.slice(1);

      return {
        name,
        matches: data.matches,
        wins: data.wins,
        losses: data.losses,
        winrate: seasonWinrate,
        allTimeMatches: data.allTimeMatches,
        allTimeWins: data.allTimeWins,
        allTimeLosses: data.allTimeLosses,
        allTimeWinrate,
        dbPlayer: data.dbPlayer,
      };
    });

    // Filter out unregistered players with 0 matches in the selected tab view
    const filteredStatsList = statsList.filter((stat) => {
      const displayMatches =
        statsSubTab === "season" ? stat.matches : stat.allTimeMatches;
      return displayMatches > 0 || stat.dbPlayer !== undefined;
    });

    // Sort based on the selected sub-tab using fair weighted win rate (consider sample size).
    // Ranked players (matches >= effectiveMinMatches) must stay at the top.
    // Unranked players must always stay at the bottom.
    return filteredStatsList.sort((a, b) => {
      const isSeason = statsSubTab === "season";
      const aWins = isSeason ? a.wins : a.allTimeWins;
      const bWins = isSeason ? b.wins : b.allTimeWins;
      const aMatches = isSeason ? a.matches : a.allTimeMatches;
      const bMatches = isSeason ? b.matches : b.allTimeMatches;

      const aRanked = aMatches >= effectiveMinMatches;
      const bRanked = bMatches >= effectiveMinMatches;

      if (aRanked !== bRanked) {
        return aRanked ? -1 : 1;
      }

      const aUnderdogMvp = isSeason
        ? a.dbPlayer?.underdogMvpCount || 0
        : a.dbPlayer?.allTimeUnderdogMvpCount || 0;
      const aUnderdogComeback = isSeason
        ? a.dbPlayer?.underdogComebackCount || 0
        : a.dbPlayer?.allTimeUnderdogComebackCount || 0;

      const bUnderdogMvp = isSeason
        ? b.dbPlayer?.underdogMvpCount || 0
        : b.dbPlayer?.allTimeUnderdogMvpCount || 0;
      const bUnderdogComeback = isSeason
        ? b.dbPlayer?.underdogComebackCount || 0
        : b.dbPlayer?.allTimeUnderdogComebackCount || 0;

      const aWeighted = getWeightedWinrate(
        aWins,
        aMatches,
        10,
        aUnderdogMvp,
        0.35,
        aUnderdogComeback,
        0.2,
      );
      const bWeighted = getWeightedWinrate(
        bWins,
        bMatches,
        10,
        bUnderdogMvp,
        0.35,
        bUnderdogComeback,
        0.2,
      );

      if (bWeighted !== aWeighted) {
        return bWeighted - aWeighted;
      }
      if (bMatches !== aMatches) {
        return bMatches - aMatches;
      }
      return a.name.localeCompare(b.name);
    });
  }, [
    matches,
    availablePlayers,
    statsSubTab,
    effectiveMinMatches,
    activeSeasonId,
    effectiveSeasonId,
    seasons,
    selectedMode,
  ]);

  // Dynamically compute podium positions for the winrates tab based on statsSubTab selection
  const podiumData = React.useMemo(() => {
    const mapToSeasonPlayerStat = (
      stat: (typeof playerStats)[0],
      index: number,
      allStats: typeof playerStats,
    ): SeasonPlayerStat => {
      const isSeason = statsSubTab === "season";
      const totalMatches = isSeason ? stat.matches : stat.allTimeMatches;
      const wins = isSeason ? stat.wins : stat.allTimeWins;
      const losses = isSeason ? stat.losses : stat.allTimeLosses;
      const isRanked = totalMatches >= effectiveMinMatches;
      const currentRank = stat.dbPlayer
        ? stat.dbPlayer.current_rank
        : isRanked
          ? "Normal"
          : "Unranked";

      let matchesToNextRank = undefined;
      let nextRankTarget = undefined;

      if (index > 0 && isRanked) {
        const targetStat = allStats[index - 1];
        const targetWins = isSeason ? targetStat.wins : targetStat.allTimeWins;
        const targetMatches = isSeason
          ? targetStat.matches
          : targetStat.allTimeMatches;
        const targetScore = getWeightedWinrate(targetWins, targetMatches);

        let extraWins = 1;
        while (true) {
          const score = getWeightedWinrate(
            wins + extraWins,
            totalMatches + extraWins,
          );
          if (score > targetScore) break;
          extraWins++;
          if (extraWins > 1000) break;
        }
        matchesToNextRank = extraWins;
        nextRankTarget = index;
      }

      return {
        id: stat.dbPlayer?.id || stat.name.toLowerCase(),
        name: stat.name,
        alias: stat.dbPlayer?.alias || "",
        avatar: stat.dbPlayer?.avatar || "",
        winrate: Math.round(isSeason ? stat.winrate : stat.allTimeWinrate),
        total_match_played: totalMatches,
        current_rank: currentRank,
        wins,
        losses,
        matchesToNextRank,
        nextRankTarget,
        underdogMvpCount: isSeason
          ? stat.dbPlayer?.underdogMvpCount || 0
          : stat.dbPlayer?.allTimeUnderdogMvpCount || 0,
        underdogComebackCount: isSeason
          ? stat.dbPlayer?.underdogComebackCount || 0
          : stat.dbPlayer?.allTimeUnderdogComebackCount || 0,
      };
    };

    const isSeason = statsSubTab === "season";
    const isPlayerRanked = (stat?: (typeof playerStats)[0]) => {
      if (!stat) return false;
      const totalMatches = isSeason ? stat.matches : stat.allTimeMatches;
      return totalMatches >= effectiveMinMatches;
    };

    const rankedPlayers = playerStats.filter((stat) => isPlayerRanked(stat));

    // Last place is only valid if there are qualified ranked players beyond the top 3 podium
    // (i.e. at least 4 ranked players). If no qualified player exists who lost / outside podium, lastPlace is null.
    const lastPlaceStat =
      rankedPlayers.length > 3 ? rankedPlayers[rankedPlayers.length - 1] : null;

    const lastPlaceIndex = lastPlaceStat
      ? playerStats.indexOf(lastPlaceStat)
      : -1;

    return {
      firstPlace: rankedPlayers[0]
        ? mapToSeasonPlayerStat(
            rankedPlayers[0],
            playerStats.indexOf(rankedPlayers[0]),
            playerStats,
          )
        : null,
      secondPlace: rankedPlayers[1]
        ? mapToSeasonPlayerStat(
            rankedPlayers[1],
            playerStats.indexOf(rankedPlayers[1]),
            playerStats,
          )
        : null,
      thirdPlace: rankedPlayers[2]
        ? mapToSeasonPlayerStat(
            rankedPlayers[2],
            playerStats.indexOf(rankedPlayers[2]),
            playerStats,
          )
        : null,
      lastPlace: lastPlaceStat
        ? mapToSeasonPlayerStat(lastPlaceStat, lastPlaceIndex, playerStats)
        : null,
    };
  }, [playerStats, statsSubTab, effectiveMinMatches]);

  const renderRankInfo = (dbPlayer: DbPlayer | undefined) => {
    if (!dbPlayer) return null;
    const rankName = dbPlayer.current_rank;
    let rankColorClass = "text-slate-400 font-bold";
    if (rankConfig) {
      if (rankName === rankConfig.tiers.high) {
        rankColorClass = "text-purple-400 font-bold";
      } else if (rankName === rankConfig.tiers.normal) {
        rankColorClass = "text-orange-400 font-bold";
      } else if (rankName === rankConfig.tiers.low) {
        rankColorClass = "text-green-400 font-bold";
      } else {
        // Fallback checks
        if (rankName.includes("Mythic"))
          rankColorClass = "text-purple-400 font-bold";
        else if (rankName === "Legend")
          rankColorClass = "text-orange-400 font-bold";
        else if (rankName === "Epic")
          rankColorClass = "text-green-400 font-bold";
      }
    }

    const isThai = /[\u0E00-\u0E7F]/.test(rankName);
    const fontClass = isThai
      ? "font-thai text-[10px] tracking-wide"
      : "font-pixel text-[6.5px] uppercase tracking-wider";

    return (
      <span className={styles.rankInfoContainer}>
        {dbPlayer.alias} •{" "}
        <span className={styles.roleText}>{dbPlayer.role}</span> •{" "}
        <span className={`${rankColorClass} ${fontClass}`}>{rankName}</span>
      </span>
    );
  };

  return (
    <div className={styles.container}>
      {/* Decorative metal rivets */}
      <div className={`${styles.rivet} ${styles.rivetTopLeft}`} />
      <div className={`${styles.rivet} ${styles.rivetTopRight}`} />
      <div className={`${styles.rivet} ${styles.rivetBottomLeft}`} />
      <div className={`${styles.rivet} ${styles.rivetBottomRight}`} />

      {/* Header */}
      <div className={styles.header}>
        <h2 className={styles.title}>ARENA LOGBOOK</h2>
        <div className={styles.headerControls}>
          <span className={styles.recordsCount}>
            RECORDS: {modeFilteredMatches.length}
          </span>
          {modeFilteredMatches.length > 0 &&
            activeTab === "history" &&
            isAdmin && (
              <button
                onClick={handlePurgeAllClick}
                className={styles.purgeAllBtn}
                title="Purge all match logs"
              >
                PURGE ALL
              </button>
            )}
        </div>
      </div>

      {/* Arcade Tab Selectors */}
      <div className={styles.tabBar}>
        <button
          onClick={() => {
            setActiveTab("history");
          }}
          className={`${styles.tabButton} ${
            activeTab === "history"
              ? styles.tabButtonActiveHistory
              : styles.tabButtonInactive
          }`}
        >
          📜 MATCH LOGS
        </button>
        <button
          onClick={() => {
            setActiveTab("stats");
          }}
          className={`${styles.tabButton} ${
            activeTab === "stats"
              ? styles.tabButtonActiveStats
              : styles.tabButtonInactive
          }`}
        >
          🏆 FIGHTER WINRATES
        </button>
        <button
          onClick={() => {
            setActiveTab("winrate_graph");
          }}
          className={`${styles.tabButton} ${
            activeTab === "winrate_graph"
              ? styles.tabButtonActiveGraph
              : styles.tabButtonInactive
          }`}
        >
          📊 OVERALL WINRATE GRAPH
        </button>
      </div>

      {/* Delete Log Confirmation Alert Overlay */}
      {deletingMatchId && (
        <div className={styles.deleteConfirmOverlay}>
          <div className={styles.deleteConfirmBox}>
            <span className={styles.deleteTitle}>
              ⚠️ CONFIRMATION: DELETE LOG?
            </span>
            <p className={styles.deleteMsg}>
              ARE YOU SURE YOU WANT TO DELETE THIS MATCH LOG? THIS LOG WILL BE
              PERMANENTLY DELETED FROM THE SYSTEM DATABASE AND CANNOT BE UNDONE.
            </p>
            <div className={styles.deleteActions}>
              <button
                type="button"
                onClick={handleConfirmDeleteLog}
                className={styles.confirmDeleteBtn}
                disabled={isDeletingMatch}
              >
                {isDeletingMatch ? "DELETING..." : "CONFIRM"}
              </button>
              <button
                type="button"
                onClick={() => setDeletingMatchId(null)}
                className={styles.cancelDeleteBtn}
                disabled={isDeletingMatch}
              >
                CANCEL
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tab Contents: MATCH HISTORY */}
      {activeTab === "history" && (
        <div className="flex flex-col gap-3">
          {/* Season & Mode Filter Card */}
          <div className={styles.seasonFilterCard}>
            <div className={styles.seasonFilterControls}>
              <span className={styles.seasonFilterLabel}>FILTER SEASON:</span>
              <select
                value={effectiveSeasonId}
                onChange={(e) => {
                  setSelectedSeasonId(Number(e.target.value));
                }}
                className={styles.seasonSelectBox}
              >
                {seasonOptions.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className={styles.seasonFilterControls}>
              <span className={styles.seasonFilterLabel}>MODE:</span>
              <select
                value={selectedMode}
                onChange={(e) => {
                  handleModeChange(e.target.value as MatchMode);
                }}
                className={styles.seasonSelectBox}
              >
                <option value="TEAM_LANE">⚔️ RANDOM TEAM</option>
                <option value="HERO_ROV">🔥 RANDOM HERO – ROV</option>
                <option value="HERO_MLBB">⚡ RANDOM HERO – MLBB</option>
              </select>
            </div>
            <span className={styles.seasonMatchCountText}>
              SHOWING {modeFilteredMatches.length} MATCH
              {modeFilteredMatches.length === 1 ? "" : "ES"}
            </span>
          </div>

          {modeFilteredMatches.length === 0 ? (
            <div className={styles.emptyStateContainer}>
              <span className={styles.emptyStateTitle}>NO RECORDS FOUND</span>
              <span className={styles.emptyStateSubtitle}>
                NO MATCH LOGS RECORDED FOR MODE:{" "}
                {selectedMode.replace("_", " ")} IN SEASON {effectiveSeasonId}.
              </span>
            </div>
          ) : (
            <div className={styles.historyList}>
              {modeFilteredMatches.map((match) => (
                <MatchCardComponent
                  key={match.id}
                  match={match}
                  availablePlayers={availablePlayers}
                  isAdmin={isAdmin}
                  getPlayerDisplayName={getPlayerDisplayName}
                  getPlayerKey={getPlayerKey}
                  formatDate={formatDate}
                  editingMatchId={editingMatchId}
                  setEditingMatchId={setEditingMatchId}
                  handleWinnerChange={handleWinnerChange}
                  handleDelete={handleDelete}
                  onUpdateUnderdogMvp={onUpdateUnderdogMvp}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Tab Contents: FIGHTER WINRATES */}
      {activeTab === "stats" && (
        <div className="flex flex-col gap-4">
          {/* Season & Mode Filter Card for Fighter Winrates */}
          <div className={styles.seasonFilterCard}>
            <div className={styles.seasonFilterControls}>
              <span className={styles.seasonFilterLabel}>FILTER SEASON:</span>
              <select
                value={
                  statsSubTab === "alltime"
                    ? "alltime"
                    : String(effectiveSeasonId)
                }
                onChange={(e) => {
                  const val = e.target.value;
                  if (val === "alltime") {
                    setStatsSubTab("alltime");
                  } else {
                    setStatsSubTab("season");
                    setSelectedSeasonId(Number(val));
                  }
                }}
                className={styles.seasonSelectBox}
              >
                <optgroup label="🏆 BY SEASON">
                  {seasonOptions.map((opt) => (
                    <option key={opt.id} value={String(opt.id)}>
                      {opt.label}
                    </option>
                  ))}
                </optgroup>
                <optgroup label="🌍 ALL-TIME">
                  <option value="alltime">🌍 ALL-TIME CAREER</option>
                </optgroup>
              </select>
            </div>
            <div className={styles.seasonFilterControls}>
              <span className={styles.seasonFilterLabel}>MODE:</span>
              <select
                value={selectedMode}
                onChange={(e) => {
                  handleModeChange(e.target.value as MatchMode);
                }}
                className={styles.seasonSelectBox}
              >
                <option value="TEAM_LANE">⚔️ RANDOM TEAM</option>
                <option value="HERO_ROV">🔥 RANDOM HERO – ROV</option>
                <option value="HERO_MLBB">⚡ RANDOM HERO – MLBB</option>
              </select>
            </div>
            <span className={styles.seasonMatchCountText}>
              {statsSubTab === "alltime"
                ? "VIEWING ALL-TIME STATS"
                : `VIEWING ${seasonOptions.find((o) => o.id === effectiveSeasonId)?.label || `SEASON ${effectiveSeasonId}`}`}
            </span>
          </div>

          {/* Sub-tabs for Current/Selected Season vs All-Time */}
          <div className="flex justify-center border-b-2 border-slate-800 pb-2.5 mb-2 gap-3 select-none">
            <button
              onClick={() => {
                setStatsSubTab("season");
              }}
              className={`font-pixel text-[8.5px] px-3.5 py-1.5 cursor-pointer border transition-all ${
                statsSubTab === "season"
                  ? "bg-neon-yellow border-white text-black font-bold glow-yellow"
                  : "border-slate-800 text-slate-500 hover:text-slate-300"
              }`}
            >
              🏆{" "}
              {seasonOptions.find((o) => o.id === effectiveSeasonId)?.label ||
                `SEASON ${effectiveSeasonId}`}
            </button>
            <button
              onClick={() => {
                setStatsSubTab("alltime");
              }}
              className={`font-pixel text-[8.5px] px-3.5 py-1.5 cursor-pointer border transition-all ${
                statsSubTab === "alltime"
                  ? "bg-neon-yellow border-white text-black font-bold glow-yellow"
                  : "border-slate-800 text-slate-500 hover:text-slate-300"
              }`}
            >
              🌍 ALL-TIME
            </button>
          </div>

          {playerStats.length > 0 && (
            <PodiumStandings
              firstPlace={podiumData.firstPlace}
              secondPlace={podiumData.secondPlace}
              thirdPlace={podiumData.thirdPlace}
              lastPlace={podiumData.lastPlace}
            />
          )}

          {playerStats.length === 0 ? (
            <div className={styles.emptyStateContainer}>
              <span className={styles.emptyStateTitle}>NO FIGHTER STATS</span>
              <span className={styles.emptyStateSubtitle}>
                CHOOSE WINNERS IN THE HISTORY LOG TO GENERATE LEADERBOARD DATA!
              </span>
            </div>
          ) : (
            <div className={styles.leaderboardList}>
              {/* Header row (Only on desktop) */}
              <div className={styles.leaderboardHeader}>
                <div className={styles.leaderboardCol2}>RANK</div>
                <div className={styles.leaderboardCol4}>FIGHTER NAME</div>
                <div className={styles.leaderboardCol2Center}>MATCHES</div>
                <div className={styles.leaderboardCol2Center}>RECORD (W-L)</div>
                <div className={styles.leaderboardCol2Right}>WIN RATE</div>
              </div>

              {/* Leaderboard Cards */}
              {playerStats.map((stats, index) => {
                const displayMatches =
                  statsSubTab === "season"
                    ? stats.matches
                    : stats.allTimeMatches;
                const isRanked = displayMatches >= effectiveMinMatches;

                // Ranked players in top 3 are displayed on the PodiumStandings above
                if (index < 3 && isRanked) return null;

                const displayWins =
                  statsSubTab === "season" ? stats.wins : stats.allTimeWins;
                const displayLosses =
                  statsSubTab === "season" ? stats.losses : stats.allTimeLosses;
                const displayWinrate =
                  statsSubTab === "season"
                    ? stats.winrate
                    : stats.allTimeWinrate;

                let rankLabel = "UNRANKED";
                let rankColorStyle = styles.rankBadgeNormal;
                let nextRankMsg = "";

                if (!isRanked) {
                  const needed = effectiveMinMatches - displayMatches;
                  nextRankMsg = `NEEDS ${needed} MATCH${needed > 1 ? "ES" : ""} FOR RANK`;
                } else {
                  const rankPos = index + 1;
                  const suffixes = ["TH", "ST", "ND", "RD"];
                  const v = rankPos % 100;
                  rankLabel =
                    rankPos +
                    (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);

                  if (rankPos === 1) {
                    rankColorStyle = styles.rankBadgeGold;
                  } else if (rankPos === 2) {
                    rankColorStyle = styles.rankBadgeSilver;
                  } else if (rankPos === 3) {
                    rankColorStyle = styles.rankBadgeBronze;
                  }

                  if (index > 0) {
                    const targetStat = playerStats[index - 1];
                    const targetWins =
                      statsSubTab === "season"
                        ? targetStat.wins
                        : targetStat.allTimeWins;
                    const targetMatches =
                      statsSubTab === "season"
                        ? targetStat.matches
                        : targetStat.allTimeMatches;
                    const targetMvp =
                      statsSubTab === "season"
                        ? targetStat.dbPlayer?.underdogMvpCount || 0
                        : targetStat.dbPlayer?.allTimeUnderdogMvpCount || 0;
                    const targetComeback =
                      statsSubTab === "season"
                        ? targetStat.dbPlayer?.underdogComebackCount || 0
                        : targetStat.dbPlayer?.allTimeUnderdogComebackCount ||
                          0;

                    const curMvp =
                      statsSubTab === "season"
                        ? stats.dbPlayer?.underdogMvpCount || 0
                        : stats.dbPlayer?.allTimeUnderdogMvpCount || 0;
                    const curComeback =
                      statsSubTab === "season"
                        ? stats.dbPlayer?.underdogComebackCount || 0
                        : stats.dbPlayer?.allTimeUnderdogComebackCount || 0;

                    const targetScore = getWeightedWinrate(
                      targetWins,
                      targetMatches,
                      10,
                      targetMvp,
                      0.35,
                      targetComeback,
                      0.2,
                    );

                    let extraWins = 1;
                    while (true) {
                      const score = getWeightedWinrate(
                        displayWins + extraWins,
                        displayMatches + extraWins,
                        10,
                        curMvp,
                        0.35,
                        curComeback,
                        0.2,
                      );
                      if (score > targetScore) break;
                      extraWins++;
                      if (extraWins > 1000) break;
                    }
                    nextRankMsg = `NEEDS ${extraWins} WIN${extraWins > 1 ? "S" : ""} FOR RANK ${index}`;
                  } else {
                    nextRankMsg = "MAX RANK ACHIEVED";
                  }
                }

                return (
                  <div
                    key={stats.name}
                    className={`${styles.leaderboardCard} ${
                      index === 0
                        ? styles.leaderboardCardWinner
                        : styles.leaderboardCardNormal
                    }`}
                  >
                    {/* Rank Badge */}
                    <div className={styles.leaderboardCol2}>
                      <span className={`${styles.rankBadge} ${rankColorStyle}`}>
                        {rankLabel}
                      </span>
                    </div>

                    {/* Fighter Name, Avatar, Alias, Role & Rank details */}
                    <div
                      className={`${styles.leaderboardCol4} ${styles.fighterInfo}`}
                    >
                      <div className={styles.fighterAvatarContainer}>
                        <Image
                          src={
                            stats.dbPlayer?.avatar ||
                            `https://api.dicebear.com/9.x/pixel-art/svg?seed=${stats.name.toLowerCase()}&backgroundColor=1a1a2e`
                          }
                          alt={stats.name}
                          fill
                          className="object-cover"
                          unoptimized
                        />
                      </div>
                      <div className={styles.fighterTextContainer}>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`${styles.fighterName} ${
                              /[\u0E00-\u0E7F]/.test(stats.name)
                                ? styles.fighterNameThai
                                : styles.fighterNameEnglish
                            }`}
                          >
                            {stats.name}
                          </span>
                          <Link
                            href={`/players/${getPlayerReadableSlug(stats.dbPlayer, stats.name)}`}
                            className="font-pixel text-[7.5px] border border-neon-blue/30 text-neon-blue/80 hover:text-neon-blue hover:border-neon-blue px-2 py-0.5 hover:bg-neon-blue/10 transition-all rounded-none uppercase select-none cursor-pointer"
                          >
                            PROFILE 👤
                          </Link>
                        </div>
                        {renderRankInfo(stats.dbPlayer)}
                        <div className="text-[7.5px] font-pixel text-slate-400 mt-1.5 uppercase tracking-wider">
                          {nextRankMsg}
                        </div>
                      </div>
                    </div>

                    {/* Matches Count */}
                    <div className={styles.statColMatches}>
                      <span className={styles.mobileLabel}>MATCHES:</span>
                      {displayMatches} M
                    </div>

                    {/* W/L Record */}
                    <div className={styles.statColRecord}>
                      <span className={styles.mobileLabel}>RECORD:</span>
                      <span className={styles.winsText}>{displayWins}W</span>
                      <span className={styles.dividerText}>/</span>
                      <span className={styles.lossesText}>
                        {displayLosses}L
                      </span>
                    </div>

                    {/* Interactive Win Rate & Progress Bar */}
                    <div className={styles.statColWinrate}>
                      <span className={styles.mobileLabel}>WIN RATE:</span>
                      <div className={styles.winrateWrapper}>
                        <span className={styles.winrateValue}>
                          {displayWinrate.toFixed(1)}%
                        </span>
                        {/* visual glow progress bar */}
                        <div className={styles.progressBarOuter}>
                          <div
                            className={styles.progressBarInner}
                            style={{ width: `${displayWinrate}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab Contents: OVERALL WINRATE GRAPH */}
      {activeTab === "winrate_graph" && (
        <ConsolidatedWinRateChart
          matches={matches}
          availablePlayers={availablePlayers}
          seasons={seasons}
          activeSeasonId={activeSeasonId}
          activeMode={internalSelectedMode}
          onModeChange={handleModeChange}
        />
      )}
    </div>
  );
}
