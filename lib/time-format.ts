import type { TimeFormat } from "./workspace-data";

// 화면의 모든 시각은 이 함수로 만든다. 같은 일정·메시지가 화면마다 다른 글자로 보이지 않게 한다.
const formatters: Record<TimeFormat, Intl.DateTimeFormat> = {
  "12h": new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "numeric", minute: "2-digit", hour12: true }),
  "24h": new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }),
};

export const TIME_FORMAT_LABELS: Record<TimeFormat, { name: string; example: string }> = {
  "12h": { name: "오전/오후", example: "오후 3:00" },
  "24h": { name: "24시간", example: "15:00" },
};

export interface Clock {
  format: TimeFormat;
  /** 서울 시각 한 점. 예: ‘오후 3:05’ 또는 ‘15:05’ */
  time(value: Date | string): string;
  /** 같은 날의 시작–끝. 오전/오후가 같으면 한 번만 쓴다: ‘오전 9:30 – 10:00’ */
  range(start: Date | string, end: Date | string): string;
}

export function createClock(format: TimeFormat): Clock {
  const formatter = formatters[format] ?? formatters["12h"];
  const time = (value: Date | string) => formatter.format(typeof value === "string" ? new Date(value) : value);
  return {
    format,
    time,
    range(start, end) {
      const from = time(start), to = time(end);
      if (format === "12h") {
        const [fromHalf, fromClock] = from.split(" ");
        const [toHalf, toClock] = to.split(" ");
        if (fromHalf === toHalf && fromClock && toClock) return `${fromHalf} ${fromClock} – ${toClock}`;
      }
      return `${from} – ${to}`;
    },
  };
}
