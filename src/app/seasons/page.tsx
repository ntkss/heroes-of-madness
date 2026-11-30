"use client";

import React, { useState, useEffect, useMemo, useCallback } from "react";
import Link from "next/link";
import Image from "next/image";
import CRTOverlay from "@/components/CRTOverlay";
import DebugBar from "@/components/DebugBar";
import PodiumStandings from "@/components/PodiumStandings";
import styles from "./styles.module.css";
import {
  Season,
  SeasonConfig,
  SeasonPlayerStat,
  DbPlayer,
  Match,
  MatchMode,
  RankConfig,
  fetchSeasons,
  fetchSeasonConfig,
  fetchAllMatches,
  fetchRankConfig,
  fetchPlayers,
  getWeightedWinrate,
  getRequiredMinMatches,
  getAllTimeMinMatches,
  getPlayerReadableSlug,
} from "@/utils/firebase";
import { isUnderdogComeback } from "@/utils/winrate";
import { useBadgeConfig } from "@/utils/badgeConfig";

const getStatWins = (stat: SeasonPlayerStat) => {
  if (stat.wins !== undefined) return stat.wins;
  if (stat.total_match_played && stat.winrate !== undefined) {
    return Math.round((stat.winrate / 100) * stat.total_match_played);
  }
  return 0;
};

const getStatLosses = (stat: SeasonPlayerStat) => {
  if (stat.losses !== undefined) return stat.losses;
  return Math.max(0, (stat.total_match_played || 0) - getStatWins(stat));
};

