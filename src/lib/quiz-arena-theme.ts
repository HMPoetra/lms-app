export interface QuizOptionCardPalette {
  name: string;
  idleCard: string;
  selectedCard: string;
  idleBadge: string;
  selectedBadge: string;
  checkBadge: string;
  accentDot: string;
}

export const QUIZ_OPTION_PALETTES: readonly QuizOptionCardPalette[] = [
  {
    name: "cobalt",
    idleCard:
      "bg-white border-slate-200 hover:border-blue-400 hover:bg-blue-50/40 text-slate-800 shadow-sm",
    selectedCard:
      "bg-blue-600 border-blue-700 text-white shadow-sm ring-2 ring-blue-500/25",
    idleBadge: "bg-blue-600 text-white",
    selectedBadge: "bg-white text-blue-700",
    checkBadge: "bg-white/20 text-white border border-white/40",
    accentDot: "bg-blue-600",
  },
  {
    name: "emerald",
    idleCard:
      "bg-white border-slate-200 hover:border-emerald-400 hover:bg-emerald-50/40 text-slate-800 shadow-sm",
    selectedCard:
      "bg-emerald-600 border-emerald-700 text-white shadow-sm ring-2 ring-emerald-500/25",
    idleBadge: "bg-emerald-600 text-white",
    selectedBadge: "bg-white text-emerald-700",
    checkBadge: "bg-white/20 text-white border border-white/40",
    accentDot: "bg-emerald-600",
  },
  {
    name: "amber",
    idleCard:
      "bg-white border-slate-200 hover:border-amber-400 hover:bg-amber-50/40 text-slate-800 shadow-sm",
    selectedCard:
      "bg-amber-600 border-amber-700 text-white shadow-sm ring-2 ring-amber-500/25",
    idleBadge: "bg-amber-600 text-white",
    selectedBadge: "bg-white text-amber-800",
    checkBadge: "bg-white/20 text-white border border-white/40",
    accentDot: "bg-amber-600",
  },
  {
    name: "slate",
    idleCard:
      "bg-white border-slate-200 hover:border-slate-400 hover:bg-slate-50 text-slate-800 shadow-sm",
    selectedCard:
      "bg-slate-900 border-slate-900 text-white shadow-sm ring-2 ring-slate-900/20",
    idleBadge: "bg-slate-800 text-white",
    selectedBadge: "bg-white text-slate-900",
    checkBadge: "bg-white/20 text-white border border-white/40",
    accentDot: "bg-slate-700",
  },
];

export function getQuizOptionPalette(optionIndex: number): QuizOptionCardPalette {
  const safeIdx = Math.max(0, Math.floor(optionIndex));
  return QUIZ_OPTION_PALETTES[safeIdx % QUIZ_OPTION_PALETTES.length];
}
