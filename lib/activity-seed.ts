import type { ActivityData, TaskPriority, TaskStatus } from "./activity";
import type { AttachmentMeta } from "./messenger-types";
import { checklistProgress, type WorkLog } from "./task-types";
import { canReadConversation, type PolicyActor } from "./permissions";

// 이전 단계에 이미 있던 데모 항목만 대상으로 삼는다. 사용자가 만든 대화에 과거 알림을 생성하지 않는다.
const seedMessageRecipients = [
  ["msg-dm-spec-reply", "emp-sales"], ["msg-group-demo", "emp-sales"], ["msg-tech-audio", "emp-tech"],
  ["msg-sales-price", "emp-sales-member-1"], ["msg-management-stock", "emp-admin"],
  ["msg-rental-spare", "emp-rental-member"], ["msg-install-plan", "emp-install-member"],
] as const;
const seedTaskRecipients = [
  ["task-sales-quote", "emp-sales"], ["task-tech-check", "emp-tech"], ["task-management-docs", "emp-admin"],
  ["task-rental-kit", "emp-rental-member"], ["task-install-route", "emp-install-member"],
] as const;

export function addSeedNotifications(data: ActivityData, staff: readonly PolicyActor[]) {
  const messages = data.messageNotifications ??= [];
  const tasks = data.taskNotifications ??= [];
  for (const [messageId, recipientId] of seedMessageRecipients) {
    if (messages.some(item => item.messageId === messageId && item.recipientId === recipientId)) continue;
    const recipient = staff.find(person => person.id === recipientId);
    const message = data.messages.find(item => item.id === messageId);
    const conversation = message && data.conversations.find(item => item.id === message.conversationId);
    if (!recipient || !conversation || !message || message.deletedAt || message.authorId === recipient.id ||
      !canReadConversation(recipient, conversation)) continue;
    messages.push({ id: `seed-n-${recipientId}-${messageId}`, recipientId, messageId,
      conversationId: message.conversationId, createdAt: message.createdAt, checkedAt: null });
  }
  for (const [taskId, recipientId] of seedTaskRecipients) {
    if (tasks.some(item => item.taskId === taskId && item.recipientId === recipientId)) continue;
    const task = data.tasks.find(item => item.id === taskId);
    if (!task || task.assigneeId !== recipientId || task.requesterId === recipientId ||
      !staff.some(person => person.id === recipientId && person.active)) continue;
    tasks.push({ id: `seed-n-${recipientId}-${taskId}`, recipientId, taskId,
      createdAt: task.createdAt, checkedAt: null });
  }
}

export function monthlySeedEvents(seoulDay: string): ActivityData["events"] {
  const [year, month, date] = seoulDay.split("-").map(Number);
  const day = (monthOffset: number, number: number) => new Date(Date.UTC(year, month - 1 + monthOffset, number)).toISOString().slice(0, 10);
  const at = (ymd: string, time: string) => new Date(`${ymd}T${time}:00+09:00`).toISOString();
  const last = day(1, 0) === seoulDay ? 2 : 1;
  const lastDay = day(last, 0), firstDay = day(last, 1), previous = day(-1, 15);
  const events: ActivityData["events"] = [
    { id: "event-month-end-inspection", title: "월말 송출 장비 점검", description: "입출력과 예비 회선을 차례로 확인합니다.",
      location: "송출실", scope: "company", startAt: at(lastDay, "20:00"), endAt: at(firstDay, "02:00") },
    { id: "event-previous-training", title: "현장 장비 인수인계 교육", description: "반출표 작성과 구성품 확인 순서를 익힙니다.",
      location: "교육실", scope: "company", startAt: at(previous, "10:00"), endAt: at(previous, "11:00") },
  ];
  const departmentEvents = [
    [6, "sales", "납품 사양 비교", "영업 미팅룸"],
    [14, "rental", "무선 장비 출고 실사", "렌탈 출고장"],
    [22, "installation", "랙 설치 도면 대조", "송출실 현장"],
  ] as const;
  for (const [number, departmentId, title, location] of departmentEvents) {
    const scheduled = day(0, date === number ? number + 1 : number);
    events.push({ id: "event-monthly-" + departmentId, scope: "department", departmentId, title, location,
      description: "담당자와 현장 준비 상태를 확인합니다.", startAt: at(scheduled, "14:00"), endAt: at(scheduled, "15:00") });
  }
  return events;
}

