import { DbPlayer, Match, MatchMode } from "@/utils/firebase";

export interface PlayerOverallStats {
  winRate: number;
  matches: number;
  wins: number;
  laneName: string;
  isFallback: boolean;

  // Backward compatibility fields
  laneWinRate: number;
  laneMatches: number;
  laneWins: number;
}

export interface PlayerLaneStats {
  laneWinRate: number;
  laneMatches: number;
  laneWins: number;
  laneName: string;
  isFallback: boolean;
}

export interface TeamWinRateSummary {
  teamAWinRate: number;
  teamBWinRate: number;
  teamALaneStats: PlayerOverallStats[];
  teamBLaneStats: PlayerOverallStats[];
  favoredTeam: "teamA" | "teamB" | "tie";
}

const DEFAULT_LANES = ["Exp", "Jungle", "Mid", "Gold", "Roam"];
const ROLE_NAMES = ["Exp", "Jungle", "Mid", "Gold", "Roam"];

/**
 * Normalizes lane names across different conventions (e.g. "Exp" / "Top" / "Fighter", "Gold" / "ADC" / "Marksman", "Roam" / "Support" / "Tank / Support")
 */
export function normalizeLaneName(lane: string): string {
  if (!lane) return "";
  const l = lane.trim().toLowerCase();
  if (l === "exp" || l === "top" || l === "top lane" || l === "fighter")
    return "Exp";
  if (l === "jungle" || l === "jug" || l === "jungler" || l === "assassin")
    return "Jungle";
  if (l === "mid" || l === "mid lane" || l === "mage") return "Mid";
  if (l === "gold" || l === "adc" || l === "gold lane" || l === "marksman")
    return "Gold";
  if (
    l === "roam" ||
    l === "support" ||
    l === "roaming" ||
    l === "sup" ||
    l === "tank / support" ||
    l === "tank/support" ||
    l === "tank" ||
    l === "sp"
  )
    return "Roam";
  return lane.charAt(0).toUpperCase() + lane.slice(1).toLowerCase();
}

/**
 * Checks if a player identifier from a match matches the target player ID, Name, or Alias.
 */
