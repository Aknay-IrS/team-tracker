/** Planning poker deck (client-safe). */
export const POKER_DECK = ["0", "1", "2", "3", "5", "8", "13", "20", "40", "100", "?", "coffee"] as const;

export type PokerVote = { userId: string; name: string; value: string | null };
export type PokerSummary = { count: number; min: number | null; max: number | null; average: number | null; suggested: number | null; agreed: boolean };
export type PokerState = {
  open: boolean;
  round: number;
  revealed: boolean;
  votes: PokerVote[];
  myVote: string | null;
  summary: PokerSummary | null;
};

const NUMERIC = POKER_DECK.filter((v) => /^\d+$/.test(v)).map(Number);

/** Average of the number cards, and the deck card closest to it (ties go up). */
export function pokerSummary(values: string[]): PokerSummary {
  const nums = values.filter((v) => /^\d+$/.test(v)).map(Number);
  if (!nums.length) return { count: values.length, min: null, max: null, average: null, suggested: null, agreed: false };
  const avg = nums.reduce((s, n) => s + n, 0) / nums.length;
  let suggested = NUMERIC[0];
  for (const n of NUMERIC) if (Math.abs(n - avg) <= Math.abs(suggested - avg)) suggested = n;
  return {
    count: values.length,
    min: Math.min(...nums),
    max: Math.max(...nums),
    average: Math.round(avg * 10) / 10,
    suggested,
    agreed: nums.every((n) => n === nums[0]) && nums.length === values.length,
  };
}
