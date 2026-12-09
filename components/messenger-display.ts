import type { VisibleMessage } from "../lib/activity";
import type { CatalogEntry, Employee } from "../lib/workspace";

/** 대화에서 이름 옆에 덧붙일 정보. 직원마다 이 브라우저에 따로 기억한다. */
export interface NameDetail {
  rank: boolean;
  department: boolean;
}

const nameKey = (employeeId: string) => "work-os.messenger-names." + employeeId;

export function readNameDetail(employeeId: string | undefined): NameDetail {
  try {
    const saved = employeeId ? JSON.parse(window.localStorage.getItem(nameKey(employeeId)) ?? "null") : null;
    return { rank: saved?.rank === true, department: saved?.department === true };
  } catch { return { rank: false, department: false }; }
}

export function saveNameDetail(employeeId: string, value: NameDetail) {
  try { window.localStorage.setItem(nameKey(employeeId), JSON.stringify(value)); } catch { /* 저장하지 못해도 이번 화면에서는 적용한다. */ }
}

/** ‘대리 · 영업팀’처럼 고른 항목만 잇는다. 소속이 없는 직원은 부서를 생략한다. */
export function authorDetail(person: Employee | undefined, departments: CatalogEntry[], option: NameDetail): string {
  if (!person) return "";
  const department = departments.find(item => item.id === person.departmentId)?.name;
  return [option.rank ? person.rank : "", option.department ? department ?? "" : ""].filter(Boolean).join(" · ");
}

/** 초대·입장·나가기 안내 문구. 대화 본문과 목록 미리보기에서 같이 쓴다. */
export function systemText(message: VisibleMessage, employees: Employee[]): string {
  const name = (id: string) => (employees.find(person => person.id === id)?.name ?? "직원") + "님";
  const actor = name(message.authorId);
  if (message.system?.kind === "invite") {
    return message.system.targetIds.length
      ? actor + "이 " + message.system.targetIds.map(name).join(", ") + "을 초대했습니다."
      : actor + "이 대화방을 만들었습니다.";
  }
  return message.system?.kind === "join" ? actor + "이 들어왔습니다." : actor + "이 나갔습니다.";
}