export function seedWorkLogs(seoulDay: string): WorkLog[] {
  const midnight = Date.parse(`${seoulDay}T00:00:00Z`);
  function log(id: string, authorId: string, daysAgo: number, todayWork: string, issues: string, nextPlan: string): WorkLog {
    const workDate = new Date(midnight - daysAgo * 86_400_000).toISOString().slice(0, 10);
    const written = new Date(`${workDate}T17:00:00+09:00`).toISOString();
    return { id, authorId, workDate, todayWork, issues, nextPlan, createdAt: written, updatedAt: written };
  }
  return [
    log("log-sales-yesterday", "emp-sales", 1, "스튜디오 B 견적의 콘솔과 모니터 스피커 구성을 정리했습니다.", "스피커 스탠드는 선택 사양으로 요청받았습니다.", "운반·설치비를 분리한 견적을 전달합니다."),
    log("log-sales-previous", "emp-sales", 3, "강연장 무선 마이크 여섯 채널의 납품 조건을 확인했습니다.", "", "예비 송신기의 발송 가능일을 확인합니다."),
    log("log-tech-signal", "emp-tech", 1, "조정실 신호 분배 도면을 검토하고 콘솔의 보조 출력을 시험했습니다.", "현장 측 입력 단자 사진을 기다리는 중입니다.", "단자 규격이 오면 케이블 수량을 확정합니다."),
    log("log-rental-return", "emp-rental-member", 2, "반납된 수신기의 안테나와 충전 어댑터를 대조했습니다.", "교체한 케이블에 번호표를 부착했습니다.", "출고용 랙 번호와 목록을 재확인합니다."),
    log("log-rental-lead", "emp-rental-lead", 1, "행사장 반입 세트의 전원과 무선 채널을 점검했습니다.", "", "시연 장비를 쇼룸으로 옮깁니다."),
    log("log-install-drawing", "emp-install-lead", 2, "송출 랙 배치 도면에 실측한 통로 폭을 반영했습니다.", "", "포설 경로를 현장에서 다시 봅니다."),
    log("log-install-site", "emp-install-member", 1, "케이블 트레이 길이를 재고 구간마다 라벨을 붙였습니다.", "랙 뒤 여유 길이를 추가 확보했습니다.", "연결 전 절연 상태를 살핍니다."),
    log("log-admin-inbound", "emp-admin", 1, "입고 예정 앰프의 품목명과 명세서 수량을 대조했습니다.", "", "운송비 항목과 인수 시간을 확인합니다."),
    log("log-support-lead", "emp-management-lead", 1, "입항 안내와 인수 서류를 담당자에게 전달했습니다.", "", "쇼룸 반출 장비의 인계 시간을 확인합니다."),
    log("log-support-slip", "emp-management-member", 2, "운송비 전표를 납품 건별로 분류했습니다.", "", "수량이 다른 한 건을 다시 확인합니다."),
    log("log-sales-lead", "emp-sales-lead", 1, "기술영업팀과 납품 견적의 기본 사양을 맞췄습니다.", "", "선택 장비를 별도 표로 검토합니다."),
    log("log-sales-stand", "emp-sales-member-1", 1, "이동형 스탠드의 허용 하중을 확인했습니다.", "", "장비별 설치 높이를 비교합니다."),
    log("log-sales-shipping", "emp-sales-member-2", 2, "행사 장비의 운송 조건을 정리했습니다.", "", "반납 일정을 렌탈팀에 전달합니다."),
    log("log-tech-lead", "emp-tech-lead", 1, "신규 콘솔 시연의 입력 구성과 순서를 확정했습니다.", "", "시연 직전에 신호 경로를 점검합니다."),
    log("log-tech-intercom", "emp-tech-member", 2, "인터컴 벨트팩 네 대의 통화를 확인했습니다.", "", "예비 헤드셋을 함께 준비합니다."),
    log("log-director", "emp-director", 2, "신규 콘솔의 전사 시연 준비 상황을 확인했습니다.", "", "장비 체험 후 각 부서의 의견을 확인합니다."),
  ];
}

