export type TripStatus =
  | 'preparing'
  | 'in_progress'
  | 'settling'
  | 'waiting_payment'
  | 'paid_ready_archive'
  | 'archived';

export type RegionGrade = 'domestic' | 'overseas_a' | 'overseas_b' | 'overseas_c';

export type MemberRole = 'leader' | 'companion' | 'local_join';

export type FlightSegmentType = 'outbound' | 'transit' | 'inbound';

export type EntryNoteCategory =
  | 'visa'
  | 'customs'
  | 'prohibited'
  | 'emergency'
  | 'checklist'
  | 'memo';

export type ScheduleType = 'transport' | 'meeting' | 'meal' | 'lodging' | 'other';

export type TransportMode =
  | 'flight'
  | 'train'
  | 'subway_bus'
  | 'taxi'
  | 'rental_car'
  | 'shuttle'
  | 'walk';

export type RestaurantTag = 'business' | 'team' | 'solo' | 'quick';

export type SettlementType = 'corporate_card' | 'personal_card' | 'personal_cash' | 'company_direct';

export function isPersonalSettlement(type: SettlementType): boolean {
  return type === 'personal_card' || type === 'personal_cash';
}

export function isSettleableExpense(expense: { settlementType: SettlementType }): boolean {
  return expense.settlementType !== 'company_direct';
}

export type ExpenseCategory =
  | 'transport'
  | 'lodging'
  | 'meal'
  | 'entertainment'
  | 'telecom'
  | 'other';

export type ReceiptStatus = 'attached' | 'missing' | 'not_required';

export type SettlementStatus = 'draft' | 'submitted' | 'settled';

export type FileFolder = 'passports' | 'tickets' | 'hotels' | 'meetings' | 'receipts' | 'docs';

export interface AllowancePolicy {
  id: string;
  rank: string;
  regionGrade: RegionGrade;
  currency: string;
  dailyAllowance: number; // 해외 제수당(1일당 정액) / 국내 일비
  mealAllowance: number; // 식비 (1일 3식 기준 한도 또는 정액)
  mealType?: 'cap' | 'fixed'; // 'cap' = 한도 내 실비(QHSEI-030 기본), 'fixed' = 정액 지급
  lodgingAllowance: number; // 숙박비 (1박당 한도 또는 정액, 0이면 한도 없는 실비)
  lodgingType: 'cap' | 'fixed';
  prepAllowance: number;
  notes: string;
}

export interface MemberDistributionStatus {
  distributed: boolean;
  distributedDate?: string;
  distributedAmountKrw?: number;
  note?: string;
}

export type ErpExpenseGroup = '교통비' | '식음료대' | '숙박비' | '기타';

export interface ErpSettlementMeta {
  // ERP 상단 주요 항목 (출장경비정산서_hiair)
  applicationNo?: string; // 신청서No
  orderNo?: string; // 출장명령서No
  tripTypeCode?: string; // 출장구분 (코드)
  tripTypeName?: string; // 출장구분명 (예: 해외출장, 국내출장)
  detailInfoCode?: string; // 상세정보 (코드)
  detailInfoName?: string; // 상세정보명 (예: 특별지역, 일반지역)
  authorCode?: string; // 작성자 (사번/코드)
  authorName?: string; // 작성자명
  authorDeptCode?: string; // 작성부서 (코드)
  authorDeptName?: string; // 작성부서명
  travelerCode?: string; // 출장자 (코드)
  travelerName?: string; // 출장자명
  travelerDeptCode?: string; // 출장부서 (코드)
  travelerDeptName?: string; // 출장부서명
  activityCenterCode?: string; // 활동센터 (코드)
  activityCenterName?: string; // 활동센터명 (예: [판관]공통)
  destination?: string; // 출장지
  projectNo?: string; // 프로젝트번호
  visitCompanyCode?: string; // 출장업체 (코드)
  visitCompany?: string; // 출장업체 (명)
  purpose?: string; // 목적
  contentAndSchedule?: string; // 내용및일정
  useCorpCard?: boolean; // 법인카드사용여부 (미설정 시 법인카드 지출 존재 여부로 자동 판단)
  // 제공항목 (출장비 표 '제공항목명' 연동)
  mealProvided?: boolean; // 식사제공
  lodgingProvided?: boolean; // 숙박제공
  vehicleProvided?: boolean; // 차량제공
  // 회계 / 전표 / 추가 ERP 컬럼 (49개 전체 컬럼 대응)
  draftDate?: string; // 작성일
  slipNo?: string; // 전표번호
  slipInternalCode?: string; // 전표내부코드
  internalCode?: string; // 내부코드
  domesticOverseasCode?: string; // 국내외구분코드
  domesticOverseas?: string; // 국내외구분
  currencyCode?: string; // 통화
  currencyName?: string; // 통화명
  exchangeRate?: number; // 환율
  accountCode?: string; // 계정과목 (코드)
  accountName?: string; // 계정과목명
  vatAccountCode?: string; // 부가세계정 (코드)
  vatAccountName?: string; // 부가세계정명
  contraAccountCode?: string; // 상대계정 (코드)
  contraAccountName?: string; // 상대계정명
  managementItem?: string; // 관리항목
  paymentRequestDate?: string; // 지급요청일
  hasAttachment?: boolean; // 첨부파일여부
  // 하단 출장비 4구분별 계산내역 & 세부내역 오버라이드
  includeAllowanceInEtc?: boolean; // 직급별 제수당을 '기타' 세부내역에 포함할지 여부
  categoryCalcNotes?: Partial<Record<ErpExpenseGroup, string>>;
  categoryProvidedText?: Partial<Record<ErpExpenseGroup, string>>;
  expenseRemarkOverrides?: Record<string, string>; // expense.id -> ERP 비고
  expenseGroupOverrides?: Record<string, ErpExpenseGroup>; // expense.id -> ERP 출장비구분
}

