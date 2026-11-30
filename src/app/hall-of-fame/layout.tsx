import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "👑💀 Fame or Shame",
  description:
    "Sanctuary of Champions & Misfortunes in Heroes of Madness MLBB Arena. View past season winners (Hall of Fame) and record consecutive losing streaks (Hall of Shame).",
  openGraph: {
    title: "👑💀 Fame or Shame - Heroes of Madness",
    description:
      "Sanctuary of Champions & Misfortunes in Heroes of Madness MLBB Arena.",
  },
};

export default function HallOfFameLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <>{children}</>;
}
