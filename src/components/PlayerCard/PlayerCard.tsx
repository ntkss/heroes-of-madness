"use client";

import React from "react";
import Image from "next/image";
import { useBadgeConfig, BadgeConfig } from "@/utils/badgeConfig";
import styles from "./styles.module.css";

// ─── Rank Badge component ──────────────────────────────────────────────
function RankBadge({
  rank,
  rankClass,
}: {
  rank: string | null;
  rankClass: "high" | "normal" | "low" | null;
}) {
  if (!rank) return null;

  let bgGradient = styles.rankBadgeDefault;

  if (rankClass === "high") {
    bgGradient = styles.rankBadgeHigh;
  } else if (rankClass === "normal") {
    bgGradient = styles.rankBadgeNormalTier;
  } else if (rankClass === "low") {
    bgGradient = styles.rankBadgeLow;
  } else {
    // Fallbacks for legacy rank names
    if (rank.includes("Mythic")) {
      bgGradient = styles.rankBadgeHigh;
    } else if (rank === "Legend") {
      bgGradient = styles.rankBadgeNormalTier;
    } else if (rank === "Epic") {
      bgGradient = styles.rankBadgeLow;
    }
  }

  const isThai = /[\u0E00-\u0E7F]/.test(rank);
  const fontClass = isThai
    ? "font-thai text-xl tracking-wide"
    : "font-pixel text-xs uppercase tracking-wider";

  return (
    <div className={`${styles.rankBadge} ${fontClass} ${bgGradient}`}>
      {rank}
    </div>
  );
}

// ─── Player Card ───────────────────────────────────────────────────────────────
export interface PlayerCardProps {
  name: string;
  alias?: string;
  displayName?: string;
  role: string;
  hero?: string;
  locked: boolean;
  team: "A" | "B";
  imageURL?: string;
  isWinner: boolean;
  isLoser: boolean;
  percentage?: number;
  currentRank?: string;
  rankClass?: "high" | "normal" | "low" | null;
  laneWinRate?: number;
  championSeasons?: number[];
  lastPlaceSeasons?: number[];
  underdogMvpCount?: number;
  underdogComebackCount?: number;
  badgeConfig?: BadgeConfig;
}