export type TripChecklistPhase = 'pre' | 'post';

export interface CustomChecklistItem {
  id: string;
  phase: TripChecklistPhase;
  label: string;
  note?: string;
  checked: boolean;
  checkedAt?: string;
}

export interface TripChecklistMeta {
  /** 자동/기본 항목의 수동 상태 오버라이드 (auto가 아직 미완성일 때 'done' 수동체크, 또는 'skipped' 해당없음) */
  overrides?: Record<string, 'done' | 'skipped'>;
  /** 사용자가 직접 추가한 출장 전/후 체크리스트 항목 */
  customItems?: CustomChecklistItem[];
}

export type FlightLiveOperationalState =
  | 'scheduled'
  | 'on_time'
  | 'boarding'
  | 'in_air'
  | 'delayed'
  | 'landed'
  | 'cancelled';

export interface FlightLiveStatus {
  flightId: string;
  flightNo: string;
  status: FlightLiveOperationalState;
  statusLabel: string;
  delayMinutes: number;
  estimatedDeparture?: string;
  estimatedArrival?: string;
  departureTerminal?: string;
  departureGate?: string;
  previousDepartureGate?: string;
  gateChanged?: boolean;
  arrivalTerminal?: string;
  arrivalGate?: string;
  baggageClaim?: string;
  aircraftType?: string;
  seatLayout?: string;
  summary: string;
  checkedAt: string;
  citations?: Array<{ title: string; url: string }>;
}

export interface MealSlotRecommendation {
  id: string;
  slotKey: string;
  date: string;
  mealLabel: string;
  startTime: string;
  endTime: string;
  anchorLocation: string;
  name: string;
  cuisine: string;
  tag: RestaurantTag;
  address: string;
  distanceNote: string;
  priceRange: string;
  recommendedMenu: string;
  openingHours?: string;
  rating?: number;
  reason: string;
}

export interface TripSettlementMeta {
  payoutMode?: 'individual' | 'consolidated'; // 개별 지급 vs 대표자 일괄 정산·수령 후 배분
  representativeMemberId?: string; // 일괄 수령 대표자 ID
  representativeName?: string; // 대표 수령인 표시명 (직접 수정 가능)
  companyReceived?: boolean; // 대표자가 회사로부터 일괄 수령 완료 여부
  companyReceivedDate?: string; // 회사 일괄 수령일
  companyReceivedAmountKrw?: number; // 실제 일괄 수령액 (환율 차액 반영 가능)
  distributions?: Record<string, MemberDistributionStatus>; // 출장자별 배분 완료 체크
  returnExchangeRateDate?: string; // 복귀일 환율 기준일 (AD-023)
  corpCardPickedUp?: boolean; // 출장 전 법인카드 수령 체크
  corpCardPickedUpDate?: string; // 법인카드 수령일
  erp?: ErpSettlementMeta; // 회사 ERP(출장경비정산서_hiair) 연동 데이터
  checklist?: TripChecklistMeta; // 출장 전·후 체크리스트 상태
  flightLiveStatuses?: Record<string, FlightLiveStatus>; // 항공편별 실시간 운항·연착 조회 스냅샷
  mealRecommendations?: MealSlotRecommendation[]; // 일정표 식사 공백 위치기반 추천식당 캐시
  mealRecommendationsUpdatedAt?: string; // 추천식당 마지막 조회 시각
}