const formatDate = (timestamp: number) => {
  if (!timestamp) return "-";
  return new Date(timestamp).toLocaleDateString("en-US", {
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
};

export default function SeasonsPage() {
  const badgeConfig = useBadgeConfig();
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [seasonConfig, setSeasonConfig] = useState<SeasonConfig | null>(null);
  const [matches, setMatches] = useState<Match[]>([]);
  const [players, setPlayers] = useState<DbPlayer[]>([]);
  const [rankConfig, setRankConfig] = useState<RankConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedSeasonId, setSelectedSeasonId] = useState<number | "ALL">(
    "ALL",
  );
  const [activeTab, setActiveTab] = useState<"leaderboard" | "matches">(
    "leaderboard",
  );

  const loadData = useCallback(async () => {
    try {
      const [archive, allMatches, rConfig, playerList, sConfig] =
        await Promise.all([
          fetchSeasons(),
          fetchAllMatches(),
          fetchRankConfig(),
          fetchPlayers(),
          fetchSeasonConfig(),
        ]);
      setSeasons(archive);
      setMatches(allMatches);
      setRankConfig(rConfig);
      setPlayers(playerList);
      setSeasonConfig(sConfig);
    } catch (err) {
      console.error("Failed to load seasons history:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    const initData = async () => {
      try {
        const [archive, allMatches, rConfig, playerList, sConfig] =
          await Promise.all([
            fetchSeasons(),
            fetchAllMatches(),
            fetchRankConfig(),
            fetchPlayers(),
            fetchSeasonConfig(),
          ]);
        if (isMounted) {
          setSeasons(archive);
          setMatches(allMatches);
          setRankConfig(rConfig);
          setPlayers(playerList);
          setSeasonConfig(sConfig);
        }
      } catch (err) {
        console.error("Failed to load seasons history:", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    initData();
    return () => {
      isMounted = false;
    };
  }, []);

  // Focus and visibility revalidation
  useEffect(() => {
    let lastRevalidate = Date.now();
    const handleRevalidate = () => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "visible" &&
        Date.now() - lastRevalidate > 5000
      ) {
        lastRevalidate = Date.now();
        loadData();
      }
    };
    window.addEventListener("focus", handleRevalidate);
    document.addEventListener("visibilitychange", handleRevalidate);
    return () => {
      window.removeEventListener("focus", handleRevalidate);
      document.removeEventListener("visibilitychange", handleRevalidate);
    };
  }, [loadData]);

  const sortedSeasons = useMemo(() => {
    return [...seasons].sort((a, b) => b.id - a.id);
  }, [seasons]);

  const isAllSelected = selectedSeasonId === "ALL";
  const hasCurrentUnarchivedSeason = Boolean(
    seasonConfig &&
    !sortedSeasons.some((s) => s.id === seasonConfig.activeSeasonId),
  );
  const selectedSeason = isAllSelected
    ? null
    : sortedSeasons.find((s) => s.id === selectedSeasonId) || null;
  const isCurrentSeasonSelected = Boolean(
    !isAllSelected &&
    seasonConfig &&
    selectedSeasonId === seasonConfig.activeSeasonId &&
    !selectedSeason,
  );

  const seasonMatches = useMemo(() => {
    if (isAllSelected) return matches;
    return matches.filter(
      (m) => Number(m.seasonId) === Number(selectedSeasonId),
    );
  }, [matches, selectedSeasonId, isAllSelected]);

  const minMatches = useMemo(() => {
    const finishedMatches = seasonMatches.filter((m) => !!m.winner).length;
    if (isAllSelected) {
      return getAllTimeMinMatches(finishedMatches, rankConfig?.minMatches ?? 3);
    }
    return getRequiredMinMatches(finishedMatches, rankConfig?.minMatches ?? 3);
  }, [seasonMatches, isAllSelected, rankConfig?.minMatches]);

  const sortedFighterStats = useMemo(() => {
    let baseStats: SeasonPlayerStat[] = [];

    if (isAllSelected) {
      baseStats = players.map((p) => {
        const totalMatches =
          p.allTimeMatches !== undefined
            ? Number(p.allTimeMatches)
            : Number(p.total_match_played) || 0;
        const winrate =
          p.allTimeWinrate !== undefined
            ? Number(p.allTimeWinrate)
            : Number(p.winrate) || 0;
        const wins =
          p.allTimeWins !== undefined
            ? Number(p.allTimeWins)
            : Math.round((winrate / 100) * totalMatches);
        const losses = Math.max(0, totalMatches - wins);

        let rankName = "Unranked";
        if (totalMatches >= minMatches && rankConfig) {
          if (winrate >= rankConfig.highTierWinrate) {
            rankName = rankConfig.tiers.high;
          } else if (winrate <= rankConfig.lowTierWinrate) {
            rankName = rankConfig.tiers.low;
          } else {
            rankName = rankConfig.tiers.normal;
          }
        } else if (totalMatches >= minMatches) {
          rankName = p.current_rank;
        }

        return {
          id: p.id,
          name: p.name,
          alias: p.alias,
          avatar: p.avatar || p.imageURL || "",
          winrate,
          total_match_played: totalMatches,
          current_rank: rankName,
          wins,
          losses,
          underdogMvpCount: p.allTimeUnderdogMvpCount || 0,
          underdogComebackCount: p.allTimeUnderdogComebackCount || 0,
        };
      });
    } else if (isCurrentSeasonSelected) {
      baseStats = players
        .filter((p) => (Number(p.total_match_played) || 0) > 0)
        .map((p) => {
          const totalMatches = Number(p.total_match_played) || 0;
          const winrate = Number(p.winrate) || 0;
          const wins = Math.round((winrate / 100) * totalMatches);
          const losses = Math.max(0, totalMatches - wins);

          let rankName = "Unranked";
          if (totalMatches >= minMatches) {
            rankName = p.current_rank;
          }

          return {
            id: p.id,
            name: p.name,
            alias: p.alias,
            avatar: p.avatar || p.imageURL || "",
            winrate,
            total_match_played: totalMatches,
            current_rank: rankName,
            wins,
            losses,
            underdogMvpCount: p.underdogMvpCount || 0,
            underdogComebackCount: p.underdogComebackCount || 0,
          };
        });
    } else if (selectedSeason) {
      baseStats = [...selectedSeason.fighterStats];
    }

    return baseStats.sort((a, b) => {
      const aRanked =
        a.current_rank !== "Unranked" && a.total_match_played >= minMatches;
      const bRanked =
        b.current_rank !== "Unranked" && b.total_match_played >= minMatches;

      if (aRanked !== bRanked) {
        return aRanked ? -1 : 1;
      }

      const aWins = getStatWins(a);
      const bWins = getStatWins(b);
      const aWeighted = getWeightedWinrate(
        aWins,
        a.total_match_played,
        10,
        a.underdogMvpCount || 0,
        0.35,
        a.underdogComebackCount || 0,
        0.2,
      );
      const bWeighted = getWeightedWinrate(
        bWins,
        b.total_match_played,
        10,
        b.underdogMvpCount || 0,
        0.35,
        b.underdogComebackCount || 0,
        0.2,
      );

      if (bWeighted !== aWeighted) {
        return bWeighted - aWeighted;
      }
      return b.total_match_played - a.total_match_played;
    });
  }, [
    isAllSelected,
    isCurrentSeasonSelected,
    players,
    selectedSeason,
    minMatches,
    rankConfig,
  ]);

  const getFighterDisplayName = useCallback(
    (nameOrId: string) => {
      const key = (nameOrId || "").toLowerCase().trim();
      if (selectedSeason) {
        const foundInSeason = selectedSeason.fighterStats.find(
          (fs) =>
            fs.id.toLowerCase() === key ||
            fs.name.toLowerCase() === key ||
            (fs.alias && fs.alias.toLowerCase() === key),
        );
        if (foundInSeason) return foundInSeason.name;
      }
      const foundInPlayers = players.find(
        (p) =>
          p.id.toLowerCase() === key ||
          p.name.toLowerCase() === key ||
          (p.alias && p.alias.toLowerCase() === key),
      );
      return foundInPlayers ? foundInPlayers.name : nameOrId;
    },
    [selectedSeason, players],
  );

  const getRankBadgeClass = (rankName: string) => {
    if (!rankName || rankName === "Unranked") {
      return styles.rankBadgeUnranked;
    }
    const lower = rankName.toLowerCase();
    const highTier = rankConfig?.tiers.high.toLowerCase() || "mythic";
    const normalTier = rankConfig?.tiers.normal.toLowerCase() || "legend";
    const lowTier = rankConfig?.tiers.low.toLowerCase() || "epic";

    if (lower === highTier || lower.includes("mythic")) {
      return styles.rankBadgeHigh;
    }
    if (lower === normalTier || lower === "legend") {
      return styles.rankBadgeNormal;
    }
    if (lower === lowTier || lower === "epic") {
      return styles.rankBadgeLow;
    }
    return styles.rankBadgeNormal;
  };

  const getModeLabel = (mode?: MatchMode) => {
    if (mode === "HERO_ROV") return "ROV";
    if (mode === "HERO_MLBB") return "MLBB";
    return "TEAM";
  };

  const rankedForPodium = useMemo(() => {
    if (!isAllSelected && !isCurrentSeasonSelected) return [];
    return sortedFighterStats.filter(
      (s) =>
        s.current_rank !== "Unranked" && s.total_match_played >= minMatches,
    );
  }, [isAllSelected, isCurrentSeasonSelected, sortedFighterStats, minMatches]);

  const useDynamicPodium = isAllSelected || isCurrentSeasonSelected;

  const firstPlace = useDynamicPodium
    ? rankedForPodium[0] || null
    : selectedSeason?.podium.find((_, i) => i === 0) || null;
  const secondPlace = useDynamicPodium
    ? rankedForPodium[1] || null
    : selectedSeason?.podium.find((_, i) => i === 1) || null;
  const thirdPlace = useDynamicPodium
    ? rankedForPodium[2] || null
    : selectedSeason?.podium.find((_, i) => i === 2) || null;
  const lastPlace = useDynamicPodium
    ? rankedForPodium.length > 3
      ? rankedForPodium[rankedForPodium.length - 1]
      : null
    : selectedSeason?.lastPlace || null;

  const hasArchiveData = sortedSeasons.length > 0 || matches.length > 0;

  if (loading) {
    return (
      <CRTOverlay>
        <div className={styles.loadingContainer}>
          <span className={styles.loadingText}>LOADING SEASONS...</span>
        </div>
      </CRTOverlay>
    );
  }

  return (
    <CRTOverlay>
      <div className={styles.container}>
        {/* Header */}
        <header className={styles.header}>
          <div className={styles.headerBorderLine} />
          <div className={styles.headerTitleContainer}>
            <h1 className={styles.headerTitle}>HEROES OF MADNESS</h1>
            <p className={styles.headerSubtitle}>🏆 SEASONS ARCHIVE</p>
          </div>
        </header>

        <main className={styles.main}>
          {!hasArchiveData ? (
            <div className={styles.emptyCard}>
              <span className={styles.emptyEmoji}>🏜️</span>
              <span className={styles.emptyTitle}>NO SEASONS ARCHIVED YET</span>
              <Link href="/" className={styles.returnBtn}>
                ◀ RETURN
              </Link>
            </div>
          ) : (
            <>
              {/* Compact Season Selector Bar */}
              <div className={styles.selectorBar}>
                <div
                  className={styles.seasonPillsTrack}
                  onWheel={(e) => {
                    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                      e.currentTarget.scrollLeft += e.deltaY;
                    }
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedSeasonId("ALL")}
                    className={`${styles.seasonPill} ${
                      isAllSelected
                        ? styles.seasonPillActive
                        : styles.seasonPillInactive
                    }`}
                  >
                    ALL
                  </button>
                  {hasCurrentUnarchivedSeason && seasonConfig && (
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedSeasonId(seasonConfig.activeSeasonId)
                      }
                      className={`${styles.seasonPill} ${
                        isCurrentSeasonSelected
                          ? styles.seasonPillActive
                          : styles.seasonPillInactive
                      }`}
                    >
                      Season {seasonConfig.activeSeasonId} (LIVE)
                    </button>
                  )}
                  {sortedSeasons.map((s) => {
                    const isSelected = s.id === selectedSeasonId;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => setSelectedSeasonId(s.id)}
                        className={`${styles.seasonPill} ${
                          isSelected
                            ? styles.seasonPillActive
                            : styles.seasonPillInactive
                        }`}
                      >
                        {s.name}
                      </button>
                    );
                  })}
                </div>

                {(isAllSelected ||
                  isCurrentSeasonSelected ||
                  selectedSeason) && (
                  <div className={styles.seasonMetaText}>
                    <span>
                      {isAllSelected
                        ? "ALL-TIME"
                        : isCurrentSeasonSelected
                          ? seasonConfig?.seasonStart
                            ? `${new Date(seasonConfig.seasonStart).toLocaleDateString()} – NOW`
                            : "LIVE"
                          : `${new Date(selectedSeason!.startDate).toLocaleDateString()} – ${new Date(selectedSeason!.endDate).toLocaleDateString()}`}
                    </span>
                    <span className="text-slate-600">•</span>
                    <span className="text-neon-blue font-bold">
                      {seasonMatches.length} MATCHES
                    </span>
                  </div>
                )}
              </div>

              {/* Podium */}
              {(firstPlace || secondPlace || thirdPlace || lastPlace) && (
                <PodiumStandings
                  firstPlace={firstPlace}
                  secondPlace={secondPlace}
                  thirdPlace={thirdPlace}
                  lastPlace={lastPlace}
                />
              )}

              {/* Tabs */}
              <div className={styles.tabsList}>
                <button
                  type="button"
                  onClick={() => setActiveTab("leaderboard")}
                  className={`${styles.tabBtn} ${
                    activeTab === "leaderboard"
                      ? styles.tabBtnActive
                      : styles.tabBtnInactive
                  }`}
                >
                  🏆 LEADERBOARD ({sortedFighterStats.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab("matches")}
                  className={`${styles.tabBtn} ${
                    activeTab === "matches"
                      ? styles.tabBtnActive
                      : styles.tabBtnInactive
                  }`}
                >
                  📜 MATCHES ({seasonMatches.length})
                </button>
              </div>

              {/* Leaderboard Table */}
              {activeTab === "leaderboard" &&
                (isAllSelected ||
                  isCurrentSeasonSelected ||
                  selectedSeason) && (
                  <div className={styles.tableContainer}>
                    <table className={styles.table}>
                      <thead>
                        <tr className={styles.tableHeaderRow}>
                          <th className={styles.tableHeaderCell}>#</th>
                          <th className={styles.tableHeaderCell}>FIGHTER</th>
                          <th className={styles.tableHeaderCell}>W - L</th>
                          <th className={styles.tableHeaderCell}>WIN RATE</th>
                          <th className={styles.tableHeaderCell}>RANK</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(() => {
                          let rankedCounter = 0;
                          return sortedFighterStats.map((stat) => {
                            const isRanked =
                              stat.current_rank !== "Unranked" &&
                              stat.total_match_played >= minMatches;

                            if (isRanked) rankedCounter++;
                            const wins = getStatWins(stat);
                            const losses = getStatLosses(stat);

                            return (
                              <tr
                                key={stat.id}
                                className={`${styles.tableBodyRow} ${
                                  rankedCounter === 1 && isRanked
                                    ? styles.tableRowChampion
                                    : ""
                                }`}
                              >
                                <td className={styles.rankCell}>
                                  {isRanked ? (
                                    <span
                                      className={
                                        rankedCounter === 1
                                          ? "text-neon-yellow font-black"
                                          : rankedCounter === 2
                                            ? "text-slate-200 font-bold"
                                            : rankedCounter === 3
                                              ? "text-amber-500 font-bold"
                                              : "text-slate-400"
                                      }
                                    >
                                      #{rankedCounter}
                                    </span>
                                  ) : (
                                    <span className="text-slate-600">-</span>
                                  )}
                                </td>
                                <td className={styles.fighterCell}>
                                  <Link
                                    href={`/players/${getPlayerReadableSlug(stat)}`}
                                    className="flex items-center gap-2.5 group min-w-0"
                                  >
                                    <div className={styles.miniAvatarWrapper}>
                                      <Image
                                        src={
                                          stat.avatar ||
                                          `https://api.dicebear.com/9.x/pixel-art/svg?seed=${stat.name.toLowerCase()}`
                                        }
                                        alt={stat.name}
                                        fill
                                        className={styles.avatarImage}
                                        unoptimized
                                      />
                                    </div>
                                    <span className={styles.fighterCellName}>
                                      {stat.name}
                                    </span>
                                    {stat.underdogComebackCount !== undefined &&
                                      stat.underdogComebackCount > 0 && (
                                        <span
                                          className="px-1.5 py-0.5 bg-gradient-to-r from-red-600 to-orange-500 text-white font-sans text-[10px] rounded font-bold shrink-0"
                                          title={
                                            badgeConfig.underdogComeback.name
                                          }
                                        >
                                          {badgeConfig.underdogComeback.icon} x
                                          {stat.underdogComebackCount}
                                        </span>
                                      )}
                                    {stat.underdogMvpCount !== undefined &&
                                      stat.underdogMvpCount > 0 && (
                                        <span
                                          className="px-1.5 py-0.5 bg-gradient-to-r from-purple-900 to-indigo-900 text-purple-200 font-sans text-[10px] rounded font-bold border border-purple-400/60 shrink-0"
                                          title={
                                            badgeConfig.underdogLosingMvp.name
                                          }
                                        >
                                          {badgeConfig.underdogLosingMvp.icon} x
                                          {stat.underdogMvpCount}
                                        </span>
                                      )}
                                  </Link>
                                </td>
                                <td className={styles.matchesCell}>
                                  <span className="text-sky-400 font-bold">
                                    {wins}W
                                  </span>
                                  <span className="text-slate-600 mx-1">-</span>
                                  <span className="text-rose-400 font-bold">
                                    {losses}L
                                  </span>
                                </td>
                                <td className={styles.winrateCell}>
                                  <div className="flex items-center gap-2">
                                    <span className="w-10 font-bold text-neon-blue">
                                      {stat.winrate}%
                                    </span>
                                    <div className="hidden sm:block w-20 h-1.5 bg-slate-900 overflow-hidden">
                                      <div
                                        className="h-full bg-neon-blue"
                                        style={{
                                          width: `${Math.min(100, Math.max(0, stat.winrate))}%`,
                                        }}
                                      />
                                    </div>
                                  </div>
                                </td>
                                <td className={styles.rankCellWrapper}>
                                  <span
                                    className={getRankBadgeClass(
                                      stat.current_rank,
                                    )}
                                  >
                                    {stat.current_rank}
                                  </span>
                                </td>
                              </tr>
                            );
                          });
                        })()}
                      </tbody>
                    </table>
                  </div>
                )}

              {/* Matches 2-Column Grid */}
              {activeTab === "matches" && (
                <div>
                  {seasonMatches.length === 0 ? (
                    <div className={styles.emptyBattleLogs}>
                      NO MATCHES RECORDED
                    </div>
                  ) : (
                    <div className={styles.battleLogGrid}>
                      {seasonMatches.map((match) => {
                        const isBlueWin = match.winner === "teamA";
                        const isRedWin = match.winner === "teamB";
                        const isComeback = isUnderdogComeback(match);

                        return (
                          <div
                            key={match.id}
                            className={`${styles.battleLogCard} ${
                              isComeback ? styles.battleLogCardUnderdog : ""
                            }`}
                          >
                            <div className={styles.battleLogMetaRow}>
                              <div className="flex items-center gap-1.5">
                                <span className={styles.modePill}>
                                  {getModeLabel(match.mode)}
                                </span>
                                {isComeback && (
                                  <span className={styles.underdogPill}>
                                    {badgeConfig.underdogComeback.icon}{" "}
                                    {badgeConfig.underdogComeback.name}
                                  </span>
                                )}
                              </div>
                              <span className={styles.battleLogTime}>
                                {formatDate(match.createdAt)}
                              </span>
                            </div>

                            <div className={styles.battleLogTeamsGrid}>
                              <div
                                className={`${styles.teamBox} ${
                                  isBlueWin
                                    ? styles.teamBoxBlueWin
                                    : styles.teamBoxNormal
                                }`}
                              >
                                <div className="flex items-center justify-between mb-1">
                                  <span className={styles.teamNameBlue}>
                                    BLUE
                                  </span>
                                  {isBlueWin && (
                                    <span className={styles.winBadgeBlue}>
                                      👑 WIN
                                    </span>
                                  )}
                                </div>
                                <div className={styles.fightersListText}>
                                  {match.teamA
                                    .map((p) => getFighterDisplayName(p))
                                    .join(", ")}
                                </div>
                              </div>

                              <div
                                className={`${styles.teamBox} ${
                                  isRedWin
                                    ? styles.teamBoxRedWin
                                    : styles.teamBoxNormal
                                }`}
                              >
                                <div className="flex items-center justify-between mb-1">
                                  <span className={styles.teamNameRed}>
                                    RED
                                  </span>
                                  {isRedWin && (
                                    <span className={styles.winBadgeRed}>
                                      👑 WIN
                                    </span>
                                  )}
                                </div>
                                <div className={styles.fightersListText}>
                                  {match.teamB
                                    .map((p) => getFighterDisplayName(p))
                                    .join(", ")}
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
            </>
          )}
        </main>

        <DebugBar />
      </div>
    </CRTOverlay>
  );
}
