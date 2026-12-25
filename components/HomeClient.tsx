"use client";

import { useEffect, useState } from "react";

function partOfDay(hour: number) {
  if (hour < 5) return "Up late";
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export function Greeting() {
  // Rendered after mount so the server's timezone never decides the greeting.
  const [text, setText] = useState("Hi");
  useEffect(() => setText(partOfDay(new Date().getHours())), []);
  return <h1 className="text-xl font-black tracking-tight">{text}, Hagai</h1>;
}