export function matchesPlayer(
  matchPlayerStr: string,
  targetIdOrName: string,
  squad: DbPlayer[],
): boolean {
  if (!matchPlayerStr || !targetIdOrName) return false;
  const p1 = matchPlayerStr.trim().toLowerCase();
  const p2 = targetIdOrName.trim().toLowerCase();
  if (p1 === p2) return true;

  // Search squad for deeper ID/Name/Alias matching
  const targetPlayer = squad.find(
    (p) =>
      (p.alias && p.alias.toLowerCase() === p2) ||
      p.id.toLowerCase() === p2 ||
      p.id === targetIdOrName.trim() ||
      p.name.toLowerCase() === p2,
  );
  if (targetPlayer) {
    if (
      (targetPlayer.alias && p1 === targetPlayer.alias.toLowerCase()) ||
      p1 === targetPlayer.id.toLowerCase() ||
      p1 === targetPlayer.name.toLowerCase()
    ) {
      return true;
    }
  }

  const matchPlayer = squad.find(
    (p) =>
      (p.alias && p.alias.toLowerCase() === p1) ||
      p.id.toLowerCase() === p1 ||
      p.id === matchPlayerStr.trim() ||
      p.name.toLowerCase() === p1,
  );
  if (matchPlayer) {
    if (
      (matchPlayer.alias && p2 === matchPlayer.alias.toLowerCase()) ||
      p2 === matchPlayer.id.toLowerCase() ||
      p2 === matchPlayer.name.toLowerCase()
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Calculates a player's win rate in the specific lane assigned to them (laneIndex 0..4).
 */
export function getPlayerLaneWinRate(
  playerIdOrName: string,
  laneIndex: number,
  matches: Match[],
  squad: DbPlayer[],
  mode?: MatchMode,
): PlayerLaneStats {
  const targetMatches = mode
    ? matches.filter((m) => (m.mode || "TEAM_LANE") === mode)
    : matches;
  const laneName = ROLE_NAMES[laneIndex] || DEFAULT_LANES[laneIndex] || "LANE";
  const targetNormalizedLane = normalizeLaneName(laneName);

  let laneMatches = 0;
  let laneWins = 0;

  if (targetMatches && targetMatches.length > 0) {
    targetMatches.forEach((m) => {
      // Only count finished matches
      if (!m.winner || (m.winner !== "teamA" && m.winner !== "teamB")) return;

      // Check Team A
      if (m.teamA && m.teamA.length > 0) {
        const pIdx = m.teamA.findIndex((p) =>
          matchesPlayer(p, playerIdOrName, squad),
        );
        if (pIdx !== -1) {
          const rawMatchLane =
            m.teamALanes?.[pIdx] || DEFAULT_LANES[pIdx] || ROLE_NAMES[pIdx];
          const matchLaneNorm = normalizeLaneName(rawMatchLane);

          if (pIdx === laneIndex || matchLaneNorm === targetNormalizedLane) {
            laneMatches++;
            if (m.winner === "teamA") {
              laneWins++;
            }
          }
        }
      }

      // Check Team B
      if (m.teamB && m.teamB.length > 0) {
        const pIdx = m.teamB.findIndex((p) =>
          matchesPlayer(p, playerIdOrName, squad),
        );
        if (pIdx !== -1) {
          const rawMatchLane =
            m.teamBLanes?.[pIdx] || DEFAULT_LANES[pIdx] || ROLE_NAMES[pIdx];
          const matchLaneNorm = normalizeLaneName(rawMatchLane);

          if (pIdx === laneIndex || matchLaneNorm === targetNormalizedLane) {
            laneMatches++;
            if (m.winner === "teamB") {
              laneWins++;
            }
          }
        }
      }
    });
  }

  if (laneMatches > 0) {
    const wr = Math.round((laneWins / laneMatches) * 100);
    return {
      laneWinRate: wr,
      laneMatches,
      laneWins,
      laneName,
      isFallback: false,
    };
  }

  // Fallback: If 0 matches played in assigned lane, use neutral 50% for mode-isolated stats or player's overall win rate if no mode
  let fallbackWr = 50; // Neutral default for mode isolation or new player
  if (!mode) {
    const foundPlayer = squad.find(
      (p) =>
        (p.alias && p.alias.toLowerCase() === playerIdOrName.toLowerCase()) ||
        p.id.toLowerCase() === playerIdOrName.toLowerCase() ||
        p.name.toLowerCase() === playerIdOrName.toLowerCase(),
    );
    if (foundPlayer) {
      if (
        foundPlayer.winrate !== undefined &&
        foundPlayer.winrate !== null &&
        foundPlayer.total_match_played > 0
      ) {
        fallbackWr = Math.round(foundPlayer.winrate);
      }
    }
  }

  return {
    laneWinRate: fallbackWr,
    laneMatches: 0,
    laneWins: 0,
    laneName,
    isFallback: true,
  };
}

/**
 * Calculates a player's overall win rate based on all matches.
 */
export function getPlayerOverallWinRate(
  playerIdOrName: string,
  matches: Match[],
  squad: DbPlayer[],
  laneIndex: number,
  mode?: MatchMode,
): PlayerOverallStats {
  const targetMatches = mode
    ? matches.filter((m) => (m.mode || "TEAM_LANE") === mode)
    : matches;
  const laneName = ROLE_NAMES[laneIndex] || DEFAULT_LANES[laneIndex] || "LANE";
  const laneStats = getPlayerLaneWinRate(
    playerIdOrName,
    laneIndex,
    targetMatches,
    squad,
    mode,
  );

  let totalMatches = 0;
  let totalWins = 0;

  if (targetMatches && targetMatches.length > 0) {
    targetMatches.forEach((m) => {
      // Only count finished matches
      if (!m.winner || (m.winner !== "teamA" && m.winner !== "teamB")) return;

      // Check Team A
      if (m.teamA && m.teamA.length > 0) {
        const pIdx = m.teamA.findIndex((p) =>
          matchesPlayer(p, playerIdOrName, squad),
        );
        if (pIdx !== -1) {
          totalMatches++;
          if (m.winner === "teamA") {
            totalWins++;
          }
        }
      }

      // Check Team B
      if (m.teamB && m.teamB.length > 0) {
        const pIdx = m.teamB.findIndex((p) =>
          matchesPlayer(p, playerIdOrName, squad),
        );
        if (pIdx !== -1) {
          totalMatches++;
          if (m.winner === "teamB") {
            totalWins++;
          }
        }
      }
    });
  }

  if (totalMatches > 0) {
    const wr = Math.round((totalWins / totalMatches) * 100);
    return {
      winRate: wr,
      matches: totalMatches,
      wins: totalWins,
      laneName,
      isFallback: false,
      laneWinRate: laneStats.laneWinRate,
      laneMatches: laneStats.laneMatches,
      laneWins: laneStats.laneWins,
    };
  }

  // Fallback: If 0 matches played in this mode, use neutral 50% for mode isolation
  let fallbackWr = 50;
  if (!mode) {
    const foundPlayer = squad.find(
      (p) =>
        (p.alias && p.alias.toLowerCase() === playerIdOrName.toLowerCase()) ||
        p.id.toLowerCase() === playerIdOrName.toLowerCase() ||
        p.name.toLowerCase() === playerIdOrName.toLowerCase(),
    );
    if (foundPlayer) {
      if (
        foundPlayer.winrate !== undefined &&
        foundPlayer.winrate !== null &&
        foundPlayer.total_match_played > 0
      ) {
        fallbackWr = Math.round(foundPlayer.winrate);
      }
    }
  }

  return {
    winRate: fallbackWr,
    matches: 0,
    wins: 0,
    laneName,
    isFallback: true,
    laneWinRate: laneStats.laneWinRate,
    laneMatches: laneStats.laneMatches,
    laneWins: laneStats.laneWins,
  };
}

/**
 * Calculates win rates for Team A and Team B based on each player's overall win rate.
 */
export function calculateTeamWinRates(
  teamA: string[],
  teamB: string[],
  matches: Match[],
  squad: DbPlayer[],
  mode?: MatchMode,
): TeamWinRateSummary {
  const targetMatches = mode
    ? matches.filter((m) => (m.mode || "TEAM_LANE") === mode)
    : matches;
  const teamALaneStats: PlayerOverallStats[] = [];
  const teamBLaneStats: PlayerOverallStats[] = [];

  // Team A
  for (let i = 0; i < 5; i++) {
    const player = teamA[i] || "";
    teamALaneStats.push(
      getPlayerOverallWinRate(player, targetMatches, squad, i, mode),
    );
  }

  // Team B
  for (let i = 0; i < 5; i++) {
    const player = teamB[i] || "";
    teamBLaneStats.push(
      getPlayerOverallWinRate(player, targetMatches, squad, i, mode),
    );
  }

  // Calculate average overall win rates for Team A and Team B
  const teamAAvgOverall =
    teamALaneStats.reduce((sum, s) => sum + s.winRate, 0) / 5;
  const teamBAvgOverall =
    teamBLaneStats.reduce((sum, s) => sum + s.winRate, 0) / 5;

  let teamAWinRate = 50;
  let teamBWinRate = 50;

  if (teamAAvgOverall + teamBAvgOverall > 0) {
    teamAWinRate = Math.round(
      (teamAAvgOverall / (teamAAvgOverall + teamBAvgOverall)) * 100,
    );
    teamBWinRate = 100 - teamAWinRate;
  }

  let favoredTeam: "teamA" | "teamB" | "tie" = "tie";
  if (teamAWinRate > teamBWinRate) {
    favoredTeam = "teamA";
  } else if (teamBWinRate > teamAWinRate) {
    favoredTeam = "teamB";
  }

  return {
    teamAWinRate,
    teamBWinRate,
    teamALaneStats,
    teamBLaneStats,
    favoredTeam,
  };
}

/**
 * Underdog Mode (สู้ยิบตา) Configuration
 * - Trigger: Predicted team win rate difference >= 7%
 * - Reward (Losing MVP): Losing Team Underdog MVP gains 0.35 effective wins (🗡️ ฝันร้ายราชา)
 * - Reward (Comeback Win): Winning Underdog Team members gain 0.20 effective wins each (🔥 สู้ยิบตา)
 */
export const UNDERDOG_WINRATE_DIFF_THRESHOLD = 7;
export const UNDERDOG_MVP_WEIGHT = 0.35;
export const UNDERDOG_COMEBACK_WIN_WEIGHT = 0.2;

/**
 * Checks if a matchup qualifies for Underdog Mode (สู้ยิบตา)
 */
export function isUnderdogMatch(
  teamAWinRate: number,
  teamBWinRate: number,
  threshold: number = UNDERDOG_WINRATE_DIFF_THRESHOLD,
): boolean {
  return Math.abs(teamAWinRate - teamBWinRate) >= threshold;
}

/**
 * Returns which team is the underdog ('teamA' | 'teamB' | null)
 */
export function getUnderdogTeam(
  teamAWinRate: number,
  teamBWinRate: number,
  threshold: number = UNDERDOG_WINRATE_DIFF_THRESHOLD,
): "teamA" | "teamB" | null {
  if (!isUnderdogMatch(teamAWinRate, teamBWinRate, threshold)) return null;
  if (teamAWinRate < teamBWinRate) return "teamA";
  if (teamBWinRate < teamAWinRate) return "teamB";
  return null;
}

/**
 * Checks if an underdog match resulted in a comeback victory for the underdog team
 */
export function isUnderdogComeback(match: {
  isUnderdogMatch?: boolean;
  underdogTeam?: "teamA" | "teamB";
  winner?: "teamA" | "teamB" | null;
}): boolean {
  return Boolean(
    match.isUnderdogMatch &&
    match.underdogTeam &&
    match.winner &&
    match.winner === match.underdogTeam,
  );
}

/**
 * Record representing a player's losing streak metrics in Hall of Shame
 */
export interface LosingStreakRecord {
  player: DbPlayer;
  maxStreak: number;
  currentStreak: number;
  totalMatches: number;
  totalLosses: number;
  winrate: number;
  maxStreakStart?: number;
  maxStreakEnd?: number;
  lastPlayedAt?: number;
  isCurrentlyLosing: boolean;
}

export interface ComputeLosingStreaksOptions {
  mode?: MatchMode | "ALL";
  seasonId?: number | "all";
  sortBy?: "longest" | "current";
  minStreak?: number;
}

/**
 * Computes consecutive losing streaks for all players from match history for Hall of Shame.
 * Sorts descending so players with the worst/highest streaks are at the top.
 */
export function computeLosingStreaks(
  matches: Match[],
  players: DbPlayer[],
  options?: ComputeLosingStreaksOptions,
): LosingStreakRecord[] {
  const mode = options?.mode || "ALL";
  const seasonId = options?.seasonId || "all";
  const sortBy = options?.sortBy || "longest";
  const minStreak = options?.minStreak ?? 2;

  // Filter valid completed matches with winner
  const validMatches = matches.filter((m) => {
    if (!m.winner || (m.winner !== "teamA" && m.winner !== "teamB")) {
      return false;
    }
    if (mode !== "ALL" && (m.mode || "TEAM_LANE") !== mode) {
      return false;
    }
    if (seasonId !== "all" && Number(m.seasonId) !== Number(seasonId)) {
      return false;
    }
    return true;
  });

  const records: LosingStreakRecord[] = [];

  for (const player of players) {
    // Find all matches for this player
    const playerParticipations: { createdAt: number; won: boolean }[] = [];

    for (const m of validMatches) {
      const inTeamA = (m.teamA || []).some((idOrName) =>
        matchesPlayer(idOrName, player.id, players),
      );
      const inTeamB = (m.teamB || []).some((idOrName) =>
        matchesPlayer(idOrName, player.id, players),
      );

      if (inTeamA) {
        playerParticipations.push({
          createdAt: m.createdAt || 0,
          won: m.winner === "teamA",
        });
      } else if (inTeamB) {
        playerParticipations.push({
          createdAt: m.createdAt || 0,
          won: m.winner === "teamB",
        });
      }
    }

    if (playerParticipations.length === 0) continue;

    // Sort chronologically (oldest to newest)
    playerParticipations.sort((a, b) => a.createdAt - b.createdAt);

    let currentStreak = 0;
    let maxStreak = 0;
    let maxStreakStart: number | undefined;
    let maxStreakEnd: number | undefined;
    let tempStreakStart: number | undefined;

    for (const match of playerParticipations) {
      if (!match.won) {
        currentStreak++;
        if (currentStreak === 1) {
          tempStreakStart = match.createdAt;
        }
        if (currentStreak > maxStreak) {
          maxStreak = currentStreak;
          maxStreakStart = tempStreakStart;
          maxStreakEnd = match.createdAt;
        }
      } else {
        currentStreak = 0;
        tempStreakStart = undefined;
      }
    }

    const totalMatches = playerParticipations.length;
    const totalLosses = playerParticipations.filter((p) => !p.won).length;
    const winrate =
      totalMatches > 0
        ? Math.round(((totalMatches - totalLosses) / totalMatches) * 100)
        : 0;
    const lastPlayedAt =
      playerParticipations[playerParticipations.length - 1]?.createdAt;

    records.push({
      player,
      maxStreak,
      currentStreak,
      totalMatches,
      totalLosses,
      winrate,
      maxStreakStart,
      maxStreakEnd,
      lastPlayedAt,
      isCurrentlyLosing: currentStreak > 0,
    });
  }

  // Filter players by minStreak (default >= 2)
  // If no players reach minStreak, fallback to >= 1 so we still show data if matches exist
  let filtered = records.filter((r) =>
    sortBy === "current"
      ? r.currentStreak >= minStreak
      : r.maxStreak >= minStreak,
  );

  if (filtered.length === 0 && minStreak > 1) {
    filtered = records.filter((r) =>
      sortBy === "current" ? r.currentStreak >= 1 : r.maxStreak >= 1,
    );
  }

  // Sort descending: "คนที่แพ้เยอะสุดอยู่บน"
  filtered.sort((a, b) => {
    if (sortBy === "current") {
      if (b.currentStreak !== a.currentStreak) {
        return b.currentStreak - a.currentStreak;
      }
      if (b.maxStreak !== a.maxStreak) {
        return b.maxStreak - a.maxStreak;
      }
    } else {
      if (b.maxStreak !== a.maxStreak) {
        return b.maxStreak - a.maxStreak;
      }
      if (b.currentStreak !== a.currentStreak) {
        return b.currentStreak - a.currentStreak;
      }
    }
    // Secondary tiebreaker: total losses desc, winrate asc
    if (b.totalLosses !== a.totalLosses) {
      return b.totalLosses - a.totalLosses;
    }
    return a.winrate - b.winrate;
  });

  return filtered;
}

/**
 * Record representing a player's winning streak metrics in Hall of Win Streak
 */
export interface WinningStreakRecord {
  player: DbPlayer;
  maxStreak: number;
  currentStreak: number;
  totalMatches: number;
  totalWins: number;
  winrate: number;
  maxStreakStart?: number;
  maxStreakEnd?: number;
  lastPlayedAt?: number;
  isCurrentlyWinning: boolean;
}

/**
 * Computes consecutive winning streaks for all players from match history.
 * Sorts descending so players with the highest win streaks are at the top.
 */
export function computeWinningStreaks(
  matches: Match[],
  players: DbPlayer[],
  options?: ComputeLosingStreaksOptions,
): WinningStreakRecord[] {
  const mode = options?.mode || "ALL";
  const seasonId = options?.seasonId || "all";
  const sortBy = options?.sortBy || "longest";
  const minStreak = options?.minStreak ?? 2;

  const validMatches = matches.filter((m) => {
    if (!m.winner || (m.winner !== "teamA" && m.winner !== "teamB")) {
      return false;
    }
    if (mode !== "ALL" && (m.mode || "TEAM_LANE") !== mode) {
      return false;
    }
    if (seasonId !== "all" && Number(m.seasonId) !== Number(seasonId)) {
      return false;
    }
    return true;
  });

  const records: WinningStreakRecord[] = [];

  for (const player of players) {
    const playerParticipations: { createdAt: number; won: boolean }[] = [];

    for (const m of validMatches) {
      const inTeamA = (m.teamA || []).some((idOrName) =>
        matchesPlayer(idOrName, player.id, players),
      );
      const inTeamB = (m.teamB || []).some((idOrName) =>
        matchesPlayer(idOrName, player.id, players),
      );

      if (inTeamA) {
        playerParticipations.push({
          createdAt: m.createdAt || 0,
          won: m.winner === "teamA",
        });
      } else if (inTeamB) {
        playerParticipations.push({
          createdAt: m.createdAt || 0,
          won: m.winner === "teamB",
        });
      }
    }

    if (playerParticipations.length === 0) continue;

    // Sort chronologically (oldest to newest)
    playerParticipations.sort((a, b) => a.createdAt - b.createdAt);

    let currentStreak = 0;
    let maxStreak = 0;
    let maxStreakStart: number | undefined;
    let maxStreakEnd: number | undefined;
    let tempStreakStart: number | undefined;

    for (const match of playerParticipations) {
      if (match.won) {
        currentStreak++;
        if (currentStreak === 1) {
          tempStreakStart = match.createdAt;
        }
        if (currentStreak > maxStreak) {
          maxStreak = currentStreak;
          maxStreakStart = tempStreakStart;
          maxStreakEnd = match.createdAt;
        }
      } else {
        currentStreak = 0;
        tempStreakStart = undefined;
      }
    }

    const totalMatches = playerParticipations.length;
    const totalWins = playerParticipations.filter((p) => p.won).length;
    const winrate =
      totalMatches > 0 ? Math.round((totalWins / totalMatches) * 100) : 0;
    const lastPlayedAt =
      playerParticipations[playerParticipations.length - 1]?.createdAt;

    records.push({
      player,
      maxStreak,
      currentStreak,
      totalMatches,
      totalWins,
      winrate,
      maxStreakStart,
      maxStreakEnd,
      lastPlayedAt,
      isCurrentlyWinning: currentStreak > 0,
    });
  }

  let filtered = records.filter((r) =>
    sortBy === "current"
      ? r.currentStreak >= minStreak
      : r.maxStreak >= minStreak,
  );

  if (filtered.length === 0 && minStreak > 1) {
    filtered = records.filter((r) =>
      sortBy === "current" ? r.currentStreak >= 1 : r.maxStreak >= 1,
    );
  }

  filtered.sort((a, b) => {
    if (sortBy === "current") {
      if (b.currentStreak !== a.currentStreak) {
        return b.currentStreak - a.currentStreak;
      }
      if (b.maxStreak !== a.maxStreak) {
        return b.maxStreak - a.maxStreak;
      }
    } else {
      if (b.maxStreak !== a.maxStreak) {
        return b.maxStreak - a.maxStreak;
      }
      if (b.currentStreak !== a.currentStreak) {
        return b.currentStreak - a.currentStreak;
      }
    }
    if (b.totalWins !== a.totalWins) {
      return b.totalWins - a.totalWins;
    }
    return b.winrate - a.winrate;
  });

  return filtered;
}
