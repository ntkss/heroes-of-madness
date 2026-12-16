"use client";

import React, { useState, useEffect, use, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CRTOverlay from "@/components/CRTOverlay";
import DebugBar from "@/components/DebugBar";
import pkg from "../../../../package.json";
import EditFighterForm from "@/components/EditFighterForm";
import InsiderAnalysis from "@/components/InsiderAnalysis";
import styles from "./styles.module.css";
import {
  fetchPlayers,
  fetchAllMatches,
  fetchSeasons,
  fetchSeasonConfig,
  fetchAiSystemConfig,
  updatePlayer,
  getPlayerReadableSlug,
  AiSystemConfig,
  DEFAULT_AI_SYSTEM_CONFIG,
  DbPlayer,
  Match,
  MatchMode,
  PlayerInsiderAnalysis,
  Season,
} from "@/utils/firebase";
import { useAuth } from "@/utils/AuthContext";
import { normalizeLane } from "@/constants/heroes";
import { UserProfileWinRateChart } from "@/components/Charts";
import { useBadgeConfig } from "@/utils/badgeConfig";
import { computeLosingStreaks } from "@/utils/winrate";

interface PageProps {
  params: Promise<{ alias?: string; id?: string }>;
}

export default function PlayerProfilePage({ params }: PageProps) {
  const router = useRouter();
  const { user, isAdmin } = useAuth();
  const resolvedParams = use(params);
  const playerSlug = resolvedParams.alias || resolvedParams.id || "";

  const [player, setPlayer] = useState<DbPlayer | null>(null);
  const [allPlayers, setAllPlayers] = useState<DbPlayer[]>([]);
  const [isEditing, setIsEditing] = useState(false);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [activeSeasonId, setActiveSeasonId] = useState<number>(1);
  const [selectedSeasonId, setSelectedSeasonId] = useState<number | null>(null);
  const [selectedLaneSeasonId, setSelectedLaneSeasonId] = useState<
    number | "ALL" | null
  >(null);
  const [expandedMatchIds, setExpandedMatchIds] = useState<
    Record<string, boolean>
  >({});
  const [previewResultImage, setPreviewResultImage] = useState<{
    url: string;
    date: number;
  } | null>(null);
  const [allMatches, setAllMatches] = useState<Match[]>([]);
  const [aiConfig, setAiConfig] = useState<AiSystemConfig>(
    DEFAULT_AI_SYSTEM_CONFIG,
  );

  // Lock page scrollbar when fullscreen image lightbox is open
  useEffect(() => {
    if (!previewResultImage) return;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    document.body.style.overflow = "hidden";
    document.documentElement.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevBodyOverflow;
      document.documentElement.style.overflow = prevHtmlOverflow;
    };
  }, [previewResultImage]);
  const [selectedMode, setSelectedMode] = useState<MatchMode>("TEAM_LANE");
  const [loading, setLoading] = useState(true);

  const toggleExpandMatch = useCallback((matchId: string) => {
    setExpandedMatchIds((prev) => ({
      ...prev,
      [matchId]: !prev[matchId],
    }));
  }, []);

  const findDbPlayer = useCallback(
    (idOrNameOrAlias: string): DbPlayer | undefined => {
      if (!idOrNameOrAlias) return undefined;
      const key = idOrNameOrAlias.toLowerCase().trim();
      return allPlayers.find(
        (p) =>
          p.id.toLowerCase() === key ||
          p.id === idOrNameOrAlias.trim() ||
          (p.alias && p.alias.toLowerCase() === key) ||
          p.name.toLowerCase() === key,
      );
    },
    [allPlayers],
  );

  const loadData = useCallback(async () => {
    try {
      const [players, matches, archiveSeasons, seasonCfg, aiCfg] =
        await Promise.all([
          fetchPlayers(),
          fetchAllMatches(),
          fetchSeasons(),
          fetchSeasonConfig(),
          fetchAiSystemConfig(),
        ]);

      setAllPlayers(players);
      setSeasons(archiveSeasons);
      setAiConfig(aiCfg);
      if (seasonCfg?.activeSeasonId) {
        setActiveSeasonId(seasonCfg.activeSeasonId);
      }

      const key = playerSlug.toLowerCase().trim();
      let foundPlayer = players.find(
        (p) =>
          p.id.toLowerCase() === key ||
          p.id === playerSlug.trim() ||
          (p.alias && p.alias.toLowerCase() === key) ||
          p.name.toLowerCase() === key,
      );

      if (!foundPlayer) {
        foundPlayer = {
          id: key,
          name: playerSlug,
          alias: playerSlug,
          avatar: `https://api.dicebear.com/9.x/pixel-art/svg?seed=${key}&backgroundColor=1a1a2e`,
          current_rank: "Unranked",
          highest_rank: "Unranked",
          role: "ALL-ROUNDER",
          winrate: 0,
          total_match_played: 0,
          imageURL: `https://api.dicebear.com/9.x/pixel-art/svg?seed=${key}&backgroundColor=1a1a2e`,
        };
      }
      setPlayer(foundPlayer);

      setAllMatches(matches);
    } catch (err) {
      console.error("Failed to load player profile:", err);
    } finally {
      setLoading(false);
    }
  }, [playerSlug]);

  useEffect(() => {
    let isMounted = true;
    const initData = async () => {
      try {
        const [players, matches, archiveSeasons, seasonCfg, aiCfg] =
          await Promise.all([
            fetchPlayers(),
            fetchAllMatches(),
            fetchSeasons(),
            fetchSeasonConfig(),
            fetchAiSystemConfig(),
          ]);

        if (!isMounted) return;

        setAllPlayers(players);
        setSeasons(archiveSeasons);
        setAiConfig(aiCfg);
        if (seasonCfg?.activeSeasonId) {
          setActiveSeasonId(seasonCfg.activeSeasonId);
        }

        const key = playerSlug.toLowerCase().trim();
        let foundPlayer = players.find(
          (p) =>
            p.id.toLowerCase() === key ||
            p.id === playerSlug.trim() ||
            (p.alias && p.alias.toLowerCase() === key) ||
            p.name.toLowerCase() === key,
        );

        if (!foundPlayer) {
          foundPlayer = {
            id: key,
            name: playerSlug,
            alias: playerSlug,
            avatar: `https://api.dicebear.com/9.x/pixel-art/svg?seed=${key}&backgroundColor=1a1a2e`,
            current_rank: "Unranked",
            highest_rank: "Unranked",
            role: "ALL-ROUNDER",
            winrate: 0,
            total_match_played: 0,
            imageURL: `https://api.dicebear.com/9.x/pixel-art/svg?seed=${key}&backgroundColor=1a1a2e`,
          };
        }
        setPlayer(foundPlayer);
        setAllMatches(matches);
      } catch (err) {
        console.error("Failed to load player profile:", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    };
    initData();
    return () => {
      isMounted = false;
    };
  }, [playerSlug]);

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
    const handleAiConfigUpdate = () => {
      void fetchAiSystemConfig().then(setAiConfig);
    };
    window.addEventListener("ai-config-updated", handleAiConfigUpdate);
    return () => {
      window.removeEventListener("focus", handleRevalidate);
      document.removeEventListener("visibilitychange", handleRevalidate);
      window.removeEventListener("ai-config-updated", handleAiConfigUpdate);
    };
  }, [loadData]);

  const handleAnalysisSaved = useCallback(
    (analysis: PlayerInsiderAnalysis | null) => {
      setPlayer((prev) =>
        prev ? { ...prev, insiderAnalysis: analysis } : prev,
      );
    },
    [],
  );

  const isRegisteredPlayer = useMemo(() => {
    if (!player) return false;
    return allPlayers.some((p) => p.id === player.id);
  }, [allPlayers, player]);

  const handleSaveEdit = async (
    name: string,
    alias: string,
    avatar: string,
  ) => {
    if (!player) return;
    try {
      const updated = await updatePlayer(player.id, { name, alias, avatar });
      setPlayer(updated);
      setIsEditing(false);
      // If alias changed, navigate smoothly to new canonical alias URL
      if (
        updated.alias &&
        decodeURIComponent(updated.alias).toLowerCase() !==
          decodeURIComponent(playerSlug).toLowerCase()
      ) {
        router.replace(`/players/${encodeURIComponent(updated.alias)}`);
      }
    } catch (e) {
      throw e;
    }
  };

  // Dynamically compute statistics strictly isolated for the selected mode
  const { overallStats, laneStats, matchHistory } = useMemo(() => {
    if (!player || allMatches.length === 0) {
      return {
        overallStats: {
          matches: 0,
          wins: 0,
          losses: 0,
          winRate: 0,
          likes: 0,
          dislikes: 0,
        },
        laneStats: {} as Record<
          string,
          { matches: number; wins: number; losses: number; winRate: number }
        >,
        matchHistory: [] as Array<{
          id: string;
          date: number;
          seasonId: number;
          team: string;
          lane: string;
          hero?: string;
          outcome: "WIN" | "LOSS" | "PENDING";
          feedback: { likes: number; dislikes: number };
          isUnderdogMatch?: boolean;
          underdogMvp?: string;
          underdogTeam?: string;
          rawMatch: Match;
        }>,
      };
    }

    const modeMatches = allMatches.filter(
      (m) => (m.mode || "TEAM_LANE") === selectedMode,
    );

    let totalMatches = 0;
    let totalWins = 0;
    let totalLosses = 0;
    let totalLikes = 0;
    let totalDislikes = 0;

    const defaultLanes = ["Exp", "Jungle", "Mid", "Gold", "Roam"];
    const laneCounters: Record<
      string,
      { matches: number; wins: number; losses: number }
    > = {};
    defaultLanes.forEach((l) => {
      laneCounters[l] = { matches: 0, wins: 0, losses: 0 };
    });

    const history: Array<{
      id: string;
      date: number;
      seasonId: number;
      team: string;
      lane: string;
      hero?: string;
      outcome: "WIN" | "LOSS" | "PENDING";
      feedback: { likes: number; dislikes: number };
      isUnderdogMatch?: boolean;
      underdogMvp?: string;
      underdogTeam?: string;
      rawMatch: Match;
    }> = [];

    modeMatches.forEach((match) => {
      const playerMatchesMatch = (p: string) => {
        const pLower = p.toLowerCase().trim();
        return (
          pLower === player.id.toLowerCase() ||
          pLower === player.name.toLowerCase() ||
          (player.alias && pLower === player.alias.toLowerCase())
        );
      };

      const isTeamA = match.teamA.some(playerMatchesMatch);
      const isTeamB = match.teamB.some(playerMatchesMatch);

      if (!isTeamA && !isTeamB) return;

      const team = isTeamA ? "Blue Team" : "Red Team";

      let lane = "";
      let hero: string | undefined;
      let playerIdx = -1;
      if (isTeamA) {
        playerIdx = match.teamA.findIndex(playerMatchesMatch);
        const rawLane =
          match.teamALanes?.[playerIdx] || defaultLanes[playerIdx] || "Unknown";
        lane = normalizeLane(rawLane);
        hero = match.teamAHeroes?.[playerIdx];
      } else {
        playerIdx = match.teamB.findIndex(playerMatchesMatch);
        const rawLane =
          match.teamBLanes?.[playerIdx] || defaultLanes[playerIdx] || "Unknown";
        lane = normalizeLane(rawLane);
        hero = match.teamBHeroes?.[playerIdx];
      }

      // Determine feedback
      const playerKeyInMatch = isTeamA
        ? match.teamA[playerIdx]
        : match.teamB[playerIdx];
      const feedback = match.feedback?.[playerKeyInMatch.toLowerCase()] || {
        likes: 0,
        dislikes: 0,
      };
      totalLikes += feedback.likes || 0;
      totalDislikes += feedback.dislikes || 0;

      // Determine outcome
      let outcome: "WIN" | "LOSS" | "PENDING" = "PENDING";
      if (match.winner) {
        if (
          (match.winner === "teamA" && isTeamA) ||
          (match.winner === "teamB" && isTeamB)
        ) {
          outcome = "WIN";
          totalWins++;
          if (laneCounters[lane]) {
            laneCounters[lane].wins++;
            laneCounters[lane].matches++;
          }
        } else {
          outcome = "LOSS";
          totalLosses++;
          if (laneCounters[lane]) {
            laneCounters[lane].losses++;
            laneCounters[lane].matches++;
          }
        }
        totalMatches++;
      } else {
        if (laneCounters[lane]) {
          laneCounters[lane].matches++;
        }
      }

      history.push({
        id: match.id,
        date: match.createdAt,
        seasonId: match.seasonId !== undefined ? Number(match.seasonId) : 1,
        team,
        lane,
        hero,
        outcome,
        feedback,
        isUnderdogMatch: match.isUnderdogMatch,
        underdogMvp: match.underdogMvp,
        underdogTeam: match.underdogTeam,
        rawMatch: match,
      });
    });

    // Compute overall stats for this mode
    const computedOverall = {
      matches: totalMatches,
      wins: totalWins,
      losses: totalLosses,
      winRate:
        totalMatches > 0 ? Math.round((totalWins / totalMatches) * 100) : 0,
      likes: totalLikes,
      dislikes: totalDislikes,
    };

    // Calculate lane win rates for this mode
    const resolvedLaneStats: Record<
      string,
      { matches: number; wins: number; losses: number; winRate: number }
    > = {};
    defaultLanes.forEach((l) => {
      const stats = laneCounters[l];
      resolvedLaneStats[l] = {
        matches: stats.matches,
        wins: stats.wins,
        losses: stats.losses,
        winRate:
          stats.matches > 0
            ? Math.round((stats.wins / stats.matches) * 100)
            : 0,
      };
    });

    return {
      overallStats: computedOverall,
      laneStats: resolvedLaneStats,
      matchHistory: history.sort((a, b) => b.date - a.date),
    };
  }, [allMatches, player, selectedMode]);

  // Compute consecutive losing streak stats for Hall of Shame display
  const losingStreakStats = useMemo(() => {
    if (!player || allMatches.length === 0) {
      return {
        modeMaxStreak: 0,
        modeCurrentStreak: 0,
        allModesMaxStreak: 0,
        allModesCurrentStreak: 0,
        shameRank: null as number | null,
      };
    }

    const squad = allPlayers.length > 0 ? allPlayers : [player];
    const modeStreaks = computeLosingStreaks(allMatches, squad, {
      mode: selectedMode,
      seasonId: "all",
      minStreak: 0,
    });
    const allModeStreaks = computeLosingStreaks(allMatches, squad, {
      mode: "ALL",
      seasonId: "all",
      minStreak: 0,
    });

    const pIdLower = player.id.toLowerCase();
    const myModeRecord = modeStreaks.find(
      (r) => r.player.id.toLowerCase() === pIdLower,
    );
    const myAllRecord = allModeStreaks.find(
      (r) => r.player.id.toLowerCase() === pIdLower,
    );

    const qualifiedAll = allModeStreaks.filter((r) => r.maxStreak >= 2);
    const rankIdx = qualifiedAll.findIndex(
      (r) => r.player.id.toLowerCase() === pIdLower,
    );

    return {
      modeMaxStreak: myModeRecord?.maxStreak || 0,
      modeCurrentStreak: myModeRecord?.currentStreak || 0,
      allModesMaxStreak: myAllRecord?.maxStreak || 0,
      allModesCurrentStreak: myAllRecord?.currentStreak || 0,
      shameRank: rankIdx !== -1 ? rankIdx + 1 : null,
    };
  }, [player, allPlayers, allMatches, selectedMode]);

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

  const wonSeasons = React.useMemo(() => {
    if (!player) return [];
    const pId = player.id.toLowerCase();
    const pName = player.name.toLowerCase();

    return seasons.filter((s) => {
      if (!s.podium || s.podium.length === 0) return false;
      const champ = s.podium[0];
      if (!champ) return false;
      return (
        champ.id.toLowerCase() === pId || champ.name.toLowerCase() === pName
      );
    });
  }, [seasons, player]);

  const isChampion = wonSeasons.length > 0;

  const lastPlaceSeasons = React.useMemo(() => {
    if (!player) return [];
    const pId = player.id.toLowerCase();
    const pName = player.name.toLowerCase();
    const pAlias = (player.alias || "").toLowerCase();

    return seasons.filter((s) => {
      let lastStat = s.lastPlace || null;
      if (!lastStat && s.fighterStats && s.fighterStats.length > 0) {
        const activeFighters = s.fighterStats.filter(
          (st) => (st.total_match_played || 0) > 0,
        );
        const pool =
          activeFighters.length > 0 ? activeFighters : s.fighterStats;
        const sortedAsc = [...pool].sort(
          (a, b) => (a.winrate || 0) - (b.winrate || 0),
        );
        lastStat = sortedAsc[0] || null;
      }
      if (!lastStat) return false;
      return (
        lastStat.id.toLowerCase() === pId ||
        lastStat.name.toLowerCase() === pName ||
        (pAlias && lastStat.alias && lastStat.alias.toLowerCase() === pAlias)
      );
    });
  }, [seasons, player]);

  const isLastPlace = lastPlaceSeasons.length > 0;

  // Determine effective season ID (defaults to activeSeasonId or 1 if selectedSeasonId is null)
  const effectiveSeasonId =
    selectedSeasonId !== null ? selectedSeasonId : activeSeasonId;

  // Derive available season options dynamically from activeSeasonId, seasons archive, and matchHistory
  const seasonOptions = React.useMemo(() => {
    const seasonIdsSet = new Set<number>();
    const activeId = activeSeasonId || 1;
    seasonIdsSet.add(activeId);

    if (seasons && seasons.length > 0) {
      seasons.forEach((s) => seasonIdsSet.add(s.id));
    }

    matchHistory.forEach((m) => {
      seasonIdsSet.add(m.seasonId || 1);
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
  }, [activeSeasonId, seasons, matchHistory]);

  // Filter battle logs of selected season
  const seasonMatchHistory = React.useMemo(() => {
    return matchHistory.filter((m) => m.seasonId === effectiveSeasonId);
  }, [matchHistory, effectiveSeasonId]);

  // Determine effective season ID for LANE SPECIFIC METRICS (defaults to latest activeSeasonId)
  const effectiveLaneSeasonId =
    selectedLaneSeasonId !== null ? selectedLaneSeasonId : activeSeasonId;

  // Compute lane metrics for the selected season in LANE SPECIFIC METRICS
  const seasonLaneStats = React.useMemo(() => {
    if (effectiveLaneSeasonId === "ALL") {
      return laneStats;
    }

    const defaultLanes = ["Exp", "Jungle", "Mid", "Gold", "Roam"];
    const counters: Record<
      string,
      { matches: number; wins: number; losses: number }
    > = {};
    defaultLanes.forEach((l) => {
      counters[l] = { matches: 0, wins: 0, losses: 0 };
    });

    const filtered = matchHistory.filter(
      (m) => m.seasonId === effectiveLaneSeasonId,
    );

    filtered.forEach((m) => {
      if (!counters[m.lane]) return;
      if (m.outcome === "WIN") {
        counters[m.lane].wins++;
        counters[m.lane].matches++;
      } else if (m.outcome === "LOSS") {
        counters[m.lane].losses++;
        counters[m.lane].matches++;
      } else {
        counters[m.lane].matches++;
      }
    });

    const resolved: Record<
      string,
      { matches: number; wins: number; losses: number; winRate: number }
    > = {};
    defaultLanes.forEach((l) => {
      const s = counters[l];
      resolved[l] = {
        matches: s.matches,
        wins: s.wins,
        losses: s.losses,
        winRate: s.matches > 0 ? Math.round((s.wins / s.matches) * 100) : 0,
      };
    });

    return resolved;
  }, [effectiveLaneSeasonId, laneStats, matchHistory]);

  const badgeConfig = useBadgeConfig();

  // Calculate Underdog MVP counts (Season & All-time)
  const underdogMvpSeasonCount = React.useMemo(() => {
    return seasonMatchHistory.filter((m) => {
      const mvp = (m.underdogMvp || "").toLowerCase();
      const pId = (player?.id || playerSlug).toLowerCase();
      const pName = (player?.name || "").toLowerCase();
      const pAlias = (player?.alias || "").toLowerCase();
      return mvp === pId || mvp === pName || mvp === pAlias;
    }).length;
  }, [seasonMatchHistory, player, playerSlug]);

  const underdogMvpAllTimeCount = React.useMemo(() => {
    return matchHistory.filter((m) => {
      const mvp = (m.underdogMvp || "").toLowerCase();
      const pId = (player?.id || playerSlug).toLowerCase();
      const pName = (player?.name || "").toLowerCase();
      const pAlias = (player?.alias || "").toLowerCase();
      return mvp === pId || mvp === pName || mvp === pAlias;
    }).length;
  }, [matchHistory, player, playerSlug]);

  // Calculate Underdog Comeback counts (Season & All-time)
  const underdogComebackSeasonCount = React.useMemo(() => {
    return seasonMatchHistory.filter((m) => {
      const isPlayerTeamA = m.team === "Blue Team";
      const isUnderdog =
        m.isUnderdogMatch &&
        m.underdogTeam &&
        ((isPlayerTeamA && m.underdogTeam === "teamA") ||
          (!isPlayerTeamA && m.underdogTeam === "teamB"));
      return isUnderdog && m.outcome === "WIN";
    }).length;
  }, [seasonMatchHistory]);

  const underdogComebackAllTimeCount = React.useMemo(() => {
    return matchHistory.filter((m) => {
      const isPlayerTeamA = m.team === "Blue Team";
      const isUnderdog =
        m.isUnderdogMatch &&
        m.underdogTeam &&
        ((isPlayerTeamA && m.underdogTeam === "teamA") ||
          (!isPlayerTeamA && m.underdogTeam === "teamB"));
      return isUnderdog && m.outcome === "WIN";
    }).length;
  }, [matchHistory]);

  if (loading) {
    return (
      <CRTOverlay>
        <div className={styles.loadingContainer}>
          <span className={styles.loadingText}>
            ACCESSING FIGHTER RECORDS...
          </span>
        </div>
      </CRTOverlay>
    );
  }

  const defaultLanes = ["Exp", "Jungle", "Mid", "Gold", "Roam"];
  const lanesPlayed = defaultLanes.filter(
    (lane) => (laneStats[lane]?.matches || 0) > 0,
  );

  return (
    <CRTOverlay>
      <div className={styles.container}>
        {/* Editing Modal/Form */}
        {isEditing && player && (
          <EditFighterForm
            key={player.id}
            player={player}
            onSubmit={handleSaveEdit}
            onClose={() => setIsEditing(false)}
          />
        )}

        {/* Header */}
        <header
          className={`${styles.header} ${
            isChampion
              ? "border-b-4 border-amber-500 shadow-[0_4px_25px_rgba(255,210,0,0.35)]"
              : ""
          }`}
        >
          <div
            className={`${styles.headerBorderLine} ${
              isChampion
                ? "bg-gradient-to-r from-amber-500 via-neon-yellow to-amber-500"
                : ""
            }`}
          />
          <div className={styles.headerTitleContainer}>
            <h1
              className={`${styles.headerTitle} ${
                isChampion
                  ? "bg-gradient-to-r from-amber-300 via-neon-yellow to-amber-500"
                  : ""
              }`}
            >
              HEROES OF MADNESS
            </h1>
            <p
              className={`${styles.headerSubtitle} ${
                isChampion
                  ? "text-amber-400 [text-shadow:0_0_8px_rgba(255,210,0,0.8)]"
                  : ""
              }`}
            >
              {isChampion
                ? "👑 HALL OF FAME CHAMPION DOSSIER"
                : "🎮 FIGHTER INFORMATION DOSSIER"}
            </p>
          </div>
        </header>

        <main className={styles.main}>
          {player && (
            <div className={styles.grid}>
              {/* Profile Card */}
              <div
                className={`${styles.profileCard} ${
                  isChampion
                    ? "border-4 border-amber-500/90 shadow-[0_0_30px_rgba(255,210,0,0.3)] bg-gradient-to-b from-[#18150a] via-[#101016] to-[#0a0a0f]"
                    : isLastPlace
                      ? lastPlaceSeasons.length >= 2
                        ? "border-4 border-white/85 shadow-[0_0_28px_rgba(255,255,255,0.35)] bg-gradient-to-b from-[#141416] via-[#0c0c0e] to-[#050506]"
                        : "border-4 border-zinc-400/90 shadow-[0_0_24px_rgba(212,212,216,0.28)] bg-gradient-to-b from-[#141416] via-[#0e0e11] to-[#070709]"
                      : ""
                }`}
              >
                <div className={`${styles.rivet} ${styles.rivetTopLeft}`} />
                <div className={`${styles.rivet} ${styles.rivetTopRight}`} />
                <div className={`${styles.rivet} ${styles.rivetBottomLeft}`} />
                <div className={`${styles.rivet} ${styles.rivetBottomRight}`} />

                {/* Champion Gold Banner */}
                {isChampion && (
                  <div className="mb-2 bg-gradient-to-r from-amber-500/20 via-neon-yellow/30 to-amber-500/20 border-2 border-amber-400 p-3 text-center relative overflow-hidden shadow-[0_0_20px_rgba(255,210,0,0.5)] animate-pulse">
                    <div className="flex items-center justify-center gap-2 text-neon-yellow font-pixel text-xs font-bold tracking-widest uppercase [text-shadow:0_0_12px_rgba(255,210,0,0.9)]">
                      <span>👑</span>
                      <span>
                        {wonSeasons.length > 1
                          ? `${wonSeasons.length}x SEASON CHAMPION`
                          : `SEASON ${wonSeasons[0].id} CHAMPION`}
                      </span>
                      <span>👑</span>
                    </div>
                    <div className="text-[9px] font-mono text-amber-200 mt-1 uppercase tracking-wider">
                      HALL OF FAME INDUCTEE •{" "}
                      {wonSeasons.map((s) => s.name || `S${s.id}`).join(", ")}
                    </div>
                  </div>
                )}

                {/* Monochrome Black & White Last Place Banner (shown as primary banner if not a champion) */}
                {!isChampion && isLastPlace && (
                  <Link
                    href="/hall-of-fame?tab=last"
                    className={`mb-2 block p-3 text-center relative overflow-hidden transition-all hover:brightness-110 ${
                      lastPlaceSeasons.length >= 2
                        ? "bg-gradient-to-r from-black via-zinc-800/85 to-black border-2 border-white shadow-[0_0_20px_rgba(255,255,255,0.45)] animate-pulse"
                        : "bg-gradient-to-r from-black via-zinc-900/90 to-black border-2 border-zinc-400/85 shadow-[0_0_16px_rgba(212,212,216,0.35)]"
                    }`}
                  >
                    <div className="flex items-center justify-center gap-2 text-white font-pixel text-xs font-bold tracking-widest uppercase [text-shadow:0_0_10px_rgba(255,255,255,0.8)]">
                      <span>💩</span>
                      <span>
                        {lastPlaceSeasons.length > 1
                          ? `${lastPlaceSeasons.length}x CURSED LAST PLACE`
                          : `SEASON ${lastPlaceSeasons[0].id} LAST PLACE`}
                      </span>
                      <span>💩</span>
                    </div>
                    <div className="text-[9px] font-mono text-zinc-300 mt-1 uppercase tracking-wider">
                      HALL OF LAST •{" "}
                      {lastPlaceSeasons
                        .map((s) => s.name || `S${s.id}`)
                        .join(", ")}
                    </div>
                  </Link>
                )}

                <div className={styles.profileHeader}>
                  <div
                    className={`${styles.avatarWrapper} ${
                      isChampion
                        ? "border-4 border-amber-400 shadow-[0_0_25px_rgba(255,210,0,0.7)]"
                        : isLastPlace
                          ? lastPlaceSeasons.length >= 2
                            ? "border-4 border-white shadow-[0_0_22px_rgba(255,255,255,0.65)]"
                            : "border-4 border-zinc-400 shadow-[0_0_18px_rgba(212,212,216,0.55)]"
                          : ""
                    }`}
                  >
                    {isChampion ? (
                      <div className="absolute -top-4 -left-3 text-3xl animate-bounce z-20 drop-shadow-[0_4px_10px_rgba(0,0,0,0.9)]">
                        👑
                      </div>
                    ) : isLastPlace ? (
                      <div className="absolute -top-4 -left-3 text-3xl animate-bounce z-20 drop-shadow-[0_4px_10px_rgba(0,0,0,0.9)]">
                        💩
                      </div>
                    ) : null}
                    <img
                      src={
                        player.avatar ||
                        `https://api.dicebear.com/9.x/pixel-art/svg?seed=${player.id}&backgroundColor=1a1a2e`
                      }
                      alt={player.name}
                      className="object-cover w-full h-full"
                    />
                  </div>
                  <div className={styles.profileText}>
                    <h2
                      className={`${styles.playerName} ${
                        /[\u0E00-\u0E7F]/.test(player.name)
                          ? styles.thaiFont
                          : styles.englishFont
                      } ${
                        isChampion
                          ? "text-neon-yellow [text-shadow:0_0_15px_rgba(255,210,0,0.8)]"
                          : ""
                      }`}
                    >
                      {player.name}
                    </h2>
                    <p className={styles.playerAlias}>{player.alias}</p>

                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      {isChampion && isLastPlace && (
                        <Link
                          href="/hall-of-fame?tab=last"
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-gradient-to-r from-black via-zinc-800 to-black text-white font-pixel text-[9px] font-bold uppercase rounded border border-zinc-300 shadow-[0_0_10px_rgba(255,255,255,0.45)] hover:brightness-110 transition-all"
                        >
                          <span>
                            💩 บ๊วย{" "}
                            {lastPlaceSeasons.length > 1
                              ? `${lastPlaceSeasons.length}x`
                              : `S${lastPlaceSeasons[0].id}`}
                          </span>
                        </Link>
                      )}
                      {underdogComebackSeasonCount > 0 && (
                        <div className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-gradient-to-r from-red-600 via-orange-500 to-amber-500 text-white font-pixel text-[9px] font-bold uppercase rounded border border-amber-300 shadow-[0_0_10px_rgba(255,69,0,0.6)]">
                          <span>
                            {badgeConfig.underdogComeback.icon}{" "}
                            {badgeConfig.underdogComeback.name} x
                            {underdogComebackSeasonCount}
                          </span>
                        </div>
                      )}
                      {underdogMvpSeasonCount > 0 && (
                        <div className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-gradient-to-r from-purple-900 via-indigo-800 to-slate-900 text-purple-200 font-pixel text-[9px] font-bold uppercase rounded border border-purple-400 shadow-[0_0_10px_rgba(168,85,247,0.6)]">
                          <span>
                            {badgeConfig.underdogLosingMvp.icon}{" "}
                            {badgeConfig.underdogLosingMvp.name} x
                            {underdogMvpSeasonCount}
                          </span>
                        </div>
                      )}
                      {losingStreakStats.shameRank === 1 && (
                        <Link
                          href="/hall-of-fame?tab=shame"
                          className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-gradient-to-r from-rose-700 via-red-600 to-rose-900 text-white font-sans text-[10px] font-bold rounded border border-rose-400 shadow-[0_0_10px_rgba(239,68,68,0.6)] hover:brightness-110 transition-all"
                        >
                          <span>
                            💀 HALL OF SHAME #1 (แพ้ติด{" "}
                            {losingStreakStats.allModesMaxStreak} ตา)
                          </span>
                        </Link>
                      )}
                    </div>
                    <p
                      className={`${styles.playerRank} ${
                        isChampion
                          ? "text-amber-400 font-pixel font-bold [text-shadow:0_0_8px_rgba(255,210,0,0.6)]"
                          : ""
                      }`}
                    >
                      {player.current_rank.toUpperCase()}
                    </p>

                    {/* Edit Profile Button (Visible only to authenticated users) */}
                    {user && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditing(true);
                        }}
                        className={styles.editProfileBtn}
                        title="Edit Fighter Dossier"
                      >
                        <svg
                          className="w-3.5 h-3.5 fill-current"
                          viewBox="0 0 24 24"
                        >
                          <path d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z" />
                        </svg>
                        <span>EDIT PROFILE</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* คลุกวงใน AI Scout Analysis (below profile picture) */}
                {isRegisteredPlayer && aiConfig.enabled && (
                  <InsiderAnalysis
                    player={player}
                    allPlayers={allPlayers}
                    allMatches={allMatches}
                    seasons={seasons}
                    activeSeasonId={activeSeasonId}
                    isAdmin={isAdmin}
                    user={user}
                    onAnalysisSaved={handleAnalysisSaved}
                  />
                )}
                {isRegisteredPlayer && !aiConfig.enabled && isAdmin && (
                  <div className="border-t border-slate-800/80 pt-3 flex items-center justify-between gap-2 text-xs font-thai text-slate-400">
                    <span>
                      ระบบคลุกวงใน AI ถูกปิดใช้งานอยู่
                      {aiConfig.disabledReason
                        ? ` (${aiConfig.disabledReason})`
                        : ""}
                    </span>
                    <Link
                      href="/settings"
                      className="text-neon-yellow hover:underline shrink-0"
                    >
                      เปิดใน Settings
                    </Link>
                  </div>
                )}

                <div className={styles.feedbackDossier}>
                  <span className={styles.sectionLabel}>
                    COMMUNITY EVALUATION
                  </span>
                  <div className={styles.feedbackGrid}>
                    <div className={styles.feedbackBoxLikes}>
                      <span className={styles.feedbackEmoji} aria-hidden="true">
                        👍
                      </span>
                      <div>
                        <span className={styles.feedbackValue}>
                          {overallStats.likes}
                        </span>
                        <span className={styles.feedbackLabel}>
                          LIKES RECEIVED
                        </span>
                      </div>
                    </div>
                    <div className={styles.feedbackBoxDislikes}>
                      <span className={styles.feedbackEmoji} aria-hidden="true">
                        👎
                      </span>
                      <div>
                        <span className={styles.feedbackValue}>
                          {overallStats.dislikes}
                        </span>
                        <span className={styles.feedbackLabel}>
                          DISLIKES RECEIVED
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Overall Statistics */}
              <div className={styles.statsCard}>
                <div className={`${styles.rivet} ${styles.rivetTopLeft}`} />
                <div className={`${styles.rivet} ${styles.rivetTopRight}`} />
                <div className={`${styles.rivet} ${styles.rivetBottomLeft}`} />
                <div className={`${styles.rivet} ${styles.rivetBottomRight}`} />

                <h3 className={styles.cardTitle}>OVERALL COMBAT DATA</h3>

                <div className={styles.statsGrid}>
                  <div className={styles.statBox}>
                    <span className={styles.statLabel}>MATCHES</span>
                    <span className={styles.statValue}>
                      {overallStats.matches}
                    </span>
                  </div>
                  <div className={styles.statBox}>
                    <span className={styles.statLabel}>VICTORIES</span>
                    <span className={styles.statValueBlue}>
                      {overallStats.wins}
                    </span>
                  </div>
                  <div className={styles.statBox}>
                    <span className={styles.statLabel}>DEFEATS</span>
                    <span className={styles.statValueRed}>
                      {overallStats.losses}
                    </span>
                  </div>
                  <div className={styles.statBox}>
                    <span className={styles.statLabel}>WIN RATE</span>
                    <span className={styles.statValueYellow}>
                      {overallStats.winRate}%
                    </span>
                  </div>
                </div>

                {/* Unified Flat Achievement & Streak Ledger (no nested gradient boxes) */}
                <div className={styles.ledgerList}>
                  {/* Underdog Comeback Bonus (สู้ยิบตา) */}
                  <div className={styles.ledgerRow}>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-lg shrink-0" aria-hidden="true">
                        {badgeConfig.underdogComeback.icon}
                      </span>
                      <div className="min-w-0">
                        <span className="font-thai text-xs font-bold text-orange-300 block truncate">
                          {badgeConfig.underdogComeback.name} · Underdog
                          Comeback
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                          {underdogComebackSeasonCount} ครั้งในซีซันนี้ (
                          {underdogComebackAllTimeCount} ครั้งทั้งหมด)
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-action text-base sm:text-lg font-black text-neon-yellow tabular-nums">
                        +{(underdogComebackSeasonCount * 0.2).toFixed(2)} WIN
                      </span>
                      <span className="text-[9px] text-slate-500 block font-mono">
                        Comeback bonus
                      </span>
                    </div>
                  </div>

                  {/* Underdog Losing MVP Bonus (ฝันร้ายราชา) */}
                  <div className={styles.ledgerRow}>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-lg shrink-0" aria-hidden="true">
                        {badgeConfig.underdogLosingMvp.icon}
                      </span>
                      <div className="min-w-0">
                        <span className="font-thai text-xs font-bold text-purple-300 block truncate">
                          {badgeConfig.underdogLosingMvp.name} · Losing MVP
                        </span>
                        <span className="text-[11px] text-slate-400 font-mono tabular-nums">
                          {underdogMvpSeasonCount} ครั้งในซีซันนี้ (
                          {underdogMvpAllTimeCount} ครั้งทั้งหมด)
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="font-action text-base sm:text-lg font-black text-purple-200 tabular-nums">
                        +{(underdogMvpSeasonCount * 0.35).toFixed(2)} WIN
                      </span>
                      <span className="text-[9px] text-slate-500 block font-mono">
                        Effective MVP
                      </span>
                    </div>
                  </div>

                  {/* Hall of Shame Consecutive Losing Streak */}
                  <div className={styles.ledgerRow}>
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="text-lg shrink-0" aria-hidden="true">
                        💀
                      </span>
                      <div className="min-w-0">
                        <span className="font-thai text-xs font-bold text-rose-400 block">
                          สถิติแพ้ต่อเนื่อง (Losing Streak)
                        </span>
                        <span className="text-[11px] font-thai text-slate-400 block">
                          {losingStreakStats.modeCurrentStreak >= 2
                            ? `กำลังแพ้ติด ${losingStreakStats.modeCurrentStreak} ตา`
                            : losingStreakStats.modeCurrentStreak === 1
                              ? "ล่าสุดเพิ่งแพ้ 1 ตา"
                              : losingStreakStats.modeMaxStreak >= 2
                                ? "ปลดล็อกคำสาปแล้ว (ไม่มีแพ้ต่อเนื่อง)"
                                : "ยังไม่เคยแพ้ติดกัน 2 ตาขึ้นไป"}
                          {losingStreakStats.allModesMaxStreak > 0 &&
                            losingStreakStats.allModesMaxStreak !==
                              losingStreakStats.modeMaxStreak &&
                            ` · รวมทุกโหมดสูงสุด ${losingStreakStats.allModesMaxStreak} ตา`}
                          {losingStreakStats.shameRank !== null &&
                            ` · อันดับ #${losingStreakStats.shameRank} Hall of Shame`}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0 ml-2">
                      <span className="font-thai text-sm sm:text-base font-bold text-rose-400 tabular-nums">
                        {losingStreakStats.modeMaxStreak} ตา
                      </span>
                      <Link
                        href="/hall-of-fame?tab=shame"
                        className="text-[10px] font-thai font-medium text-slate-400 hover:text-white block transition-colors"
                      >
                        ดู Hall of Shame ›
                      </Link>
                    </div>
                  </div>
                </div>

                <div className={styles.winRateProgressContainer}>
                  <div className={styles.progressLabelRow}>
                    <span>WIN RATE RATIO</span>
                    <span>{overallStats.winRate}%</span>
                  </div>
                  <div className={styles.progressBarOuter}>
                    <div
                      className={styles.progressBarInner}
                      style={{ width: `${overallStats.winRate}%` }}
                    />
                  </div>
                </div>

                <div className={styles.laneHistorySection}>
                  <span className={styles.sectionLabel}>
                    LANE DEPLOYMENT LOG
                  </span>
                  <div className={styles.laneBadges}>
                    {lanesPlayed.length === 0 ? (
                      <span className={styles.noLanesText}>
                        NO DEPLOYMENT DATA
                      </span>
                    ) : (
                      lanesPlayed.map((lane) => (
                        <span key={lane} className={styles.laneBadge}>
                          {lane.toUpperCase()}
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Win Rate Visualizations: Overall & Seasonal Breakdown */}
              <div className="lg:col-span-12">
                <UserProfileWinRateChart
                  player={player}
                  allMatches={allMatches}
                  seasons={seasons}
                  activeSeasonId={activeSeasonId}
                  currentMode={selectedMode}
                />
              </div>

              {/* Lane Statistics */}
              <div className={styles.laneStatsCard}>
                <div className={`${styles.rivet} ${styles.rivetTopLeft}`} />
                <div className={`${styles.rivet} ${styles.rivetTopRight}`} />
                <div className={`${styles.rivet} ${styles.rivetBottomLeft}`} />
                <div className={`${styles.rivet} ${styles.rivetBottomRight}`} />

                <div className={styles.historyHeader}>
                  <h3 className={styles.historyTitle}>LANE SPECIFIC METRICS</h3>
                  <div className={styles.seasonFilterControls}>
                    <span className={styles.seasonFilterLabel}>
                      FILTER SEASON:
                    </span>
                    <select
                      value={effectiveLaneSeasonId}
                      onChange={(e) => {
                        const val = e.target.value;
                        setSelectedLaneSeasonId(
                          val === "ALL" ? "ALL" : Number(val),
                        );
                      }}
                      className={styles.seasonSelectBox}
                    >
                      {seasonOptions.map((opt) => (
                        <option key={opt.id} value={opt.id}>
                          {opt.label}
                        </option>
                      ))}
                      <option value="ALL">ALL SEASONS (OVERALL)</option>
                    </select>
                  </div>
                </div>

                <div className={styles.laneStatsGrid}>
                  {defaultLanes.map((lane) => {
                    const stats = seasonLaneStats[lane] || {
                      matches: 0,
                      wins: 0,
                      losses: 0,
                      winRate: 0,
                    };
                    return (
                      <div key={lane} className={styles.laneStatBox}>
                        <div className={styles.laneStatHeader}>
                          <span className={styles.laneStatName}>
                            {lane.toUpperCase()}
                          </span>
                          <span className={styles.laneStatMatches}>
                            {stats.matches} PLAYED
                          </span>
                        </div>
                        <div className={styles.laneStatData}>
                          <div className={styles.laneStatRow}>
                            <span>RECORD (W-L)</span>
                            <span className={styles.laneRecord}>
                              <span className={styles.winsText}>
                                {stats.wins}W
                              </span>
                              <span className={styles.slash}>/</span>
                              <span className={styles.lossesText}>
                                {stats.losses}L
                              </span>
                            </span>
                          </div>
                          <div className={styles.laneStatRow}>
                            <span>WIN RATE</span>
                            <span className={styles.laneWinRate}>
                              {stats.winRate}%
                            </span>
                          </div>
                        </div>
                        {stats.matches > 0 && (
                          <div className={styles.laneProgressBarOuter}>
                            <div
                              className={styles.laneProgressBarInner}
                              style={{ width: `${stats.winRate}%` }}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Complete Match History */}
              <div className={styles.historyCard}>
                <div className={`${styles.rivet} ${styles.rivetTopLeft}`} />
                <div className={`${styles.rivet} ${styles.rivetTopRight}`} />
                <div className={`${styles.rivet} ${styles.rivetBottomLeft}`} />
                <div className={`${styles.rivet} ${styles.rivetBottomRight}`} />

                <div className={styles.historyHeader}>
                  <h3 className={styles.historyTitle}>
                    HISTORICAL BATTLE LOGS
                  </h3>
                  <span className={styles.recordsCount}>
                    LOGS: {seasonMatchHistory.length}
                  </span>
                </div>

                {/* Season & Mode dropdowns / filters */}
                <div className={styles.seasonFilterCard}>
                  <div className={styles.seasonFilterControls}>
                    <span className={styles.seasonFilterLabel}>
                      FILTER SEASON:
                    </span>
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
                        setSelectedMode(e.target.value as MatchMode);
                      }}
                      className={styles.seasonSelectBox}
                    >
                      <option value="TEAM_LANE">⚔️ RANDOM TEAM</option>
                      <option value="HERO_ROV">🔥 RANDOM HERO – ROV</option>
                      <option value="HERO_MLBB">⚡ RANDOM HERO – MLBB</option>
                    </select>
                  </div>
                  <span className={styles.seasonMatchCountText}>
                    SHOWING {seasonMatchHistory.length} BATTLE
                    {seasonMatchHistory.length === 1 ? "" : "S"}
                  </span>
                </div>

                {seasonMatchHistory.length === 0 ? (
                  <div className={styles.emptyHistory}>
                    NO COMBAT RECORDS FOUND FOR SEASON {effectiveSeasonId}
                  </div>
                ) : (
                  <div className={styles.tableContainer}>
                    <table className={styles.table}>
                      <thead>
                        <tr className={styles.tableHeaderRow}>
                          <th className={styles.tableHeaderCell}>DATE</th>
                          <th className={styles.tableHeaderCell}>TEAM</th>
                          <th className={styles.tableHeaderCell}>LANE</th>
                          <th className={styles.tableHeaderCell}>FEEDBACK</th>
                          <th className={styles.tableHeaderCell}>OUTCOME</th>
                        </tr>
                      </thead>
                      <tbody>
                        {seasonMatchHistory.map((m, idx) => {
                          const rowKey = m.id || String(idx);
                          const isExpanded = Boolean(expandedMatchIds[rowKey]);

                          const renderTeamRoster = (
                            teamPlayerKeys: string[],
                            teamLanes?: string[],
                            teamHeroes?: string[],
                            side?: "teamA" | "teamB",
                          ) => {
                            const isBlueSide = side === "teamA";
                            const isWinningSide = m.rawMatch.winner === side;
                            const isPlayerOnThisSide =
                              (isBlueSide && m.team === "Blue Team") ||
                              (!isBlueSide && m.team === "Red Team");

                            return (
                              <div
                                className={`${styles.rosterTeamBox} ${
                                  isBlueSide
                                    ? styles.rosterTeamBoxBlue
                                    : styles.rosterTeamBoxRed
                                }`}
                              >
                                <div className={styles.rosterTeamHeader}>
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span
                                      className={
                                        isBlueSide
                                          ? styles.teamBlue
                                          : styles.teamRed
                                      }
                                    >
                                      {isBlueSide
                                        ? "🔵 BLUE TEAM"
                                        : "🔴 RED TEAM"}
                                    </span>
                                    <span
                                      className={
                                        isPlayerOnThisSide
                                          ? styles.allyTag
                                          : styles.opponentTag
                                      }
                                    >
                                      {isPlayerOnThisSide
                                        ? "ALLY TEAM"
                                        : "OPPONENTS"}
                                    </span>
                                  </div>
                                  {isWinningSide && (
                                    <span className={styles.winnerMiniTag}>
                                      🏆 WINNER
                                    </span>
                                  )}
                                </div>

                                <div className={styles.rosterPlayersList}>
                                  {teamPlayerKeys.map((pKey, pIdx) => {
                                    const dbP = findDbPlayer(pKey);
                                    const displayName = dbP ? dbP.name : pKey;
                                    const pLane = normalizeLane(
                                      teamLanes?.[pIdx] ||
                                        defaultLanes[pIdx] ||
                                        "Unknown",
                                    );
                                    const pHero = teamHeroes?.[pIdx];
                                    const pFb = m.rawMatch.feedback?.[
                                      pKey.toLowerCase()
                                    ] || {
                                      likes: 0,
                                      dislikes: 0,
                                    };
                                    const isCurrentProfilePlayer =
                                      player &&
                                      (pKey.toLowerCase().trim() ===
                                        player.id.toLowerCase() ||
                                        pKey.toLowerCase().trim() ===
                                          player.name.toLowerCase() ||
                                        (player.alias &&
                                          pKey.toLowerCase().trim() ===
                                            player.alias.toLowerCase()));

                                    return (
                                      <div
                                        key={`${pKey}-${pIdx}`}
                                        className={`${styles.rosterPlayerItem} ${
                                          isCurrentProfilePlayer
                                            ? styles.rosterPlayerCurrent
                                            : ""
                                        }`}
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          <img
                                            src={
                                              dbP?.avatar ||
                                              `https://api.dicebear.com/9.x/pixel-art/svg?seed=${pKey}&backgroundColor=1a1a2e`
                                            }
                                            alt={displayName}
                                            className="w-6 h-6 border border-slate-700 object-cover shrink-0 bg-slate-900"
                                          />
                                          <div className="flex flex-col min-w-0">
                                            <div className="flex items-center gap-1.5">
                                              <Link
                                                href={`/players/${getPlayerReadableSlug(dbP, pKey)}`}
                                                className="text-xs font-bold text-white hover:text-neon-yellow truncate transition-colors"
                                              >
                                                {displayName}
                                              </Link>
                                              {isCurrentProfilePlayer && (
                                                <span className={styles.youTag}>
                                                  YOU
                                                </span>
                                              )}
                                            </div>
                                            <div className="flex items-center gap-1 text-[9px] font-pixel text-slate-400">
                                              <span className="text-sky-400">
                                                {pLane.toUpperCase()}
                                              </span>
                                              {pHero && (
                                                <span className="text-emerald-400 font-sans font-bold">
                                                  • {pHero}
                                                </span>
                                              )}
                                            </div>
                                          </div>
                                        </div>

                                        <div className="flex items-center gap-1.5 text-[10px] font-mono shrink-0">
                                          <span className="text-emerald-400">
                                            👍 {pFb.likes || 0}
                                          </span>
                                          <span className="text-slate-700">
                                            |
                                          </span>
                                          <span className="text-rose-500">
                                            👎 {pFb.dislikes || 0}
                                          </span>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          };

                          return (
                            <React.Fragment key={rowKey}>
                              <tr className={styles.tableBodyRow}>
                                <td className={styles.dateCell}>
                                  {formatDate(m.date)}
                                </td>
                                <td className={styles.teamCell}>
                                  <span
                                    className={
                                      m.team === "Blue Team"
                                        ? styles.teamBlue
                                        : styles.teamRed
                                    }
                                  >
                                    {m.team.toUpperCase()}
                                  </span>
                                </td>
                                <td className={styles.laneCell}>
                                  {m.lane.toUpperCase()}
                                  {m.hero && (
                                    <span className="ml-1.5 text-emerald-400 font-bold">
                                      • {m.hero}
                                    </span>
                                  )}
                                </td>
                                <td className={styles.feedbackCell}>
                                  <span className={styles.likeText}>
                                    👍 {m.feedback.likes}
                                  </span>
                                  <span className={styles.feedbackSpacer}>
                                    |
                                  </span>
                                  <span className={styles.dislikeText}>
                                    👎 {m.feedback.dislikes}
                                  </span>
                                </td>
                                <td className={styles.outcomeCell}>
                                  <div className="flex items-center justify-between gap-2 flex-wrap">
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span
                                        className={
                                          m.outcome === "WIN"
                                            ? styles.outcomeWin
                                            : m.outcome === "LOSS"
                                              ? styles.outcomeLoss
                                              : styles.outcomePending
                                        }
                                      >
                                        {m.outcome}
                                      </span>
                                      {(() => {
                                        const isPlayerTeamA =
                                          m.team === "Blue Team";
                                        const isWinningUnderdog =
                                          m.isUnderdogMatch &&
                                          m.underdogTeam &&
                                          m.outcome === "WIN" &&
                                          ((isPlayerTeamA &&
                                            m.underdogTeam === "teamA") ||
                                            (!isPlayerTeamA &&
                                              m.underdogTeam === "teamB"));

                                        const mvpLower = (
                                          m.underdogMvp || ""
                                        ).toLowerCase();
                                        const isLosingMvp =
                                          mvpLower &&
                                          (mvpLower ===
                                            (player?.id || "").toLowerCase() ||
                                            mvpLower ===
                                              (
                                                player?.name || ""
                                              ).toLowerCase() ||
                                            mvpLower ===
                                              (
                                                player?.alias || ""
                                              ).toLowerCase());

                                        if (isWinningUnderdog) {
                                          return (
                                            <span className="px-1.5 py-0.5 bg-gradient-to-r from-red-600 to-orange-500 text-white font-pixel text-[6px] font-bold rounded uppercase border border-amber-300/60 shadow-sm">
                                              {
                                                badgeConfig.underdogComeback
                                                  .icon
                                              }{" "}
                                              {
                                                badgeConfig.underdogComeback
                                                  .name
                                              }
                                            </span>
                                          );
                                        }

                                        if (isLosingMvp) {
                                          return (
                                            <span className="px-1.5 py-0.5 bg-gradient-to-r from-purple-900 to-indigo-900 text-purple-200 font-pixel text-[6px] font-bold rounded uppercase border border-purple-400/60 shadow-sm">
                                              {
                                                badgeConfig.underdogLosingMvp
                                                  .icon
                                              }{" "}
                                              {
                                                badgeConfig.underdogLosingMvp
                                                  .name
                                              }
                                            </span>
                                          );
                                        }

                                        if (m.isUnderdogMatch) {
                                          return (
                                            <span className="px-1 py-0.5 bg-slate-900 text-orange-400 font-pixel text-[6px] font-bold rounded border border-orange-500/40">
                                              {badgeConfig.underdogMatch.icon}{" "}
                                              {badgeConfig.underdogMatch.name}
                                            </span>
                                          );
                                        }

                                        return null;
                                      })()}
                                    </div>

                                    <button
                                      type="button"
                                      onClick={() => toggleExpandMatch(rowKey)}
                                      className={`${styles.rosterToggleBtn} ${
                                        isExpanded
                                          ? styles.rosterToggleBtnActive
                                          : ""
                                      }`}
                                      title="ดูรายชื่อผู้เล่นและรูปผลการแข่งขันในแมตช์นี้"
                                    >
                                      <span>
                                        {isExpanded
                                          ? `👥 HIDE${m.rawMatch.resultImageUrl ? " 📸" : ""} ▲`
                                          : `👥 PLAYERS${m.rawMatch.resultImageUrl ? " 📸" : ""} ▼`}
                                      </span>
                                    </button>
                                  </div>
                                </td>
                              </tr>

                              {isExpanded && (
                                <tr className={styles.expandedMatchRow}>
                                  <td colSpan={5} className="p-0">
                                    <div
                                      className={styles.expandedRosterContainer}
                                    >
                                      {renderTeamRoster(
                                        m.rawMatch.teamA,
                                        m.rawMatch.teamALanes,
                                        m.rawMatch.teamAHeroes,
                                        "teamA",
                                      )}
                                      {renderTeamRoster(
                                        m.rawMatch.teamB,
                                        m.rawMatch.teamBLanes,
                                        m.rawMatch.teamBHeroes,
                                        "teamB",
                                      )}
                                    </div>

                                    {m.rawMatch.resultImageUrl && (
                                      <div
                                        className={
                                          styles.expandedResultImageSection
                                        }
                                      >
                                        <div
                                          className={
                                            styles.expandedResultImageHeader
                                          }
                                        >
                                          <span
                                            className={
                                              styles.expandedResultImageTitle
                                            }
                                          >
                                            📸 MATCH RESULT SCREENSHOT
                                          </span>
                                          <span
                                            className={
                                              styles.expandedResultImageHint
                                            }
                                          >
                                            🔍 คลิกที่รูปเพื่อขยายขนาดเต็ม
                                          </span>
                                        </div>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setPreviewResultImage({
                                              url:
                                                m.rawMatch.resultImageUrl || "",
                                              date: m.date,
                                            })
                                          }
                                          className={
                                            styles.expandedResultImageBtn
                                          }
                                          title="คลิกเพื่อดูรูปผลการแข่งขันขนาดเต็ม"
                                        >
                                          <img
                                            src={m.rawMatch.resultImageUrl}
                                            alt={`Match Result ${formatDate(m.date)}`}
                                            className={
                                              styles.expandedResultImage
                                            }
                                          />
                                        </button>
                                      </div>
                                    )}
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </main>

        {/* Fullscreen Lightbox Modal for Match Result Screenshot (Portal to document.body to stay centered in current viewport) */}
        {previewResultImage &&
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
              onClick={() => setPreviewResultImage(null)}
            >
              <div
                className="bg-slate-950 border-2 border-neon-yellow/80 max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden shadow-[0_0_40px_rgba(255,210,0,0.25)]"
                style={{ maxHeight: "90vh", overflow: "hidden" }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 bg-black/80 shrink-0">
                  <span className="font-pixel text-[8.5px] sm:text-[10px] text-neon-yellow uppercase tracking-wider truncate">
                    📸 MATCH RESULT SCREENSHOT •{" "}
                    {formatDate(previewResultImage.date)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPreviewResultImage(null)}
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
                    src={previewResultImage.url}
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

        <footer className={styles.footer}>
          <span>
            HEROES OF MADNESS PRO v{pkg.version} © Geminus-Dev 2026 by nutty
            dev`~`
          </span>
        </footer>

        <DebugBar />
      </div>
    </CRTOverlay>
  );
}