export default function PlayerCard({
  name,
  alias,
  displayName,
  role,
  hero,
  locked,
  team,
  imageURL,
  isWinner,
  isLoser,
  currentRank,
  rankClass,
  laneWinRate,
  championSeasons,
  lastPlaceSeasons,
  underdogMvpCount,
  underdogComebackCount,
  badgeConfig: passedBadgeConfig,
}: PlayerCardProps) {
  const globalBadgeConfig = useBadgeConfig();
  const badgeConfig = passedBadgeConfig || globalBadgeConfig;
  const isBlue = team === "A";
  const rolling = !locked;

  const isChampion =
    locked &&
    name !== "???" &&
    name !== "DRAFTING" &&
    championSeasons &&
    championSeasons.length > 0;

  const isMultiChampion = Boolean(
    isChampion && championSeasons && championSeasons.length >= 2,
  );

  const isLastPlace = Boolean(
    locked &&
    name !== "???" &&
    name !== "DRAFTING" &&
    lastPlaceSeasons &&
    lastPlaceSeasons.length > 0,
  );

  const isMultiLastPlace = Boolean(
    isLastPlace && lastPlaceSeasons && lastPlaceSeasons.length >= 2,
  );

  // Progressive "dead/ghost" monochrome filter scaling with number of last-place seasons
  // 1x: faded 55% gray (still shows hint of color)
  // 2x: full 100% high-contrast B&W memorial look
  // 3x+: even darker, starker B&W
  const lastPlaceCount =
    !isChampion && isLastPlace ? lastPlaceSeasons?.length || 0 : 0;
  const lastPlaceImageStyle: React.CSSProperties | undefined =
    lastPlaceCount === 1
      ? { filter: "grayscale(70%) brightness(0.92) contrast(1.04)" }
      : lastPlaceCount === 2
        ? { filter: "grayscale(100%) brightness(0.68) contrast(1.25)" }
        : lastPlaceCount >= 3
          ? { filter: "grayscale(100%) brightness(0.55) contrast(1.38)" }
          : undefined;

  // If a player is BOTH Champion and Last Place, keep the Champion frame as primary
  // while still displaying the 💩 badge alongside 👑.
  const specialBorderClass = isMultiChampion
    ? styles.cardChampionMultiple
    : isChampion
      ? styles.cardChampionSingle
      : isMultiLastPlace
        ? styles.cardLastPlaceMultiple
        : isLastPlace
          ? styles.cardLastPlaceSingle
          : "";

  // Use fallback Dicebear pixel-art avatar if no imageURL is provided to prevent ugly empty avatars
  const avatarSeed = name.toLowerCase();
  const finalImageURL =
    name !== "???" && name !== "DRAFTING"
      ? imageURL ||
        `https://api.dicebear.com/9.x/pixel-art/svg?seed=${avatarSeed}&backgroundColor=1a1a2e`
      : null;

  // Simple deterministic hash based on name characters for fallbacks (e.g. bots)
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  hash = Math.abs(hash);

  const finalRank =
    currentRank ||
    (name !== "???" && name !== "DRAFTING"
      ? hash % 3 === 0
        ? "Mythic"
        : hash % 3 === 1
          ? "Legend"
          : "Epic"
      : null);

  const cardBorderClass = `${styles.playerCardBorder} ${
    rolling
      ? styles.cardRolling
      : isBlue
        ? styles.cardBlueBorder
        : styles.cardRedBorder
  } ${rolling ? "" : styles.cardNormalState} ${
    isLoser ? styles.cardLoser : styles.cardWinner
  } ${specialBorderClass}`;

  return (
    <div
      className={`
        ${styles.playerCard}
        ${isBlue ? styles.cardBlue : styles.cardRed}
        ${cardBorderClass}
      `}
    >
      {/* Glow highlight on drafting slot */}
      {rolling && <div className={styles.draftGlow} />}

      {/* Background Portrait Image Frame Container (Skewed with card, clipped) */}
      <div className={styles.portraitContainer}>
        {/* Shimmer / Cursed Overlay on Portrait */}
        {isChampion ? (
          <div
            className={
              isMultiChampion
                ? styles.multiChampionShimmerOverlay
                : styles.championShimmerOverlay
            }
          />
        ) : isLastPlace ? (
          <div
            className={
              isMultiLastPlace
                ? styles.multiLastPlaceGlitchOverlay
                : styles.lastPlaceCursedOverlay
            }
          />
        ) : null}

        {locked && name !== "???" && name !== "DRAFTING" && finalImageURL ? (
          <div className={styles.portraitWrapper}>
            <Image
              src={finalImageURL}
              alt={name}
              fill
              className={`object-cover object-top opacity-90 ${styles.animateFadeIn}`}
              style={lastPlaceImageStyle}
              unoptimized
              crossOrigin="anonymous"
            />
          </div>
        ) : !locked ? (
          <div className={styles.draftSlot}>
            <span className={styles.draftQuestion}>?</span>
          </div>
        ) : (
          <div className={styles.vacantSlot}>
            <span className={styles.vacantText}>DRAFT</span>
          </div>
        )}
      </div>

      {/* Ambient Dark Gradient Bottom Overlay to make text legible */}
      <div
        className={`${styles.ambientOverlay} ${
          isBlue ? styles.overlayBlue : styles.overlayRed
        }`}
      />

      {/* Unskewed Content Wrapper */}
      <div className={styles.contentWrapper}>
        {/* Champion & Last Place Badges (Top Right) */}
        {((isChampion && championSeasons) ||
          (isLastPlace && lastPlaceSeasons)) && (
          <div className={styles.topRightBadgesCluster}>
            {isChampion && championSeasons && (
              <div
                className={`${styles.championBadgeBanner} ${
                  isMultiChampion
                    ? styles.championBadgeMultiple
                    : styles.championBadgeSingle
                }`}
                title={`Champion of Season ${championSeasons.join(", ")}`}
              >
                <span className="text-[8px] sm:text-[9px] text-align-center">
                  👑
                </span>
                <span>
                  {isMultiChampion
                    ? `${championSeasons.length}x`
                    : `S${championSeasons[0]}`}
                </span>
              </div>
            )}
            {isLastPlace && lastPlaceSeasons && (
              <div
                className={`${styles.lastPlaceBadgeBanner} ${
                  isMultiLastPlace
                    ? styles.lastPlaceBadgeMultiple
                    : styles.lastPlaceBadgeSingle
                }`}
                title={`อันดับสุดท้าย Season ${lastPlaceSeasons.join(", ")}`}
              >
                <span className="text-[8px] sm:text-[9px] text-align-center">
                  💩
                </span>
                <span>
                  {isMultiLastPlace
                    ? `${lastPlaceSeasons.length}x`
                    : `S${lastPlaceSeasons[0]}`}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Badges Cluster: Underdog Comeback (สู้ยิบตา) & Losing MVP (ฝันร้ายราชา) */}
        {((underdogComebackCount !== undefined && underdogComebackCount > 0) ||
          (underdogMvpCount !== undefined && underdogMvpCount > 0)) && (
          <div className={styles.underdogBadgeCluster}>
            {underdogComebackCount !== undefined &&
              underdogComebackCount > 0 && (
                <div
                  className={styles.underdogBadgeBanner}
                  title={`${badgeConfig.underdogComeback.name} ${underdogComebackCount} ครั้ง (+ ${(underdogComebackCount * 0.2).toFixed(2)} Wins)`}
                >
                  <span>
                    {/* {badgeConfig.underdogComeback.icon}{" "} */}
                    {badgeConfig.underdogComeback.name}
                    {/* x{underdogComebackCount} */}
                  </span>
                </div>
              )}

            {underdogMvpCount !== undefined && underdogMvpCount > 0 && (
              <div
                className={styles.kingsNightmareBadgeBanner}
                title={`${badgeConfig.underdogLosingMvp.name} ${underdogMvpCount} ครั้ง (+ ${(underdogMvpCount * 0.35).toFixed(2)} Wins)`}
              >
                <span>
                  {/* {badgeConfig.underdogLosingMvp.icon}{" "} */}
                  {badgeConfig.underdogLosingMvp.name}
                  {/* x{underdogMvpCount} */}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Rank Banner (Top Left) */}
        {locked && name !== "???" && name !== "DRAFTING" && (
          <div>
            <RankBadge rank={finalRank} rankClass={rankClass || null} />
          </div>
        )}

        {/* Winner Badge Banner */}
        {isWinner && (
          <div className={styles.winnerBanner}>
            <span className={styles.winnerBadge}>WIN</span>
          </div>
        )}

        {/* Bottom Hero & Player detail card */}
        <div className={styles.detailsContainer}>
          {/* Player ALIAS (Large font, uppercase, primary focus) */}
          <span
            className={`
              ${styles.playerAlias}
              ${
                /[\u0E00-\u0E7F]/.test(alias || name)
                  ? styles.playerAliasThai
                  : styles.playerAliasEnglish
              }
            `}
          >
            {alias || name}
          </span>

          {/* Player Display Name (Subtitle, right beneath ALIAS) */}
          {locked && displayName && name !== "???" && name !== "DRAFTING" && (
            <span
              className={`
                  ${styles.playerDisplayName}
                  ${
                    /[\u0E00-\u0E7F]/.test(displayName)
                      ? styles.displayNameThai
                      : styles.displayNameEnglish
                  }
                `}
            >
              {displayName}
            </span>
          )}

          {/* Player Role / Lane */}
          {role && (
            <div className="flex flex-col items-center justify-center">
              <span className={styles.playerRole}>{role}</span>
              {locked &&
                laneWinRate !== undefined &&
                name !== "???" &&
                name !== "DRAFTING" && (
                  <span className={styles.laneWrBadge}>
                    LANE WR: {laneWinRate}%
                  </span>
                )}
            </div>
          )}

          {/* Randomly Selected Hero (Hero + Lane Modes) */}
          {hero && locked && name !== "???" && name !== "DRAFTING" && (
            <div className={styles.heroBadgeBox}>
              <span className={styles.heroBadgeLabel}>HERO:</span>
              <span className={styles.heroBadgeName}>{hero}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
