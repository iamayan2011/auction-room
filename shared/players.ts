import type { PlayerInfo, Role, BowlType } from "./rules";

// v0.1 starter catalog. Ratings are hand-estimated T20 ratings (0-100), approximate,
// and will be replaced by the Cricsheet-based valuation pipeline (Spike 6/7).
// Base prices are in lakhs. No photos or team marks are used anywhere.

type Row = [name: string, country: string, role: Role, bowl: BowlType, base: number, rating: number];

const ROWS: Row[] = [
  // India — batters
  ["Virat Kohli", "IND", "BAT", "none", 200, 91],
  ["Rohit Sharma", "IND", "BAT", "none", 200, 85],
  ["Shubman Gill", "IND", "BAT", "none", 200, 87],
  ["Yashasvi Jaiswal", "IND", "BAT", "none", 200, 87],
  ["Suryakumar Yadav", "IND", "BAT", "none", 200, 88],
  ["Abhishek Sharma", "IND", "BAT", "spin", 200, 87],
  ["Shreyas Iyer", "IND", "BAT", "none", 200, 84],
  ["Ruturaj Gaikwad", "IND", "BAT", "none", 150, 81],
  ["Tilak Varma", "IND", "BAT", "spin", 150, 82],
  ["Rinku Singh", "IND", "BAT", "none", 100, 79],
  ["Vaibhav Suryavanshi", "IND", "BAT", "none", 30, 74],
  ["Priyansh Arya", "IND", "BAT", "none", 30, 72],
  // India — keepers
  ["Rishabh Pant", "IND", "WK", "none", 200, 86],
  ["KL Rahul", "IND", "WK", "none", 200, 85],
  ["Sanju Samson", "IND", "WK", "none", 200, 84],
  ["Ishan Kishan", "IND", "WK", "none", 150, 80],
  ["Dhruv Jurel", "IND", "WK", "none", 75, 73],
  ["Jitesh Sharma", "IND", "WK", "none", 75, 72],
  // India — all-rounders
  ["Hardik Pandya", "IND", "AR", "pace", 200, 89],
  ["Axar Patel", "IND", "AR", "spin", 200, 86],
  ["Ravindra Jadeja", "IND", "AR", "spin", 200, 84],
  ["Washington Sundar", "IND", "AR", "spin", 100, 78],
  ["Shivam Dube", "IND", "AR", "pace", 100, 79],
  ["Nitish Kumar Reddy", "IND", "AR", "pace", 75, 76],
  // India — bowlers
  ["Jasprit Bumrah", "IND", "BOWL", "pace", 200, 97],
  ["Arshdeep Singh", "IND", "BOWL", "pace", 200, 87],
  ["Mohammed Siraj", "IND", "BOWL", "pace", 200, 82],
  ["Mohammed Shami", "IND", "BOWL", "pace", 200, 80],
  ["Bhuvneshwar Kumar", "IND", "BOWL", "pace", 150, 78],
  ["Harshit Rana", "IND", "BOWL", "pace", 75, 74],
  ["Kuldeep Yadav", "IND", "BOWL", "spin", 200, 86],
  ["Varun Chakaravarthy", "IND", "BOWL", "spin", 200, 87],
  ["Yuzvendra Chahal", "IND", "BOWL", "spin", 200, 82],
  ["Ravi Bishnoi", "IND", "BOWL", "spin", 100, 77],
  // Overseas — batters
  ["Travis Head", "AUS", "BAT", "spin", 200, 89],
  ["Harry Brook", "ENG", "BAT", "none", 200, 83],
  ["Tim David", "AUS", "BAT", "none", 150, 80],
  ["David Miller", "SA", "BAT", "none", 150, 78],
  ["Aiden Markram", "SA", "BAT", "spin", 150, 79],
  ["Jake Fraser-McGurk", "AUS", "BAT", "none", 100, 74],
  // Overseas — keepers
  ["Heinrich Klaasen", "SA", "WK", "none", 200, 89],
  ["Jos Buttler", "ENG", "WK", "none", 200, 88],
  ["Nicholas Pooran", "WI", "WK", "none", 200, 87],
  ["Phil Salt", "ENG", "WK", "none", 200, 86],
  ["Quinton de Kock", "SA", "WK", "none", 150, 79],
  // Overseas — all-rounders
  ["Sunil Narine", "WI", "AR", "spin", 200, 85],
  ["Andre Russell", "WI", "AR", "pace", 200, 80],
  ["Mitchell Marsh", "AUS", "AR", "pace", 200, 80],
  ["Marcus Stoinis", "AUS", "AR", "pace", 200, 78],
  ["Glenn Maxwell", "AUS", "AR", "spin", 200, 77],
  ["Sam Curran", "ENG", "AR", "pace", 200, 78],
  ["Liam Livingstone", "ENG", "AR", "spin", 150, 77],
  ["Rachin Ravindra", "NZ", "AR", "spin", 150, 79],
  ["Marco Jansen", "SA", "AR", "pace", 150, 80],
  ["Mitchell Santner", "NZ", "AR", "spin", 150, 78],
  // Overseas — bowlers
  ["Rashid Khan", "AFG", "BOWL", "spin", 200, 92],
  ["Pat Cummins", "AUS", "BOWL", "pace", 200, 86],
  ["Mitchell Starc", "AUS", "BOWL", "pace", 200, 85],
  ["Josh Hazlewood", "AUS", "BOWL", "pace", 200, 85],
  ["Kagiso Rabada", "SA", "BOWL", "pace", 200, 85],
  ["Trent Boult", "NZ", "BOWL", "pace", 200, 84],
  ["Noor Ahmad", "AFG", "BOWL", "spin", 150, 82],
  ["Wanindu Hasaranga", "SL", "BOWL", "spin", 200, 81],
  ["Matheesha Pathirana", "SL", "BOWL", "pace", 150, 80],
  ["Lockie Ferguson", "NZ", "BOWL", "pace", 150, 79],
  ["Adam Zampa", "AUS", "BOWL", "spin", 150, 78],
];

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

export const CATALOG: PlayerInfo[] = ROWS.map(([name, country, role, bowl, base, rating]) => ({
  key: slug(name),
  name,
  country,
  role,
  bowl,
  overseas: country !== "IND",
  base,
  rating,
}));

export type Pool = "Marquee" | "Batters" | "Wicketkeepers" | "All-rounders" | "Fast bowlers" | "Spinners";
export const POOL_ORDER: Pool[] = ["Marquee", "Batters", "Wicketkeepers", "All-rounders", "Fast bowlers", "Spinners"];

export function poolOf(p: PlayerInfo): Pool {
  if (p.rating >= 88) return "Marquee";
  if (p.role === "BAT") return "Batters";
  if (p.role === "WK") return "Wicketkeepers";
  if (p.role === "AR") return "All-rounders";
  return p.bowl === "spin" ? "Spinners" : "Fast bowlers";
}