// 데모용 스테레오 파형 PNG. 외부 파일을 요청하지 않고 초기화 트랜잭션에서 저장한다.
const waveformPng = "iVBORw0KGgoAAAANSUhEUgAAALQAAABECAMAAAAfge8ZAAAADFBMVEUlMEo0RGV32LicqvUJXwVwAAACEklEQVR42u2Z25rCIAyEy8z7v/NqAyQBWhf1YrNfuEFzYP6U2KIeJeA4yjGOv29J6IRO6IRO6IROaDH9YmDvaIA9H26y8OrsAVxVhlX1EA/m64FV1vNdwbhUmcKLy8HM400nNL4CjT1ozNBm9YLX0FhAY6R4yuNtaHwGjS7WKAC4AGNcQ2MhD1uOk7+Cxi00ZmgH5qGNUfkaNLSqLi9xMhktCZ/257GrUGh0aHkNN2k/VGiIUp3MhwOOonbJKS+BGl6uwg00tNSjtaKxn54OXc0WWgSPJu+gYYocPM1Ys6DsS2gBUaqegWF146mO0d72sS8dbcS80jF7OuTdoz/l8XzQn3tf1kaU2VOG8D5hDHdTGX2YjFOWhsd+IkY+e0Q75V0furF3VMdNzBb0FWF+3UrohE7o/N0j/3PJ9vjf0NzL4k0M5yzeZPEVNLkFTfHwEpqzPPeguYLmDM2vQHMPmjO0Wb3wNTQX0BwpnvJ8G5qfQbOLNQqSLsAY19BcyNOW4+SvoHkLzRnagXloY1S+Bk2tqstLnExGS8Kn/XnsKhWaHVpe003aDxWaolQn8+Ggo6hdcspLoIaXq3ADTS31aK1o7KenQ1ezhRbBo8k7aJoiB08z1iwq+xJaQJSqZ3BY3XiqY7S3fexLRxsxr3TMng569wh5n477RIx89oh2ygt5ns6vWwmdv3tkeyR0Qid0LMsPCdgYxgtG5RwAAAAASUVORK5CYII=";

export function seedMessageAttachments() {
  const waveform = Uint8Array.from(atob(waveformPng), character => character.charCodeAt(0));
  const samples = [
    { id: "seed-attach-wave", messageId: "msg-group-demo", name: "쇼룸-스테레오-레벨.png",
      blob: new Blob([waveform], { type: "image/png" }) },
    { id: "seed-attach-signal", messageId: "msg-dm-spec-reply", name: "콘솔-출력-점검표.txt",
      blob: new Blob(["스튜디오 B 출력 점검\n1. 보조 출력 레벨 확인\n2. 조정실 입력 단자 대조"], { type: "text/plain" }) },
  ];
  return samples.map(({ id, messageId, name, blob }) => {
    const meta: AttachmentMeta = { id, name, type: blob.type, size: blob.size };
    return { messageId, meta, blob };
  });
}

type TaskSeed = {
  id: string;
  title: string;
  body: string;
  requesterId: string;
  assigneeId: string;
  assignedDepartmentId: string;
  dueInDays: number;
  updatedMinutesAgo: number;
  status: TaskStatus;
  priority: TaskPriority;
  /** 체크리스트 도입 전에 진행률만 저장한 업무에만 둔다. */
  progress?: number;
  /** [항목, 완료 여부]. 진행률은 여기서 계산한다. */
  checklist?: [string, boolean][];
  sourceMessageId?: string;
};

