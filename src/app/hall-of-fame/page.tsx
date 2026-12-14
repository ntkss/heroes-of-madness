"use client";

import React, {
  useState,
  useEffect,
  useCallback,
  useMemo,
  Suspense,
} from "react";
import Link from "next/link";
import { useSearchParams, useRouter, usePathname } from "next/navigation";
import CRTOverlay from "@/components/CRTOverlay";
import DebugBar from "@/components/DebugBar";
import styles from "./styles.module.css";
import {
  Season,
  DbPlayer,
  SeasonPlayerStat,
  Match,
  MatchMode,
  fetchSeasons,
  fetchPlayers,
  fetchSeasonConfig,
  fetchAllMatches,
  getPlayerReadableSlug,
} from "@/utils/firebase";
import { computeLosingStreaks, computeWinningStreaks } from "@/utils/winrate";

interface FameCardData {
  year: number;
  seasonId: number;
  seasonName: string;
  championId?: string;
  championAlias?: string;
  championName: string;
  championAvatar?: string;
  winrate: number;
  wins: number;
  losses: number;
  totalMatches: number;
  rankName?: string;
  isCurrentSeason?: boolean;
}

function HallOfFameContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const rawTab = searchParams.get("tab");
  const activeTab: "fame" | "streak" | "last" | "shame" =
    rawTab === "shame"
      ? "shame"
      : rawTab === "last"
        ? "last"
        : rawTab === "streak"
          ? "streak"
          : "fame";

  const handleSwitchTab = useCallback(
    (tab: "fame" | "streak" | "last" | "shame") => {
      const params = new URLSearchParams(searchParams.toString());
      if (tab === "shame" || tab === "last" || tab === "streak") {
        params.set("tab", tab);
      } else {
        params.delete("tab");
      }
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [searchParams, router, pathname],
  );

  const [seasons, setSeasons] = useState<Season[]>([]);
  const [players, setPlayers] = useState<DbPlayer[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [activeSeasonId, setActiveSeasonId] = useState<number>(3);
  const [loading, setLoading] = useState(true);

  // Hall of Shame filter states
  const [shameSortBy, setShameSortBy] = useState<"longest" | "current">(
    "longest",
  );
  const [shameModeFilter, setShameModeFilter] = useState<MatchMode | "ALL">(
    "ALL",
  );
  const [shameSeasonFilter, setShameSeasonFilter] = useState<number | "all">(
    "all",
  );

  // Win Streak filter states
  const [winStreakSortBy, setWinStreakSortBy] = useState<"longest" | "current">(
    "longest",
  );
  const [winStreakModeFilter, setWinStreakModeFilter] = useState<
    MatchMode | "ALL"
  >("ALL");
  const [winStreakSeasonFilter, setWinStreakSeasonFilter] = useState<
    number | "all"
  >("all");

  const loadData = useCallback(async () => {
    try {
      const [archiveSeasons, playerList, seasonCfg, matchLogs] =
        await Promise.all([
          fetchSeasons(),
          fetchPlayers(),
          fetchSeasonConfig(),
          fetchAllMatches(),
        ]);

      setSeasons(archiveSeasons);
      setPlayers(playerList);
      setActiveSeasonId(seasonCfg.activeSeasonId);
      setMatches(matchLogs);
    } catch (err) {
      console.error("Failed to load Fame or Shame data:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    const initData = async () => {
      try {
        const [archiveSeasons, playerList, seasonCfg, matchLogs] =
          await Promise.all([
            fetchSeasons(),
            fetchPlayers(),
            fetchSeasonConfig(),
            fetchAllMatches(),
          ]);

        if (isMounted) {
          setSeasons(archiveSeasons);
          setPlayers(playerList);
          setActiveSeasonId(seasonCfg.activeSeasonId);
          setMatches(matchLogs);
        }
      } catch (err) {
        console.error("Failed to load Fame or Shame data:", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    initData();
    return () => {
      isMounted = false;
    };
  }, []);

  // Listen to hash changes for legacy hash tab selection (#shame, #last, #streak, or #fame)
  useEffect(() => {
    if (window.location.hash === "#shame") {
      handleSwitchTab("shame");
    } else if (window.location.hash === "#last") {
      handleSwitchTab("last");
    } else if (window.location.hash === "#streak") {
      handleSwitchTab("streak");
    }
    const handleHashChange = () => {
      if (window.location.hash === "#shame") {
        handleSwitchTab("shame");
      } else if (window.location.hash === "#last") {
        handleSwitchTab("last");
      } else if (window.location.hash === "#streak") {
        handleSwitchTab("streak");
      } else if (window.location.hash === "#fame") {
        handleSwitchTab("fame");
      }
    };
    window.addEventListener("hashchange", handleHashChange);
    return () => {
      window.removeEventListener("hashchange", handleHashChange);
    };
  }, [handleSwitchTab]);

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

  // Compute Hall of Fame cards grouped by Year
  const yearGroupedCards = useMemo(() => {
    const fameCards: FameCardData[] = [];

    // Helper to get player info by name, ID, or alias
    const getPlayerInfo = (playerName: string, statId?: string) => {
      const pNameLower = playerName?.toLowerCase();
      const sIdLower = statId?.toLowerCase();
      const found = players.find(
        (p) =>
          (p.alias &&
            (p.alias.toLowerCase() === pNameLower ||
              p.alias.toLowerCase() === sIdLower)) ||
          p.name.toLowerCase() === pNameLower ||
          p.id.toLowerCase() === pNameLower ||
          (statId && p.id.toLowerCase() === sIdLower),
      );
      return {
        id: found?.id || statId || playerName.toLowerCase(),
        alias: found?.alias,
        avatar:
          found?.avatar ||
          `https://api.dicebear.com/9.x/pixel-art/svg?seed=${encodeURIComponent(
            playerName,
          )}&backgroundColor=101016`,
      };
    };

    // 1. Process archived seasons
    seasons.forEach((season) => {
      const year = season.startDate
        ? new Date(season.startDate).getFullYear()
        : new Date().getFullYear();

      // Find champion from podium[0] or fighterStats[0]
      let championStat: SeasonPlayerStat | null = null;
      if (season.podium && season.podium.length > 0) {
        championStat = season.podium[0];
      } else if (season.fighterStats && season.fighterStats.length > 0) {
        // Sort fighter stats by winrate descending
        const sorted = [...season.fighterStats].sort(
          (a, b) => (b.winrate || 0) - (a.winrate || 0),
        );
        championStat = sorted[0];
      }

      if (championStat && championStat.name) {
        const totalMatches =
          championStat.total_match_played ||
          (championStat.wins || 0) + (championStat.losses || 0) ||
          0;
        const winrate = championStat.winrate || 0;

        let wins = championStat.wins;
        let losses = championStat.losses;
        if (wins === undefined || losses === undefined) {
          wins = Math.round((winrate / 100) * totalMatches);
          losses = Math.max(0, totalMatches - wins);
        }

        const pInfo = getPlayerInfo(championStat.name, championStat.id);

        fameCards.push({
          year,
          seasonId: season.id,
          seasonName: season.name || `Season ${season.id}`,
          championId: pInfo.id,
          championAlias: pInfo.alias,
          championName: championStat.name,
          championAvatar: pInfo.avatar,
          winrate,
          wins,
          losses,
          totalMatches,
          rankName: championStat.current_rank || "GRAND CHAMPION",
          isCurrentSeason: false,
        });
      }
    });

    // Sort cards by seasonId descending
    fameCards.sort((a, b) => b.seasonId - a.seasonId);

    // Group cards by Year
    const grouped: Record<number, FameCardData[]> = {};
    fameCards.forEach((card) => {
      if (!grouped[card.year]) {
        grouped[card.year] = [];
      }
      grouped[card.year].push(card);
    });

    return grouped;
  }, [seasons, players]);

  const years = Object.keys(yearGroupedCards)
    .map(Number)
    .sort((a, b) => b - a);

  // Compute Hall of Last (Last Place per season) cards grouped by Year
  const yearGroupedLastCards = useMemo(() => {
    const lastCards: FameCardData[] = [];

    const getPlayerInfo = (playerName: string, statId?: string) => {
      const pNameLower = playerName?.toLowerCase();
      const sIdLower = statId?.toLowerCase();
      const found = players.find(
        (p) =>
          (p.alias &&
            (p.alias.toLowerCase() === pNameLower ||
              p.alias.toLowerCase() === sIdLower)) ||
          p.name.toLowerCase() === pNameLower ||
          p.id.toLowerCase() === pNameLower ||
          (statId && p.id.toLowerCase() === sIdLower),
      );
      return {
        id: found?.id || statId || playerName.toLowerCase(),
        alias: found?.alias,
        avatar:
          found?.avatar ||
          `https://api.dicebear.com/9.x/pixel-art/svg?seed=${encodeURIComponent(
            playerName,
          )}&backgroundColor=101016`,
      };
    };

    seasons.forEach((season) => {
      const year = season.startDate
        ? new Date(season.startDate).getFullYear()
        : new Date().getFullYear();

      // Primary: archived lastPlace; Fallback: lowest winrate player from fighterStats
      let lastStat: SeasonPlayerStat | null = season.lastPlace || null;
      if (!lastStat && season.fighterStats && season.fighterStats.length > 0) {
        const activeFighters = season.fighterStats.filter(
          (s) => (s.total_match_played || 0) > 0,
        );
        const pool =
          activeFighters.length > 0 ? activeFighters : season.fighterStats;
        const sortedAsc = [...pool].sort(
          (a, b) => (a.winrate || 0) - (b.winrate || 0),
        );
        lastStat = sortedAsc[0] || null;
      }

      if (lastStat && lastStat.name) {
        const totalMatches =
          lastStat.total_match_played ||
          (lastStat.wins || 0) + (lastStat.losses || 0) ||
          0;
        const winrate = lastStat.winrate || 0;

        let wins = lastStat.wins;
        let losses = lastStat.losses;
        if (wins === undefined || losses === undefined) {
          wins = Math.round((winrate / 100) * totalMatches);
          losses = Math.max(0, totalMatches - wins);
        }

        const pInfo = getPlayerInfo(lastStat.name, lastStat.id);

        lastCards.push({
          year,
          seasonId: season.id,
          seasonName: season.name || `Season ${season.id}`,
          championId: pInfo.id,
          championAlias: pInfo.alias,
          championName: lastStat.name,
          championAvatar: pInfo.avatar,
          winrate,
          wins,
          losses,
          totalMatches,
          rankName: lastStat.current_rank || "LAST PLACE",
          isCurrentSeason: false,
        });
      }
    });

    lastCards.sort((a, b) => b.seasonId - a.seasonId);

    const grouped: Record<number, FameCardData[]> = {};
    lastCards.forEach((card) => {
      if (!grouped[card.year]) {
        grouped[card.year] = [];
      }
      grouped[card.year].push(card);
    });

    return grouped;
  }, [seasons, players]);

  const lastYears = Object.keys(yearGroupedLastCards)
    .map(Number)
    .sort((a, b) => b - a);

  // Count how many total times each player finished in last place (for progressive grayscale intensity)
  const lastPlaceCountByPlayer = useMemo(() => {
    const counts: Record<string, number> = {};
    Object.values(yearGroupedLastCards).forEach((cards) => {
      cards.forEach((card) => {
        const key = (card.championId || card.championName).toLowerCase();
        counts[key] = (counts[key] || 0) + 1;
      });
    });
    return counts;
  }, [yearGroupedLastCards]);

  // Compute Hall of Shame losing streak records
  const shameRecords = useMemo(() => {
    return computeLosingStreaks(matches, players, {
      mode: shameModeFilter,
      seasonId: shameSeasonFilter,
      sortBy: shameSortBy,
      minStreak: 2,
    });
  }, [matches, players, shameModeFilter, shameSeasonFilter, shameSortBy]);

  // Compute Hall of Win Streak records
  const winStreakRecords = useMemo(() => {
    return computeWinningStreaks(matches, players, {
      mode: winStreakModeFilter,
      seasonId: winStreakSeasonFilter,
      sortBy: winStreakSortBy,
      minStreak: 2,
    });
  }, [
    matches,
    players,
    winStreakModeFilter,
    winStreakSeasonFilter,
    winStreakSortBy,
  ]);

  // Available season options for Hall of Shame filter
  const seasonFilterOptions = useMemo(() => {
    const list: { id: number; label: string }[] = [];
    const seen = new Set<number>();

    seasons.forEach((s) => {
      if (!seen.has(s.id)) {
        seen.add(s.id);
        list.push({ id: s.id, label: s.name || `Season ${s.id}` });
      }
    });

    // Also include active season if not yet archived
    if (!seen.has(activeSeasonId)) {
      list.push({
        id: activeSeasonId,
        label: `ซีซั่น ${activeSeasonId} (ปัจจุบัน)`,
      });
    }

    return list.sort((a, b) => b.id - a.id);
  }, [seasons, activeSeasonId]);

  return (
    <>
      <CRTOverlay>
        <div className={styles.pageWrapper}>
          {/* Esports Header (matching /seasons, /settings, /players) */}
          <header className={styles.topHeader}>
            <div className={styles.topHeaderBorderLine} />

            <div className={styles.topHeaderTitleContainer}>
              <h1 className={styles.topHeaderTitle}>HEROES OF MADNESS</h1>
              <p className={styles.topHeaderSubtitle}>
                {activeTab === "fame"
                  ? "👑 HALL OF FAME • ทำเนียบแชมป์ประจำปี"
                  : activeTab === "streak"
                    ? "🔥 WIN STREAK • สถิติชนะติดต่อกันสูงสุด"
                    : activeTab === "last"
                      ? "💩 HALL OF LAST • ทำเนียบอันดับสุดท้ายประจำซีซั่น"
                      : "💀 HALL OF SHAME • สถิติแพ้ติดต่อกันสูงสุด"}
              </p>
            </div>
          </header>

          <main className={styles.container}>
            {/* Arcade Quad Tab Switcher (Fame / Win Streak / Last Place / Shame) */}
            <div className={styles.tabSwitchContainer}>
              <button
                type="button"
                onClick={() => handleSwitchTab("fame")}
                className={`${styles.tabBtn} ${
                  activeTab === "fame"
                    ? styles.tabBtnFameActive
                    : styles.tabBtnInactive
                }`}
              >
                <span>👑</span>
                <span>HALL OF FAME</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTab("last")}
                className={`${styles.tabBtn} ${
                  activeTab === "last"
                    ? styles.tabBtnLastActive
                    : styles.tabBtnInactive
                }`}
              >
                <span>💩</span>
                <span>HALL OF LAST</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTab("streak")}
                className={`${styles.tabBtn} ${
                  activeTab === "streak"
                    ? styles.tabBtnStreakActive
                    : styles.tabBtnInactive
                }`}
              >
                <span>🔥</span>
                <span>WIN STREAK</span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchTab("shame")}
                className={`${styles.tabBtn} ${
                  activeTab === "shame"
                    ? styles.tabBtnShameActive
                    : styles.tabBtnInactive
                }`}
              >
                <span>💀</span>
                <span>HALL OF SHAME</span>
              </button>
            </div>

            {/* Header Banner - Dynamic based on activeTab */}
            {activeTab === "fame" ? (
              <header className={styles.header}>
                <div className={styles.headerGlowLine} />
                <div className="flex flex-col items-center md:items-start text-center md:text-left select-none">
                  <h1 className={styles.title}>
                    <span>👑</span> HALL OF FAME
                  </h1>
                  <p className={styles.subtitle}>
                    หอเกียรติยศ • ทำเนียบแชมป์ประจำปี
                  </p>
                </div>
              </header>
            ) : activeTab === "streak" ? (
              <header className={styles.streakHeader}>
                <div className={styles.streakHeaderGlowLine} />
                <div className="flex flex-col items-center md:items-start text-center md:text-left select-none">
                  <h1 className={styles.streakTitle}>
                    <span>🔥</span> WIN STREAK
                  </h1>
                  <p className={styles.streakSubtitle}>
                    หอแห่งความไร้พ่าย • สถิติชนะติดต่อกันสูงสุด
                  </p>
                </div>
              </header>
            ) : activeTab === "last" ? (
              <header className={styles.lastHeader}>
                <div className={styles.lastHeaderGlowLine} />
                <div className="flex flex-col items-center md:items-start text-center md:text-left select-none">
                  <h1 className={styles.lastTitle}>
                    <span>💩</span> HALL OF LAST
                  </h1>
                  <p className={styles.lastSubtitle}>
                    ทำเนียบอันดับสุดท้าย • ผู้ครองตำแหน่งบ๊วยประจำแต่ละซีซั่น
                  </p>
                </div>
              </header>
            ) : (
              <header className={styles.shameHeader}>
                <div className={styles.shameHeaderGlowLine} />
                <div className="flex flex-col items-center md:items-start text-center md:text-left select-none">
                  <h1 className={styles.shameTitle}>
                    <span>💀</span> HALL OF SHAME
                  </h1>
                  <p className={styles.shameSubtitle}>
                    หอแห่งความอัปยศ • สถิติแพ้ติดต่อกันสูงสุด
                  </p>
                </div>
              </header>
            )}

            {/* Loading Indicator */}
            {loading ? (
              <div
                className={`text-center font-sans font-bold text-sm py-24 animate-pulse select-none ${
                  activeTab === "fame"
                    ? "text-amber-400"
                    : activeTab === "streak"
                      ? "text-emerald-400"
                      : activeTab === "last"
                        ? "text-zinc-200"
                        : "text-rose-500"
                }`}
              >
                {activeTab === "fame"
                  ? "กำลังโหลดทำเนียบแชมป์..."
                  : activeTab === "streak"
                    ? "กำลังคำนวณสถิติชนะติดต่อกัน..."
                    : activeTab === "last"
                      ? "กำลังโหลดทำเนียบอันดับสุดท้าย..."
                      : "กำลังคำนวณสถิติแพ้ติดต่อกัน..."}
              </div>
            ) : activeTab === "fame" ? (
              /* ============================================================ */
              /* TAB 1: HALL OF FAME (Champions by Year)                     */
              /* ============================================================ */
              years.length === 0 ? (
                <div className="text-center text-slate-400 font-sans font-bold text-sm border border-dashed border-amber-500/30 py-20 bg-slate-950/60">
                  ยังไม่มีข้อมูลแชมป์ • ไปลุยในสนามรบเพื่อคว้ามงกุฎเลย!
                </div>
              ) : (
                <div className="flex flex-col gap-5">
                  {years.map((year) => (
                    <div key={year} className={styles.yearSection}>
                      {/* Year Header */}
                      <div className={styles.yearHeader}>
                        <h2 className={styles.yearTitle}>
                          <span>✨</span> ปี {year}
                        </h2>
                        <span className="text-xs font-sans font-bold text-amber-400/80">
                          {yearGroupedCards[year].length} แชมป์
                        </span>
                      </div>

                      {/* Responsive Multi-Column Grid (All Visible Without Horizontal Scroll) */}
                      <div className={styles.cardsTrack}>
                        {yearGroupedCards[year].map((card) => (
                          <Link
                            key={card.seasonId}
                            href={`/players/${getPlayerReadableSlug({
                              id: card.championId,
                              name: card.championName,
                              alias: card.championAlias,
                            })}`}
                            className={styles.fameCard}
                          >
                            {/* Full Card Background Avatar Image */}
                            <img
                              src={card.championAvatar}
                              alt={card.championName}
                              className={styles.cardAvatarImage}
                            />

                            {/* Gradient Overlay for Readability */}
                            <div className={styles.overlayGradient} />

                            {/* Crown Badge */}
                            <div className={styles.crownBadge}>👑</div>

                            {/* Card Header Badges */}
                            <div className={styles.fameCardHeader}>
                              <span className={styles.yearBadge}>
                                {card.year}
                              </span>
                              <span className={styles.seasonBadge}>
                                {card.seasonName}
                              </span>
                            </div>

                            {/* Bottom Footer Overlay */}
                            <div className={styles.cardFooter}>
                              <h3
                                className={`${styles.playerName} ${
                                  /[\u0E00-\u0E7F]/.test(card.championName)
                                    ? styles.thaiPlayerName
                                    : ""
                                }`}
                              >
                                {card.championName}
                              </h3>
                              <p className={styles.championTitle}>
                                🏆 แชมป์ซีซั่น
                              </p>
                            </div>
                          </Link>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : activeTab === "streak" ? (
              /* ============================================================ */
              /* TAB 2: WIN STREAK (Consecutive Wins Ranking)                 */
              /* ============================================================ */
              <div className="flex flex-col gap-6">
                {/* Controls Toolbar: Streak Sort & Mode/Season Filters */}
                <div className={styles.shameControlsBar}>
                  {/* Streak Sort Switcher */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={styles.filterLabel}>จัดเรียง:</span>
                    <button
                      type="button"
                      onClick={() => setWinStreakSortBy("longest")}
                      className={`${styles.shameFilterBtn} ${
                        winStreakSortBy === "longest"
                          ? styles.streakFilterBtnActive
                          : styles.shameFilterBtnInactive
                      }`}
                    >
                      🔥 ชนะติดกันสูงสุด
                    </button>
                    <button
                      type="button"
                      onClick={() => setWinStreakSortBy("current")}
                      className={`${styles.shameFilterBtn} ${
                        winStreakSortBy === "current"
                          ? styles.streakFilterBtnActive
                          : styles.shameFilterBtnInactive
                      }`}
                    >
                      ⚡ ชนะติดกันล่าสุด
                    </button>
                  </div>

                  {/* Scope Filters: Mode and Season */}
                  <div className="flex items-center gap-2 flex-wrap ml-auto">
                    {/* Game Mode Filter */}
                    <select
                      value={winStreakModeFilter}
                      onChange={(e) =>
                        setWinStreakModeFilter(
                          e.target.value as MatchMode | "ALL",
                        )
                      }
                      className={styles.streakSelect}
                      title="กรองตามโหมดเกม"
                    >
                      <option value="ALL">🎮 ทุกโหมด</option>
                      <option value="TEAM_LANE">⚔️ สุ่มทีม</option>
                      <option value="HERO_ROV">🔥 สุ่มฮีโร่ - ROV</option>
                      <option value="HERO_MLBB">⚡ สุ่มฮีโร่ - MLBB</option>
                    </select>

                    {/* Season Filter */}
                    <select
                      value={String(winStreakSeasonFilter)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setWinStreakSeasonFilter(
                          val === "all" ? "all" : Number(val),
                        );
                      }}
                      className={styles.streakSelect}
                      title="กรองตามซีซั่น"
                    >
                      <option value="all">🌐 ทุกซีซั่น</option>
                      {seasonFilterOptions.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          🏆 {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Summary Stats Banner */}
                <div className={styles.streakSummaryBanner}>
                  <span className="text-emerald-400 font-sans font-bold text-xs flex items-center gap-2">
                    <span>🔥</span>
                    <span>
                      พบ {winStreakRecords.length} คนที่ชนะติดต่อกัน
                      (เรียงจากชนะเยอะสุด)
                    </span>
                  </span>
                  <span className="text-[11px] font-sans text-slate-400">
                    {winStreakSortBy === "longest"
                      ? "สถิติชนะรวดสูงสุด"
                      : "กำลังชนะรวด ณ ปัจจุบัน"}
                  </span>
                </div>

                {winStreakRecords.length === 0 ? (
                  <div className="text-center text-slate-400 font-sans font-bold text-sm border border-dashed border-emerald-900/40 py-20 bg-slate-950/60">
                    ✨ ยังไม่มีสถิติชนะติดต่อกันในหมวดหมู่นี้!
                  </div>
                ) : (
                  <div className={styles.streakSection}>
                    {/* Responsive Multi-Column Grid */}
                    <div className={styles.shameGrid}>
                      {winStreakRecords.map((record, index) => {
                        const rank = index + 1;
                        const displayStreak =
                          winStreakSortBy === "current"
                            ? record.currentStreak
                            : record.maxStreak;

                        const isTop1 = rank === 1;
                        const streakRankTitle = isTop1
                          ? "🔥 ราชาไร้พ่าย"
                          : rank === 2
                            ? "⚡ รองแชมป์มือขึ้น"
                            : rank === 3
                              ? "🌟 ฟอร์มร้อนแรง"
                              : "✨ สายแบกต่อเนื่อง";

                        return (
                          <Link
                            key={record.player.id}
                            href={`/players/${getPlayerReadableSlug(record.player)}`}
                            className={`${styles.streakCard} ${
                              isTop1 ? styles.streakCardTop1 : ""
                            }`}
                          >
                            {/* Full Card Background Avatar Image */}
                            <img
                              src={
                                record.player.avatar ||
                                record.player.imageURL ||
                                `https://api.dicebear.com/9.x/pixel-art/svg?seed=${encodeURIComponent(
                                  record.player.name,
                                )}&backgroundColor=101016`
                              }
                              alt={record.player.name}
                              className={styles.cardAvatarImage}
                            />

                            {/* Dark Emerald Gradient Overlay */}
                            <div className={styles.streakOverlayGradient} />

                            {/* Flame Badge at Top Center */}
                            <div
                              className={`${styles.flameBadge} ${
                                isTop1 ? styles.flameBadgeTop1 : ""
                              }`}
                            >
                              {isTop1 ? "🔥👑" : "🔥"}
                            </div>

                            {/* Card Header Badges */}
                            <div className={styles.fameCardHeader}>
                              <span
                                className={`${styles.streakRankBadge} ${
                                  isTop1 ? styles.streakRankBadgeTop1 : ""
                                }`}
                              >
                                อันดับ #{rank}
                              </span>
                              <span className={styles.winStreakBadge}>
                                🔥 ชนะติด {displayStreak} ตา
                              </span>
                            </div>

                            {/* Active Hot Streak Indicator Badge */}
                            {record.isCurrentlyWinning && (
                              <div className={styles.activeHotStreakBadge}>
                                ⚡ ชนะต่อเนื่อง ({record.currentStreak} ตา)
                              </div>
                            )}

                            {/* Bottom Footer Overlay */}
                            <div className={styles.shameCardFooter}>
                              <h3
                                className={`${styles.streakPlayerName} ${
                                  /[\u0E00-\u0E7F]/.test(record.player.name)
                                    ? styles.thaiPlayerName
                                    : ""
                                }`}
                              >
                                {record.player.name}
                              </h3>

                              <p className={styles.streakTitleBadge}>
                                {streakRankTitle} • ชนะติด {displayStreak} ตา
                              </p>

                              {/* Secondary Career Breakdown */}
                              <div className={styles.shameSubStats}>
                                <span>WR {record.winrate}%</span>
                                <span>•</span>
                                <span>
                                  ชนะ {record.totalWins}/{record.totalMatches}{" "}
                                  ตา
                                </span>
                              </div>
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            ) : activeTab === "last" ? (
              /* ============================================================ */
              /* TAB 2: HALL OF LAST (Last Place by Season / Year)            */
              /* ============================================================ */
              lastYears.length === 0 ? (
                <div className="text-center text-zinc-400 font-sans font-bold text-sm border border-dashed border-zinc-600/50 py-20 bg-black/60">
                  ยังไม่มีข้อมูลอันดับสุดท้ายประจำซีซั่น
                </div>
              ) : (
                <div className="flex flex-col gap-5">
                  {lastYears.map((year) => (
                    <div key={year} className={styles.lastYearSection}>
                      {/* Year Header */}
                      <div className={styles.lastYearHeader}>
                        <h2 className={styles.lastYearTitle}>
                          <span>💩</span> ปี {year}
                        </h2>
                        <span className="text-xs font-sans font-bold text-zinc-300">
                          {yearGroupedLastCards[year].length} ซีซั่น
                        </span>
                      </div>

                      {/* Responsive Multi-Column Grid (All Visible Without Horizontal Scroll) */}
                      <div className={styles.cardsTrack}>
                        {yearGroupedLastCards[year].map((card) => {
                          const pCount =
                            lastPlaceCountByPlayer[
                              (
                                card.championId || card.championName
                              ).toLowerCase()
                            ] || 1;

                          return (
                            <Link
                              key={card.seasonId}
                              href={`/players/${getPlayerReadableSlug({
                                id: card.championId,
                                name: card.championName,
                                alias: card.championAlias,
                              })}`}
                              className={styles.lastCard}
                            >
                              {/* Full Card Background Avatar Image */}
                              <img
                                src={card.championAvatar}
                                alt={card.championName}
                                className={styles.cardAvatarImage}
                              />

                              {/* Purple/Dark Overlay Gradient */}
                              <div className={styles.lastOverlayGradient} />

                              {/* Poop Badge */}
                              <div className={styles.poopBadge}>💩</div>

                              {/* Card Header Badges */}
                              <div className={styles.fameCardHeader}>
                                <span className={styles.lastYearBadge}>
                                  {card.year}
                                </span>
                                <span className={styles.lastSeasonBadge}>
                                  {card.seasonName}
                                </span>
                              </div>

                              {/* Bottom Footer Overlay */}
                              <div className={styles.cardFooter}>
                                <h3
                                  className={`${styles.lastPlayerName} ${
                                    /[\u0E00-\u0E7F]/.test(card.championName)
                                      ? styles.thaiPlayerName
                                      : ""
                                  }`}
                                >
                                  {card.championName}
                                </h3>
                                <p className={styles.lastTitleBadge}>
                                  💩 อันดับสุดท้าย
                                  {pCount > 1 ? ` (${pCount}x)` : ""}
                                </p>
                                <div className={styles.lastSubStats}>
                                  <span>WR {Math.round(card.winrate)}%</span>
                                  <span>•</span>
                                  <span>
                                    {card.wins}W-{card.losses}L
                                  </span>
                                </div>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )
            ) : (
              /* ============================================================ */
              /* TAB 2: HALL OF SHAME (Consecutive Losses Ranking)            */
              /* ============================================================ */
              <div className="flex flex-col gap-6">
                {/* Controls Toolbar: Streak Sort & Mode/Season Filters */}
                <div className={styles.shameControlsBar}>
                  {/* Streak Sort Switcher */}
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={styles.filterLabel}>จัดเรียง:</span>
                    <button
                      type="button"
                      onClick={() => setShameSortBy("longest")}
                      className={`${styles.shameFilterBtn} ${
                        shameSortBy === "longest"
                          ? styles.shameFilterBtnActive
                          : styles.shameFilterBtnInactive
                      }`}
                    >
                      🔥 แพ้ติดกันสูงสุด
                    </button>
                    <button
                      type="button"
                      onClick={() => setShameSortBy("current")}
                      className={`${styles.shameFilterBtn} ${
                        shameSortBy === "current"
                          ? styles.shameFilterBtnActive
                          : styles.shameFilterBtnInactive
                      }`}
                    >
                      ⚡ แพ้ติดกันล่าสุด
                    </button>
                  </div>

                  {/* Scope Filters: Mode and Season */}
                  <div className="flex items-center gap-2 flex-wrap ml-auto">
                    {/* Game Mode Filter */}
                    <select
                      value={shameModeFilter}
                      onChange={(e) =>
                        setShameModeFilter(e.target.value as MatchMode | "ALL")
                      }
                      className={styles.shameSelect}
                      title="กรองตามโหมดเกม"
                    >
                      <option value="ALL">🎮 ทุกโหมด</option>
                      <option value="TEAM_LANE">⚔️ สุ่มทีม</option>
                      <option value="HERO_ROV">🔥 สุ่มฮีโร่ - ROV</option>
                      <option value="HERO_MLBB">⚡ สุ่มฮีโร่ - MLBB</option>
                    </select>

                    {/* Season Filter */}
                    <select
                      value={String(shameSeasonFilter)}
                      onChange={(e) => {
                        const val = e.target.value;
                        setShameSeasonFilter(
                          val === "all" ? "all" : Number(val),
                        );
                      }}
                      className={styles.shameSelect}
                      title="กรองตามซีซั่น"
                    >
                      <option value="all">🌐 ทุกซีซั่น</option>
                      {seasonFilterOptions.map((s) => (
                        <option key={s.id} value={String(s.id)}>
                          🏆 {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Summary Stats Banner */}
                <div className={styles.shameSummaryBanner}>
                  <span className="text-rose-400 font-sans font-bold text-xs flex items-center gap-2">
                    <span>💀</span>
                    <span>
                      พบ {shameRecords.length} คนที่แพ้ติดต่อกัน
                      (เรียงจากแพ้เยอะสุด)
                    </span>
                  </span>
                  <span className="text-[11px] font-sans text-slate-400">
                    {shameSortBy === "longest"
                      ? "สถิติแพ้รวดสูงสุด"
                      : "กำลังแพ้รวด ณ ปัจจุบัน"}
                  </span>
                </div>

                {shameRecords.length === 0 ? (
                  <div className="text-center text-slate-400 font-sans font-bold text-sm border border-dashed border-rose-900/40 py-20 bg-slate-950/60">
                    ✨ ยังไม่มีใครแพ้ติดต่อกันในหมวดหมู่นี้!
                  </div>
                ) : (
                  <div className={styles.shameSection}>
                    {/* Cards Track (Ranked from worst loss streak descending) */}
                    <div className={styles.shameGrid}>
                      {shameRecords.map((record, index) => {
                        const rank = index + 1;
                        const displayStreak =
                          shameSortBy === "current"
                            ? record.currentStreak
                            : record.maxStreak;

                        // Badge styling and shame title based on rank
                        const isTop1 = rank === 1;
                        const shameRankTitle = isTop1
                          ? "💀 ราชาแพ้รวด"
                          : rank === 2
                            ? "💔 รองแชมป์ดวงกุด"
                            : rank === 3
                              ? "🥀 พ่ายแพ้ระดับท็อป"
                              : "⚡ ผู้ประสบภัย";

                        return (
                          <Link
                            key={record.player.id}
                            href={`/players/${getPlayerReadableSlug(record.player)}`}
                            className={`${styles.shameCard} ${
                              isTop1 ? styles.shameCardTop1 : ""
                            }`}
                          >
                            {/* Full Card Background Avatar Image */}
                            <img
                              src={
                                record.player.avatar ||
                                record.player.imageURL ||
                                `https://api.dicebear.com/9.x/pixel-art/svg?seed=${encodeURIComponent(
                                  record.player.name,
                                )}&backgroundColor=101016`
                              }
                              alt={record.player.name}
                              className={styles.cardAvatarImage}
                            />

                            {/* Dark Crimson Gradient Overlay */}
                            <div className={styles.shameOverlayGradient} />

                            {/* Bouncing Skull Badge at Top Center */}
                            <div
                              className={`${styles.skullBadge} ${
                                isTop1 ? styles.skullBadgeTop1 : ""
                              }`}
                            >
                              {isTop1 ? "💀👑" : "💀"}
                            </div>

                            {/* Card Header Badges */}
                            <div className={styles.fameCardHeader}>
                              <span
                                className={`${styles.shameRankBadge} ${
                                  isTop1 ? styles.shameRankBadgeTop1 : ""
                                }`}
                              >
                                อันดับ #{rank}
                              </span>
                              <span className={styles.shameStreakBadge}>
                                🔥 แพ้ติด {displayStreak} ตา
                              </span>
                            </div>

                            {/* Active Curse Indicator Badge if currently on a streak */}
                            {record.isCurrentlyLosing && (
                              <div className={styles.activeCurseBadge}>
                                ⚡ แพ้ต่อเนื่อง ({record.currentStreak} ตา)
                              </div>
                            )}

                            {/* Bottom Footer Overlay */}
                            <div className={styles.shameCardFooter}>
                              <h3
                                className={`${styles.shamePlayerName} ${
                                  /[\u0E00-\u0E7F]/.test(record.player.name)
                                    ? styles.thaiPlayerName
                                    : ""
                                }`}
                              >
                                {record.player.name}
                              </h3>

                              <p className={styles.shameTitleBadge}>
                                {shameRankTitle} • แพ้ติด {displayStreak} ตา
                              </p>

                              {/* Secondary Career Breakdown */}
                              <div className={styles.shameSubStats}>
                                <span>WR {record.winrate}%</span>
                                <span>•</span>
                                <span>
                                  แพ้ {record.totalLosses}/{record.totalMatches}{" "}
                                  ตา
                                </span>
                              </div>
                            </div>
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
          </main>
        </div>
      </CRTOverlay>

      <DebugBar />
    </>
  );
}

export default function HallOfFamePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050508] flex items-center justify-center font-sans text-sm font-bold text-amber-400">
          กำลังโหลดทำเนียบเกียรติยศและอัปยศ...
        </div>
      }
    >
      <HallOfFameContent />
    </Suspense>
  );
}