export interface MemberDirectoryEntry {
  id: string;
  nameKr: string;
  nameEn: string;
  department: string;
  rank: string;
  phone: string;
  email: string;
  emergencyContact: string;
  notes: string;
}

export interface Trip {
  id: string;
  title: string;
  purpose: string;
  destinationCountry: string;
  destinationCity: string;
  regionGrade: RegionGrade;
  organization: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: TripStatus;
  defaultCurrency: string;
  defaultExchangeRate: number;
  advancePaymentKrw: number;
  corpSubmitted: boolean;
  personalSubmitted: boolean;
  paymentCompleted: boolean;
  paymentDate: string;
  paymentAmountKrw: number;
  archivedAt: string;
  archiveChecksum: string;
  cloudStorageCleaned: boolean;
  notes: string;
  settlementMeta?: TripSettlementMeta;
  createdAt: string;
  updatedAt: string;
}

export interface TripMember {
  id: string;
  tripId: string;
  directoryId?: string;
  nameKr: string;
  nameEn: string;
  department: string;
  rank: string;
  role: MemberRole;
  phone: string;
  email: string;
  emergencyContact: string;
  notes: string;
}

export interface ApplicationItineraryRow {
  id: string;
  month: string;
  day: string;
  origin: string;
  destination: string;
  visitOrg: string;
  contact: string;
}

export interface TripApplication {
  tripId: string;
  documentNo: string;
  purposeDetail: string;
  expectedOutline: string;
  remarks: string;
  status: 'draft' | 'completed';
  updatedAt: string;
  // HI AIR KOREA AD-022 공식 출장신청서 양식 확장 필드
  tripScope?: '해외' | '국내';
  applicantDept?: string;
  applicantName?: string;
  applicantRank?: string;
  regionDisplay?: string;
  languageGrade?: string;
  itineraryRows?: ApplicationItineraryRow[];
  advanceDetail?: string;
  advanceAmountText?: string;
  cardCheckText?: string;
  cashierDate?: string;
  cashierName?: string;
  formCode?: string;
  companyFooter?: string;
}

export interface PassportRecord {
  id: string;
  tripId: string;
  tripMemberId: string;
  passportNumber: string;
  englishName: string;
  issueDate: string;
  expiryDate: string;
  fileId?: string;
  fileName?: string;
  notes: string;
}

export interface FlightRecord {
  id: string;
  tripId: string;
  tripMemberId?: string;
  segmentType: FlightSegmentType;
  airline: string;
  flightNo: string;
  pnr: string;
  departureAirport: string;
  departureTerminal: string;
  departureGate?: string;
  departureTime: string; // YYYY-MM-DDTHH:mm
  arrivalAirport: string;
  arrivalTerminal: string;
  arrivalGate?: string;
  arrivalTime: string;
  seatNo: string;
  aircraftType?: string;
  seatLayout?: string;
  baggageInfo: string;
  fileId?: string;
  fileName?: string;
  syncedScheduleId?: string;
}

export interface HotelReservation {
  id: string;
  tripId: string;
  hotelName: string;
  address: string;
  phone: string;
  checkInDate: string;
  checkInTime: string;
  checkOutDate: string;
  checkOutTime: string;
  confirmationNo: string;
  roomType: string;
  breakfastIncluded: boolean;
  guestMemberIds: string[];
  paymentMethod: 'corporate_card' | 'personal_card' | 'company_prepaid' | 'on_site';
  currency: string;
  totalAmountOriginal: number;
  exchangeRate: number;
  totalAmountKrw: number;
  fileId?: string;
  fileName?: string;
  notes: string;
}

export type RelatedDocCategory = 'invitation' | 'presentation' | 'contract' | 'business_card' | 'etc';