// 모든 시각은 저장소를 처음 만들거나 명시적으로 초기화할 때 한 번만 산출한다.
export function buildActivitySeed(instant: Date, seoulDay: string): ActivityData {
  const minutesAgo = (minutes: number) => new Date(instant.getTime() - minutes * 60_000).toISOString();
  const midnight = Date.parse(`${seoulDay}T00:00:00Z`);
  const day = (offset: number) => new Date(midnight + offset * 86_400_000).toISOString().slice(0, 10);
  const at = (offset: number, time: string) => new Date(`${day(offset)}T${time}:00+09:00`).toISOString();

  const taskSeeds: TaskSeed[] = [
    {
      id: "task-sales-quote", title: "스튜디오 B 음향 패키지 견적 정리",
      body: "믹싱 콘솔과 모니터 스피커를 한 세트로 정리해 주세요. 운반비와 현장 설치비는 별도 항목으로 표시합니다.",
      requesterId: "emp-sales-lead", assigneeId: "emp-sales", assignedDepartmentId: "sales",
      dueInDays: 0, updatedMinutesAgo: 28, status: "진행 중", priority: "높음", progress: 65,
      sourceMessageId: "msg-private-origin",
    },
    {
      id: "task-sales-delivery", title: "무선 마이크 납품 조건 확인",
      body: "수신기 여섯 대와 예비 송신기 두 대의 희망 납품일을 정리하고, 나누어 납품할 수 있는지 확인해 주세요.",
      requesterId: "emp-management-lead", assigneeId: "emp-sales", assignedDepartmentId: "sales",
      dueInDays: 2, updatedMinutesAgo: 70, status: "진행 중", priority: "보통",
      checklist: [["희망 납품일 정리", true], ["분할 납품 가능 여부 확인", false], ["고객 회신 전달", false]],
    },
    {
      id: "task-sales-speakers", title: "공연장 메인 스피커 비교표 검토",
      body: "두 모델의 방사각·설치 무게·앰프 채널 수를 비교한 표에서 고객 안내용 단위와 표현을 확인해 주세요.",
      requesterId: "emp-tech-lead", assigneeId: "emp-sales", assignedDepartmentId: "sales",
      dueInDays: -1, updatedMinutesAgo: 140, status: "검토", priority: "높음",
      checklist: [["방사각 단위 확인", true], ["설치 무게 표기 확인", true], ["앰프 채널 수 표현 확인", true]],
    },
    {
      id: "task-sales-sample", title: "영상 스위처 시연 장비 반입 협의",
      body: "시연 장비 반입 가능 시간과 담당자 도착 시간을 확인해서 기술영업팀에 전달해 주세요.",
      requesterId: "emp-rental-lead", assigneeId: "emp-sales", assignedDepartmentId: "sales",
      dueInDays: 4, updatedMinutesAgo: 230, status: "대기", priority: "보통", checklist: [],
    },
    {
      id: "task-sales-close", title: "이동형 녹음 세트 납품 확인",
      body: "휴대용 레코더·마이크·충전 케이블이 약속한 구성으로 전달되었는지 확인했습니다.",
      requesterId: "emp-director", assigneeId: "emp-sales", assignedDepartmentId: "sales",
      dueInDays: -1, updatedMinutesAgo: 1440, status: "완료", priority: "낮음",
      checklist: [["구성품 대조", true], ["고객 인수 확인", true]],
    },
    {
      id: "task-tech-check", title: "스튜디오 B 신호 분배 구성 확인",
      body: "콘솔 출력에서 녹음실과 조정실로 보내는 신호 경로, 사용할 단자, 필요한 케이블 수량을 확인해 주세요.",
      requesterId: "emp-sales", assigneeId: "emp-tech", assignedDepartmentId: "tech",
      dueInDays: 1, updatedMinutesAgo: 110, status: "진행 중", priority: "높음",
      checklist: [["신호 경로 확인", true], ["사용 단자 정리", true], ["케이블 수량 산출", false], ["구성도 공유", false]],
      sourceMessageId: "msg-dm-spec",
    },
    {
      id: "task-rental-kit", title: "현장 녹음용 렌탈 세트 출고 점검",
      body: "무선 세트 네 채널의 동작을 확인한 뒤 케이스별 케이블과 충전기를 출고 목록과 대조해 주세요.",
      requesterId: "emp-sales", assigneeId: "emp-rental-member", assignedDepartmentId: "rental",
      dueInDays: 0, updatedMinutesAgo: 169, status: "검토", priority: "긴급",
      checklist: [["무선 네 채널 동작 확인", true], ["케이블·충전기 대조", true], ["출고 목록 확인 서명", false]],
    },
    {
      id: "task-install-route", title: "송출실 광케이블 포설 경로 실측",
      body: "기계실에서 송출 랙까지 배관 경로를 확인하고 여유 길이를 포함한 구간별 실측값을 정리해 주세요.",
      requesterId: "emp-install-lead", assigneeId: "emp-install-member", assignedDepartmentId: "installation",
      dueInDays: 3, updatedMinutesAgo: 310, status: "진행 중", priority: "높음",
      checklist: [["배관 경로 확인", true], ["구간별 실측", true], ["여유 길이 반영", false], ["실측표 정리", false], ["실측값 공유", false]],
    },
    {
      id: "task-management-docs", title: "수입 앰프 통관 서류 대조",
      body: "거래 명세서의 모델명과 입항 예정 수량을 대조하고 수정 요청할 항목을 표시해 주세요.",
      requesterId: "emp-management-lead", assigneeId: "emp-admin", assignedDepartmentId: "management",
      dueInDays: 1, updatedMinutesAgo: 52, status: "진행 중", priority: "보통",
      checklist: [["모델명 대조", true], ["입항 예정 수량 대조", false]],
    },
    {
      id: "task-management-slip", title: "데모 장비 운송비 전표 정리",
      body: "왕복 운송비를 구분해 기록하고 장비별 운송 항목과 전표를 맞춰 주세요.",
      requesterId: "emp-admin", assigneeId: "emp-management-member", assignedDepartmentId: "management",
      dueInDays: 2, updatedMinutesAgo: 420, status: "대기", priority: "낮음", checklist: [],
    },
    {
      id: "task-rental-reserve", title: "예비 카메라 체인 구성 확인",
      body: "카메라 두 대의 예비 전원과 뷰파인더를 확인하고 출고 대기 랙에 모아 주세요.",
      requesterId: "emp-tech", assigneeId: "emp-rental-lead", assignedDepartmentId: "rental",
      dueInDays: 1, updatedMinutesAgo: 84, status: "진행 중", priority: "보통",
      checklist: [["예비 전원 확인", true], ["뷰파인더 확인", false], ["출고 대기 랙 정리", false]],
    },
    {
      id: "task-tech-loop", title: "인터컴 루프백 시연 준비",
      body: "벨트팩 네 대의 송수신 경로를 구분해 붙이고 헤드셋 조합별 음성 레벨을 확인해 주세요.",
      requesterId: "emp-tech-lead", assigneeId: "emp-tech-member", assignedDepartmentId: "tech",
      dueInDays: 3, updatedMinutesAgo: 390, status: "대기", priority: "보통",
      checklist: [["송수신 경로 라벨 부착", false], ["헤드셋 조합별 음성 레벨 확인", false]],
    },
    {
      id: "task-install-drawing", title: "강연장 스피커 설치도 검토",
      body: "브래킷 매립 위치와 전원 인입점을 도면에 표시해 시공 일정 전에 공유해 주세요.",
      requesterId: "emp-tech-member", assigneeId: "emp-install-lead", assignedDepartmentId: "installation",
      dueInDays: 2, updatedMinutesAgo: 92, status: "검토", priority: "높음",
      checklist: [["브래킷 매립 위치 표시", true], ["전원 인입점 표시", true], ["도면 치수 확인", true], ["시공 일정 전 공유", false]],
    },
    {
      id: "task-sales-stand", title: "이동형 스탠드 옵션표 정리",
      body: "스탠드별 설치 가능 높이와 허용 하중을 표로 정리해 주세요.",
      requesterId: "emp-sales-member-2", assigneeId: "emp-sales-member-1", assignedDepartmentId: "sales",
      dueInDays: 4, updatedMinutesAgo: 780, status: "대기", priority: "낮음", checklist: [],
    },
  ];
  const tasks = taskSeeds.map(({ dueInDays, updatedMinutesAgo, checklist, progress, ...details }) => {
    const items = checklist?.map(([text, done], index) => ({ id: `${details.id}-check-${index + 1}`, text, done }));
    return {
      ...details, dueDate: day(dueInDays), createdAt: minutesAgo(updatedMinutesAgo + 2880),
      updatedAt: minutesAgo(updatedMinutesAgo),
      // 견적 정리 업무 한 건은 체크리스트 도입 전 방식(직접 입력한 65%)으로 남겨 둔다.
      progress: items ? checklistProgress(items) : progress ?? 0,
      ...(items && { checklist: items }),
    };
  });

  const conversations: ActivityData["conversations"] = [
    { id: "channel-management", kind: "department", departmentId: "management", title: "경영지원팀" },
    { id: "channel-sales", kind: "department", departmentId: "sales", title: "영업팀" },
    { id: "channel-tech", kind: "department", departmentId: "tech", title: "기술영업팀" },
    { id: "channel-rental", kind: "department", departmentId: "rental", title: "렌탈팀" },
    { id: "channel-installation", kind: "department", departmentId: "installation", title: "시공팀" },
    { id: "dm-sales-tech", kind: "dm", memberIds: ["emp-sales", "emp-tech"], title: "" },
    { id: "dm-leads-only", kind: "dm", memberIds: ["emp-sales-lead", "emp-tech-lead"], title: "" },
    {
      id: "group-field-demo", kind: "group", title: "쇼룸 장비 시연",
      memberIds: ["emp-sales", "emp-tech", "emp-rental-lead", "emp-install-lead"],
    },
  ];

  function message(id: string, conversationId: string, authorId: string, body: string,
    ageMinutes: number, readBy: string[] = []): ActivityData["messages"][number] {
    return { id, conversationId, authorId, body, createdAt: minutesAgo(ageMinutes), readBy };
  }
  const messages: ActivityData["messages"] = [
    message("msg-sales-history", "channel-sales", "emp-sales-lead",
      "견적서의 장비 구성과 납기 안내를 같은 버전으로 맞췄습니다.", 4300, ["emp-sales", "emp-sales-member-1"]),
    { ...message("msg-sales-price", "channel-sales", "emp-sales-lead",
      "스튜디오 견적의 스피커 스탠드는 옵션으로 분리해 주세요. 오늘 오후에 최종본을 전달합니다.", 32),
      reactions: [{ employeeId: "emp-sales-member-2", emoji: "👍" }] },
    { ...message("msg-sales-case", "channel-sales", "emp-sales", "랙 케이스 포함 여부는 고객에게 확인했습니다.", 180),
      reactions: [{ employeeId: "emp-sales-lead", emoji: "✅" }, { employeeId: "emp-sales-member-1", emoji: "✅" }] },
    { ...message("msg-sales-mention", "channel-sales", "emp-sales",
      "@최민재 지난주 시연 장비의 케이블 길이도 비교표에 넣어주세요.", 8800,
      ["emp-sales-lead", "emp-sales-member-1", "emp-sales-member-2"]), mentionIds: ["emp-sales-member-1"] },
    { ...message("msg-sales-reply", "channel-sales", "emp-sales-member-1",
      "네, 케이스를 별도 항목으로 넣은 비교표도 준비해 두었습니다.", 115), threadRootId: "msg-sales-case" },
    { ...message("msg-sales-removed", "channel-sales", "emp-sales-member-2", "", 2000), deletedAt: minutesAgo(1995) },
    message("msg-rental-history", "channel-rental", "emp-rental-lead",
      "3번 랙의 무선 수신기 네 대를 점검하고 안테나 케이블까지 묶어 두었습니다.", 4500, ["emp-rental-member"]),
    message("msg-rental-load", "channel-rental", "emp-rental-member",
      "출고 케이스마다 리시버와 전원 어댑터 번호표를 붙였습니다.", 68, ["emp-rental-lead"]),
    message("msg-rental-spare", "channel-rental", "emp-rental-lead",
      "반납 예정인 카메라 세트는 예비 배터리도 함께 확인해 주세요.", 43),
    message("msg-dm-spec", "dm-sales-tech", "emp-sales",
      "스튜디오 B 신호 분배 구성을 확인해 주실 수 있나요?", 3120, ["emp-tech"]),
    { ...message("msg-dm-spec-reply", "dm-sales-tech", "emp-tech",
      "콘솔 출력은 여유가 있습니다. 조정실 쪽 단자만 확인해서 도면과 함께 보내드릴게요.", 18),
      replyToId: "msg-dm-spec" },
    { ...message("msg-group-invite", "group-field-demo", "emp-sales", "", 1700),
      system: { kind: "invite", targetIds: ["emp-tech", "emp-rental-lead", "emp-install-lead"] } },
    message("msg-group-cable", "group-field-demo", "emp-install-lead",
      "쇼룸 바닥 케이블 덮개를 설치했습니다. 장비 반입은 동쪽 출입문을 이용해 주세요.", 1660, ["emp-sales", "emp-tech"]),
    { ...message("msg-group-demo", "group-field-demo", "emp-rental-lead",
      "오늘 시연할 무선 마이크와 디지털 콘솔을 쇼룸에 준비해 두었습니다.", 54),
      reactions: [{ employeeId: "emp-install-lead", emoji: "👍" }] },
    message("msg-private-origin", "dm-leads-only", "emp-tech-lead",
      "스튜디오 B 비용 검토는 두 견적의 운반 조건을 맞춘 뒤 진행하면 좋겠습니다.", 5020, ["emp-sales-lead"]),
    message("msg-management-stock", "channel-management", "emp-management-lead",
      "이번 입항분 명세서에는 스피커 본체와 브래킷이 분리되어 있습니다. 통관 수량 확인 부탁드립니다.", 101),
    message("msg-management-shipping", "channel-management", "emp-admin",
      "오늘 도착할 데모용 앰프의 인수 장소는 1층 입고장입니다.", 75),
    message("msg-tech-audio", "channel-tech", "emp-tech-lead",
      "콘솔의 보조 출력은 라인 레벨로 맞춰 주세요. 쇼룸에서 라우팅을 먼저 확인하겠습니다.", 80),
    message("msg-tech-intercom", "channel-tech", "emp-tech-member",
      "인터컴 벨트팩 네 대의 헤드셋 연결 시험을 마쳤습니다.", 1370, ["emp-tech"]),
    message("msg-install-plan", "channel-installation", "emp-install-lead",
      "송출실 랙 뒤쪽 케이블 길이를 다시 잽니다. 오후 실측에 줄자와 라벨기를 챙겨 주세요.", 41),
    message("msg-install-ready", "channel-installation", "emp-install-member",
      "케이블 트레이가 도면과 같은 높이에 있는지 현장에서 먼저 확인하겠습니다.", 95),
  ];
  for (const { messageId, meta } of seedMessageAttachments()) {
    const target = messages.find(message => message.id === messageId)!;
    target.attachments = [meta];
  }

  const events: ActivityData["events"] = [
    { id: "event-sales-visit", scope: "personal", ownerId: "emp-sales", title: "쇼룸 시연 사전 미팅",
      location: "1층 쇼룸", description: "담당 고객에게 시연할 음향 장비 구성과 진행 시간을 확인합니다.",
      startAt: at(0, "09:30"), endAt: at(0, "10:00") },
    { id: "event-sales-round", scope: "department", departmentId: "sales", title: "영업팀 견적 리뷰",
      location: "미팅룸 A", description: "스튜디오 B 견적의 구성과 이번 주 납품 일정을 확인합니다.",
      startAt: at(0, "11:00"), endAt: at(0, "11:40") },
    { id: "event-company-demo", scope: "company", title: "신규 콘솔 사내 시연",
      location: "1층 쇼룸", description: "기술영업팀이 신규 콘솔의 신호 연결과 기본 조작을 시연합니다.",
      startAt: at(0, "15:00"), endAt: at(0, "16:00") },
    { id: "event-rental-check", scope: "department", departmentId: "rental", title: "렌탈 장비 출고 점검",
      location: "렌탈 출고장", description: "출고 목록과 케이스의 구성품을 대조합니다.",
      startAt: at(0, "10:30"), endAt: at(0, "11:15") },
    { id: "event-tech-demo", scope: "department", departmentId: "tech", title: "콘솔 시연 리허설",
      location: "1층 쇼룸", description: "오후 사내 시연에 앞서 라우팅과 무선 채널을 점검합니다.",
      startAt: at(0, "10:00"), endAt: at(0, "11:00") },
    { id: "event-install-site", scope: "department", departmentId: "installation", title: "송출실 설치 현장 실측",
      location: "송출실 현장", description: "랙 배치와 전원 인입 위치를 확인합니다.",
      startAt: at(0, "13:30"), endAt: at(0, "14:30") },
    { id: "event-management-inbound", scope: "department", departmentId: "management", title: "입항 예정 장비 서류 확인",
      location: "미팅룸 B", description: "포장 명세와 거래 명세에 기재된 수량을 확인합니다.",
      startAt: at(0, "10:00"), endAt: at(0, "10:40") },
    { id: "event-tech-personal", scope: "personal", ownerId: "emp-tech", title: "신호 분배 도면 확인",
      location: "기술 데스크", description: "스튜디오 B 출력 구성을 도면에 반영합니다.",
      startAt: at(0, "13:00"), endAt: at(0, "13:45") },
    { id: "event-next-training", scope: "company", title: "영상 스위처 제품 교육",
      location: "교육실", description: "카메라 입력과 프리뷰 전환을 함께 실습합니다.",
      startAt: at(4, "15:00"), endAt: at(4, "16:30") },
    { id: "event-previous-demo", scope: "company", title: "쇼룸 음향 점검",
      location: "1층 쇼룸", description: "스피커 위치와 입력별 출력 레벨을 확인합니다.",
      startAt: at(-5, "14:00"), endAt: at(-5, "14:40") },
  ];

  const notices: ActivityData["notices"] = [
    { id: "notice-showroom", title: "쇼룸 장비 반출·반납 안내", pinned: true,
      authorId: "emp-management-lead", createdAt: minutesAgo(1480),
      body: "쇼룸의 시연 장비를 가져갈 때는 담당자에게 품목과 반납 예정 시간을 알려주세요. 반납 시 전원 어댑터와 케이블도 함께 확인해 주세요." },
    { id: "notice-loading", title: "입고장 사용 시간 안내", pinned: false,
      authorId: "emp-management-lead", createdAt: minutesAgo(1820),
      body: "오전 입고 시간에는 동쪽 출입문의 운반 통로를 비워 주세요. 대형 랙 케이스는 입고장 안쪽 표시 구역에서 인수할 수 있습니다." },
    { id: "notice-console", title: "신규 디지털 콘솔 사내 시연 일정", pinned: false,
      authorId: "emp-tech-lead", createdAt: minutesAgo(2980),
      body: "기술영업팀이 1층 쇼룸에서 신규 콘솔을 소개합니다. 전사 캘린더에서 시연 시간을 확인할 수 있습니다." },
  ];
  events.push(...monthlySeedEvents(seoulDay));
  return { tasks, conversations, messages, events, notices, workLogs: seedWorkLogs(seoulDay), taskNotifications: [] };
}
