"use client";

import { useEffect } from "react";
import { startPrefsSync } from "@/lib/client/prefs-sync";
import { startAutoSync } from "@/lib/client/sync";

/** Starts cross-device sync once per visit. Does nothing until Supabase is set up. */
export function SyncBoot() {
  useEffect(() => {
    const stopPrefs = startPrefsSync();
    const stopSync = startAutoSync();
    return () => {
      stopPrefs();
      stopSync();
    };
  }, []);
  return null;
}
