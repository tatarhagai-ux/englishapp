"use client";

import { useEffect, useState } from "react";
import { budgetCap } from "@/lib/client/budget";
import { useLearner } from "@/lib/client/learner";
import { budgetState, monthKey } from "@/lib/cost/budget";

/** Shown from 80% of the monthly cap, and what changes once it's reached. */
export function BudgetNote() {
  const state = useLearner();
  const [cap, setCap] = useState<number | null>(null);
  useEffect(() => setCap(budgetCap()), []);
  if (cap === null) return null;
  const spent = state.spend[monthKey()] ?? 0;
  const status = budgetState(spent, cap);
  if (status === "ok") return null;
  return (
    <p role="status" className="tile border-warn/50 p-4 text-sm">
      <span className="font-extrabold text-warn">
        ${spent.toFixed(2)} of ${cap} used this month.
      </span>{" "}
      {status === "blocked"
        ? "New conversations are paused until next month. Practice goes on with your phone's own voice and recognition."
        : "At the cap, new conversations pause until next month."}
    </p>
  );
}
