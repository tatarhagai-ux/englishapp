"use client";

import { budgetState, monthKey, type BudgetState } from "@/lib/cost/budget";
import { learner } from "./learner";

/** The monthly cap (MONTHLY_BUDGET_USD), which the page carries on <html>. */
export function budgetCap(): number | null {
  if (typeof document === "undefined") return null;
  const cap = Number(document.documentElement.dataset.budget);
  return cap > 0 ? cap : null;
}

export function budgetNow(): BudgetState {
  const cap = budgetCap();
  return cap === null ? "ok" : budgetState(learner.get().spend[monthKey()] ?? 0, cap);
}
