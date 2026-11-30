import React from "react";
import Image from "next/image";
import Link from "next/link";
import { SeasonPlayerStat, getPlayerReadableSlug } from "@/utils/firebase";
import { useBadgeConfig } from "@/utils/badgeConfig";
import styles from "./styles.module.css";

interface PodiumStandingsProps {
  firstPlace: SeasonPlayerStat | null;
  secondPlace: SeasonPlayerStat | null;
  thirdPlace: SeasonPlayerStat | null;
  lastPlace: SeasonPlayerStat | null;
}

type PodiumTier = "first" | "second" | "third" | "last";

const getWins = (stat: SeasonPlayerStat) => {
  if (stat.wins !== undefined) return stat.wins;
  if (stat.total_match_played && stat.winrate !== undefined) {
    return Math.round((stat.winrate / 100) * stat.total_match_played);
  }
  return 0;
};

const getLosses = (stat: SeasonPlayerStat) => {
  if (stat.losses !== undefined) return stat.losses;
  const wins = getWins(stat);
  return Math.max(0, (stat.total_match_played || 0) - wins);
};

interface TierSlotProps {
  tier: PodiumTier;
  stat: SeasonPlayerStat | null;
  badgeConfig: ReturnType<typeof useBadgeConfig>;
}

function PodiumSlot({ tier, stat, badgeConfig }: TierSlotProps) {
  const isFirst = tier === "first";
  const isSecond = tier === "second";
  const isThird = tier === "third";
  const isLast = tier === "last";

  const orderClass = isFirst
    ? "order-1 md:order-2"
    : isSecond
      ? "order-2 md:order-1"
      : isThird
        ? "order-3 md:order-3"
        : "order-4 md:order-4";

  const spotlightClass = isFirst
    ? styles.spotlightGold
    : isSecond
      ? styles.spotlightSilver
      : isThird
        ? styles.spotlightBronze
        : styles.spotlightDanger;

  const avatarFrameClass = isFirst
    ? styles.frameGold
    : isSecond
      ? styles.frameSilver
      : isThird
        ? styles.frameBronze
        : styles.frameDanger;

  const rankChipClass = isFirst
    ? styles.chipGold
    : isSecond
      ? styles.chipSilver
      : isThird
        ? styles.chipBronze
        : styles.chipDanger;

  const rankChipText = isFirst
    ? "#1 MVP"
    : isSecond
      ? "#2"
      : isThird
        ? "#3"
        : "💩";

  const pedestalClass = isFirst
    ? styles.pedestalGold
    : isSecond
      ? styles.pedestalSilver
      : isThird
        ? styles.pedestalBronze
        : styles.pedestalDanger;

  const pedestalLabel = isFirst
    ? "CHAMPION"
    : isSecond
      ? "2ND PLACE"
      : isThird
        ? "3RD PLACE"
        : "ที่โหล่";

  const pedestalRank = isFirst ? "1" : isSecond ? "2" : isThird ? "3" : "💩";

  return (
    <div className={`${styles.podiumColumn} ${orderClass}`}>
      <div className={`${styles.spotlightBeam} ${spotlightClass}`} />

      {stat && (
        <div className={styles.podiumHeader}>
          {isFirst && <div className={styles.crownEmoji}>👑</div>}

          <div className="relative flex justify-center">
            {isFirst && (
              <div className={styles.fireContainer}>
                <div className={styles.flame} />
                <div className={styles.flame} />
                <div className={styles.flame} />
                <div className={styles.flame} />
                <div className={styles.flame} />
              </div>
            )}

            <Link
              href={`/players/${getPlayerReadableSlug(stat)}`}
              className={`${styles.avatarFrame} ${avatarFrameClass}`}
            >
              <Image
                src={
                  stat.avatar ||
                  `https://api.dicebear.com/9.x/pixel-art/svg?seed=${stat.name.toLowerCase()}`
                }
                alt={stat.name}
                fill
                className={`${styles.avatarImage} ${isLast ? "grayscale contrast-125" : ""}`}
                unoptimized
              />
              <span className={`${styles.rankChip} ${rankChipClass}`}>
                {rankChipText}
              </span>
            </Link>
          </div>

          <Link
            href={`/players/${getPlayerReadableSlug(stat)}`}
            className={`${isFirst ? styles.championName : isLast ? styles.spoonName : styles.podiumName}`}
          >
            {stat.name}
          </Link>

          {/* Compact Gaming HUD Stat Pill */}
          <div
            className={`${styles.hudStatsPill} ${isFirst ? styles.hudStatsPillGold : isLast ? styles.hudStatsPillDanger : ""}`}
          >
            <span className={styles.hudWinrate}>{stat.winrate}%</span>
            <span className="text-slate-600">|</span>
            <span className={styles.hudRecord}>
              {getWins(stat)}W-{getLosses(stat)}L
            </span>
          </div>

          {/* Optional Underdog Badges (only for top 3) */}
          {!isLast &&
            stat.underdogComebackCount !== undefined &&
            stat.underdogComebackCount > 0 && (
              <span className={styles.badgeComeback}>
                {badgeConfig.underdogComeback.icon} x
                {stat.underdogComebackCount}
              </span>
            )}

          {!isLast &&
            stat.underdogMvpCount !== undefined &&
            stat.underdogMvpCount > 0 && (
              <span className={styles.badgeMvp}>
                {badgeConfig.underdogLosingMvp.icon} x{stat.underdogMvpCount}
              </span>
            )}

          {!isFirst && stat.matchesToNextRank !== undefined && (
            <span className={styles.nextRankHint}>
              +{stat.matchesToNextRank}W ➔ #{stat.nextRankTarget}
            </span>
          )}
        </div>
      )}

      {/* 3D Esports Pedestal */}
      <div className={`${styles.pedestalBase} ${pedestalClass}`}>
        <div className={styles.pedestalTopBar} />
        <div className={styles.pedestalScanlines} />
        <span
          className={
            isFirst
              ? styles.pedestalNumberGold
              : isLast
                ? styles.pedestalEmojiDanger
                : styles.pedestalNumber
          }
        >
          {pedestalRank}
        </span>
        <span
          className={
            isFirst
              ? styles.pedestalLabelGold
              : isLast
                ? styles.pedestalLabelDanger
                : styles.pedestalLabel
          }
        >
          {pedestalLabel}
        </span>
      </div>
    </div>
  );
}

export default function PodiumStandings({
  firstPlace,
  secondPlace,
  thirdPlace,
  lastPlace,
}: PodiumStandingsProps) {
  const badgeConfig = useBadgeConfig();

  return (
    <div className={styles.stageContainer}>
      <div className={styles.stageBackdropGrid} />
      <div className={styles.podiumGrid}>
        <PodiumSlot
          tier="second"
          stat={secondPlace}
          badgeConfig={badgeConfig}
        />
        <PodiumSlot tier="first" stat={firstPlace} badgeConfig={badgeConfig} />
        <PodiumSlot tier="third" stat={thirdPlace} badgeConfig={badgeConfig} />
        <PodiumSlot tier="last" stat={lastPlace} badgeConfig={badgeConfig} />
      </div>
      <div className={styles.stageFloorRail} />
    </div>
  );
}