export interface RelatedDocItem {
  id: string;
  tripId: string;
  category: RelatedDocCategory;
  title: string;
  description: string;
  fileId?: string;
  fileName?: string;
  createdAt: string;
}

export interface EntryNoteItem {
  id: string;
  tripId: string;
  category: EntryNoteCategory;
  title: string;
  detail: string;
  checked: boolean;
  pinned: boolean;
}

export interface ScheduleItem {
  id: string;
  tripId: string;
  date: string; // YYYY-MM-DD
  startTime: string; // HH:mm
  endTime: string; // HH:mm
  type: ScheduleType;
  title: string;
  location: string;
  address: string;
  participantIds: string[];
  notes: string;
  linkedFlightId?: string;
  linkedRestaurantId?: string;
}

export interface RouteSegment {
  id: string;
  tripId: string;
  date: string;
  origin: string;
  destination: string;
  mode: TransportMode;
  durationMinutes: number;
  reservationNo: string;
  estimatedCostKrw: number;
  fileId?: string;
  fileName?: string;
  notes: string;
}

export interface RestaurantItem {
  id: string;
  tripId: string;
  name: string;
  cuisine: string;
  address: string;
  priceRange: string;
  tag: RestaurantTag;
  recommendedMenu: string;
  openingHours: string;
  reserved: boolean;
  rating: number;
  notes: string;
}

export interface ActionItem {
  id: string;
  text: string;
  assignee: string;
  dueDate: string;
  done: boolean;
}

export interface AudioBookmark {
  id: string;
  timeSec: number;
  note: string;
}

export interface MeetingAttachment {
  fileId: string;
  fileName: string;
}

export interface MeetingMinute {
  id: string;
  tripId: string;
  scheduleId?: string;
  title: string;
  date: string;
  startTime: string;
  location: string;
  internalAttendeeIds: string[];
  externalAttendees: string;
  agenda: string;
  discussion: string;
  decisions: string;
  actionItems: ActionItem[];
  transcript: string;
  audioFileId?: string;
  audioFileName?: string;
  audioDurationSec?: number;
  audioBookmarks: AudioBookmark[];
  attachments: MeetingAttachment[];
  updatedAt: string;
}

export interface ExpenseItem {
  id: string;
  tripId: string;
  date: string; // YYYY-MM-DD
  settlementType: SettlementType;
  tripMemberId?: string;
  category: ExpenseCategory;
  merchant: string;
  currency: string;
  amountOriginal: number;
  exchangeRate: number;
  amountKrw: number;
  krwManualOverride?: boolean;
  cardLabel?: string;
  approvalNo?: string;
  attendees?: string;
  scheduleId?: string;
  purpose: string;
  receiptStatus: ReceiptStatus;
  receiptFileId?: string;
  receiptFileName?: string;
  settlementStatus: SettlementStatus;
}

export interface TripAllowanceItem {
  id: string;
  tripId: string;
  tripMemberId: string;
  rank: string;
  regionGrade: RegionGrade;
  daysCount: number;
  nightsCount: number;
  currency: string;
  exchangeRate: number;
  dailyUnit: number;
  mealUnit: number;
  lodgingUnit: number;
  prepAmount: number;
  deductedMealDays: number;
  deductedLodgingNights: number;
  manualAdjustmentKrw: number;
  adjustmentReason: string;
  totalKrw: number;
  status: 'draft' | 'submitted' | 'paid';
}

export interface TripReport {
  tripId: string;
  summary: string;
  dailyHighlights: string;
  meetingOutcomes: string;
  followUpPlan: string;
  issuesAndSuggestions: string;
  status: 'draft' | 'completed';
  updatedAt: string;
  // HI AIR Korea AD-018 공식 출장보고서 양식 확장 필드
  destinationDisplay?: string; // 출 장 지 (예: Novenco China 또는 국가/도시)
  officialBody?: string; // 출 장 내 용 통합 본문 (1. 출장 배경 및 목적 / 2. 주요 내용 / 3. 후속·차기 일정)
  reportDate?: string; // 보고일자 (YYYY-MM-DD)
  reporterName?: string; // 보고자 성명
  formCode?: string; // 기본: AD-018
  companyFooter?: string; // 기본: HI AIR Korea Co., Ltd.
}

