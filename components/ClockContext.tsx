"use client";

import { createContext, useContext } from "react";
import { createClock, type Clock } from "../lib/time-format";

// 현재 계정이 고른 시각 표시 방식. 워크스페이스 레이아웃이 계정마다 새로 제공한다.
export const ClockContext = createContext<Clock>(createClock("12h"));

export function useClock(): Clock {
  return useContext(ClockContext);
}