export interface StoredFileMeta {
  id: string;
  tripId: string;
  folder: FileFolder;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface TripBundle {
  trip: Trip;
  members: TripMember[];
  application: TripApplication;
  passports: PassportRecord[];
  flights: FlightRecord[];
  hotels: HotelReservation[];
  entryNotes: EntryNoteItem[];
  schedules: ScheduleItem[];
  routes: RouteSegment[];
  restaurants: RestaurantItem[];
  meetingMinutes: MeetingMinute[];
  expenses: ExpenseItem[];
  allowances: TripAllowanceItem[];
  report: TripReport;
  relatedDocs: RelatedDocItem[];
  files: StoredFileMeta[];
}

export interface ArchiveFileEntry {
  fileId: string;
  folder: FileFolder;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  zipPath: string;
}

export interface ArchiveManifest {
  schemaVersion: '1.0.0';
  app: 'TripFlow';
  exportedAt: string;
  tripId: string;
  tripTitle: string;
  startDate: string;
  endDate: string;
  destination: string;
  memberCount: number;
  totalExpenseKrw: number;
  dataSha256: string;
  fileCount: number;
  totalFileBytes: number;
  files: ArchiveFileEntry[];
}

export interface ArchivedTripRecord {
  id: string;
  tripId: string;
  tripTitle: string;
  destination: string;
  startDate: string;
  endDate: string;
  archivedAt: string;
  checksum: string;
  fileCount: number;
  totalBytes: number;
  savedPath?: string; // PC 앱 로컬 경로
  manifest: ArchiveManifest;
  bundle: TripBundle;
}

export interface StorageUsageStats {
  dbBytes: number;
  dbLimitBytes: number; // 500MB
  storageBytes: number;
  storageLimitBytes: number; // 1GB
  fileCount: number;
  tripCount: number;
}

export const TRIP_STATUS_LABELS: Record<TripStatus, string> = {
  preparing: '출장 준비중',
  in_progress: '출장 진행중',
  settling: '정산·보고중',
  waiting_payment: '지급 대기',
  paid_ready_archive: '지급완료 (이관 가능)',
  archived: 'PC 아카이브 완료',
};

export const REGION_GRADE_LABELS: Record<RegionGrade, string> = {
  domestic: '국내 출장',
  overseas_a: '해외 특별지역 (유럽·미주·일본·노르웨이 등)',
  overseas_b: '해외 일반지역 (중국·동남아 등 그 외 국가)',
  overseas_c: '해외 기타지역 (사용자 지정)',
};

export const SETTLEMENT_TYPE_LABELS: Record<SettlementType, string> = {
  corporate_card: '법인카드 정산',
  personal_card: '개인카드 (환급)',
  personal_cash: '개인현금 (환급)',
  company_direct: '회사 직접결제 (정산 제외)',
};

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  transport: '교통비',
  lodging: '숙박비',
  meal: '식비',
  entertainment: '접대비',
  telecom: '통신/로밍',
  other: '기타',
};

export const SCHEDULE_TYPE_LABELS: Record<ScheduleType, string> = {
  transport: '항공/이동',
  meeting: '회의/미팅',
  meal: '식사',
  lodging: '숙박',
  other: '기타',
};

export const TRANSPORT_MODE_LABELS: Record<TransportMode, string> = {
  flight: '항공',
  train: '철도/고속철',
  subway_bus: '지하철/버스',
  taxi: '택시/우버',
  rental_car: '렌터카',
  shuttle: '셔틀',
  walk: '도보',
};

export const RESTAURANT_TAG_LABELS: Record<RestaurantTag, string> = {
  business: '접대/비즈니스',
  team: '팀 식사',
  solo: '혼밥',
  quick: '간단식',
};

export const ENTRY_CATEGORY_LABELS: Record<EntryNoteCategory, string> = {
  visa: '비자/전자허가',
  customs: '입국·세관신고',
  prohibited: '반입금지 물품',
  emergency: '긴급 연락처',
  checklist: '준비 체크리스트',
  memo: '기타 유의사항',
};

export const RELATED_DOC_CATEGORY_LABELS: Record<RelatedDocCategory, string> = {
  invitation: '초청장/공문',
  presentation: '발표/기술자료',
  contract: '계약/견적서',
  business_card: '명함/연락처',
  etc: '기타 관련자료',
};
